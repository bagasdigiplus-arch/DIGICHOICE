export type TradeInGrade = "A" | "B" | "C";

export interface TradeInLike {
  TradeIn_ID?: string;
  Device_ID?: string;
  ID?: string;
  Brand?: string;
  Merek?: string;
  Kategori?: string;
  Tipe_Device_Lama?: string;
  Model_Lama?: string;
  Model?: string;
  Storage?: string;
  Harga_Grade_A?: number;
  Harga_Grade_B?: number;
  Harga_Grade_C?: number;
  Estimasi_Buyback?: number;
  Estimasi_Harga?: number;
  Harga?: number;
}

export interface TradeInCascadeMeta {
  id: string;
  brand: string;
  category: string;
  storage: string;
  cleanName: string;
  gradeA: number;
  gradeB: number;
  gradeC: number;
}

const BRAND_PRIORITY = ["Apple", "Samsung", "Xiaomi", "Oppo", "Huawei", "Motorola"];

const CATEGORY_PRIORITY = [
  "iPhone",
  "iPad",
  "MacBook",
  "Apple Watch",
  "Galaxy S Series",
  "Galaxy Z Series",
  "Galaxy Note Series",
  "Galaxy A Series",
  "Galaxy Tab Series",
  "Xiaomi Series",
  "Redmi Series",
  "POCO Series",
  "Find Series",
  "Reno Series",
  "Oppo Pad",
  "P / Pura Series",
  "Mate Series",
  "Nova Series",
  "MatePad Series",
  "Edge Series",
  "Razr Series",
  "Moto G Series",
];

export function stripTradeInEstimateSuffix(raw: string): string {
  return String(raw || "")
    .replace(/\s*\(Est\.[^)]*\)\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractTradeInStorage(rawName: string, explicitStorage?: string): string {
  const exp = String(explicitStorage || "").trim();
  if (exp && exp !== "-") {
    const mExp = exp.match(/(\d+\s?(?:GB|TB|mm))/i);
    if (mExp) {
      const token = mExp[1].replace(/\s+/g, "");
      return /mm$/i.test(token) ? token.toLowerCase() : token.toUpperCase();
    }
    return exp;
  }
  const s = String(rawName || "");
  const capMatch = s.match(/\b(\d+\s?(?:GB|TB))\b/i);
  if (capMatch) {
    return capMatch[1].replace(/\s+/g, "").toUpperCase();
  }
  const watchMatch = s.match(/\b(38|40|41|42|44|45|46|49)\s?mm\b/i);
  if (watchMatch) {
    return `${watchMatch[1]}mm`;
  }
  return "Standar";
}

export function normalizeTradeInBrand(rawBrand: string, deviceName: string): string {
  const b = String(rawBrand || "").trim();
  if (b) {
    const lower = b.toLowerCase();
    if (lower === "apple") return "Apple";
    if (lower === "samsung") return "Samsung";
    if (lower === "xiaomi" || lower === "redmi" || lower === "poco") return "Xiaomi";
    if (lower === "motorola" || lower === "moto") return "Motorola";
    if (lower === "oppo") return "Oppo";
    if (lower === "huawei") return "Huawei";
    return b;
  }

  const n = String(deviceName || "");
  if (/\b(iPhone|iPad|MacBook|Apple Watch|AirPods)\b/i.test(n)) return "Apple";
  if (/\b(Samsung|Galaxy)\b/i.test(n)) return "Samsung";
  if (/\b(Xiaomi|Redmi|Poco)\b/i.test(n)) return "Xiaomi";
  if (/\b(Motorola|Moto\s|Razr)\b/i.test(n)) return "Motorola";
  if (/\bOppo\b/i.test(n)) return "Oppo";
  if (/\b(Huawei|MatePad|Pura)\b/i.test(n)) return "Huawei";
  return "Lainnya";
}

export function deriveTradeInCategory(
  brand: string,
  deviceName: string,
  explicitCategory?: string
): string {
  const exp = String(explicitCategory || "").trim();
  if (exp && exp !== "-" && exp.toLowerCase() !== brand.toLowerCase()) {
    return exp;
  }

  const n = String(deviceName || "").trim();
  if (brand === "Apple" || /\b(iPhone|iPad|MacBook|Apple Watch)\b/i.test(n)) {
    if (/\biPhone\b/i.test(n)) return "iPhone";
    if (/\biPad\b/i.test(n)) return "iPad";
    if (/\bMacBook\b/i.test(n)) return "MacBook";
    if (/\bApple Watch\b/i.test(n)) return "Apple Watch";
  }

  if (brand === "Samsung" || /\bGalaxy\b/i.test(n)) {
    if (/Galaxy\s+Z\b/i.test(n)) return "Galaxy Z Series";
    if (/Galaxy\s+Note\b/i.test(n)) return "Galaxy Note Series";
    if (/Galaxy\s+Tab\b/i.test(n)) return "Galaxy Tab Series";
    if (/Galaxy\s+S\d/i.test(n)) return "Galaxy S Series";
    if (/Galaxy\s+A\d/i.test(n)) return "Galaxy A Series";
    return "Galaxy Series";
  }

  if (brand === "Xiaomi" || /\b(Xiaomi|Redmi|Poco)\b/i.test(n)) {
    if (/\bRedmi\b/i.test(n)) return "Redmi Series";
    if (/\bPoco\b/i.test(n)) return "POCO Series";
    return "Xiaomi Series";
  }

  if (brand === "Oppo" || /\bOppo\b/i.test(n)) {
    if (/\bFind\b/i.test(n)) return "Find Series";
    if (/\bReno\b/i.test(n)) return "Reno Series";
    if (/\bPad\b/i.test(n)) return "Oppo Pad";
    return "Oppo Series";
  }

  if (brand === "Huawei" || /\b(Huawei|MatePad|Pura|Nova)\b/i.test(n)) {
    if (/\bMatePad\b/i.test(n)) return "MatePad Series";
    if (/\bPura\b|\bHuawei\s+P\d/i.test(n)) return "P / Pura Series";
    if (/\bMate\b/i.test(n)) return "Mate Series";
    if (/\bNova\b/i.test(n)) return "Nova Series";
    return "Huawei Series";
  }

  if (brand === "Motorola" || /\b(Motorola|Moto\s|Razr)\b/i.test(n)) {
    if (/\bEdge\b/i.test(n)) return "Edge Series";
    if (/\bRazr\b/i.test(n)) return "Razr Series";
    if (/\bMoto\s+G\b/i.test(n)) return "Moto G Series";
    return "Motorola Series";
  }

  return "Smartphone / Gadget";
}

export function resolveTradeInId(item: TradeInLike, fallbackIndex = 0): string {
  return String(
    item.TradeIn_ID ||
      item.Device_ID ||
      item.ID ||
      item.Tipe_Device_Lama ||
      item.Model_Lama ||
      item.Model ||
      fallbackIndex
  );
}

export function resolveTradeInGradePrices(item?: TradeInLike | null): {
  A: number;
  B: number;
  C: number;
} {
  if (!item) return { A: 0, B: 0, C: 0 };
  const rawA = Number(
    item.Harga_Grade_A ?? item.Estimasi_Buyback ?? item.Estimasi_Harga ?? item.Harga ?? 0
  );
  const gradeA = Number.isFinite(rawA) && rawA > 0 ? Math.round(rawA) : 0;
  const rawB = Number(item.Harga_Grade_B ?? 0);
  const rawC = Number(item.Harga_Grade_C ?? 0);
  const gradeB =
    Number.isFinite(rawB) && rawB > 0 ? Math.round(rawB) : Math.round(gradeA * 0.85);
  const gradeC =
    Number.isFinite(rawC) && rawC > 0 ? Math.round(rawC) : Math.round(gradeA * 0.7);
  return { A: gradeA, B: gradeB, C: gradeC };
}

export function deriveTradeInCascadeMeta(
  item: TradeInLike,
  fallbackIndex = 0
): TradeInCascadeMeta {
  const cleanName = stripTradeInEstimateSuffix(
    String(item.Tipe_Device_Lama || item.Model_Lama || item.Model || `Device Lama #${fallbackIndex + 1}`)
  );
  const brand = normalizeTradeInBrand(String(item.Brand || item.Merek || ""), cleanName);
  const category = deriveTradeInCategory(brand, cleanName, item.Kategori);
  const storage = extractTradeInStorage(cleanName, item.Storage);
  const prices = resolveTradeInGradePrices(item);

  return {
    id: resolveTradeInId(item, fallbackIndex),
    brand,
    category,
    storage,
    cleanName,
    gradeA: prices.A,
    gradeB: prices.B,
    gradeC: prices.C,
  };
}

function storageSortWeight(val: string): number {
  const mCap = val.match(/^(\d+)\s*(GB|TB)$/i);
  if (mCap) {
    const num = Number(mCap[1]);
    return /TB$/i.test(mCap[2]) ? num * 1024 : num;
  }
  const mMm = val.match(/^(\d+)\s*mm$/i);
  if (mMm) return 100000 + Number(mMm[1]);
  if (val === "Standar") return 999999;
  return 500000;
}

export function getTradeInFilterOptions(
  items: TradeInCascadeMeta[],
  selectedBrand: string,
  selectedCategory: string
): {
  brands: string[];
  categories: string[];
  storages: string[];
} {
  const brands = Array.from(
    new Set(items.map((i) => i.brand).filter(Boolean))
  ).sort((a, b) => {
    const ia = BRAND_PRIORITY.indexOf(a);
    const ib = BRAND_PRIORITY.indexOf(b);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return a.localeCompare(b, "id");
  });

  const byBrand =
    selectedBrand && selectedBrand !== "Semua"
      ? items.filter((i) => i.brand === selectedBrand)
      : items;

  const categories = Array.from(
    new Set(byBrand.map((i) => i.category).filter(Boolean))
  ).sort((a, b) => {
    const ia = CATEGORY_PRIORITY.indexOf(a);
    const ib = CATEGORY_PRIORITY.indexOf(b);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return a.localeCompare(b, "id");
  });

  const byCategory =
    selectedCategory && selectedCategory !== "Semua"
      ? byBrand.filter((i) => i.category === selectedCategory)
      : byBrand;

  const storages = Array.from(
    new Set(byCategory.map((i) => i.storage).filter(Boolean))
  ).sort((a, b) => {
    const wa = storageSortWeight(a);
    const wb = storageSortWeight(b);
    if (wa !== wb) return wa - wb;
    return a.localeCompare(b, "id");
  });

  return { brands, categories, storages };
}

export function filterTradeInCascadeItems(
  items: TradeInCascadeMeta[],
  selectedBrand: string,
  selectedCategory: string,
  selectedStorage: string
): TradeInCascadeMeta[] {
  return items.filter((item) => {
    if (selectedBrand && selectedBrand !== "Semua" && item.brand !== selectedBrand) {
      return false;
    }
    if (
      selectedCategory &&
      selectedCategory !== "Semua" &&
      item.category !== selectedCategory
    ) {
      return false;
    }
    if (selectedStorage && selectedStorage !== "Semua" && item.storage !== selectedStorage) {
      return false;
    }
    return true;
  });
}

export function computeTradeInBuybackValue(input: {
  item?: TradeInLike | null;
  grade: TradeInGrade;
  manualPrice?: number;
}): {
  value: number;
  source: "manual" | "grade" | "none";
  gradePrices: { A: number; B: number; C: number };
} {
  const gradePrices = resolveTradeInGradePrices(input.item);
  const manual = Number(input.manualPrice || 0);
  if (Number.isFinite(manual) && manual > 0) {
    return {
      value: Math.round(manual),
      source: "manual",
      gradePrices,
    };
  }
  if (!input.item) {
    return { value: 0, source: "none", gradePrices };
  }
  return {
    value: gradePrices[input.grade],
    source: "grade",
    gradePrices,
  };
}

export function formatIdrDigits(value: number): string {
  const clean = Math.max(0, Math.round(Number(value || 0)));
  if (!clean) return "";
  return clean.toLocaleString("id-ID");
}

export function parseIdrDigitsInput(raw: string): number {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (!digits) return 0;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}
