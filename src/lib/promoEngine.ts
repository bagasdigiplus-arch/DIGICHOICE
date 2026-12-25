import type {
  ActivePromoRule,
  BankPromo,
  BnplProvider,
  CartItem,
  DetectedPromoMatch,
} from "@/types/ascg";
import { STORE_TIMEZONE, getOperationalDateParts, normalizeSkuKey } from "./storeOperations";

export const SEED_ACTIVE_PROMOS: ActivePromoRule[] = [
  {
    id: "PRM-ACC-PWP-ADP20",
    code: "PWP-ADP20",
    title: "PWP Adapter Apple 20W USB-C",
    scope: "Accessory",
    promoType: "PWP",
    targetLob: "iPhone",
    targetSkus: ["APPMHJE3ZA/A"],
    targetKeywords: ["20W USB-C", "ADAPTER 20W", "POWER ADAPTER"],
    requiredWithDevice: true,
    discountType: "FIXED",
    discountValue: 150000,
    minTransaction: 0,
    periodLabel: "Promo Berjalan Toko",
    notes: "Hemat Rp 150.000 beli Apple 20W Adapter bersama pembelian iPhone/iPad.",
    isActive: true,
  },
  {
    id: "PRM-ACC-PWP-GLASS",
    code: "PWP-PROTECTOR",
    title: "PWP Screen / Lens Protector Bundling",
    scope: "Accessory",
    promoType: "PWP",
    targetLob: "iPhone",
    targetSkus: ["PANZ-UWP-IP17", "ZAGG-XTR4-IP18P", "UNIQ-OPTIX-IP18P", "PANZ-HOOPS-IP18PM"],
    targetKeywords: ["PANZERGLASS", "TEMPERED GLASS", "SCREEN PROTECTOR", "LENS"],
    requiredWithDevice: true,
    discountType: "PERCENT",
    discountValue: 20,
    minTransaction: 0,
    periodLabel: "Promo Berjalan Toko",
    notes: "Diskon PWP 20% Screen & Lens Protector setiap pembelian unit iPhone.",
    isActive: true,
  },
  {
    id: "PRM-ACC-PWP-AIRPODS",
    code: "PWP-AIRPODS4",
    title: "PWP Ekosistem AirPods 4 ANC",
    scope: "Accessory",
    promoType: "PWP",
    targetLob: "Universal",
    targetSkus: ["APPMXP93ZA/A", "APPMFHP4ZA/A"],
    targetKeywords: ["AIRPODS 4", "AIRPODS PRO"],
    requiredWithDevice: true,
    discountType: "FIXED",
    discountValue: 250000,
    minTransaction: 0,
    periodLabel: "Promo Berjalan Toko",
    notes: "Potongan langsung Rp 250.000 AirPods bila dibundling dengan Device Apple.",
    isActive: true,
  },
  {
    id: "PRM-DEV-IP17PRO",
    code: "DEV-PRO-UPGRADE",
    title: "Promo Cashback Upgrade iPhone Pro Series",
    scope: "Device",
    promoType: "DISCOUNT",
    targetLob: "iPhone",
    targetSkus: ["APPMG8G4ID/A", "APPMJRP4ID/A", "APPMJXN4ID/A"],
    targetKeywords: ["IPHONE 17 PRO", "IPHONE 18 PRO"],
    requiredWithDevice: false,
    discountType: "FIXED",
    discountValue: 750000,
    minTransaction: 20000000,
    periodLabel: "Promo Berjalan Toko",
    notes: "Ekstra potongan Rp 750.000 untuk transaksi seri iPhone Pro / Pro Max.",
    isActive: true,
  },
  {
    id: "PRM-DEV-MAC-EDU",
    code: "DEV-MAC-BUNDLE",
    title: "Promo Produktivitas MacBook Neo & M5",
    scope: "Device",
    promoType: "DISCOUNT",
    targetLob: "MacBook",
    targetSkus: ["APPMHFA4ID/A", "APPMDH74ID/A", "APPMDE04ID/A"],
    targetKeywords: ["MACBOOK NEO", "MACBOOK AIR", "MACBOOK PRO"],
    requiredWithDevice: false,
    discountType: "FIXED",
    discountValue: 500000,
    minTransaction: 12000000,
    periodLabel: "Promo Berjalan Toko",
    notes: "Tambahan potongan Rp 500.000 untuk seri MacBook aktif.",
    isActive: true,
  },
];

const SAFE_PROMO_MONTH_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  mei: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  aug: 8,
  agu: 8,
  agt: 8,
  agustus: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  okt: 10,
  oktober: 10,
  october: 10,
  nov: 11,
  nop: 11,
  november: 11,
  nopember: 11,
  dec: 12,
  des: 12,
  desember: 12,
  december: 12,
};

function padTwoDigits(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidCalendarYmd(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Parser tanggal promo lintas browser/device (Chrome desktop, iOS Safari, Android WebView)
 * tanpa pernah memanggil `new Date(rawString)` yang tidak deterministik.
 * Mendukung: YYYY-MM-DD[ HH:mm:ss], DD/MM/YYYY, DD-MM-YYYY, dan nama bulan EN/ID
 * (misal "23 Nov 2026", "6 Des 2026", "17 Agustus 2026", "Nov 23, 2026").
 */
export function parsePromoDateSafe(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return "";
  const s = String(raw)
    .replace(/\u00a0/g, " ")
    .replace(/^(effective\s*date|periode|period|masa\s*berlaku)\s*[:=-]?\s*/i, "")
    .trim();
  if (!s || s === "-" || /^(forever|further(\s*notice)?|ongoing|tba|n\/a)$/i.test(s)) {
    return "";
  }

  // 1. ISO YYYY-MM-DD or YYYY/MM/DD (with optional T... or HH:mm:ss)
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidCalendarYmd(y, mo, d) ? `${y}-${padTwoDigits(mo)}-${padTwoDigits(d)}` : "";
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (with optional time suffix)
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?.*)?$/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    let d = p1;
    let mo = p2;
    if (mo > 12 && p1 <= 12) {
      mo = p1;
      d = p2;
    }
    return isValidCalendarYmd(y, mo, d) ? `${y}-${padTwoDigits(mo)}-${padTwoDigits(d)}` : "";
  }

  // 3. "23 Nov 2026" / "6 Des 2026" / "17 Agustus 2026"
  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{2,4})$/i);
  if (m) {
    const d = Number(m[1]);
    const moKey = m[2].toLowerCase().replace(/[^a-z]/g, "");
    const mo = SAFE_PROMO_MONTH_MAP[moKey];
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (mo && isValidCalendarYmd(y, mo, d)) {
      return `${y}-${padTwoDigits(mo)}-${padTwoDigits(d)}`;
    }
  }

  // 4. "Nov 23, 2026" / "December 6 2026"
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{2,4})$/i);
  if (m) {
    const moKey = m[1].toLowerCase().replace(/[^a-z]/g, "");
    const mo = SAFE_PROMO_MONTH_MAP[moKey];
    const d = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (mo && isValidCalendarYmd(y, mo, d)) {
      return `${y}-${padTwoDigits(mo)}-${padTwoDigits(d)}`;
    }
  }

  return "";
}

/**
 * Konversi tanggal promo menjadi timestamp batas WIB (+07:00) yang aman di Safari/WebKit.
 */
export function parsePromoBoundaryWibMs(
  raw?: string | number | null,
  boundary: "start" | "end" = "end"
): number | null {
  const ymd = parsePromoDateSafe(raw);
  if (!ymd) return null;
  const iso =
    boundary === "start" ? `${ymd}T00:00:00+07:00` : `${ymd}T23:59:59+07:00`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Validasi apakah sebuah ActivePromoRule aktif dan masih dalam rentang
 * tanggal operasional WIB hari ini (`YYYY-MM-DD`).
 * Bila `startDate` dan `endDate` kosong, tetap dianggap berlaku selama `isActive === true`.
 */
export function isPromoRuleCurrentlyValid(
  rule: ActivePromoRule,
  operationalDateKey?: string
): boolean {
  if (!rule || !rule.isActive) return false;
  const start = parsePromoDateSafe(rule.startDate);
  const end = parsePromoDateSafe(rule.endDate);
  if (!start && !end) return true;

  const todayWib = operationalDateKey || getOperationalDateParts(new Date(), STORE_TIMEZONE).dateKey;
  if (start && todayWib < start) return false;
  if (end && todayWib > end) return false;
  return true;
}

/**
 * Menghapus duplikasi aturan promo (berdasarkan ID atau kombinasi kode/cakupan/tipe/nominal)
 * dengan mempertahankan entri terbaru dan memastikan seluruh ID tetap unik.
 */
export function deduplicateActivePromos(promos: ActivePromoRule[]): ActivePromoRule[] {
  if (!Array.isArray(promos) || promos.length === 0) return [];

  const bySignature = new Map<string, ActivePromoRule>();
  for (const raw of promos) {
    if (!raw || (!raw.id && !raw.code)) continue;
    const reqDevSig = (raw.requiredDeviceSkus || [])
      .map((s) => String(s || "").trim().toUpperCase())
      .filter(Boolean)
      .sort()
      .join(",");
    const normCode = String(raw.code || raw.id || "").trim().toUpperCase();
    const normTitle = String(raw.title || "").trim().toUpperCase();
    const signature = [
      normCode,
      raw.scope,
      raw.promoType,
      raw.discountType,
      String(Number(raw.discountValue || 0)),
      normTitle,
      reqDevSig,
    ].join("::");

    bySignature.set(signature, {
      ...raw,
      targetSkus: Array.from(
        new Set((raw.targetSkus || []).map((s) => String(s || "").trim().toUpperCase()).filter(Boolean))
      ),
      targetKeywords: Array.from(
        new Set((raw.targetKeywords || []).map((k) => String(k || "").trim()).filter(Boolean))
      ),
      ...(raw.requiredDeviceSkus && raw.requiredDeviceSkus.length > 0
        ? {
            requiredDeviceSkus: Array.from(
              new Set(raw.requiredDeviceSkus.map((d) => String(d || "").trim().toUpperCase()).filter(Boolean))
            ),
          }
        : {}),
    });
  }

  // Ensure unique IDs across distinct signatures as well
  const usedIds = new Set<string>();
  const finalList: ActivePromoRule[] = [];
  for (const item of Array.from(bySignature.values())) {
    const baseId = String(item.id || `PRM-${item.code || finalList.length + 1}`).trim();
    let uniqueId = baseId;
    if (usedIds.has(uniqueId.toUpperCase())) {
      let suffix = 2;
      while (usedIds.has(`${baseId}-${suffix}`.toUpperCase())) {
        suffix += 1;
      }
      uniqueId = `${baseId}-${suffix}`;
    }
    usedIds.add(uniqueId.toUpperCase());
    finalList.push(uniqueId === item.id ? item : { ...item, id: uniqueId });
  }

  return finalList;
}

function computeRuleDiscount(basePrice: number, rule: ActivePromoRule): number {
  if (basePrice <= 0 || !rule.isActive) return 0;
  if (rule.discountType === "FREE_GIFT") {
    return 0;
  }
  if (rule.discountType === "PERCENT") {
    return Math.min(basePrice, Math.round((basePrice * rule.discountValue) / 100));
  }
  if (rule.discountType === "PROMO_PRICE") {
    return Math.max(0, basePrice - rule.discountValue);
  }
  return Math.min(basePrice, Math.max(0, Math.round(rule.discountValue)));
}

function matchesPromoRule(
  sku: string,
  name: string,
  lobOrCat: string,
  rule: ActivePromoRule
): boolean {
  const normSku = normalizeSkuKey(sku);
  const upperName = String(name || "").trim().toUpperCase();
  const upperLob = String(lobOrCat || "").trim().toUpperCase();

  if (
    rule.targetSkus.length > 0 &&
    normSku &&
    rule.targetSkus.some((s) => normalizeSkuKey(s) === normSku)
  ) {
    return true;
  }

  if (
    rule.targetKeywords.length > 0 &&
    rule.targetKeywords.some((kw) => kw && upperName.includes(kw.trim().toUpperCase()))
  ) {
    if (
      rule.targetLob &&
      rule.targetLob.toUpperCase() !== "UNIVERSAL" &&
      upperLob &&
      !upperLob.includes(rule.targetLob.toUpperCase()) &&
      !upperName.includes(rule.targetLob.toUpperCase())
    ) {
      // Allow keyword match for iPhone accessories even if item LOB isn't tagged identically
      if (rule.scope !== "Accessory") return false;
    }
    return true;
  }

  return false;
}

export interface PwpOptionPromo {
  promo: ActivePromoRule;
  discountAmount: number;
  promoPrice: number;
  badgeText: string;
}

interface ScopedPromoIndex {
  bySku: Map<string, ActivePromoRule[]>;
  keywordOrFallback: ActivePromoRule[];
}

interface PromoRuleIndex {
  validPromos: ActivePromoRule[];
  Device: ScopedPromoIndex;
  Accessory: ScopedPromoIndex;
  VasOrProvider: ScopedPromoIndex;
}

const promoIndexWeakCache = new WeakMap<
  readonly ActivePromoRule[],
  Map<string, PromoRuleIndex>
>();

function createScopedIndex(): ScopedPromoIndex {
  return { bySku: new Map(), keywordOrFallback: [] };
}

function pushRuleToMap(
  map: Map<string, ActivePromoRule[]>,
  skuKey: string,
  rule: ActivePromoRule
) {
  let bucket = map.get(skuKey);
  if (!bucket) {
    bucket = [];
    map.set(skuKey, bucket);
  }
  if (!bucket.includes(rule)) {
    bucket.push(rule);
  }
}

function getPromoRuleIndex(
  activePromos: readonly ActivePromoRule[],
  operationalDateKey: string
): PromoRuleIndex {
  let byDate = promoIndexWeakCache.get(activePromos);
  if (!byDate) {
    byDate = new Map();
    promoIndexWeakCache.set(activePromos, byDate);
  }
  const cached = byDate.get(operationalDateKey);
  if (cached) return cached;

  const validPromos: ActivePromoRule[] = [];
  const Device = createScopedIndex();
  const Accessory = createScopedIndex();
  const VasOrProvider = createScopedIndex();

  for (const rule of activePromos) {
    if (!isPromoRuleCurrentlyValid(rule, operationalDateKey)) continue;
    validPromos.push(rule);

    const target =
      rule.scope === "Device"
        ? Device
        : rule.scope === "Accessory"
        ? Accessory
        : VasOrProvider;

    const skus = Array.isArray(rule.targetSkus) ? rule.targetSkus : [];
    for (const rawSku of skus) {
      const key = normalizeSkuKey(rawSku);
      if (key) pushRuleToMap(target.bySku, key, rule);
    }

    const hasKeywords =
      (Array.isArray(rule.targetKeywords) && rule.targetKeywords.some(Boolean)) ||
      Boolean(rule.providerName);
    if (hasKeywords || skus.length === 0) {
      target.keywordOrFallback.push(rule);
    }
  }

  const index: PromoRuleIndex = {
    validPromos,
    Device,
    Accessory,
    VasOrProvider,
  };
  if (byDate.size > 4) {
    byDate.clear();
  }
  byDate.set(operationalDateKey, index);
  return index;
}

function getCandidateRulesForSku(
  scoped: ScopedPromoIndex,
  rawSku: string
): ActivePromoRule[] {
  const skuKey = normalizeSkuKey(rawSku);
  const bySku = skuKey ? scoped.bySku.get(skuKey) : undefined;
  if (!bySku || bySku.length === 0) {
    return scoped.keywordOrFallback;
  }
  if (scoped.keywordOrFallback.length === 0) {
    return bySku;
  }
  const seen = new Set<ActivePromoRule>(bySku);
  const merged = [...bySku];
  for (const rule of scoped.keywordOrFallback) {
    if (!seen.has(rule)) {
      seen.add(rule);
      merged.push(rule);
    }
  }
  return merged;
}

/**
 * Deteksi otomatis apakah sebuah item Aksesoris di Essential Bundling / Suggestions
 * memiliki Promo PWP (Purchase with Purchase) aktif untuk device terpilih.
 */
export function detectPwpPromoForAccessory(params: {
  sku: string;
  name: string;
  price: number;
  deviceLob?: string;
  deviceSku?: string;
  activePromos: ActivePromoRule[];
  operationalDateKey?: string;
}): PwpOptionPromo | null {
  const {
    sku,
    name,
    price,
    deviceLob = "",
    deviceSku = "",
    activePromos,
    operationalDateKey,
  } = params;
  if (!Array.isArray(activePromos) || activePromos.length === 0 || price <= 0) return null;

  const resolvedDateKey =
    operationalDateKey || getOperationalDateParts(new Date(), STORE_TIMEZONE).dateKey;
  const normalizedDeviceSku = normalizeSkuKey(deviceSku);
  const index = getPromoRuleIndex(activePromos, resolvedDateKey);
  const candidates = getCandidateRulesForSku(index.Accessory, sku);

  let best: PwpOptionPromo | null = null;
  for (const rule of candidates) {
    if (
      rule.requiredDeviceSkus &&
      rule.requiredDeviceSkus.length > 0 &&
      normalizedDeviceSku &&
      !rule.requiredDeviceSkus.some(
        (ds) => normalizeSkuKey(ds) === normalizedDeviceSku
      )
    ) {
      continue;
    }
    if (
      rule.targetLob &&
      rule.targetLob.toUpperCase() !== "UNIVERSAL" &&
      deviceLob &&
      !deviceLob.toUpperCase().includes(rule.targetLob.toUpperCase()) &&
      rule.promoType !== "PWP"
    ) {
      continue;
    }
    if (!matchesPromoRule(sku, name, deviceLob, rule)) continue;

    const disc = computeRuleDiscount(price, rule);
    const isFreeGift = rule.discountType === "FREE_GIFT";
    if (!isFreeGift && disc <= 0) continue;
    if (
      !best ||
      disc > best.discountAmount ||
      (best.promo.discountType === "FREE_GIFT" && !isFreeGift && disc > 0)
    ) {
      best = {
        promo: rule,
        discountAmount: disc,
        promoPrice: Math.max(0, price - disc),
        badgeText: isFreeGift
          ? `${rule.promoType} FREE GIFT`
          : rule.discountType === "PERCENT"
          ? `${rule.promoType} -${rule.discountValue}%`
          : `${rule.promoType} -Rp ${Math.round(disc / 1000)}rb`,
      };
    }
  }
  return best;
}

const PROMO_SCOPE_TIE_ORDER: Record<ActivePromoRule["scope"], number> = {
  Device: 0,
  Accessory: 1,
  VAS: 2,
  Provider: 3,
};

export function selectSingleBestPromoMatches(
  matches: DetectedPromoMatch[]
): DetectedPromoMatch[] {
  if (!Array.isArray(matches) || matches.length <= 1) return matches || [];
  const sorted = [...matches].sort((a, b) => {
    if (b.discountAmount !== a.discountAmount) {
      return b.discountAmount - a.discountAmount;
    }
    const orderA = PROMO_SCOPE_TIE_ORDER[a.promo.scope] ?? 9;
    const orderB = PROMO_SCOPE_TIE_ORDER[b.promo.scope] ?? 9;
    if (orderA !== orderB) return orderA - orderB;
    return String(a.promo.id || "").localeCompare(String(b.promo.id || ""));
  });
  return [sorted[0]];
}

/**
 * Deteksi otomatis seluruh Promo Berjalan yang berlaku pada keranjang & metode bayar di Simulator.
 */
export function detectApplicableCartPromos(params: {
  items: CartItem[];
  activePromos: ActivePromoRule[];
  paymentMethod: "FULL" | "CC_0" | "BNPL";
  selectedBank?: BankPromo | Record<string, any> | null;
  selectedBnpl?: BnplProvider | Record<string, any> | null;
  operationalDateKey?: string;
  maxPromos?: number;
  promoDisabled?: boolean;
}): {
  matches: DetectedPromoMatch[];
  devicePromoTotal: number;
  accessoryPromoTotal: number;
  providerPromoTotal: number;
  vasPromoTotal: number;
  totalPromoDiscount: number;
} {
  const {
    items = [],
    activePromos = [],
    paymentMethod,
    selectedBank,
    selectedBnpl,
    operationalDateKey,
    maxPromos,
    promoDisabled = false,
  } = params;

  if (promoDisabled || !Array.isArray(items) || items.length === 0 || !Array.isArray(activePromos)) {
    return {
      matches: [],
      devicePromoTotal: 0,
      accessoryPromoTotal: 0,
      providerPromoTotal: 0,
      vasPromoTotal: 0,
      totalPromoDiscount: 0,
    };
  }

  const resolvedDateKey =
    operationalDateKey || getOperationalDateParts(new Date(), STORE_TIMEZONE).dateKey;
  const promoIndex = getPromoRuleIndex(activePromos, resolvedDateKey);

  const matches: DetectedPromoMatch[] = [];
  const cartDeviceSkus = new Set(
    items
      .filter((i) => i.category === "Device")
      .map((i) => normalizeSkuKey(i.sku))
      .filter(Boolean)
  );
  const hasDeviceInCart = items.some((i) => i.category === "Device");
  const cartSubtotal = items.reduce(
    (s, i) => s + Number(i.price || 0) * Number(i.qty || 1),
    0
  );

  // 1. Auto-detect Device promos (best matching promo per device line item)
  for (const item of items) {
    if (item.category !== "Device") continue;
    const lineTotal = Number(item.price || 0) * Number(item.qty || 1);
    let bestRule: ActivePromoRule | null = null;
    let bestDisc = 0;

    let freeGiftRule: ActivePromoRule | null = null;
    const deviceCandidates = getCandidateRulesForSku(promoIndex.Device, item.sku);

    for (const rule of deviceCandidates) {
      if (
        rule.requiredDeviceSkus &&
        rule.requiredDeviceSkus.length > 0 &&
        !rule.requiredDeviceSkus.some((ds) => cartDeviceSkus.has(normalizeSkuKey(ds)))
      ) {
        continue;
      }
      if (rule.minTransaction > 0 && cartSubtotal < rule.minTransaction) continue;
      if (!matchesPromoRule(item.sku, item.name, "", rule)) continue;

      if (rule.discountType === "FREE_GIFT") {
        if (!freeGiftRule) freeGiftRule = rule;
        continue;
      }

      const unitDisc = computeRuleDiscount(Number(item.price || 0), rule);
      const totalDisc = Math.min(lineTotal, unitDisc * Number(item.qty || 1));
      if (totalDisc > bestDisc) {
        bestDisc = totalDisc;
        bestRule = rule;
      }
    }

    if (bestRule && bestDisc > 0) {
      matches.push({
        promo: bestRule,
        matchedSku: item.sku,
        matchedItemName: item.name,
        discountAmount: bestDisc,
        reason: `${bestRule.title} (${item.name})`,
      });
    } else if (freeGiftRule) {
      matches.push({
        promo: freeGiftRule,
        matchedSku: item.sku,
        matchedItemName: item.name,
        discountAmount: 0,
        reason: `${freeGiftRule.title}${freeGiftRule.notes ? ` — ${freeGiftRule.notes}` : ""} (${item.name})`,
      });
    }
  }

  // 2. Auto-detect Accessory / PWP promos
  for (const item of items) {
    if (item.category !== "Accessory") continue;
    const lineTotal = Number(item.price || 0) * Number(item.qty || 1);
    let bestRule: ActivePromoRule | null = null;
    let bestDisc = 0;

    let freeGiftRule: ActivePromoRule | null = null;
    const accCandidates = getCandidateRulesForSku(promoIndex.Accessory, item.sku);

    for (const rule of accCandidates) {
      if (rule.requiredWithDevice && !hasDeviceInCart) continue;
      if (
        rule.requiredDeviceSkus &&
        rule.requiredDeviceSkus.length > 0 &&
        !rule.requiredDeviceSkus.some((ds) => cartDeviceSkus.has(normalizeSkuKey(ds)))
      ) {
        continue;
      }
      if (rule.minTransaction > 0 && cartSubtotal < rule.minTransaction) continue;
      if (!matchesPromoRule(item.sku, item.name, "", rule)) continue;

      if (rule.discountType === "FREE_GIFT") {
        if (!freeGiftRule) freeGiftRule = rule;
        continue;
      }

      const unitDisc = computeRuleDiscount(Number(item.price || 0), rule);
      const totalDisc = Math.min(lineTotal, unitDisc * Number(item.qty || 1));
      if (totalDisc > bestDisc) {
        bestDisc = totalDisc;
        bestRule = rule;
      }
    }

    if (bestRule && bestDisc > 0) {
      matches.push({
        promo: bestRule,
        matchedSku: item.sku,
        matchedItemName: item.name,
        discountAmount: bestDisc,
        reason: `${bestRule.title} (${item.name})`,
      });
    } else if (freeGiftRule) {
      matches.push({
        promo: freeGiftRule,
        matchedSku: item.sku,
        matchedItemName: item.name,
        discountAmount: 0,
        reason: `${freeGiftRule.title}${freeGiftRule.notes ? ` — ${freeGiftRule.notes}` : ""} (${item.name})`,
      });
    }
  }

  // 3. Auto-detect Promo VAS (Proteksi Qoala & Operator Telkomsel / Indosat / XL) serta legacy Provider
  const vasProviderContext = [
    ...items.map((i) => `${i.sku || ""} ${i.name || ""} ${i.category || ""}`),
    paymentMethod === "CC_0"
      ? String((selectedBank as any)?.Nama_Bank || (selectedBank as any)?.Provider || "")
      : paymentMethod === "BNPL"
      ? String((selectedBnpl as any)?.Nama_Provider || (selectedBnpl as any)?.Provider || "")
      : "",
  ]
    .join(" ")
    .toUpperCase();

  for (const item of items) {
    if (item.category !== "Qoala" && !/(TELKOMSEL|INDOSAT|XL|IM3|SIMPATI|HALO|QOALA|PROTEKSI)/i.test(`${item.sku} ${item.name}`)) {
      continue;
    }
    const lineTotal = Number(item.price || 0) * Number(item.qty || 1);
    const normItemSku = normalizeSkuKey(item.sku);
    let bestRule: ActivePromoRule | null = null;
    let bestDisc = 0;
    const vasCandidates = getCandidateRulesForSku(promoIndex.VasOrProvider, item.sku);

    for (const rule of vasCandidates) {
      if (rule.requiredWithDevice && !hasDeviceInCart) continue;
      if (rule.minTransaction > 0 && cartSubtotal < rule.minTransaction) continue;
      const keywords = [
        ...(rule.targetKeywords || []),
        ...(rule.providerName ? [rule.providerName] : []),
      ].filter(Boolean);
      const skuMatch =
        rule.targetSkus.length > 0 &&
        rule.targetSkus.some((s) => normalizeSkuKey(s) === normItemSku);
      const kwMatch =
        keywords.length > 0 &&
        keywords.some(
          (kw) =>
            String(item.name || "").toUpperCase().includes(kw.trim().toUpperCase()) ||
            String(item.sku || "").toUpperCase().includes(kw.trim().toUpperCase())
        );
      if (!skuMatch && !kwMatch) continue;

      const unitDisc = computeRuleDiscount(Number(item.price || 0), rule);
      const totalDisc = Math.min(lineTotal, unitDisc * Number(item.qty || 1));
      if (totalDisc > bestDisc) {
        bestDisc = totalDisc;
        bestRule = rule;
      }
    }

    if (bestRule && bestDisc > 0) {
      matches.push({
        promo: bestRule,
        matchedSku: item.sku,
        matchedItemName: item.name,
        discountAmount: bestDisc,
        reason: `${bestRule.title} (${item.name})`,
      });
    }
  }

  // Fallback pencocokan VAS berbasis provider/pembayaran bila belum cocok di level line-item
  if (!matches.some((m) => m.promo.scope === "VAS" || m.promo.scope === "Provider") && vasProviderContext.trim()) {
    let bestRule: ActivePromoRule | null = null;
    let bestDisc = 0;
    for (const rule of promoIndex.VasOrProvider.keywordOrFallback) {
      if (rule.requiredWithDevice && !hasDeviceInCart) continue;
      if (rule.minTransaction > 0 && cartSubtotal < rule.minTransaction) continue;
      const keywords = [
        ...(rule.targetKeywords || []),
        ...(rule.providerName ? [rule.providerName] : []),
      ].filter(Boolean);
      const matchesContext =
        keywords.length === 0 ||
        keywords.some((kw) => vasProviderContext.includes(kw.trim().toUpperCase()));
      if (!matchesContext) continue;
      const disc = computeRuleDiscount(cartSubtotal, rule);
      if (disc > bestDisc) {
        bestDisc = disc;
        bestRule = rule;
      }
    }

    if (bestRule && bestDisc > 0) {
      matches.push({
        promo: bestRule,
        matchedItemName: bestRule.providerName || bestRule.title,
        discountAmount: bestDisc,
        reason: bestRule.title,
      });
    }
  }

  const finalMatches =
    typeof maxPromos === "number" && maxPromos > 0
      ? maxPromos === 1
        ? selectSingleBestPromoMatches(matches)
        : [...matches]
            .sort((a, b) => b.discountAmount - a.discountAmount)
            .slice(0, maxPromos)
      : matches;

  const devicePromoTotal = finalMatches
    .filter((m) => m.promo.scope === "Device")
    .reduce((s, m) => s + m.discountAmount, 0);
  const accessoryPromoTotal = finalMatches
    .filter((m) => m.promo.scope === "Accessory")
    .reduce((s, m) => s + m.discountAmount, 0);
  const vasPromoTotal = finalMatches
    .filter((m) => m.promo.scope === "VAS" || m.promo.scope === "Provider")
    .reduce((s, m) => s + m.discountAmount, 0);

  return {
    matches: finalMatches,
    devicePromoTotal,
    accessoryPromoTotal,
    providerPromoTotal: vasPromoTotal,
    vasPromoTotal,
    totalPromoDiscount: devicePromoTotal + accessoryPromoTotal + vasPromoTotal,
  };
}

/**
 * Cari potongan promo mandiri (non-PWP / tanpa syarat bundling device) yang cocok
 * untuk satu SKU atau nama produk pada Cek Harga & Price List.
 */
export function detectBestStandalonePromoDiscount(params: {
  sku: string;
  name?: string;
  scope?: "Device" | "Accessory";
  lobOrCat?: string;
  basePrice: number;
  activePromos: ActivePromoRule[];
  operationalDateKey?: string;
}): { rule: ActivePromoRule; discountAmount: number; promoPrice: number } | null {
  const {
    sku,
    name = "",
    scope,
    lobOrCat = "",
    basePrice,
    activePromos,
    operationalDateKey,
  } = params;
  if (!Array.isArray(activePromos) || activePromos.length === 0 || basePrice <= 0) {
    return null;
  }
  const resolvedDateKey =
    operationalDateKey || getOperationalDateParts(new Date(), STORE_TIMEZONE).dateKey;
  const normSku = normalizeSkuKey(sku);
  let best: { rule: ActivePromoRule; discountAmount: number; promoPrice: number } | null = null;

  for (const rule of activePromos) {
    if (!isPromoRuleCurrentlyValid(rule, resolvedDateKey)) continue;
    if (scope && rule.scope !== scope) continue;
    if (rule.requiredWithDevice || (rule.requiredDeviceSkus && rule.requiredDeviceSkus.length > 0)) {
      continue;
    }
    // Match exact normalized SKU first, fallback to matchesPromoRule if no targetSkus
    const matched =
      rule.targetSkus.length > 0
        ? Boolean(normSku && rule.targetSkus.some((s) => normalizeSkuKey(s) === normSku))
        : matchesPromoRule(sku, name, lobOrCat, rule);
    if (!matched) continue;

    const disc = computeRuleDiscount(basePrice, rule);
    if (disc <= 0) continue;
    if (!best || disc > best.discountAmount) {
      best = {
        rule,
        discountAmount: disc,
        promoPrice: Math.max(0, basePrice - disc),
      };
    }
  }
  return best;
}

