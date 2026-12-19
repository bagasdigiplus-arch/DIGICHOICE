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
import { SEED_ACCESSORIES, SEED_MASTER_DEVICES } from "@/data/seedData";
import { normalizeAppleLob } from "./deviceCatalogRules";
import { formatDeviceDisplayName } from "./barcodeDropdownFormat";

export const STORE_TIMEZONE = "Asia/Jakarta";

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

export interface OperationalDateParts {
  dateKey: string;
  dayName: string;
  dateLabel: string;
  timeLabel: string;
  hour: number;
  minute: number;
  year: number;
  monthIndex: number;
  dayOfMonth: number;
}

export function getOperationalDateParts(
  now: Date = new Date(),
  timeZone: string = STORE_TIMEZONE
): OperationalDateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  const year = Number(get("year") || now.getFullYear());
  const month = Number(get("month") || now.getMonth() + 1);
  const day = Number(get("day") || now.getDate());
  let hour = Number(get("hour") || 0);
  if (hour === 24) hour = 0;
  const minute = Number(get("minute") || 0);
  const weekdayShort = get("weekday");
  const weekdayIdxMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dayIdx = weekdayIdxMap[weekdayShort] ?? now.getDay();

  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  const hh = String(hour).padStart(2, "0");
  const minStr = String(minute).padStart(2, "0");

  return {
    dateKey: `${year}-${mm}-${dd}`,
    dayName: DAYS_ID[dayIdx] || "Hari",
    dateLabel: `${dd} ${MONTHS_ID[month - 1] || ""} ${year}`,
    timeLabel: `${hh}:${minStr} WIB`,
    hour,
    minute,
    year,
    monthIndex: month - 1,
    dayOfMonth: day,
  };
}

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

export function shouldTriggerAutoEod(
  dailyOps: DailyOpsState,
  batches: CartBatch[],
  now: Date = new Date()
): boolean {
  const parts = getOperationalDateParts(now);
  const activeDay = dailyOps.bodCompletedDate;

  // Case 1: Hari sebelumnya sudah BOD dan tanggal sudah berganti melewati 23:59
  if (activeDay && activeDay < parts.dateKey && dailyOps.lastEodDate !== activeDay) {
    return true;
  }

  // Case 2: Hari yang sama mencapai tepat pukul 23:59
  if (parts.hour === 23 && parts.minute >= 59 && dailyOps.lastEodDate !== parts.dateKey) {
    if (activeDay === parts.dateKey || batches.length > 0) {
      return true;
    }
  }

  // Case 3: Ada sisa batch lama dari hari sebelumnya walau bodCompletedDate null
  if (!activeDay && batches.length > 0) {
    const oldestBatchDate = getOperationalDateParts(
      new Date(batches[0].createdAt || now.toISOString())
    ).dateKey;
    if (oldestBatchDate < parts.dateKey && dailyOps.lastEodDate !== oldestBatchDate) {
      return true;
    }
  }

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
      : parts.dateKey;
  const formattedTarget = formatDateKeyParts(targetDateKey);

  const batches = Array.isArray(params.batches) ? params.batches : [];
  const holdCount = batches.filter((b) => b.status === "Hold").length;
  const finishCount = batches.filter((b) => b.status === "Finish").length;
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
    batches: [],
    nextBatchNumber: 1,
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

let cachedSeedDeviceIndex: Map<string, MasterDevice> | null = null;
let cachedSeedAccessoryIndex: Map<string, AccessoryItem> | null = null;

function getSeedDeviceIndex(): Map<string, MasterDevice> {
  if (cachedSeedDeviceIndex) return cachedSeedDeviceIndex;
  const idx = new Map<string, MasterDevice>();
  for (const d of SEED_MASTER_DEVICES) {
    const codes = [d?.SAP_Article, d?.Device_ID, d?.Barcode_EAN, d?.UPC];
    for (const code of codes) {
      for (const cand of getSkuLookupCandidates(code)) {
        if (!idx.has(cand)) idx.set(cand, d);
      }
    }
  }
  cachedSeedDeviceIndex = idx;
  return idx;
}

function getSeedAccessoryIndex(): Map<string, AccessoryItem> {
  if (cachedSeedAccessoryIndex) return cachedSeedAccessoryIndex;
  const idx = new Map<string, AccessoryItem>();
  for (const a of SEED_ACCESSORIES) {
    const codes = [a?.SAP_Article, a?.Acc_ID, a?.Barcode_EAN, a?.Serial_Number];
    for (const code of codes) {
      for (const cand of getSkuLookupCandidates(code)) {
        if (!idx.has(cand)) idx.set(cand, a);
      }
    }
  }
  cachedSeedAccessoryIndex = idx;
  return idx;
}

function findSeedDeviceFallback(entry: {
  sku?: string;
  barcode?: string;
  upc?: string;
}): MasterDevice | undefined {
  const idx = getSeedDeviceIndex();
  const codes = [entry.sku, entry.barcode, entry.upc];
  for (const code of codes) {
    for (const cand of getSkuLookupCandidates(code)) {
      const found = idx.get(cand);
      if (found) return found;
    }
  }
  return undefined;
}

function findSeedAccessoryFallback(entry: {
  sku?: string;
  barcode?: string;
  serialNumber?: string;
}): AccessoryItem | undefined {
  const idx = getSeedAccessoryIndex();
  const codes = [entry.sku, entry.barcode, entry.serialNumber];
  for (const code of codes) {
    for (const cand of getSkuLookupCandidates(code)) {
      const found = idx.get(cand);
      if (found) return found;
    }
  }
  return undefined;
}

export function resolveSeedSohUnitPrice(entry: {
  sku?: string;
  itemType?: "Device" | "Accessory";
  barcode?: string;
  upc?: string;
  serialNumber?: string;
}): number {
  if (entry.itemType !== "Accessory") {
    const seedDev = findSeedDeviceFallback(entry);
    const devPrice = Number(seedDev?.Harga_SRP_Promo || seedDev?.MSRP_Normal || 0) || 0;
    if (devPrice > 0) return devPrice;
  }
  if (entry.itemType !== "Device") {
    const seedAcc = findSeedAccessoryFallback(entry);
    const accPrice = Number(seedAcc?.Harga_Promo || seedAcc?.Harga_Normal || 0) || 0;
    if (accPrice > 0) return accPrice;
  }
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
    const seedDev = findSeedDeviceFallback(entry);
    const seedPrice = Number(seedDev?.Harga_SRP_Promo || seedDev?.MSRP_Normal || 0) || 0;
    const entryPrice = Number(entry.unitPrice || 0);
    const price = entryPrice > 0 ? entryPrice : seedPrice;
    if (price <= 0) return;

    if (seedDev) {
      extras.push({
        ...seedDev,
        ...(entry.barcode ? { Barcode_EAN: entry.barcode } : {}),
        ...(entry.upc ? { UPC: entry.upc } : {}),
        MSRP_Normal: entryPrice > 0 ? entryPrice : seedDev.MSRP_Normal || price,
        Harga_SRP_Promo: price,
      });
      return;
    }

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
    const seedAcc = findSeedAccessoryFallback(entry);
    const seedPrice = Number(seedAcc?.Harga_Promo || seedAcc?.Harga_Normal || 0) || 0;
    const entryPrice = Number(entry.unitPrice || 0);
    const price = entryPrice > 0 ? entryPrice : seedPrice;
    if (price <= 0) return;

    if (seedAcc) {
      extras.push({
        ...seedAcc,
        ...(entry.barcode ? { Barcode_EAN: entry.barcode } : {}),
        ...(entry.serialNumber ? { Serial_Number: entry.serialNumber } : {}),
        Harga_Normal: entryPrice > 0 ? entryPrice : seedAcc.Harga_Normal || price,
        Harga_Promo: price,
      });
      return;
    }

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
      Merek: entry.brand || "APPLE",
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

  for (const b of params.prevBatches || []) {
    if (b.status !== "Finish") continue;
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
    if (b.status !== "Finish") continue;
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
