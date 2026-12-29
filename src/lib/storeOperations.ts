import type {
  AccessoryItem,
  ActivityHistoryEntry,
  AppleLobCategory,
  CartBatch,
  DailyOpsState,
  EffectiveSohItem,
  MasterDevice,
  SohDeductionLog,
  SohItem,
} from "@/types/ascg";
import { normalizeAppleLob } from "./deviceCatalogRules";
import { formatDeviceDisplayName } from "./barcodeDropdownFormat";

import {
  STORE_TIMEZONE,
  getOperationalDateParts,
  type OperationalDateParts,
} from "./wibTime";

export { STORE_TIMEZONE, getOperationalDateParts, type OperationalDateParts };

const DAYS_ID = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
];

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export const INITIAL_DAILY_OPS: DailyOpsState = {
  bodCompletedDate: null,
  bodStartedAt: null,
  bodStartedBy: undefined,
  lastEodDate: null,
  lastEodAt: null,
};

export function formatDateKeyParts(dateKey: string): {
  dayName: string;
  dateLabel: string;
} {
  const m = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { dayName: "-", dateLabel: dateKey || "-" };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayName = DAYS_ID[dt.getUTCDay()] || "Hari";
  const monthName = MONTHS_ID[month - 1] || String(month);
  return {
    dayName,
    dateLabel: `${String(day).padStart(2, "0")} ${monthName} ${year}`,
  };
}

export function formatOperationalWibLabel(now: Date = new Date()): string {
  const parts = getOperationalDateParts(now);
  return `${parts.dayName}, ${parts.dateLabel} • ${parts.timeLabel}`;
}

export function isCartLockedByBod(
  dailyOps: DailyOpsState,
  now: Date = new Date()
): boolean {
  const { dateKey } = getOperationalDateParts(now);
  return dailyOps.bodCompletedDate !== dateKey;
}

export function executeBod(
  dailyOps: DailyOpsState,
  staffName = "",
  now: Date = new Date()
): DailyOpsState {
  const { dateKey } = getOperationalDateParts(now);
  return {
    ...dailyOps,
    bodCompletedDate: dateKey,
    bodStartedAt: now.toISOString(),
    bodStartedBy: String(staffName || "").trim(),
  };
}

function batchOperationalDate(batch: CartBatch): string | null {
  const ms = Date.parse(batch.createdAt);
  return Number.isFinite(ms) ? getOperationalDateParts(new Date(ms)).dateKey : null;
}

function oldestUnclosedBatchDate(dailyOps: DailyOpsState, batches: CartBatch[], today: string): string | undefined {
  return batches.map(batchOperationalDate)
    .filter((date): date is string => !!date && date < today && (!dailyOps.lastEodDate || date > dailyOps.lastEodDate))
    .sort()[0];
}

export function shouldTriggerAutoEod(
  dailyOps: DailyOpsState,
  batches: CartBatch[],
  now: Date = new Date()
): boolean {
  const parts = getOperationalDateParts(now);
  const activeDay = dailyOps.bodCompletedDate;

  // Case 1: Hari sebelumnya sudah BOD dan tanggal sudah berganti melewati 23:59
  if (activeDay && activeDay < parts.dateKey && (!dailyOps.lastEodDate || dailyOps.lastEodDate < activeDay)) {
    return true;
  }

  // Case 2: Hari yang sama mencapai tepat pukul 23:59
  if (parts.hour === 23 && parts.minute >= 59 && dailyOps.lastEodDate !== parts.dateKey) {
    if (activeDay === parts.dateKey || batches.length > 0) {
      return true;
    }
  }

  // An orphaned previous-day batch must close its own day, not today's session.
  if (!activeDay && oldestUnclosedBatchDate(dailyOps, batches, parts.dateKey)) return true;

  return false;
}

export function executeEodArchiveAndReset(params: {
  dailyOps: DailyOpsState;
  batches: CartBatch[];
  activityHistory: ActivityHistoryEntry[];
  now?: Date;
  forced?: boolean;
}): {
  dailyOps: DailyOpsState;
  batches: CartBatch[];
  nextBatchNumber: number;
  activityHistory: ActivityHistoryEntry[];
  archivedEntry: ActivityHistoryEntry;
} {
  const now = params.now || new Date();
  const parts = getOperationalDateParts(now);
  const targetDateKey =
    params.dailyOps.bodCompletedDate &&
    params.dailyOps.bodCompletedDate < parts.dateKey
      ? params.dailyOps.bodCompletedDate
      : !params.forced && !params.dailyOps.bodCompletedDate
        ? oldestUnclosedBatchDate(params.dailyOps, params.batches, parts.dateKey) || parts.dateKey
        : parts.dateKey;
  const formattedTarget = formatDateKeyParts(targetDateKey);

  const originalBatches = Array.isArray(params.batches) ? params.batches : [];
  // A delayed close may not archive transactions from a newer operational day.
  const isHistorical = targetDateKey < parts.dateKey;
  const batches = isHistorical ? originalBatches.filter(batch => {
    const date = batchOperationalDate(batch);
    return date !== null && date <= targetDateKey;
  }) : originalBatches;
  const remainingBatches = isHistorical ? originalBatches.filter(batch => !batches.includes(batch)) : [];
  const holdCount = batches.filter((b) => b.status === "Hold").length;
  const finishCount = batches.filter(
    (b) => b.status === "Finish" || b.status === "finished_etp" || b.status === "etp_completed"
  ).length;
  const totalItemQty = batches.reduce(
    (sum, b) => sum + b.items.reduce((s, i) => s + Number(i.qty || 0), 0),
    0
  );
  const totalRevenue = batches.reduce(
    (sum, b) =>
      sum + b.items.reduce((s, i) => s + Number(i.price || 0) * Number(i.qty || 1), 0),
    0
  );

  const isCatchupRollover = targetDateKey < parts.dateKey;
  const recordedTime = params.forced
    ? parts.timeLabel
    : isCatchupRollover || (parts.hour === 23 && parts.minute >= 59)
    ? "23:59 WIB"
    : parts.timeLabel;

  const archivedEntry: ActivityHistoryEntry = {
    id: `EOD-${targetDateKey}-${now.getTime()}`,
    dateKey: targetDateKey,
    dayName: formattedTarget.dayName,
    dateLabel: formattedTarget.dateLabel,
    recordedAt: now.toISOString(),
    recordedTime,
    totalBatches: batches.length,
    holdCount,
    finishCount,
    totalItemQty,
    totalRevenue,
    batchSnapshots: batches.map((b) => ({
      batchNumber: b.batchNumber,
      staffName: b.staffName,
      status: b.status,
      itemCount: b.items.reduce((s, i) => s + Number(i.qty || 0), 0),
      subtotal: b.items.reduce(
        (s, i) => s + Number(i.price || 0) * Number(i.qty || 1),
        0
      ),
      memberMapPhone: b.memberMapPhone || "",
    })),
  };

  // Deduplicate if same dateKey already archived on same EOD cycle unless forced second time
  const nextHistory = [
    archivedEntry,
    ...params.activityHistory.filter((h) => h.id !== archivedEntry.id),
  ].slice(0, 90);

  return {
    dailyOps: {
      ...params.dailyOps,
      bodCompletedDate:
        targetDateKey === parts.dateKey && !params.forced
          ? params.dailyOps.bodCompletedDate
          : null,
      lastEodDate: targetDateKey,
      lastEodAt: now.toISOString(),
    },
    batches: remainingBatches,
    nextBatchNumber: remainingBatches.length ? Math.max(1,...remainingBatches.map(batch => batch.batchNumber + 1)) : 1,
    activityHistory: nextHistory,
    archivedEntry,
  };
}

export function normalizeSkuKey(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[\s/-]+/g, "");
}

export function getSkuLookupCandidates(raw: unknown): string[] {
  const rawUpperNoSpace = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  const exact = normalizeSkuKey(raw);
  if (!exact && !rawUpperNoSpace) return [];
  const candidates: string[] = [];
  const push = (val: string) => {
    if (val && !candidates.includes(val)) candidates.push(val);
  };

  if (exact) {
    push(exact);
    if (exact.startsWith("APP") && exact.length >= 7) {
      push(exact.slice(3));
    } else if (/^[A-Z0-9]{4,}$/.test(exact) && !/^\d+$/.test(exact)) {
      push(`APP${exact}`);
    }
  }

  if (rawUpperNoSpace) {
    push(rawUpperNoSpace);
    const slashed = rawUpperNoSpace.replace(/-/g, "/");
    const dashed = rawUpperNoSpace.replace(/\//g, "-");
    push(slashed);
    push(dashed);

    if (rawUpperNoSpace.startsWith("APP") && rawUpperNoSpace.length >= 7) {
      const bare = rawUpperNoSpace.slice(3);
      push(bare);
      push(bare.replace(/-/g, "/"));
      push(bare.replace(/\//g, "-"));
    } else if (
      /^[A-Z0-9]{4,}(?:[\/-][A-Z0-9]+)?$/.test(rawUpperNoSpace) &&
      !/^\d+$/.test(rawUpperNoSpace)
    ) {
      push(`APP${rawUpperNoSpace}`);
      push(`APP${slashed}`);
      push(`APP${dashed}`);
    }
  }

  return candidates;
}

export function lookupSkuNumber(
  qtyOrPriceBySku: Map<string, number> | undefined,
  sku: unknown,
  ...altSkus: unknown[]
): number | undefined {
  if (!qtyOrPriceBySku) return undefined;
  const allKeys = [sku, ...altSkus];

  for (const keyVal of allKeys) {
    const exact = normalizeSkuKey(keyVal);
    if (exact && qtyOrPriceBySku.has(exact)) return qtyOrPriceBySku.get(exact);
  }

  for (const keyVal of allKeys) {
    for (const cand of getSkuLookupCandidates(keyVal)) {
      if (qtyOrPriceBySku.has(cand)) return qtyOrPriceBySku.get(cand);
    }
  }
  return undefined;
}

export function lookupSohQty(
  sohQtyBySku: Map<string, number> | undefined,
  sku: unknown,
  ...altSkus: unknown[]
): number | undefined {
  return lookupSkuNumber(sohQtyBySku, sku, ...altSkus);
}

export function resolveSeedSohUnitPrice(_entry: {
  sku?: string;
  itemType?: "Device" | "Accessory";
  barcode?: string;
  upc?: string;
  serialNumber?: string;
}): number {
  return 0;
}

function buildSohBarcodeAndAliasMap(
  availMap: Map<string, EffectiveSohItem>
): Map<string, EffectiveSohItem> {
  const aliasMap = new Map<string, EffectiveSohItem>();
  availMap.forEach((entry) => {
    for (const cand of getSkuLookupCandidates(entry.sku)) {
      if (!aliasMap.has(cand)) aliasMap.set(cand, entry);
    }
    [entry.barcode, entry.upc, entry.serialNumber].forEach((code) => {
      if (code) {
        for (const cand of getSkuLookupCandidates(code)) {
          if (!aliasMap.has(cand)) aliasMap.set(cand, entry);
        }
      }
    });
  });
  return aliasMap;
}

function findMatchingSohEntry(
  availMap: Map<string, EffectiveSohItem>,
  aliasMap: Map<string, EffectiveSohItem>,
  sku: unknown,
  altSku?: unknown
): EffectiveSohItem | undefined {
  const exact = normalizeSkuKey(sku);
  if (exact && availMap.has(exact)) return availMap.get(exact);
  const altExact = normalizeSkuKey(altSku);
  if (altExact && availMap.has(altExact)) return availMap.get(altExact);

  for (const cand of getSkuLookupCandidates(sku)) {
    const found = aliasMap.get(cand);
    if (found) return found;
  }
  for (const cand of getSkuLookupCandidates(altSku)) {
    const found = aliasMap.get(cand);
    if (found) return found;
  }
  return undefined;
}

/**
 * Membuat SOH bawaan awal toko dari catalog master agar aplikasi langsung siap
 * dijalankan tanpa kosong, dan tetap bisa ditimpa atau dikosongkan kapan saja
 * melalui Upload SOH / Clear Data.
 */
export function buildSeedSohItems(
  devices: MasterDevice[],
  accessories: AccessoryItem[]
): SohItem[] {
  const out: SohItem[] = [];
  const seen = new Set<string>();
  const nowIso = new Date().toISOString();

  (Array.isArray(devices) ? devices : []).forEach((d) => {
    const sku = String(d?.SAP_Article || d?.Device_ID || "").trim();
    const key = normalizeSkuKey(sku);
    if (!sku || !key || seen.has(key)) return;
    seen.add(key);
    const unitPrice = Number(d?.Harga_SRP_Promo || d?.MSRP_Normal || 0) || 0;
    out.push({
      sku,
      productName: formatDeviceDisplayName(d.Model_Varian, d.Storage),
      category: d.Kategori || normalizeAppleLob("", d.Model_Varian),
      itemType: "Device",
      brand: "Apple",
      lob: d.Kategori || normalizeAppleLob("", d.Model_Varian),
      onHandQty: 5,
      ...(unitPrice > 0 ? { unitPrice } : {}),
      ...(d.Barcode_EAN ? { barcode: d.Barcode_EAN } : {}),
      ...(d.UPC ? { upc: d.UPC } : {}),
      updatedAt: nowIso,
    });
  });

  (Array.isArray(accessories) ? accessories : []).forEach((a) => {
    const sku = String(a?.SAP_Article || a?.Acc_ID || "").trim();
    const key = normalizeSkuKey(sku);
    if (!sku || !key || seen.has(key)) return;
    seen.add(key);
    const unitPrice = Number(a?.Harga_Promo || a?.Harga_Normal || 0) || 0;
    out.push({
      sku,
      productName: a.Merek ? `${a.Merek} - ${a.Nama_Produk}` : a.Nama_Produk,
      category: String(a.Kategori_Aksesoris || "Aksesoris"),
      itemType: "Accessory",
      brand: a.Merek || "Apple",
      lob: a.LOB_Target || "Universal",
      onHandQty: 8,
      ...(unitPrice > 0 ? { unitPrice } : {}),
      ...(a.Barcode_EAN ? { barcode: a.Barcode_EAN } : {}),
      ...(a.Serial_Number ? { serialNumber: a.Serial_Number } : {}),
      updatedAt: nowIso,
    });
  });

  return out;
}

export function computeEffectiveSohList(
  sohItems: SohItem[],
  batches: CartBatch[]
): EffectiveSohItem[] {
  const heldMap = new Map<
    string,
    Array<{ batchId: string; batchNumber: number; staffName: string; qty: number }>
  >();

  (Array.isArray(batches) ? batches : []).forEach((batch) => {
    if (batch.status !== "Hold") return;
    batch.items.forEach((item) => {
      const key = normalizeSkuKey(item.sku);
      if (!key || key === "MANUAL") return;
      const qty = Math.max(0, Number(item.qty || 0));
      if (qty <= 0) return;
      const list = heldMap.get(key) || [];
      const existing = list.find((x) => x.batchId === batch.id);
      if (existing) {
        existing.qty += qty;
      } else {
        list.push({
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          staffName: batch.staffName,
          qty,
        });
      }
      heldMap.set(key, list);
    });
  });

  return (Array.isArray(sohItems) ? sohItems : []).map((item) => {
    const key = normalizeSkuKey(item.sku);
    const heldByBatches = heldMap.get(key) || [];
    const heldQty = heldByBatches.reduce((sum, h) => sum + h.qty, 0);
    const onHandQty = Math.max(0, Number(item.onHandQty || 0));
    return {
      ...item,
      onHandQty,
      heldQty,
      heldByBatches,
      availableQty: Math.max(0, onHandQty - heldQty),
    };
  });
}

export function buildAvailableSohSkuSet(
  sohItems: SohItem[],
  batches: CartBatch[]
): Map<string, EffectiveSohItem> {
  const map = new Map<string, EffectiveSohItem>();
  computeEffectiveSohList(sohItems, batches).forEach((entry) => {
    if (entry.availableQty > 0) {
      const key = normalizeSkuKey(entry.sku);
      if (!key) return;
      const existing = map.get(key);
      if (existing) {
        map.set(key, {
          ...existing,
          onHandQty: existing.onHandQty + entry.onHandQty,
          availableQty: existing.availableQty + entry.availableQty,
          unitPrice: existing.unitPrice || entry.unitPrice,
          barcode: existing.barcode || entry.barcode,
        });
      } else {
        map.set(key, entry);
      }
    }
  });
  return map;
}

export function isSkuAvailableInSoh(
  sku: string,
  sohItems: SohItem[],
  batches: CartBatch[]
): boolean {
  const availMap = buildAvailableSohSkuSet(sohItems, batches);
  const aliasMap = buildSohBarcodeAndAliasMap(availMap);
  return Boolean(findMatchingSohEntry(availMap, aliasMap, sku));
}

export function getSohQtyForSku(
  sku: string,
  sohItems: SohItem[],
  batches: CartBatch[]
): { onHandQty: number; heldQty: number; availableQty: number } {
  const cands = new Set(getSkuLookupCandidates(sku));
  const effective = computeEffectiveSohList(sohItems, batches).find(
    (s) =>
      cands.has(normalizeSkuKey(s.sku)) ||
      (s.barcode ? cands.has(normalizeSkuKey(s.barcode)) : false)
  );
  if (!effective) return { onHandQty: 0, heldQty: 0, availableQty: 0 };
  return {
    onHandQty: effective.onHandQty,
    heldQty: effective.heldQty,
    availableQty: effective.availableQty,
  };
}

export function filterDevicesBySoh<T extends Record<string, any>>(
  devices: T[],
  sohItems: SohItem[],
  batches: CartBatch[]
): T[] {
  const availMap = buildAvailableSohSkuSet(sohItems, batches);
  const aliasMap = buildSohBarcodeAndAliasMap(availMap);
  return (Array.isArray(devices) ? devices : []).filter((d) => {
    const primarySku = d?.SAP_Article ?? d?.SKU ?? d?.sku ?? d?.Device_ID;
    const altSku = d?.Barcode_EAN ?? d?.barcode;
    return Boolean(findMatchingSohEntry(availMap, aliasMap, primarySku, altSku));
  });
}

export function filterAccessoriesBySoh<T extends Record<string, any>>(
  accessories: T[],
  sohItems: SohItem[],
  batches: CartBatch[]
): T[] {
  const availMap = buildAvailableSohSkuSet(sohItems, batches);
  const aliasMap = buildSohBarcodeAndAliasMap(availMap);
  return (Array.isArray(accessories) ? accessories : []).filter((a) => {
    const primarySku = a?.SAP_Article ?? a?.sku ?? a?.Acc_ID;
    const altSku = a?.Barcode_EAN ?? a?.barcode;
    return Boolean(findMatchingSohEntry(availMap, aliasMap, primarySku, altSku));
  });
}

function extractSohStorage(text: string): string {
  const m = text.match(
    /\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB|4TB|8TB|38MM|40MM|41MM|42MM|44MM|45MM|46MM|49MM)\b/i
  );
  return m ? m[1].toUpperCase() : "-";
}

function mapRawSohAccCategory(rawCat: string, name: string): string {
  const combined = `${rawCat} ${name}`.toUpperCase();
  if (combined.includes("CASE") || combined.includes("CASING")) return "Casing";
  if (combined.includes("LENS")) return "Lens Protector";
  if (combined.includes("SCREEN") || combined.includes("GLASS") || combined.includes("PROTECTOR")) {
    return "Screen Protector";
  }
  if (combined.includes("BAND") || combined.includes("STRAP")) return "Apple Watch Strap";
  if (
    combined.includes("ADAPTER") ||
    combined.includes("CHARGER") ||
    combined.includes("CABLE") ||
    combined.includes("KABEL") ||
    combined.includes("POWER") ||
    combined.includes("CONNECTOR")
  ) {
    return "Adapter & Kabel";
  }
  if (combined.includes("EARPHONE") || combined.includes("HEADPHONE") || combined.includes("AIRPOD")) {
    return "Audio / AirPods";
  }
  return rawCat || "Aksesoris";
}

export function augmentDevicesFromSoh(
  devices: MasterDevice[],
  sohItems: SohItem[],
  batches: CartBatch[]
): MasterDevice[] {
  const availMap = buildAvailableSohSkuSet(sohItems, batches);
  const aliasMap = buildSohBarcodeAndAliasMap(availMap);
  const matchedEntryKeys = new Set<string>();
  const filtered: MasterDevice[] = [];

  (Array.isArray(devices) ? devices : []).forEach((d) => {
    const entry = findMatchingSohEntry(
      availMap,
      aliasMap,
      d?.SAP_Article || d?.Device_ID,
      d?.Barcode_EAN
    );
    if (entry) {
      filtered.push(d);
      matchedEntryKeys.add(normalizeSkuKey(entry.sku));
    }
  });

  const extras: MasterDevice[] = [];

  availMap.forEach((entry, key) => {
    if (entry.itemType !== "Device") return;
    if (matchedEntryKeys.has(key)) return;
    const price = Number(entry.unitPrice || 0);
    if (price <= 0) return;

    const rawLob = normalizeAppleLob(entry.lob || entry.category, entry.productName);
    const lob: AppleLobCategory =
      rawLob === "Other"
        ? /TABLET/i.test(entry.category || "")
          ? "iPad"
          : /LAPTOP|DESKTOP|MAC/i.test(entry.category || "")
          ? "MacBook"
          : /WATCH/i.test(entry.category || "")
          ? "Apple Watch"
          : /EARPHONE|HEADPHONE|AUDIO/i.test(entry.category || "")
          ? "AirPods"
          : "iPhone"
        : rawLob;
    const upperName = entry.productName.toUpperCase();
    const segmen =
      lob === "Apple Watch" || lob === "AirPods"
        ? "Ecosystem"
        : /\b(PRO|MAX|ULTRA|STUDIO)\b/.test(upperName)
        ? "Pro/Flagship"
        : "Base/Entry";

    extras.push({
      Device_ID: `SOH-DEV-${entry.sku}`,
      SAP_Article: entry.sku,
      Barcode_EAN: entry.barcode || entry.sku,
      ...(entry.upc ? { UPC: entry.upc } : {}),
      Kategori: lob,
      Seri_Keluarga: entry.productName,
      Model_Varian: entry.productName,
      Segmen_Target: segmen,
      Storage: extractSohStorage(entry.productName),
      MSRP_Normal: price,
      Harga_SRP_Promo: price,
      Status_SKU: "Active",
      Casing_Compatibility_Tier: segmen === "Pro/Flagship" ? "Pro Series" : "Base Series",
      Layar_Refresh_Rate: "-",
      Chipset_AI: "-",
      Kamera_Utama: "-",
      Baterai_Port: "-",
      Material: "-",
    });
  });

  return extras.length > 0 ? [...filtered, ...extras] : filtered;
}

export function augmentAccessoriesFromSoh(
  accessories: AccessoryItem[],
  sohItems: SohItem[],
  batches: CartBatch[]
): AccessoryItem[] {
  const availMap = buildAvailableSohSkuSet(sohItems, batches);
  const aliasMap = buildSohBarcodeAndAliasMap(availMap);
  const matchedEntryKeys = new Set<string>();
  const filtered: AccessoryItem[] = [];

  (Array.isArray(accessories) ? accessories : []).forEach((a) => {
    const entry = findMatchingSohEntry(
      availMap,
      aliasMap,
      a?.SAP_Article || a?.Acc_ID,
      a?.Barcode_EAN
    );
    if (entry) {
      filtered.push(a);
      matchedEntryKeys.add(normalizeSkuKey(entry.sku));
    }
  });

  const extras: AccessoryItem[] = [];

  availMap.forEach((entry, key) => {
    if (entry.itemType !== "Accessory") return;
    if (matchedEntryKeys.has(key)) return;
    const price = Number(entry.unitPrice || 0);
    if (price <= 0) return;

    const kategori = mapRawSohAccCategory(entry.category, entry.productName);
    extras.push({
      Acc_ID: `SOH-ACC-${entry.sku}`,
      SAP_Article: entry.sku,
      Barcode_EAN: entry.barcode || entry.sku,
      ...(entry.serialNumber ? { Serial_Number: entry.serialNumber } : {}),
      Kategori_Aksesoris: kategori,
      LOB_Target: "Universal",
      Tier_Casing:
        price <= 550000
          ? "Entry / Value Tier"
          : price <= 900000
          ? "Mid Protection Tier"
          : "Premium / Original Tier",
      Merek: entry.brand || "Unknown",
      Nama_Produk: entry.productName,
      Label_Best_Seller: "Regular",
      Tag_Value_Utama: [kategori, entry.brand || ""].filter(Boolean),
      Kompatibilitas_Segmen: "Universal Apple",
      Harga_Normal: price,
      Harga_Promo: price,
      Status_SKU: "Active",
      Material_Proteksi: "-",
    });
  });

  return extras.length > 0 ? [...filtered, ...extras] : filtered;
}

/**
 * Read-only picker index: same first matching SOH row and draft deductions as
 * cart validation, without rebuilding effective inventory for every product.
 * Missing SOH is deliberately unavailable in the picker.
 */
export function buildPickerStockLookup(
  effective: EffectiveSohItem[],
  pendingItems: Array<{ sku: string; qty?: number }>,
): (sku: string, altSkus?: string[]) => number {
  const byCode = new Map<string, number>();
  const pending = pendingItems.map(item => ({
    codes: getSkuLookupCandidates(item.sku),
    qty: Math.max(1, Number(item.qty || 1)),
  }));
  const available = effective.map((entry, index) => {
    const codes = new Set([entry.sku, entry.barcode, entry.upc, entry.serialNumber].flatMap(getSkuLookupCandidates));
    for (const code of codes) if (!byCode.has(code)) byCode.set(code, index);
    const pendingQty = pending.reduce((sum, item) => sum + (item.codes.some(code => codes.has(code)) ? item.qty : 0), 0);
    return Math.max(0, entry.availableQty - pendingQty);
  });
  return (sku, altSkus = []) => {
    const normalized = normalizeSkuKey(sku);
    if (!normalized || normalized === "MANUAL") return 0;
    let first = Infinity;
    for (const code of [sku, ...altSkus].flatMap(getSkuLookupCandidates)) {
      const index = byCode.get(code);
      if (index !== undefined && index < first) first = index;
    }
    return Number.isFinite(first) ? available[first] : 0;
  };
}

export function getRemainingSohAvailabilityForCartAction(params: {
  sku: string;
  altSkus?: string[];
  category: string;
  sohItems: SohItem[];
  batches: CartBatch[];
  pendingItems?: Array<{ sku: string; qty?: number }>;
  sohExplicitlyCleared?: boolean;
}): {
  tracked: boolean;
  availableQty: number;
  onHandQty: number;
  heldQty: number;
  productName: string;
} {
  const { sku, altSkus = [], category, sohItems, batches, pendingItems = [], sohExplicitlyCleared } = params;
  if (category !== "Device" && category !== "Accessory") {
    return {
      tracked: false,
      availableQty: Number.POSITIVE_INFINITY,
      onHandQty: 0,
      heldQty: 0,
      productName: sku,
    };
  }

  const normalizedSku = normalizeSkuKey(sku);
  if (!normalizedSku || normalizedSku === "MANUAL") {
    return {
      tracked: false,
      availableQty: Number.POSITIVE_INFINITY,
      onHandQty: 0,
      heldQty: 0,
      productName: sku,
    };
  }

  if (!Array.isArray(sohItems) || sohItems.length === 0) {
    if (sohExplicitlyCleared) {
      return { tracked: true, availableQty: 0, onHandQty: 0, heldQty: 0, productName: sku };
    }
    return {
      tracked: false,
      availableQty: Number.POSITIVE_INFINITY,
      onHandQty: 0,
      heldQty: 0,
      productName: sku,
    };
  }

  const candidateSet = new Set<string>();
  [sku, ...altSkus].forEach((code) => {
    getSkuLookupCandidates(code).forEach((c) => candidateSet.add(c));
  });

  const effective = computeEffectiveSohList(sohItems, batches);
  const matched = effective.find((entry) => {
    const entryCodes = [entry.sku, entry.barcode, entry.upc, entry.serialNumber];
    return entryCodes.some((code) =>
      getSkuLookupCandidates(code).some((cand) => candidateSet.has(cand))
    );
  });

  if (!matched) {
    return {
      tracked: true,
      availableQty: 0,
      onHandQty: 0,
      heldQty: 0,
      productName: sku,
    };
  }

  const matchedCandidates = new Set<string>();
  [matched.sku, matched.barcode, matched.upc, matched.serialNumber].forEach((code) => {
    getSkuLookupCandidates(code).forEach((cand) => matchedCandidates.add(cand));
  });

  const pendingQty = pendingItems.reduce((sum, item) => {
    const itemMatches = getSkuLookupCandidates(item.sku).some((cand) =>
      matchedCandidates.has(cand)
    );
    return itemMatches ? sum + Math.max(1, Number(item.qty || 1)) : sum;
  }, 0);

  return {
    tracked: true,
    availableQty: Math.max(0, matched.availableQty - pendingQty),
    onHandQty: matched.onHandQty,
    heldQty: matched.heldQty,
    productName: matched.productName || sku,
  };
}

/**
 * Rekonsiliasi perubahan stok SOH secara permanen berdasarkan perubahan transaksi Batch:
 * - Batch baru selesai (Hold -> Finish atau dibuat Finish): kurangi onHandQty & catat log DEDUCT
 * - Batch Finish dikembalikan ke Hold / dihapus / qty diubah: kembalikan/sesuaikan onHandQty & catat log RESTORE/DEDUCT
 */
export function reconcileSohWithBatchTransitions(params: {
  prevBatches: CartBatch[];
  nextBatches: CartBatch[];
  sohItems: SohItem[];
  sohDeductionLogs: SohDeductionLog[];
  nowIso?: string;
}): {
  sohItems: SohItem[];
  sohDeductionLogs: SohDeductionLog[];
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const prevSoldByBatchAndSku = new Map<
    string,
    { sku: string; name: string; qty: number; batch: CartBatch }
  >();
  const nextSoldByBatchAndSku = new Map<
    string,
    { sku: string; name: string; qty: number; batch: CartBatch }
  >();

  const isSoldStatus = (status: CartBatch["status"]) =>
    status === "Finish" || status === "finished_etp" || status === "etp_completed";

  for (const b of params.prevBatches || []) {
    if (!isSoldStatus(b.status)) continue;
    for (const item of b.items) {
      const skuKey = normalizeSkuKey(item.sku);
      if (!skuKey || skuKey === "MANUAL") continue;
      const mapKey = `${b.id}::${skuKey}`;
      const existing = prevSoldByBatchAndSku.get(mapKey);
      if (existing) existing.qty += Number(item.qty || 0);
      else
        prevSoldByBatchAndSku.set(mapKey, {
          sku: item.sku,
          name: item.name,
          qty: Number(item.qty || 0),
          batch: b,
        });
    }
  }

  for (const b of params.nextBatches || []) {
    if (!isSoldStatus(b.status)) continue;
    for (const item of b.items) {
      const skuKey = normalizeSkuKey(item.sku);
      if (!skuKey || skuKey === "MANUAL") continue;
      const mapKey = `${b.id}::${skuKey}`;
      const existing = nextSoldByBatchAndSku.get(mapKey);
      if (existing) existing.qty += Number(item.qty || 0);
      else
        nextSoldByBatchAndSku.set(mapKey, {
          sku: item.sku,
          name: item.name,
          qty: Number(item.qty || 0),
          batch: b,
        });
    }
  }

  const allKeys = new Set([
    ...Array.from(prevSoldByBatchAndSku.keys()),
    ...Array.from(nextSoldByBatchAndSku.keys()),
  ]);

  if (allKeys.size === 0) {
    return {
      sohItems: params.sohItems,
      sohDeductionLogs: params.sohDeductionLogs,
    };
  }

  const nextSoh = params.sohItems.map((s) => ({ ...s }));
  const sohIndex = new Map<string, number>();
  nextSoh.forEach((s, idx) => sohIndex.set(normalizeSkuKey(s.sku), idx));

  const newLogs: SohDeductionLog[] = [];

  allKeys.forEach((mapKey) => {
    const prev = prevSoldByBatchAndSku.get(mapKey);
    const next = nextSoldByBatchAndSku.get(mapKey);
    const prevQty = prev?.qty || 0;
    const nextQty = next?.qty || 0;
    const delta = nextQty - prevQty; // positive = more sold -> deduct SOH; negative = restored -> add back
    if (delta === 0) return;

    const ref = next || prev;
    if (!ref) return;
    const skuKey = normalizeSkuKey(ref.sku);
    const idx = sohIndex.get(skuKey);
    if (idx === undefined) return; // Non-SOH item (e.g., Qoala VAS)

    const target = nextSoh[idx];
    target.onHandQty = Math.max(0, target.onHandQty - delta);
    target.updatedAt = nowIso;

    newLogs.push({
      id: `SOHLOG-${ref.batch.batchNumber}-${skuKey}-${Date.now()}-${newLogs.length}`,
      sku: target.sku,
      productName: target.productName || ref.name,
      qty: Math.abs(delta),
      action: delta > 0 ? "DEDUCT" : "RESTORE",
      batchId: ref.batch.id,
      batchNumber: ref.batch.batchNumber,
      staffName: ref.batch.staffName,
      memberMapPhone: ref.batch.memberMapPhone || "",
      timestamp: nowIso,
    });
  });

  if (newLogs.length === 0) {
    return {
      sohItems: params.sohItems,
      sohDeductionLogs: params.sohDeductionLogs,
    };
  }

  return {
    sohItems: nextSoh,
    sohDeductionLogs: [...newLogs, ...params.sohDeductionLogs].slice(0, 300),
  };
}
