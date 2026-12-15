import type { AppleLobCategory, SegmenTarget } from "@/types/ascg";
import { extractFocusedSeriesQueries, normalizeAppleLob, type FocusedDeviceContext } from "./deviceCatalogRules";
import { lookupSohQty, normalizeSkuKey } from "./storeOperations";

export interface EssentialQoalaOption {
  sku: string;
  tierCode: string;
  name: string;
  duration: 12 | 18 | 24;
  price: number;
  rangeLabel: string;
  coverage: string;
  isRecommended?: boolean;
}

export interface EssentialAccessoryOption {
  sku: string;
  brand: string;
  name: string;
  price: number;
  normalPrice: number;
  isBestSeller: boolean;
  categoryLabel: string;
  tierLabel?: string;
}

export interface EssentialBundlingGroup {
  key: string;
  label: string;
  description: string;
  options: EssentialAccessoryOption[];
}

export interface EssentialBundlingPlan {
  lob: AppleLobCategory;
  segment: SegmenTarget;
  deviceName: string;
  devicePrice: number;
  qoala24: EssentialQoalaOption;
  qoalaOptions: EssentialQoalaOption[];
  groups: EssentialBundlingGroup[];
}

interface NormalizedAccessorySource {
  id: string;
  sku: string;
  brand: string;
  name: string;
  rawCategory: string;
  normCategory: string;
  compatibility: string;
  price: number;
  normalPrice: number;
  isBestSeller: boolean;
}

const CATEGORY_DISPLAY_MAP: Record<string, string> = {
  case: "Case / Casing",
  casing: "Casing",
  "casing & protection": "Casing & Protection",
  charger: "Charger / Power Adapter",
  "adapter & kabel": "Adapter & Kabel",
  "power & cable": "Power & Cable",
  connector: "Connector / Converter",
  powerbank: "Powerbank",
  "power bank": "Powerbank",
  "screen protector": "Screen Protector",
  "front screen": "Front Screen Protector",
  "frontscreen protector": "Front Screen Protector",
  "back screen": "Back Screen Protector",
  "backscreen protector": "Back Screen Protector",
  "lens protector": "Lens Protector",
  earphone: "Earphone / Buds",
  earphones: "Earphone / Buds",
  audio: "Audio / AirPods",
  headphone: "Headphone",
  headphones: "Headphone",
  speaker: "Speaker",
  speakers: "Speaker",
  band: "Apple Watch Band",
  bands: "Apple Watch Band",
  "watch band": "Watch Band",
  strap: "Strap",
  "apple watch strap": "Apple Watch Strap",
  sleeve: "Sleeve MacBook",
  bags: "Tas / Bag",
  keyboard: "Keyboard",
  "key board": "Keyboard",
  stylus: "Stylus / Apple Pencil",
  mouse: "Mouse",
  trackpad: "Trackpad",
  memory: "Memory Eksternal",
  storage: "Storage / Memory Eksternal",
  standing: "Standing / Holder",
  stand: "Stand",
  wallet: "Wallet / Card Holder",
  crossbody: "Crossbody / Lanyard",
  proteksi: "Proteksi",
};

export function normalizeAccessoryCategoryLabel(rawCat: string, productName = ""): string {
  const clean = String(rawCat || "").trim();
  const nameUpper = String(productName || "").toUpperCase();
  if (/\bAIRPODS\b/.test(nameUpper) && !/\b(CASE|CASING|STRAP|CLEAN|GUARDIAN)\b/.test(nameUpper)) {
    return "AirPods (Aksesoris Audio)";
  }
  if (!clean) return "Aksesoris Lainnya";
  const key = clean.toLowerCase().replace(/\s+/g, " ");
  if (CATEGORY_DISPLAY_MAP[key]) return CATEGORY_DISPLAY_MAP[key];
  return clean
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ");
}

function isNonSellableOrDemoItem(sku: string, name: string): boolean {
  const upperSku = String(sku || "").trim().toUpperCase();
  const upperName = String(name || "").trim().toUpperCase();
  if (!upperSku || !upperName) return true;
  if (upperSku.endsWith("-D") || /\bDEMO\b/.test(upperName)) return true;
  if (/\b(PLUSHIE|OFFICE\s+HOME|MICROSOFT\s+365|PROJECTOR|BUNDLING\s+MAX)\b/.test(upperName)) {
    return true;
  }
  return false;
}

function normalizeSourceAccessories(
  rawList: any[],
  sohQtyBySku?: Map<string, number>
): NormalizedAccessorySource[] {
  if (!Array.isArray(rawList)) return [];
  const seenSku = new Set<string>();
  const result: NormalizedAccessorySource[] = [];
  const enforceSohMap = sohQtyBySku instanceof Map && sohQtyBySku.size > 0;

  for (let i = 0; i < rawList.length; i++) {
    const a = rawList[i];
    if (!a || typeof a !== "object") continue;
    const sku = String(a.SAP_Article ?? a.sku ?? a.Acc_ID ?? `ACC-${i}`).trim();
    const name = String(a.Nama_Produk ?? a.namaProduk ?? sku).trim();
    const brand = String(a.Merek ?? a.brand ?? "APPLE").trim() || "APPLE";
    const rawCat = String(a.Kategori_Aksesoris ?? a.kategori ?? "Aksesoris").trim();
    const price = Number(a.Harga_Promo ?? a.hargaAktif ?? a.Harga_Normal ?? a.hargaNormal ?? 0) || 0;
    const normalPrice = Number(a.Harga_Normal ?? a.hargaNormal ?? price) || price;
    if (!sku || !name || price <= 0) continue;
    if (isNonSellableOrDemoItem(sku, name)) continue;
    if (enforceSohMap) {
      const avail = lookupSohQty(sohQtyBySku, sku, a.Barcode_EAN ?? a.barcode ?? a.ean) ?? 0;
      if (avail <= 0) continue;
    }
    if (seenSku.has(sku.toUpperCase())) continue;
    seenSku.add(sku.toUpperCase());

    const labelBest = String(a.Label_Best_Seller ?? a.labelBestSeller ?? "").toUpperCase();
    const isBestSeller = a.isBestSeller === true || labelBest.includes("BEST");

    result.push({
      id: String(a.Acc_ID ?? sku),
      sku,
      brand,
      name,
      rawCategory: rawCat,
      normCategory: normalizeAccessoryCategoryLabel(rawCat, name),
      compatibility: String(a.Kompatibilitas_Segmen ?? a.kompatibilitas ?? "Universal Apple"),
      price,
      normalPrice,
      isBestSeller,
    });
  }

  return result;
}

// ============================================================================
// STRICT DEVICE COMPATIBILITY ENGINE PER LOB
// ============================================================================

function normalizeCompatibilityInput(text: string): string {
  return String(text || "")
    .toUpperCase()
    .replace(/PRO\s*MAX|PROMAX|PMAX/g, "PRO MAX")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isGenericCompatibilityLabel(compat: string): boolean {
  const c = String(compat || "").trim().toUpperCase();
  return !c || c === "-" || c === "UNIVERSAL" || c === "UNIVERSAL APPLE" || c === "ALL APPLE";
}

/**
 * Extracts canonical iPhone variant keys from a device name or accessory title/compatibility string.
 * Examples:
 * - "iPhone 17 Pro Max" -> ["17pm"]
 * - "MICROPACK SNAP IP18/17 PRO MAX CLEAR" -> ["18pm", "17pm"]
 * - "IP18PM/17PM ZAGG CRYSTAL PALACE" -> ["18pm", "17pm"]
 * - "IP18/17 PRO ZAGG CRYSTAL PALACE" -> ["18p", "17p"]
 * - "Pro/Flagship (iPhone 16 Pro / 17 Pro-PM / 18 Pro-PM)" -> ["16p", "17p", "17pm", "18p", "18pm"]
 * - "IPHONE AIR BUMPER TAN-FAE" -> ["17air"]
 */
export function extractIphoneVariantKeys(rawText: string): string[] {
  let working = normalizeCompatibilityInput(rawText);
  if (!working) return [];

  const found = new Set<string>();

  const consume = (re: RegExp, handler: (m: RegExpExecArray) => void) => {
    working = working.replace(re, (...args) => {
      const matchArr = args as unknown as RegExpExecArray;
      handler(matchArr);
      return " ";
    });
  };

  // 1. Multi-generation slash patterns sharing a suffix: e.g. "IP18/17 PRO MAX", "IP18/17 PRO", "15/15 PLUS"
  consume(
    /\b(?:IPHONE|IP)?\s*(1[1-9])\s*\/\s*(?:IPHONE|IP)?\s*(1[1-9])\s+(PRO MAX|PRO|PLUS|AIR|MINI)\b/g,
    (m) => {
      const g1 = m[1];
      const g2 = m[2];
      const suf = m[3];
      const suffixKey =
        suf === "PRO MAX" ? "pm" : suf === "PRO" ? "p" : suf === "PLUS" ? "plus" : suf === "AIR" ? "air" : "mini";
      if (g1 === g2) {
        // e.g. "IP15/IP15 PLUS" means both 15 base and 15 Plus
        found.add(g1);
        found.add(`${g2}${suffixKey}`);
      } else {
        found.add(`${g1}${suffixKey}`);
        found.add(`${g2}${suffixKey}`);
      }
    }
  );

  // 2. "17 PRO PM" / "17 PRO-PM" / "18 PRO / PM" -> both Pro and Pro Max
  consume(/\b(?:IPHONE|IP)?\s*(1[1-9])\s*PRO\s*(?:\/|\s)\s*PM\b/g, (m) => {
    found.add(`${m[1]}p`);
    found.add(`${m[1]}pm`);
  });

  // 3. Special iPhone 16 screen-size notation ("IP16 6.3 6.9", "IP16 6.1 6.7")
  consume(/\b(?:IPHONE|IP)\s*(1[5-8])\s+6\.3\s+6\.9\b/g, (m) => {
    found.add(`${m[1]}p`);
    found.add(`${m[1]}pm`);
  });
  consume(/\b(?:IPHONE|IP)\s*(1[4-8])\s+6\.1\s+6\.7\b/g, (m) => {
    found.add(m[1]);
    found.add(`${m[1]}plus`);
  });

  // 4. Explicit Pro Max tokens: "IP17 PRO MAX", "17PM", "IP 17 PM", "IP 17 MAX", "18PRO MAX"
  consume(/\b(?:IPHONE|IP)?\s*(1[1-9])\s*(?:PRO MAX|PM\b|MAX\b)/g, (m) => {
    found.add(`${m[1]}pm`);
  });

  // 5. Explicit Pro (non-Max) tokens: "IP17 PRO", "IP17P", "IP16PR", "17 PRO"
  consume(/\b(?:IPHONE|IP)?\s*(1[1-9])\s*(?:PRO\b|PR\b)/g, (m) => {
    found.add(`${m[1]}p`);
  });
  consume(/\bIP\s*(1[1-9])P\b/g, (m) => {
    found.add(`${m[1]}p`);
  });

  // 6. Air / e / Plus / Mini / Duo / Fold
  consume(/\b(?:IPHONE|IP)?\s*(1[7-9])\s*(?:AIR\b|A\b)/g, (m) => {
    found.add(`${m[1]}air`);
  });
  consume(/\b(?:IPHONE|IP)\s+AIR\b/g, () => {
    found.add("17air");
  });
  consume(/\b(?:IPHONE|IP)?\s*(1[6-9])E\b/g, (m) => {
    found.add(`${m[1]}e`);
  });
  consume(/\b(?:IPHONE|IP)?\s*(1[4-8])\s*PLUS\b/g, (m) => {
    found.add(`${m[1]}plus`);
  });
  consume(/\b(?:IPHONE|IP)?\s*(1[2-3])\s*MINI\b/g, (m) => {
    found.add(`${m[1]}mini`);
  });
  consume(/\b(?:IPHONE|IP)?\s*(?:18)?\s*DUO\b/g, () => {
    found.add("18duo");
  });
  consume(/\b(?:IPHONE|IP)\s*(?:18)?\s*FOLD\b|\bIP18F\b/g, () => {
    found.add("fold");
  });

  // 7. Standalone base generation with IPHONE/IP prefix ("IPHONE 17", "IP17", "IP 17")
  consume(/\b(?:IPHONE|IP)\s*(1[1-9])\b(?![A-Z0-9])/g, (m) => {
    found.add(m[1]);
  });

  // 8. Bare slash-separated generation lists when context mentions IPHONE ("iPhone 15 / 16 / 17")
  if (/\bIPHONE\b/.test(normalizeCompatibilityInput(rawText))) {
    consume(/\b(1[1-9])\b(?=\s*(?:\/|\)|$))/g, (m) => {
      found.add(m[1]);
    });
  }

  return Array.from(found);
}

interface WatchTarget {
  sizeMm?: number;
  bandGroup?: "small" | "large";
  isUltra: boolean;
}

function parseWatchTarget(deviceName: string): WatchTarget {
  const upper = String(deviceName || "").toUpperCase();
  const isUltra = /\bULTRA\s*\d*\b|\bAW\s*U\d*\b/.test(upper);
  const mmMatch =
    upper.match(/\b(38|40|41|42|44|45|46|49)\s*MM\b/) ||
    upper.match(
      /\b(?:(?:APPLE\s*)?WATCH(?:\s+(?:S?\d+|SE\s*\d*|SERIES\s*\d+|ULTRA\s*\d*))?|AW\s+(?:S?\d+|SE\s*\d*|U\s*\d*)|SE\s*\d*|SERIES\s*\d+|ULTRA\s*\d*)\s+(38|40|41|42|44|45|46|49)\b/
    );
  const sizeMm = mmMatch ? Number(mmMatch[1]) : isUltra ? 49 : undefined;
  let bandGroup: "small" | "large" | undefined;
  if (sizeMm !== undefined) {
    if (sizeMm <= 42 && !isUltra) bandGroup = "small";
    else bandGroup = "large";
  }
  return { sizeMm, bandGroup, isUltra };
}

function extractWatchSupportedSizes(rawText: string): {
  sizes: Set<number>;
  ranges: Array<[number, number]>;
} {
  const upper = String(rawText || "").toUpperCase();
  const sizes = new Set<number>();
  const ranges: Array<[number, number]> = [];

  // Ranges like 42-49MM, 40MM–46MM, 40-46MM
  const rangeRe = /\b(38|40|41|42|44|45|46|49)\s*(?:MM)?\s*[-–—]\s*(38|40|41|42|44|45|46|49)\s*MM\b/g;
  let m: RegExpExecArray | null;
  while ((m = rangeRe.exec(upper)) !== null) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    ranges.push([Math.min(a, b), Math.max(a, b)]);
  }

  // Slash or space lists or single size tokens: 44/45/46/49MM, APPLE WATCH 42, WATCH 46, 40MM
  const singleRe = /\b(38|40|41|42|44|45|46|49)(?=\s*(?:MM\b|\/|-|$|\s+[A-Z]))/g;
  const hasWatchContext = /\b(WATCH|AW\b|BAND|STRAP|ULTRA|SERIES|SE)\b/.test(upper);
  if (hasWatchContext) {
    while ((m = singleRe.exec(upper)) !== null) {
      sizes.add(Number(m[1]));
    }
  }

  return { sizes, ranges };
}

interface IpadTarget {
  family?: "mini" | "air" | "pro" | "base";
  sizeInches?: string;
}

function parseIpadTarget(deviceName: string): IpadTarget {
  const upper = String(deviceName || "").toUpperCase();
  let family: IpadTarget["family"];
  if (/\bMINI\b/.test(upper)) family = "mini";
  else if (/\bAIR\b/.test(upper)) family = "air";
  else if (/\bPRO\b/.test(upper)) family = "pro";
  else if (/\bIPAD\b/.test(upper)) family = "base";

  let sizeInches: string | undefined;
  const sizeMatch = upper.match(/\b(7\.9|8\.3|10\.2|10\.5|10\.9|11|12\.9|13)(?:\s*["”']|\s*INCH|\b)/);
  if (sizeMatch) {
    sizeInches = sizeMatch[1];
  } else if (family === "mini") {
    sizeInches = "8.3";
  } else if (/\b10TH\s*GEN\b/.test(upper)) {
    sizeInches = "10.9";
  } else if (/\b9TH\s*GEN\b/.test(upper)) {
    sizeInches = "10.2";
  } else if (/\b11TH(?:\s*GEN)?\b|\bA16\b/.test(upper)) {
    sizeInches = "11";
  }
  return { family, sizeInches };
}

interface MacbookTarget {
  family?: "neo" | "air" | "pro";
  sizeInches?: string;
}

function parseMacbookTarget(deviceName: string): MacbookTarget {
  const upper = String(deviceName || "").toUpperCase();
  let family: MacbookTarget["family"];
  if (/\bNEO\b|\bMBN\b/.test(upper)) family = "neo";
  else if (/\bAIR\b|\bMBA\b/.test(upper)) family = "air";
  else if (/\bPRO\b|\bMBP\b/.test(upper)) family = "pro";

  let sizeInches: string | undefined;
  const sizeMatch = upper.match(/\b(13\.6|13\.3|13\.0|13|14\.2|14|15\.3|15|16\.2|16)(?:\s*["”']|\s*INCH|\b)/);
  if (sizeMatch) {
    const raw = sizeMatch[1];
    if (raw === "13.0" || raw === "13.3") sizeInches = "13";
    else if (raw === "14.2") sizeInches = "14";
    else if (raw === "15.3") sizeInches = "15";
    else if (raw === "16.2") sizeInches = "16";
    else sizeInches = raw;
  } else if (family === "neo") {
    sizeInches = "13";
  }
  return { family, sizeInches };
}

function matchesIphoneAccessory(
  item: NormalizedAccessorySource,
  deviceName: string,
  groupKey: string
): boolean {
  const deviceVariants = extractIphoneVariantKeys(deviceName);
  const nameVariants = extractIphoneVariantKeys(item.name);
  const compatVariants = isGenericCompatibilityLabel(item.compatibility)
    ? []
    : extractIphoneVariantKeys(item.compatibility);

  const deviceIsBaseOrAir =
    deviceVariants.length === 0 ||
    deviceVariants.some((v) => !v.endsWith("p") && !v.endsWith("pm"));
  const deviceIsPro = deviceVariants.some((v) => v.endsWith("p") || v.endsWith("pm"));

  // Check if accessory explicitly targets other LOBs (Watch, iPad, MacBook, AirPods)
  if (
    /\b(IPAD|MACBOOK|MBK|MBA|MBP|MBN|APPLE\s*WATCH|WATCH\s*(?:40|41|42|44|45|46|49|MAG|CHARGER)|AIRPODS|APP\s*3)\b/i.test(
      item.name
    ) &&
    groupKey !== "airpods"
  ) {
    return false;
  }

  // Device-fit physical categories require explicit compatibility!
  const isStrictModelCategory =
    groupKey === "casing" || groupKey === "screen_protector" || groupKey === "lens_protector";

  // 1. If product name itself names iPhone models, strictly enforce it regardless of category!
  if (nameVariants.length > 0) {
    if (deviceVariants.length === 0) return true;
    return deviceVariants.some((dv) => nameVariants.includes(dv));
  }

  // 2. If product name has NO iPhone model token, check curated compatibility field (ignoring "Universal Apple")
  if (compatVariants.length > 0) {
    if (deviceVariants.length === 0) return true;
    return deviceVariants.some((dv) => compatVariants.includes(dv));
  }

  // 3. Curated multi-series text markers (from Master Accessories / Seed)
  if (isStrictModelCategory) {
    const compatUpper = String(item.compatibility || "").toUpperCase();
    if (!isGenericCompatibilityLabel(compatUpper)) {
      if (/\bSEMUA\s*(?:SERI\s*)?IPHONE\b/.test(compatUpper)) {
        return true;
      }
      if (/\bIPHONE\b/.test(compatUpper)) {
        const allowsPro = /\bPRO\b/.test(compatUpper);
        const allowsBase = /\bBASE\b|\bENTRY\b/.test(compatUpper);
        if (allowsPro && allowsBase) return true;
        if (allowsPro && deviceIsPro) return true;
        if (allowsBase && deviceIsBaseOrAir) return true;
      }
    }
    return false;
  }

  // 4. For universal categories (Power Adapter, Powerbank, Buds, Other Support):
  // Enforce Lightning vs USB-C cable check for iPhone
  const targetIsLightning = deviceVariants.some((v) => /^(11|12|13|14)/.test(v));
  if (/\bLIGHTNING\b/i.test(item.name) && !targetIsLightning && deviceVariants.length > 0) {
    return false;
  }

  return true;
}

function matchesWatchAccessory(
  item: NormalizedAccessorySource,
  deviceName: string,
  groupKey: string
): boolean {
  const target = parseWatchTarget(deviceName);
  const nameUpper = item.name.toUpperCase();
  const compatUpper = isGenericCompatibilityLabel(item.compatibility)
    ? ""
    : item.compatibility.toUpperCase();

  // Reject non-Watch specific items (iPhone straps/wallets/cases, iPad, MacBook)
  if (
    /\b(IPHONE|IP1[1-9]|IPAD|MACBOOK|CROSSBODY|LANYARD|AIRPODS|WRIST\s*STRAP)\b/.test(nameUpper) &&
    !/\bWATCH\b/.test(nameUpper)
  ) {
    return false;
  }

  const fromName = extractWatchSupportedSizes(item.name);
  const fromCompat = extractWatchSupportedSizes(compatUpper);
  const hasNameSizes = fromName.sizes.size > 0 || fromName.ranges.length > 0;
  const spec = hasNameSizes ? fromName : fromCompat;

  if (target.sizeMm !== undefined) {
    const targetSize = target.sizeMm;
    const hasSpecSizes = spec.sizes.size > 0 || spec.ranges.length > 0;
    if (hasSpecSizes) {
      // Check numeric ranges first (e.g. 42-49mm, 40-46mm)
      const inRange = spec.ranges.some(([min, max]) => targetSize >= min && targetSize <= max);
      if (inRange) return true;

      if (groupKey === "strap") {
        // Apple Watch bands share 38/40/41/42mm lug (small) and 44/45/46/49mm lug (large)
        const specSmall = Array.from(spec.sizes).some((s) => s <= 42);
        const specLarge = Array.from(spec.sizes).some((s) => s >= 44);
        if (target.bandGroup === "small") return specSmall;
        if (target.bandGroup === "large") return specLarge;
      }

      // Watch case/bumper/screen protector requires exact millimeter match
      return spec.sizes.has(targetSize);
    }

    // If spec has no numeric size but mentions ULTRA vs SE/SERIES
    const mentionsUltra = /\bULTRA\b/.test(`${nameUpper} ${compatUpper}`);
    if (mentionsUltra && !target.isUltra && target.sizeMm !== 49) {
      return false;
    }
  }

  // If Watch Case or Strap has neither Watch size nor Watch mention at all, reject
  if (groupKey === "strap" || groupKey === "casing") {
    const hasWatchSignal =
      /\b(WATCH|AW\b|SPORT\s*BAND|SPORT\s*LOOP|MILANESE)\b/.test(`${nameUpper} ${compatUpper}`);
    return hasWatchSignal;
  }

  return true;
}

function matchesIpadAccessory(
  item: NormalizedAccessorySource,
  deviceName: string,
  groupKey: string
): boolean {
  const target = parseIpadTarget(deviceName);
  const textUpper = `${item.name} ${
    isGenericCompatibilityLabel(item.compatibility) ? "" : item.compatibility
  }`.toUpperCase();

  // Reject items built for non-iPad devices
  if (/\b(IPHONE|IP1[1-9]|MACBOOK|MBK|MBA|MBP|MBN|APPLE\s*WATCH|40MM|42MM|46MM|49MM)\b/.test(item.name.toUpperCase())) {
    return false;
  }

  if (groupKey === "apple_pencil") {
    const isPencil1 = /\b1ST\s*GEN\b|\bGEN\s*1\b/.test(textUpper);
    const isPencilPro = /\bPENCIL\s*PRO\b/.test(textUpper);
    if (isPencil1) {
      return target.family === "base" || !target.family;
    }
    if (isPencilPro) {
      return target.family !== "base";
    }
    return true;
  }

  const isDeviceFitCategory =
    groupKey === "casing_cover" ||
    groupKey === "screen_protector" ||
    groupKey === "magic_keyboard";
  if (!isDeviceFitCategory) return true;

  // Reject desktop Mac Magic Keyboard
  if (groupKey === "magic_keyboard" && /\bTOUCH\s*ID\b|\bNUM\s*KEY\b|\bFOLDABLE\b/.test(item.name.toUpperCase())) {
    return false;
  }

  // Require iPad reference for device-fit categories
  if (!/\bIPAD\b|\bPAPERLIKE\b|\bSMART\s*FOLIO\b|\bCOMBO\s*TOUCH\b/.test(textUpper)) {
    return false;
  }

  const itemUpper = item.name.toUpperCase();
  const itemHasMini = /\bMINI\b/.test(itemUpper);
  const itemHasAir = /\bAIR\b/.test(itemUpper);
  const itemHasPro = /\bPRO\b/.test(itemUpper);
  const itemHasLegacyGen = /\bIPAD\s*(9|10TH)\b|\b10TH\s*GEN\b|\b9TH\s*GEN\b/.test(itemUpper);

  // Extract explicit screen sizes from accessory name (or compat if name has none)
  const extractSizes = (src: string) =>
    Array.from(src.matchAll(/\b(7\.9|8\.3|10\.2|10\.5|10\.9|11|12\.9|12|13)(?=\s*(?:["”']|INCH|\/|\s|$))/g)).map(
      (m) => (m[1] === "12" ? "12.9" : m[1])
    );
  const nameSizes = extractSizes(itemUpper);
  const compatSizes = extractSizes(
    isGenericCompatibilityLabel(item.compatibility) ? "" : item.compatibility.toUpperCase()
  );
  const itemSizes = nameSizes.length > 0 ? nameSizes : compatSizes;

  if (target.family) {
    if (itemHasMini && target.family !== "mini") return false;
    if (target.family === "mini" && (itemHasAir || itemHasPro || itemHasLegacyGen)) return false;
    if (itemHasLegacyGen && target.family !== "base") return false;
    if (itemHasAir && !itemHasPro && target.family !== "air") return false;
    if (itemHasPro && !itemHasAir && target.family !== "pro") return false;
  }

  if (target.sizeInches && itemSizes.length > 0) {
    const normalizedTargetSize = target.sizeInches === "12.9" ? "13" : target.sizeInches;
    const normalizedItemSizes = itemSizes.map((s) => (s === "12.9" ? "13" : s));
    if (
      !itemSizes.includes(target.sizeInches) &&
      !normalizedItemSizes.includes(normalizedTargetSize)
    ) {
      return false;
    }
  }

  return true;
}

function matchesMacbookAccessory(
  item: NormalizedAccessorySource,
  deviceName: string,
  groupKey: string
): boolean {
  const target = parseMacbookTarget(deviceName);
  const itemUpper = item.name.toUpperCase();
  const compatUpper = isGenericCompatibilityLabel(item.compatibility)
    ? ""
    : item.compatibility.toUpperCase();
  const combined = `${itemUpper} ${compatUpper}`;

  // Exclude non-MacBook hardware items
  if (/\b(IPHONE|IP1[1-9]|IPAD|APPLE\s*WATCH|AIRPODS\s*PRO)\b/.test(itemUpper) && groupKey !== "airpods") {
    if (groupKey === "sleeve" || groupKey === "screen_protector" || groupKey === "tas") {
      return false;
    }
  }
  if (/\bMAGSAFE\s*2\b/.test(itemUpper)) return false;

  if (groupKey === "sleeve" || groupKey === "screen_protector" || groupKey === "tas") {
    const itemIsNeo = /\bNEO\b|\bMBN\b|\bM-NEO\b/.test(itemUpper);
    if (itemIsNeo && target.family && target.family !== "neo") {
      return false;
    }

    if (groupKey === "screen_protector") {
      // Screen protector must match MacBook family & exact size when specified
      const itemIsAir = /\bAIR\b|\bMBA\b/.test(itemUpper);
      const itemIsPro = /\bPRO\b|\bMBP\b/.test(itemUpper);
      if (target.family === "neo" && (itemIsAir || itemIsPro)) return false;
      if (target.family === "air" && (itemIsNeo || (itemIsPro && !itemIsAir))) return false;
      if (target.family === "pro" && (itemIsNeo || (itemIsAir && !itemIsPro))) return false;

      const screenSizes = Array.from(
        combined.matchAll(/\b(13\.6|13\.3|13\.0|13|14\.2|14|15\.3|15|16\.2|16)(?=\s*(?:["”']|INCH|\/|-|,|\s|$))/g)
      ).map((m) => {
        const s = m[1];
        if (s === "13.0" || s === "13.3") return "13";
        if (s === "14.2") return "14";
        if (s === "15.3") return "15";
        if (s === "16.2" || s === "16,2") return "16";
        return s;
      });
      if (target.sizeInches && screenSizes.length > 0) {
        if (target.sizeInches === "13.6") {
          return screenSizes.includes("13.6");
        }
        return screenSizes.includes(target.sizeInches);
      }
    }

    // Sleeve & Tas size ranges: e.g., 13"-14", 14"-16", 14, 13
    const rangeMatch = combined.match(/\b(13|14|15|16)\s*["”']?\s*[-–\/]\s*(13|14|15|16)\s*["”']?\b/);
    const singleSizes = Array.from(
      itemUpper.matchAll(/\b(13|14|15|16)(?=\s*(?:["”']|INCH|\s|$|-))/g)
    ).map((m) => Number(m[1]));

    const targetNum = target.sizeInches ? Math.floor(Number(target.sizeInches)) : undefined;
    if (targetNum) {
      if (rangeMatch) {
        const min = Math.min(Number(rangeMatch[1]), Number(rangeMatch[2]));
        const max = Math.max(Number(rangeMatch[1]), Number(rangeMatch[2]));
        if (targetNum < min || targetNum > max) return false;
      } else if (singleSizes.length > 0) {
        // A 14" sleeve comfortably fits 13"/13.6"/14"; a 13" sleeve does NOT fit 15"/16"; a 16" item fits 15"/16"
        const maxSleeveSize = Math.max(...singleSizes);
        const minSleeveSize = Math.min(...singleSizes);
        if (targetNum > maxSleeveSize) return false;
        if (groupKey === "sleeve" && targetNum < minSleeveSize - 1) return false;
      }
    }
  }

  return true;
}

function matchesAirpodsMainAccessory(
  item: NormalizedAccessorySource,
  deviceName: string,
  groupKey: string
): boolean {
  if (groupKey !== "casing") return true;
  const devUpper = String(deviceName || "").toUpperCase();
  const itemUpper = item.name.toUpperCase();

  const devIsPro = /\bPRO\b/.test(devUpper);
  const devIsMax = /\bMAX\b/.test(devUpper);
  const devIs4 = /\bAIRPODS\s*4\b|\bAP4\b/.test(devUpper);

  const itemIsPro = /\bPRO\b|\bAPP\s*[23]\b/.test(itemUpper);
  const itemIsMax = /\bMAX\b/.test(itemUpper);
  const itemIs4 = /\bAIRPODS\s*4\b|\bAP\s*4\b|\bAP4\b/.test(itemUpper);

  if (devIsPro && (itemIsMax || itemIs4) && !itemIsPro) return false;
  if (devIs4 && (itemIsPro || itemIsMax) && !itemIs4) return false;
  if (devIsMax && (itemIsPro || itemIs4) && !itemIsMax) return false;

  return /\b(AIRPODS|APP\s*[23]|AP\s*4|AP4)\b/.test(itemUpper);
}

/**
 * Public strict device-compatibility predicate exported for unit tests and bundling engine.
 */
export function doesAccessoryMatchDevice(
  item: { name: string; compatibility?: string; rawCategory?: string; sku?: string },
  lob: AppleLobCategory,
  deviceName: string,
  groupKey = "casing"
): boolean {
  const normalized: NormalizedAccessorySource = {
    id: item.sku || item.name,
    sku: item.sku || "",
    brand: "",
    name: String(item.name || ""),
    rawCategory: String(item.rawCategory || ""),
    normCategory: "",
    compatibility: String(item.compatibility || "Universal Apple"),
    price: 1,
    normalPrice: 1,
    isBestSeller: false,
  };

  if (groupKey === "airpods") return true;

  if (lob === "iPhone") return matchesIphoneAccessory(normalized, deviceName, groupKey);
  if (lob === "Apple Watch") return matchesWatchAccessory(normalized, deviceName, groupKey);
  if (lob === "iPad") return matchesIpadAccessory(normalized, deviceName, groupKey);
  if (lob === "MacBook") return matchesMacbookAccessory(normalized, deviceName, groupKey);
  return matchesAirpodsMainAccessory(normalized, deviceName, groupKey);
}

/**
 * Resolves 12, 18, and 24-month Qoala options matched to device price tier,
 * with 24 months always marked as the primary recommended option.
 */
export function resolveQoalaOptionsForPrice(
  devicePrice: number,
  qoalaTiers: any[] = []
): {
  recommended24: EssentialQoalaOption;
  option12: EssentialQoalaOption;
  option18: EssentialQoalaOption;
  options: EssentialQoalaOption[];
} {
  const safePrice = Math.max(0, Number(devicePrice || 0));
  const safeTiers = Array.isArray(qoalaTiers)
    ? qoalaTiers.filter((q) => q && typeof q === "object")
    : [];

  const fallbackTable: Array<[number, string, number, number, number, string]> = [
    [3000000, "KLABRONZE", 200000, 250000, 280000, "Rp 0 – Rp 3.000.000"],
    [5000000, "KLASILVER", 350000, 435000, 490000, "Rp 3.000.001 – Rp 5.000.000"],
    [10000000, "KLAGOLD", 500000, 625000, 700000, "Rp 5.000.001 – Rp 10.000.000"],
    [20000000, "KLAEMERALD", 940000, 1175000, 1315000, "Rp 10.000.001 – Rp 20.000.000"],
    [25000000, "KLADIAMOND", 1410000, 1760000, 1975000, "Rp 20.000.001 – Rp 25.000.000"],
    [35000000, "KLAPLATINUM", 1890000, 2360000, 2645000, "Rp 25.000.001 – Rp 35.000.000"],
    [50000000, "KLATITANIUM", 2670000, 3335000, 3735000, "Rp 35.000.001 – Rp 50.000.000"],
    [999999999, "KLAVVIP", 3620000, 4525000, 5065000, "> Rp 50.000.000"],
  ];

  const foundFallback =
    fallbackTable.find(([max]) => safePrice <= max) ||
    fallbackTable[fallbackTable.length - 1];

  if (safeTiers.length > 0) {
    const sorted = [...safeTiers].sort(
      (a, b) => Number(a.Min_Harga ?? a.minHargaDevice ?? 0) - Number(b.Min_Harga ?? b.minHargaDevice ?? 0)
    );
    const matched =
      sorted.find((q) => {
        const min = Number(q.Min_Harga ?? q.minHargaDevice ?? 0);
        const max = Number(q.Max_Harga ?? q.maxHargaDevice ?? 999999999);
        return safePrice >= min && safePrice <= max;
      }) || sorted[sorted.length - 1];

    const code = String(
      matched?.Kode_Tier ?? matched?.kodePaket ?? matched?.qoalaId ?? foundFallback[1]
    );
    const matchedFallback =
      fallbackTable.find((f) => f[1] === code.toUpperCase()) || foundFallback;

    const premi24 =
      Number(matched?.Premi_24_Bln ?? matched?.premi24Bulan ?? 0) || matchedFallback[4];
    const premi18 =
      Number(matched?.Premi_18_Bln ?? matched?.premi18Bulan ?? 0) ||
      matchedFallback[3] ||
      Math.round(premi24 * 0.89);
    const premi12 =
      Number(matched?.Premi_12_Bln ?? matched?.premi12Bulan ?? 0) ||
      matchedFallback[2] ||
      Math.round(premi24 * 0.71);

    const min = Number(matched?.Min_Harga ?? matched?.minHargaDevice ?? 0);
    const max = Number(matched?.Max_Harga ?? matched?.maxHargaDevice ?? 0);
    const rangeLabel =
      max > 0
        ? `Rp ${min.toLocaleString("id-ID")} – Rp ${max.toLocaleString("id-ID")}`
        : `Tier ${code}`;
    const baseCoverage = String(
      matched?.Cakupan || "Full Protection: Layar pecah, cairan & kehilangan"
    );

    const option12: EssentialQoalaOption = {
      sku: String(matched?.SKU_12_Bln || `${code}-12M`),
      tierCode: code,
      name: `Proteksi Qoala ${code} (12 Bulan)`,
      duration: 12,
      price: premi12,
      rangeLabel,
      coverage: `${baseCoverage} (12 Bulan)`,
      isRecommended: false,
    };
    const option18: EssentialQoalaOption = {
      sku: String(matched?.SKU_18_Bln || `${code}-18M`),
      tierCode: code,
      name: `Proteksi Qoala ${code} (18 Bulan)`,
      duration: 18,
      price: premi18,
      rangeLabel,
      coverage: `${baseCoverage} (18 Bulan)`,
      isRecommended: false,
    };
    const recommended24: EssentialQoalaOption = {
      sku: String(matched?.SKU_24_Bln || `${code}-24M`),
      tierCode: code,
      name: `Proteksi Qoala ${code} (24 Bulan)`,
      duration: 24,
      price: premi24,
      rangeLabel,
      coverage: `${baseCoverage} (24 Bulan)`,
      isRecommended: true,
    };

    return {
      recommended24,
      option12,
      option18,
      options: [option12, option18, recommended24],
    };
  }

  const coverageBase = "Full Protection: Layar pecah, cairan & kerusakan tidak terduga";
  const option12: EssentialQoalaOption = {
    sku: `${foundFallback[1]}-12M`,
    tierCode: foundFallback[1],
    name: `Proteksi Qoala ${foundFallback[1]} (12 Bulan)`,
    duration: 12,
    price: foundFallback[2],
    rangeLabel: foundFallback[5],
    coverage: `${coverageBase} (12 Bulan)`,
    isRecommended: false,
  };
  const option18: EssentialQoalaOption = {
    sku: `${foundFallback[1]}-18M`,
    tierCode: foundFallback[1],
    name: `Proteksi Qoala ${foundFallback[1]} (18 Bulan)`,
    duration: 18,
    price: foundFallback[3],
    rangeLabel: foundFallback[5],
    coverage: `${coverageBase} (18 Bulan)`,
    isRecommended: false,
  };
  const recommended24: EssentialQoalaOption = {
    sku: `${foundFallback[1]}-24M`,
    tierCode: foundFallback[1],
    name: `Proteksi Qoala ${foundFallback[1]} (24 Bulan)`,
    duration: 24,
    price: foundFallback[4],
    rangeLabel: foundFallback[5],
    coverage: `${coverageBase} (24 Bulan)`,
    isRecommended: true,
  };

  return {
    recommended24,
    option12,
    option18,
    options: [option12, option18, recommended24],
  };
}

/**
 * Resolves 1 primary Qoala option prioritizing 24 months matched to device price tier.
 */
export function resolveQoala24TierOption(
  devicePrice: number,
  qoalaTiers: any[] = []
): EssentialQoalaOption {
  return resolveQoalaOptionsForPrice(devicePrice, qoalaTiers).recommended24;
}

interface CategoryRule {
  key: string;
  label: string;
  description: string;
  matcher: (item: NormalizedAccessorySource) => boolean;
  excludeMatcher?: (item: NormalizedAccessorySource) => boolean;
}

export function isAppleBrandAccessory(brandRaw: string | undefined | null): boolean {
  const normalized = String(brandRaw || "").trim().toUpperCase();
  return normalized === "APPLE" || normalized === "APPLE ORIGINAL";
}

export function isAppleAirPodsAudioUnit(item: {
  brand?: string;
  name?: string;
  rawCategory?: string;
}): boolean {
  if (!isAppleBrandAccessory(item.brand)) return false;
  const name = String(item.name || "").trim();
  const rawCat = String(item.rawCategory || "").trim();
  if (!/\bAIRPODS\b/i.test(name)) return false;

  // Strip legitimate unit suffixes like "(USB-C Charging Case)" / "Wireless Charging Case" before excluding cases/accessories
  const sanitized = `${rawCat} ${name}`.replace(
    /(?:USB-?C|WIRELESS|MAGSAFE|LIGHTNING)?\s*CHARGING\s*CASE/gi,
    " "
  );

  if (
    /\b(CASE|CASING|COVER|PROTECTIVE|SILICONE|LEATHER|ARMOR|SHELL|ELEMENTPROOF|KEYCHAIN|CARABINER|LANYARD|STRAP|CLEAN|CLEANING|KIT|GUARDIAN|EARHOOK|EARTIP|EAR\s*TIP|TIP|POUCH|BAG|CABLE|KABEL|CHARGER|ADAPTER|STAND|DOCK|SKIN|PROTECTOR|EARPODS|TWS|EARBUDS)\b/i.test(
      sanitized
    )
  ) {
    return false;
  }

  return /\bAIRPODS\b/i.test(name);
}

export function getBundlingBrandPriorityRank(brand: string, isBestSeller: boolean): number {
  const b = String(brand || "").trim();
  if (isAppleBrandAccessory(b)) return 0;
  const isMutuall = /\bMUTU(?:A?LL|RAL)\b/i.test(b);
  if (isMutuall && isBestSeller) return 1;
  const isIbacks = /\bIBACKS\b/i.test(b);
  if (isIbacks && isBestSeller) return 2;
  if (isBestSeller) return 3;
  if (isMutuall || isIbacks) return 4;
  return 5;
}

/**
 * Picks up to `limit` compatible, IN-STOCK accessories strictly from `pool`.
 * Ranking order (Revisi 10):
 * 1. Brand Apple (official Apple accessories)
 * 2. Brand Mutuall / Mutural with BEST SELLER label
 * 3. Brand Ibacks with BEST SELLER label
 * 4. Other compatible accessories (BEST SELLER first, then preferredTerms & price)
 * Never pads or backfills with out-of-stock or wrong-device fallback items.
 */
function pickMultiOptions(
  pool: NormalizedAccessorySource[],
  rule: CategoryRule,
  lob: AppleLobCategory,
  deviceName: string,
  preferredTerms: RegExp | null,
  limit = 3
): EssentialAccessoryOption[] {
  const matched = pool.filter((item) => {
    if (rule.excludeMatcher && rule.excludeMatcher(item)) return false;
    if (!rule.matcher(item)) return false;
    return doesAccessoryMatchDevice(item, lob, deviceName, rule.key);
  });

  if (matched.length === 0) return [];

  const sorted = [...matched].sort((a, b) => {
    const rankA = getBundlingBrandPriorityRank(a.brand, a.isBestSeller);
    const rankB = getBundlingBrandPriorityRank(b.brand, b.isBestSeller);
    if (rankA !== rankB) return rankA - rankB;
    if (a.isBestSeller !== b.isBestSeller) return a.isBestSeller ? -1 : 1;
    const aPref = preferredTerms && preferredTerms.test(`${a.name} ${a.compatibility}`) ? 1 : 0;
    const bPref = preferredTerms && preferredTerms.test(`${b.name} ${b.compatibility}`) ? 1 : 0;
    if (aPref !== bPref) return bPref - aPref;
    return a.price - b.price;
  });

  const toOption = (item: NormalizedAccessorySource): EssentialAccessoryOption => ({
    sku: item.sku,
    brand: item.brand,
    name: item.name,
    price: item.price,
    normalPrice: item.normalPrice,
    isBestSeller: item.isBestSeller,
    categoryLabel: rule.label,
    tierLabel: item.rawCategory,
  });

  const picked: EssentialAccessoryOption[] = [];
  const usedSkus = new Set<string>();
  const usedNames = new Set<string>();

  // Pass 1: prioritize diverse brands/models
  for (const item of sorted) {
    const key = `${item.brand.toLowerCase()}::${item.name.toLowerCase().slice(0, 28)}`;
    if (usedNames.has(key)) continue;
    usedNames.add(key);
    usedSkus.add(item.sku.toUpperCase());
    picked.push(toOption(item));
    if (picked.length >= limit) break;
  }

  // Pass 2: if still < limit, allow additional color/finish variants strictly from the SAME compatible in-stock list
  if (picked.length < limit) {
    for (const item of sorted) {
      if (picked.length >= limit) break;
      const skuKey = item.sku.toUpperCase();
      if (usedSkus.has(skuKey)) continue;
      usedSkus.add(skuKey);
      picked.push(toOption(item));
    }
  }

  // Pass 3: Mandatory Apple product inclusion if available in compatible stock
  if (rule.key !== "airpods" && limit > 0) {
    const hasApplePicked = picked.some((opt) => isAppleBrandAccessory(opt.brand));
    if (!hasApplePicked) {
      const topAppleItem = sorted.find((item) => isAppleBrandAccessory(item.brand));
      if (topAppleItem) {
        const appleOption = toOption(topAppleItem);
        if (picked.length < limit) {
          picked.push(appleOption);
        } else {
          picked[picked.length - 1] = appleOption;
        }
      }
    }
  }

  return picked.slice(0, limit);
}

function getAirPodsGroup(
  pool: NormalizedAccessorySource[],
  lob: AppleLobCategory,
  deviceName: string
): EssentialBundlingGroup {
  const airpodsRule: CategoryRule = {
    key: "airpods",
    label: "AirPods (Apple Ekosistem)",
    description: "Unit audio resmi AirPods Apple untuk melengkapi ekosistem perangkat",
    matcher: (a) => isAppleAirPodsAudioUnit(a),
  };
  return {
    key: airpodsRule.key,
    label: airpodsRule.label,
    description: airpodsRule.description,
    options: pickMultiOptions(
      pool,
      airpodsRule,
      lob,
      deviceName,
      /(ANC|PRO\s*3|AIRPODS\s*4|AIRPODS\s*5)/i,
      4
    ),
  };
}

function getRulesForLob(
  lob: AppleLobCategory,
  isPro: boolean,
  deviceName: string
): { rules: CategoryRule[]; preferred: RegExp | null } {
  const modelMatch = deviceName.match(
    /\b(15|16e|16|17e|17|18|air|ipad|pro|mini|macbook|watch|40|42|44|46|49)/gi
  );
  const preferred = modelMatch ? new RegExp(modelMatch.slice(0, 3).join("|"), "i") : null;

  if (lob === "iPhone") {
    return {
      preferred,
      rules: [
        {
          key: "casing",
          label: "Casing",
          description: isPro
            ? "Opsi Casing Tier 4–6 (MagSafe, Raised Camera Guard & Official Apple)"
            : "Opsi Casing Tier 1–3 (Clear Anti-Yellowing & MagSafe Essential)",
          matcher: (a) =>
            /\b(case|casing|bumper|crystal\s*palace|combat|airsuit|iridescia|milan\s*snap|santa\s*cruz|arc\s*pulse|flexquartz|evocrystal|airclear|clearvue|krystallo|pureguard|russel|abalon|stand\s*frame|magcase)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) &&
            !/\b(ipad|macbook|mac\b|watch|airpods|app\s*\d|pencil|sleeve|folio|laptop|tablet|wallet|card\s*hold|stylus|plushie|airtag|guardian)\b|13"|14"|15"|16"/i.test(
              `${a.rawCategory} ${a.name} ${a.compatibility}`
            ),
        },
        {
          key: "adapter",
          label: "Power Adapter",
          description: "Adaptor fast charging USB-C aman untuk Battery Health",
          matcher: (a) =>
            (/\b(charger|power adapter|wall charger)\b/i.test(`${a.rawCategory} ${a.name}`) ||
              (/\badapter\b/i.test(a.name) &&
                /\b(20w|25w|30w|35w|40w|45w|65w|gan|pd|wall)\b/i.test(a.name))) &&
            !/\b(watch|car|female|male|otg|usb\s*3\.0|wireless stand|magsafe|70w|85w|96w|140w|cable|stand\s*dock|3in1)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ),
        },
        {
          key: "screen_protector",
          label: "Screen Protector",
          description: "Tempered glass & anti-reflective langsung pasang di toko",
          matcher: (a) =>
            /\b(screen|front screen|frontscreen|tempered|tmprd|glass|fender)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) &&
            !/\b(ipad|macbook|mbk|mba|mbp|mbn|watch|lens|camlens|camera|backscreen|wipes|cleaning)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ),
        },
        {
          key: "lens_protector",
          label: "Lens Protector",
          description: "Pelindung khusus modul lensa kamera iPhone",
          matcher: (a) =>
            /\b(lens|camlens|camera\s*glass|camera\s*len|hoops|optix|aluguard|frameguard|backscreen)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\b(wipes|cleaning|case|casing)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "powerbank",
          label: "Powerbank",
          description: "MagSafe wireless & USB-C PD fast powerbank untuk mobilitas",
          matcher: (a) =>
            /\b(powerbank|power\s*bank|magsafe\s*battery)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "buds_earpods",
          label: "Buds / Earpods",
          description: "EarPods USB-C & wireless earbuds alternatif harian",
          matcher: (a) =>
            /\b(earphone|earphones|earpods|buds|audio|tws)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\bairpods\b/i.test(a.name),
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Kabel USB-C, MagSafe Wallet, Crossbody Strap & MagSafe Charger",
          matcher: (a) =>
            /\b(power & cable|wallet|card\s*hold|crossbody|lanyard|wrist\s*strap|standing|magsafe\s*charger|usb-c\s*(?:charge\s*)?cable|c\s*to\s*c|braided\s*cable|lightning\s*cable)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) &&
            !/\b(macbook|watch|magsafe\s*3|magsafe\s*2|hdmi|hub|converter|multiport|iphone\s*duo|powerbank|power\s*bank)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ),
        },
      ],
    };
  }

  if (lob === "Apple Watch") {
    return {
      preferred,
      rules: [
        {
          key: "strap",
          label: "Strap",
          description: "Pilihan Sport Band, Milanese & Rugged Strap untuk Apple Watch",
          matcher: (a) =>
            /\b(band|bands|watch band|strap)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\b(crossbody|lanyard|wrist\s*strap)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "casing",
          label: "Casing",
          description: "Bumper & pelindung bodi Apple Watch anti-bentur",
          matcher: (a) =>
            /\b(case|casing|bumper)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(watch|40mm|41mm|42mm|44mm|45mm|46mm|49mm)\b/i.test(
              `${a.name} ${a.compatibility}`
            ),
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Watch Screen Protector, Magnetic Fast Charger & Travel Powerbank",
          matcher: (a) =>
            /\b(watch)\b/i.test(`${a.name} ${a.compatibility}`) &&
            /\b(charger|screen|glass|protector|powerbank|cable)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ),
        },
      ],
    };
  }

  if (lob === "MacBook") {
    return {
      preferred,
      rules: [
        {
          key: "sleeve",
          label: "Sleeve",
          description: "Sleeve pelindung MacBook anti-baret & tahan cipratan air",
          matcher: (a) => /\b(sleeve|vero\s*macbook)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "tas",
          label: "Tas",
          description: "Laptop backpack & messenger bag dengan kompartemen empuk",
          matcher: (a) =>
            /\b(bags|bag|backpack|briefcase)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\bsleeve\b/i.test(a.name),
        },
        {
          key: "screen_protector",
          label: "Screen Protector",
          description: "Anti-glare & privacy magnetic filter untuk layar Retina MacBook",
          matcher: (a) =>
            /\b(screen|front screen|frontscreen)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(macbook|mbk|mba|mbp|mbn|mac)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "adapter",
          label: "Adapter",
          description: "Power adapter USB-C high-wattage & MagSafe MacBook",
          matcher: (a) =>
            /\b(charger|adapter|power)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(30w|35w|45w|65w|67w|70w|96w|100w|120w|140w|gan|macbook)\b/i.test(a.name) &&
            !/\b(magsafe\s*2|watch|cable|converter)\b/i.test(a.name),
        },
        {
          key: "converter",
          label: "Converter",
          description: "USB-C Multiport Hub (HDMI, USB-A, SD Card & Gigabit LAN)",
          matcher: (a) =>
            /\b(connector|hub|converter|dongle|multiport)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\b(cable|kabel|magsafe\s*charger|watch|3\.5\s*mm|lightning)\b/i.test(a.name),
        },
        {
          key: "memory_eksternal",
          label: "Memory Eksternal",
          description: "SSD eksternal berkecepatan tinggi USB-C untuk backup Time Machine",
          matcher: (a) => /\b(memory|storage|ssd|flash|portable\s*drive)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "powerbank",
          label: "Powerbank",
          description: "Powerbank PD 65W–140W mampu mengisi ulang MacBook saat bepergian",
          matcher: (a) => /\b(powerbank|power\s*bank)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "buds_earpods",
          label: "Buds / Earpods",
          description: "Headphone & earbuds untuk meeting online dan editing audio",
          matcher: (a) =>
            /\b(earphone|earphones|headphone|headphones|audio)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\bairpods\b/i.test(a.name),
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Magic Mouse, Magic Keyboard, Trackpad & Ergonomic Stand",
          matcher: (a) =>
            /\b(mouse|keyboard|trackpad|stand|standing)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\b(ipad|folio\s*10th|foldable)\b/i.test(a.name),
        },
      ],
    };
  }

  if (lob === "iPad") {
    return {
      preferred,
      rules: [
        {
          key: "casing_cover",
          label: "Casing / Cover",
          description: "Smart Folio & Flip Cover dengan slot Apple Pencil",
          matcher: (a) =>
            /\b(case|casing|folio|cover|cvr|cam\s*click)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(ipad)\b/i.test(`${a.name} ${a.compatibility}`) &&
            !/\b(keyboard|tempered|glass|screen)\b/i.test(a.name),
        },
        {
          key: "screen_protector",
          label: "Screen Protector",
          description: "Tempered glass & Paperlike matte untuk menulis dengan Apple Pencil",
          matcher: (a) =>
            /\b(screen|front screen|frontscreen|paperlike|tempered|tmprd)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && /\bipad\b/i.test(`${a.name} ${a.compatibility}`),
        },
        {
          key: "magic_keyboard",
          label: "Magic Keyboard",
          description: "Keyboard + Trackpad untuk mengubah iPad menjadi pengganti laptop",
          matcher: (a) =>
            /\bkeyboard\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(magic|ipad|folio|combo\s*touch)\b/i.test(`${a.name} ${a.compatibility}`),
        },
        {
          key: "apple_pencil",
          label: "Apple Pencil",
          description: "Stylus resmi Apple dengan latensi ultra-rendah & squeeze gesture",
          matcher: (a) => /\b(stylus|pencil)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "adapter",
          label: "Adapter",
          description: "Power adapter USB-C untuk pengisian cepat iPad",
          matcher: (a) =>
            /\b(charger|adapter|wall charger)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\b(watch|magsafe|cable|85w|140w|multiport|headphone|3\.5\s*mm|stand\s*dock)\b/i.test(
              a.name
            ),
        },
        {
          key: "converter",
          label: "Converter",
          description: "USB-C Hub HDMI, Flash Drive & SD Card Reader untuk iPadOS",
          matcher: (a) =>
            /\b(connector|hub|converter|multiport)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\b(cable|kabel|magsafe|watch|lightning)\b/i.test(a.name),
        },
        {
          key: "memory_eksternal",
          label: "Memory Eksternal",
          description: "SSD / USB-C Flash Drive untuk file video ProRes & proyek desain besar",
          matcher: (a) => /\b(memory|storage|ssd|flash|portable\s*drive)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "powerbank",
          label: "Powerbank",
          description: "Powerbank USB-C PD 30W+ untuk produktivitas iPad seharian",
          matcher: (a) => /\b(powerbank|power\s*bank)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
        {
          key: "buds_earpods",
          label: "Buds / Earpods",
          description: "EarPods USB-C & wireless audio pendukung iPad",
          matcher: (a) =>
            /\b(earphone|earphones|earpods|audio|tws)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\bairpods\b/i.test(a.name),
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Magnetic iPad Stand & Kabel USB-C braided ekstra panjang",
          matcher: (a) => /\b(stand|standing)\b/i.test(`${a.rawCategory} ${a.name}`),
        },
      ],
    };
  }

  // AirPods sebagai unit utama
  return {
    preferred,
    rules: [
      {
        key: "casing",
        label: "Casing AirPods",
        description: "Pelindung charging case MagSafe dengan carabiner anti-jatuh",
        matcher: (a) =>
          /\b(airpods|app\s*[23]|ap\s*4|ap4)\b/i.test(`${a.name} ${a.compatibility}`) &&
          /\b(case|casing|armor|silicone|carabiner|guardian)\b/i.test(
            `${a.rawCategory} ${a.name}`
          ),
      },
      {
        key: "other_support",
        label: "Aksesoris Pendukung Lainnya",
        description: "MagSafe Wireless Charger, Kabel USB-C & Cleaning Kit",
        matcher: (a) =>
          /\b(magsafe\s*charger|usb-c.*cable|c\s*to\s*c|aircare|cleaning)\b/i.test(
            `${a.rawCategory} ${a.name}`
          ),
      },
    ],
  };
}

/**
 * Membangun rekomendasi Essential Bundling lengkap per LOB:
 * - Selalu 1 pilihan Proteksi Qoala prioritas 24 Bulan sesuai tier harga unit
 * - Setiap kategori hanya menampilkan opsi aksesoris yang benar-benar cocok dengan unit device & tersedia stoknya (tanpa fallback palsu)
 * - Jika stok untuk sebuah kategori < 3 opsi, tampilkan yang ada stoknya saja; jika 0 stok, kategori tidak dimunculkan
 */
export function buildEssentialBundlingPlan(params: {
  lob: AppleLobCategory | string;
  deviceName: string;
  devicePrice: number;
  segment?: SegmenTarget;
  accessories: any[];
  qoalaTiers: any[];
  sohQtyBySku?: Map<string, number>;
}): EssentialBundlingPlan {
  const lob = normalizeAppleLob(String(params.lob || "iPhone"), params.deviceName);
  const resolvedLob: AppleLobCategory = lob === "Other" ? "iPhone" : lob;
  const devicePrice = Math.max(0, Number(params.devicePrice || 0));
  const segment: SegmenTarget =
    params.segment ||
    (/\b(PRO|MAX|ULTRA)\b/i.test(params.deviceName) ? "Pro/Flagship" : "Base/Entry");
  const isPro = segment === "Pro/Flagship";

  const qoalaResolved = resolveQoalaOptionsForPrice(devicePrice, params.qoalaTiers);
  const pool = normalizeSourceAccessories(params.accessories, params.sohQtyBySku);
  const { rules, preferred } = getRulesForLob(resolvedLob, isPro, params.deviceName);

  const groups: EssentialBundlingGroup[] = rules
    .map((rule) => ({
      key: rule.key,
      label: rule.label,
      description: rule.description,
      options: pickMultiOptions(pool, rule, resolvedLob, params.deviceName, preferred, 3),
    }))
    .filter((group) => group.options.length > 0);

  // Aturan Khusus AirPods: wajib muncul pada LOB iPhone, MacBook, iPad, Apple Watch bila stok AirPods tersedia
  if (
    resolvedLob === "iPhone" ||
    resolvedLob === "MacBook" ||
    resolvedLob === "iPad" ||
    resolvedLob === "Apple Watch"
  ) {
    const airpodsGroup = getAirPodsGroup(pool, resolvedLob, params.deviceName);
    if (airpodsGroup.options.length > 0) {
      groups.push(airpodsGroup);
    }
  }

  return {
    lob: resolvedLob,
    segment,
    deviceName: params.deviceName,
    devicePrice,
    qoala24: qoalaResolved.recommended24,
    qoalaOptions: qoalaResolved.options,
    groups,
  };
}

export interface CascadingAccessoryProduct {
  id: string;
  sku: string;
  category: string;
  brand: string;
  name: string;
  price: number;
  normalPrice: number;
  isBestSeller: boolean;
  raw: any;
}

export function normalizeAccessoriesForCascade(rawList: any[]): CascadingAccessoryProduct[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: CascadingAccessoryProduct[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const a = rawList[i];
    if (!a || typeof a !== "object") continue;
    const sku = String(a.SAP_Article ?? a.sku ?? a.Acc_ID ?? "").trim();
    const name = String(a.Nama_Produk ?? a.namaProduk ?? sku).trim();
    const brand = String(a.Merek ?? a.brand ?? "APPLE").trim() || "APPLE";
    const rawCat = String(a.Kategori_Aksesoris ?? a.kategori ?? "Aksesoris").trim();
    const price = Number(a.Harga_Promo ?? a.hargaAktif ?? a.Harga_Normal ?? a.hargaNormal ?? 0) || 0;
    const normalPrice = Number(a.Harga_Normal ?? a.hargaNormal ?? price) || price;
    if (!sku || !name || price <= 0) continue;
    const id = String(a.Acc_ID ?? sku);
    if (seen.has(sku.toUpperCase())) continue;
    seen.add(sku.toUpperCase());

    const labelBest = String(a.Label_Best_Seller ?? a.labelBestSeller ?? "").toUpperCase();
    const isBestSeller = a.isBestSeller === true || labelBest.includes("BEST");

    out.push({
      id,
      sku,
      category: normalizeAccessoryCategoryLabel(rawCat, name),
      brand,
      name,
      price,
      normalPrice,
      isBestSeller,
      raw: a,
    });
  }

  return out;
}

export function getCascadingCategories(items: CascadingAccessoryProduct[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }
  return Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, "id"));
}

export function getCascadingBrands(
  items: CascadingAccessoryProduct[],
  selectedCategory: string
): string[] {
  const filtered = selectedCategory
    ? items.filter((i) => i.category === selectedCategory)
    : items;
  const set = new Set(filtered.map((i) => i.brand).filter(Boolean));
  return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
}

export function getCascadingProducts(
  items: CascadingAccessoryProduct[],
  selectedCategory: string,
  selectedBrand: string
): CascadingAccessoryProduct[] {
  return items
    .filter((i) => {
      if (selectedCategory && i.category !== selectedCategory) return false;
      if (selectedBrand && i.brand !== selectedBrand) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.isBestSeller !== b.isBestSeller) return a.isBestSeller ? -1 : 1;
      return a.name.localeCompare(b.name, "id");
    });
}

/**
 * Mengembalikan seluruh aksesoris lintas kategori yang kompatibel dengan perangkat fokus dari tab Komparasi
 * (Casing, Power Adapter, Screen Protector, Lens Protector, Powerbank, Kabel/MagSafe, Audio/AirPods, dll.)
 * agar tidak hanya menampilkan Casing saja saat pencocokan nama model persis.
 */
export function resolveCompatibleAccessoriesForContext<
  T extends {
    sku?: string;
    SAP_Article?: string;
    brand?: string;
    Merek?: string;
    namaProduk?: string;
    Nama_Produk?: string;
    kategori?: string;
    Kategori_Aksesoris?: string;
    kompatibilitas?: string;
    Kompatibilitas_Segmen?: string;
    hargaNormal?: number;
    Harga_Normal?: number;
    hargaAktif?: number;
    Harga_Promo?: number;
    isBestSeller?: boolean;
    labelBestSeller?: string;
    Label_Best_Seller?: string;
    varian?: string;
  }
>(
  items: T[],
  ctx: FocusedDeviceContext | null | undefined,
  sohQtyBySku?: Map<string, number>
): {
  filtered: T[];
  matchedBy: "multi_category" | "none";
  matchedCategories: string[];
} {
  if (!ctx || !ctx.model || !Array.isArray(items) || items.length === 0) {
    return { filtered: items || [], matchedBy: "none", matchedCategories: [] };
  }

  const lobNorm = normalizeAppleLob(String(ctx.lob || "iPhone"), ctx.model);
  const resolvedLob: AppleLobCategory = lobNorm === "Other" ? "iPhone" : lobNorm;
  const isPro = /\b(PRO|MAX|ULTRA)\b/i.test(ctx.model);
  const { rules, preferred } = getRulesForLob(resolvedLob, isPro, ctx.model);
  const { exactPhrase, seriesPhrase } = extractFocusedSeriesQueries(ctx);

  const scored: { item: T; categoryLabel: string; rank: number; isBestSeller: boolean; isPref: boolean; price: number }[] = [];
  const seenSkus = new Set<string>();
  const enforceSohMap = sohQtyBySku instanceof Map && sohQtyBySku.size > 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== "object") continue;

    const sku = String(raw.SAP_Article ?? raw.sku ?? `IDX-${i}`).trim();
    const skuNorm = normalizeSkuKey(sku);
    if (enforceSohMap) {
      const avail =
        lookupSohQty(
          sohQtyBySku,
          sku,
          (raw as any).Barcode_EAN ?? (raw as any).barcode ?? (raw as any).ean
        ) ?? 0;
      if (avail <= 0) continue;
    }

    const brand = String(raw.Merek ?? raw.brand ?? "APPLE").trim() || "APPLE";
    const name = String(raw.Nama_Produk ?? raw.namaProduk ?? sku).trim();
    const rawCategory = String(raw.Kategori_Aksesoris ?? raw.kategori ?? "Aksesoris").trim();
    const compatibility = String(raw.Kompatibilitas_Segmen ?? raw.kompatibilitas ?? "Universal").trim();
    const price = Number(raw.Harga_Promo ?? raw.hargaAktif ?? raw.Harga_Normal ?? raw.hargaNormal ?? 0) || 0;
    const normalPrice = Number(raw.Harga_Normal ?? raw.hargaNormal ?? price) || price;
    const isBestSeller =
      raw.isBestSeller === true ||
      String(raw.Label_Best_Seller ?? raw.labelBestSeller ?? "")
        .toUpperCase()
        .includes("BEST");

    if (!name || price <= 0) continue;
    if (/\b(QOALA|PROTEKSI)\b/i.test(`${rawCategory} ${name}`)) continue;

    const normSrc: NormalizedAccessorySource = {
      id: sku,
      sku,
      brand,
      name,
      rawCategory,
      normCategory: normalizeAccessoryCategoryLabel(rawCategory, name),
      compatibility,
      price,
      normalPrice,
      isBestSeller,
    };

    let matchedRule: CategoryRule | null = null;
    for (const rule of rules) {
      if (rule.excludeMatcher && rule.excludeMatcher(normSrc)) continue;
      if (!rule.matcher(normSrc)) continue;
      if (doesAccessoryMatchDevice(normSrc, resolvedLob, ctx.model, rule.key)) {
        matchedRule = rule;
        break;
      }
    }

    const matchesAirPods =
      !matchedRule &&
      resolvedLob !== "AirPods" &&
      isAppleAirPodsAudioUnit(normSrc);

    const haystack = `${compatibility} ${name} ${raw.varian || ""} ${rawCategory}`.toLowerCase();
    const matchesExplicitDevice =
      !matchedRule &&
      !matchesAirPods &&
      ((exactPhrase && haystack.includes(exactPhrase)) ||
        (seriesPhrase && haystack.includes(seriesPhrase))) &&
      doesAccessoryMatchDevice(normSrc, resolvedLob, ctx.model);

    if (!matchedRule && !matchesAirPods && !matchesExplicitDevice) {
      continue;
    }

    const dedupKey = skuNorm || `idx-${i}`;
    if (seenSkus.has(dedupKey)) continue;
    seenSkus.add(dedupKey);

    const categoryLabel = matchedRule
      ? matchedRule.label
      : matchesAirPods
      ? "Audio / AirPods"
      : normSrc.normCategory;

    scored.push({
      item: raw,
      categoryLabel,
      rank: getBundlingBrandPriorityRank(brand, isBestSeller),
      isBestSeller,
      isPref: Boolean(preferred && preferred.test(`${name} ${compatibility}`)),
      price,
    });
  }

  if (scored.length === 0) {
    return { filtered: [], matchedBy: "none", matchedCategories: [] };
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.isBestSeller !== b.isBestSeller) return a.isBestSeller ? -1 : 1;
    if (a.isPref !== b.isPref) return a.isPref ? -1 : 1;
    return a.price - b.price;
  });

  const matchedCategories = Array.from(new Set(scored.map((s) => s.categoryLabel)));
  return {
    filtered: scored.map((s) => s.item),
    matchedBy: "multi_category",
    matchedCategories,
  };
}

export interface EssentialBundleCardCandidate {
  bundleId: string;
  bundleCategory: string;
  namaPaket: string;
  itemAksesoris: string;
  targetDevice: string;
  lobTarget?: string;
  segmentTarget?: string;
  sapArticleAksesoris: string;
  hargaPaketPromo: number;
  benefitPelanggan: string;
  brand?: string;
  isBestSeller?: boolean;
}

function inferBrandFromBundleCandidate(bundle: EssentialBundleCardCandidate): string {
  const explicit = String(bundle.brand || "").trim();
  if (explicit) return explicit;
  const text = `${bundle.namaPaket} ${bundle.itemAksesoris}`.trim();
  if (/\bAPPLE\b/i.test(text)) return "Apple Original";
  if (/\bMUTU(?:A?LL?|RALL?)\b/i.test(text)) return "Mutural";
  if (/\bIBACKS\b/i.test(text)) return "Ibacks";
  const firstWord = text.split(/\s+/)[0] || "";
  return firstWord;
}

function resolveBundleTargetLob(bundle: EssentialBundleCardCandidate): AppleLobCategory | "Universal" {
  const explicitLob = String(bundle.lobTarget || "").trim();
  const combined = `${explicitLob} ${bundle.targetDevice} ${bundle.namaPaket} ${bundle.itemAksesoris}`.toUpperCase();

  if (/\bUNIVERSAL\b|\bALL\s*APPLE\b/i.test(explicitLob || bundle.targetDevice)) {
    return "Universal";
  }
  if (/\bIPHONE\b/i.test(combined)) return "iPhone";
  if (/\bIPAD\b/i.test(combined)) return "iPad";
  if (/\bMACBOOK\b|\bMBK\b|\bMBA\b|\bMBP\b|\bMBN\b|\bMAC\s*SLEEVE\b/i.test(combined)) return "MacBook";
  if (/\bWATCH\b|\bSTRAP\b/i.test(combined)) return "Apple Watch";
  if (/\bAIRPODS\b/i.test(combined)) return "AirPods";

  if (explicitLob) {
    const norm = normalizeAppleLob(explicitLob, combined);
    if (norm !== "Other") return norm;
  }
  return "Universal";
}

export function doesEssentialBundleMatchContext(
  bundle: EssentialBundleCardCandidate,
  ctx: FocusedDeviceContext | null | undefined
): boolean {
  if (!ctx || !ctx.model) return true;

  const ctxLobNorm = normalizeAppleLob(String(ctx.lob || "iPhone"), ctx.model);
  const resolvedLob: AppleLobCategory = ctxLobNorm === "Other" ? "iPhone" : ctxLobNorm;
  const bundleLob = resolveBundleTargetLob(bundle);

  if (bundleLob !== "Universal" && bundleLob !== resolvedLob) {
    return false;
  }

  const deviceIsPro = /\b(PRO|MAX|ULTRA)\b/i.test(ctx.model);
  const segText = `${bundle.segmentTarget || ""} ${bundle.targetDevice || ""} ${bundle.bundleId || ""}`.toUpperCase();
  const bundleIsPro = /\bPRO\s*\/\s*FLAGSHIP\b|\bPRO\/FLAGSHIP\b|\bBND-PRO\b/i.test(segText);
  const bundleIsBase = /\bBASE\s*\/\s*ENTRY\b|\bBASE\/ENTRY\b|\bBND-BASE\b|\bBND-.*-ENTRY\b/i.test(segText);

  if (bundleIsPro && !deviceIsPro) {
    return false;
  }
  if (bundleIsBase && deviceIsPro) {
    // Base/Entry bundles (e.g. Base/Air casing or MacBook Neo/Air sleeve) target non-Pro devices
    return false;
  }

  // Size-range guard for MacBook sleeves/accessories (e.g., 13"-14" must not match 15"/16" MacBooks)
  if (resolvedLob === "MacBook") {
    const macTarget = parseMacbookTarget(ctx.model);
    const itemText = `${bundle.namaPaket} ${bundle.itemAksesoris}`.toUpperCase();
    const rangeMatch = itemText.match(/\b(13|14|15|16)\s*["”']?\s*[-–\/]\s*(13|14|15|16)\s*["”']?\b/);
    const targetSize = macTarget.sizeInches ? Math.floor(Number(macTarget.sizeInches)) : undefined;
    if (rangeMatch && targetSize) {
      const min = Math.min(Number(rangeMatch[1]), Number(rangeMatch[2]));
      const max = Math.max(Number(rangeMatch[1]), Number(rangeMatch[2]));
      if (targetSize < min || targetSize > max) {
        return false;
      }
    }
  }

  // iPhone explicit model-token guard if bundle text names specific iPhone models
  if (resolvedLob === "iPhone") {
    const deviceKeys = extractIphoneVariantKeys(ctx.model);
    const bundleKeys = extractIphoneVariantKeys(`${bundle.namaPaket} ${bundle.itemAksesoris}`);
    if (deviceKeys.length > 0 && bundleKeys.length > 0) {
      return deviceKeys.some((k) => bundleKeys.includes(k));
    }
  }

  return true;
}

export function filterEssentialBundlesForContext<T extends EssentialBundleCardCandidate>(
  bundles: readonly T[],
  ctx: FocusedDeviceContext | null | undefined
): T[] {
  const safeBundles = Array.isArray(bundles) ? [...bundles] : [];
  if (!ctx || !ctx.model) return safeBundles;

  const matched = safeBundles.filter((b) => doesEssentialBundleMatchContext(b, ctx));
  return matched.sort((a, b) => {
    const rankA = getBundlingBrandPriorityRank(
      inferBrandFromBundleCandidate(a),
      Boolean(a.isBestSeller)
    );
    const rankB = getBundlingBrandPriorityRank(
      inferBrandFromBundleCandidate(b),
      Boolean(b.isBestSeller)
    );
    if (rankA !== rankB) return rankA - rankB;
    return a.hargaPaketPromo - b.hargaPaketPromo;
  });
}

