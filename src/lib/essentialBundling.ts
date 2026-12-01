import type { AppleLobCategory, SegmenTarget } from "@/types/ascg";
import { normalizeAppleLob } from "./deviceCatalogRules";

export interface EssentialQoalaOption {
  sku: string;
  tierCode: string;
  name: string;
  duration: 24;
  price: number;
  rangeLabel: string;
  coverage: string;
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
  "casing": "Casing",
  "casing & protection": "Casing & Protection",
  "charger": "Charger / Power Adapter",
  "adapter & kabel": "Adapter & Kabel",
  "power & cable": "Power & Cable",
  "connector": "Connector / Converter",
  "powerbank": "Powerbank",
  "screen protector": "Screen Protector",
  "front screen": "Front Screen Protector",
  "back screen": "Back Screen Protector",
  "lens protector": "Lens Protector",
  "earphone": "Earphone / Buds",
  "audio": "Audio / AirPods",
  "headphone": "Headphone",
  "speaker": "Speaker",
  "band": "Apple Watch Band",
  "watch band": "Watch Band",
  "strap": "Strap",
  "apple watch strap": "Apple Watch Strap",
  "sleeve": "Sleeve MacBook",
  "bags": "Tas / Bag",
  "keyboard": "Keyboard",
  "stylus": "Stylus / Apple Pencil",
  "mouse": "Mouse",
  "trackpad": "Trackpad",
  "memory": "Memory Eksternal",
  "storage": "Storage / Memory Eksternal",
  "standing": "Standing / Holder",
  "stand": "Stand",
  "wallet": "Wallet / Card Holder",
  "crossbody": "Crossbody / Lanyard",
  "proteksi": "Proteksi",
};

export function normalizeAccessoryCategoryLabel(rawCat: string, productName = ""): string {
  const clean = String(rawCat || "").trim();
  const nameUpper = String(productName || "").toUpperCase();
  if (/\bAIRPODS\b/.test(nameUpper) && !/\b(CASE|CASING|STRAP|CLEAN)\b/.test(nameUpper)) {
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

function normalizeSourceAccessories(rawList: any[]): NormalizedAccessorySource[] {
  if (!Array.isArray(rawList)) return [];
  const seenSku = new Set<string>();
  const result: NormalizedAccessorySource[] = [];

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
    if (seenSku.has(sku.toUpperCase())) continue;
    seenSku.add(sku.toUpperCase());

    const labelBest = String(a.Label_Best_Seller ?? a.labelBestSeller ?? "").toUpperCase();
    const isBestSeller =
      a.isBestSeller === true ||
      labelBest.includes("BEST") ||
      /^(APPLE|APPLE ORIGINAL|UNIQ|ZAGG|PANZERGLASS|ANKER|UAG|MUTURAL|MONOCOZZI)$/i.test(brand);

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

/**
 * Resolves 1 primary Qoala option prioritizing 24 months matched to device price tier.
 */
export function resolveQoala24TierOption(
  devicePrice: number,
  qoalaTiers: any[] = []
): EssentialQoalaOption {
  const safePrice = Math.max(0, Number(devicePrice || 0));
  const safeTiers = Array.isArray(qoalaTiers)
    ? qoalaTiers.filter((q) => q && typeof q === "object")
    : [];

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

    const premi24 = Number(matched?.Premi_24_Bln ?? matched?.premi24Bulan ?? 0);
    if (matched && premi24 > 0) {
      const code = String(matched.Kode_Tier ?? matched.kodePaket ?? matched.qoalaId ?? "QOALA");
      const min = Number(matched.Min_Harga ?? matched.minHargaDevice ?? 0);
      const max = Number(matched.Max_Harga ?? matched.maxHargaDevice ?? 0);
      return {
        sku: String(matched.SKU_24_Bln || `${code}-24M`),
        tierCode: code,
        name: `Proteksi Qoala ${code} (24 Bulan)`,
        duration: 24,
        price: premi24,
        rangeLabel:
          max > 0
            ? `Rp ${min.toLocaleString("id-ID")} – Rp ${max.toLocaleString("id-ID")}`
            : `Tier ${code}`,
        coverage: String(
          matched.Cakupan || "Full Protection 24 Bulan: Layar pecah, cairan & kehilangan"
        ),
      };
    }
  }

  const fallbackTable: Array<[number, string, number, string]> = [
    [3000000, "KLABRONZE", 280000, "Rp 0 – Rp 3.000.000"],
    [5000000, "KLASILVER", 490000, "Rp 3.000.001 – Rp 5.000.000"],
    [10000000, "KLAGOLD", 700000, "Rp 5.000.001 – Rp 10.000.000"],
    [20000000, "KLAEMERALD", 1315000, "Rp 10.000.001 – Rp 20.000.000"],
    [25000000, "KLADIAMOND", 1975000, "Rp 20.000.001 – Rp 25.000.000"],
    [35000000, "KLAPLATINUM", 2645000, "Rp 25.000.001 – Rp 35.000.000"],
    [50000000, "KLATITANIUM", 3735000, "Rp 35.000.001 – Rp 50.000.000"],
    [999999999, "KLAVVIP", 5065000, "> Rp 50.000.000"],
  ];

  const found =
    fallbackTable.find(([max]) => safePrice <= max) ||
    fallbackTable[fallbackTable.length - 1];

  return {
    sku: `${found[1]}-24M`,
    tierCode: found[1],
    name: `Proteksi Qoala ${found[1]} (24 Bulan)`,
    duration: 24,
    price: found[2],
    rangeLabel: found[3],
    coverage: "Full Protection 24 Bulan: Layar pecah, cairan & kerusakan tidak terduga",
  };
}

interface CategoryRule {
  key: string;
  label: string;
  description: string;
  matcher: (item: NormalizedAccessorySource) => boolean;
  excludeMatcher?: (item: NormalizedAccessorySource) => boolean;
  fallbackOptions: EssentialAccessoryOption[];
}

const AIRPODS_FALLBACK_OPTIONS: EssentialAccessoryOption[] = [
  {
    sku: "APPMXP93ZA/A",
    brand: "Apple Original",
    name: "AirPods 4 with Active Noise Cancellation",
    price: 3199000,
    normalPrice: 3499000,
    isBestSeller: true,
    categoryLabel: "AirPods",
    tierLabel: "Accessory Audio Resmi",
  },
  {
    sku: "APPMXP63ID/A",
    brand: "Apple Original",
    name: "AirPods 4 (Open-Ear USB-C)",
    price: 2249000,
    normalPrice: 2499000,
    isBestSeller: false,
    categoryLabel: "AirPods",
    tierLabel: "Accessory Audio Resmi",
  },
  {
    sku: "APPMFHP4ZA/A",
    brand: "Apple Original",
    name: "AirPods Pro 3 (USB-C)",
    price: 4299000,
    normalPrice: 4499000,
    isBestSeller: true,
    categoryLabel: "AirPods",
    tierLabel: "Flagship ANC",
  },
  {
    sku: "APPMWW43ID/A",
    brand: "Apple Original",
    name: "AirPods Max (USB-C Gen 2)",
    price: 8799000,
    normalPrice: 8999000,
    isBestSeller: false,
    categoryLabel: "AirPods",
    tierLabel: "Over-Ear Studio",
  },
];

function pickMultiOptions(
  pool: NormalizedAccessorySource[],
  rule: CategoryRule,
  preferredTerms: RegExp | null,
  limit = 4
): EssentialAccessoryOption[] {
  const matched = pool.filter((item) => {
    if (rule.excludeMatcher && rule.excludeMatcher(item)) return false;
    return rule.matcher(item);
  });

  const sorted = [...matched].sort((a, b) => {
    const aPref = preferredTerms && preferredTerms.test(`${a.name} ${a.compatibility}`) ? 1 : 0;
    const bPref = preferredTerms && preferredTerms.test(`${b.name} ${b.compatibility}`) ? 1 : 0;
    if (aPref !== bPref) return bPref - aPref;
    if (a.isBestSeller !== b.isBestSeller) return a.isBestSeller ? -1 : 1;
    return a.price - b.price;
  });

  const picked: EssentialAccessoryOption[] = [];
  const usedNames = new Set<string>();

  for (const item of sorted) {
    const key = `${item.brand.toLowerCase()}::${item.name.toLowerCase().slice(0, 28)}`;
    if (usedNames.has(key)) continue;
    usedNames.add(key);
    picked.push({
      sku: item.sku,
      brand: item.brand,
      name: item.name,
      price: item.price,
      normalPrice: item.normalPrice,
      isBestSeller: item.isBestSeller,
      categoryLabel: rule.label,
      tierLabel: item.rawCategory,
    });
    if (picked.length >= limit) break;
  }

  for (const fb of rule.fallbackOptions) {
    if (picked.length >= limit) break;
    if (!picked.some((p) => p.sku.toUpperCase() === fb.sku.toUpperCase())) {
      picked.push(fb);
    }
  }

  // Pastikan selalu ada minimal 1 label BEST SELLER di setiap kategori
  if (picked.length > 0 && !picked.some((p) => p.isBestSeller)) {
    picked[0] = { ...picked[0], isBestSeller: true };
  }

  return picked.slice(0, Math.max(2, limit));
}

function getAirPodsGroup(pool: NormalizedAccessorySource[]): EssentialBundlingGroup {
  const airpodsRule: CategoryRule = {
    key: "airpods",
    label: "AirPods (Aksesoris Ekosistem)",
    description: "Dikategorikan sebagai aksesoris ekosistem resmi Apple untuk melengkapi unit utama",
    matcher: (a) =>
      /\bAIRPODS\s*(4|5|PRO\s*3|PRO\s*2C|MAX)\b/i.test(a.name) &&
      !/\b(CASE|CASING|PROTECTIVE|SILICONE|KEYCHAIN|CARABINER|STRAP|CLEAN)\b/i.test(a.name),
    fallbackOptions: AIRPODS_FALLBACK_OPTIONS,
  };
  return {
    key: airpodsRule.key,
    label: airpodsRule.label,
    description: airpodsRule.description,
    options: pickMultiOptions(pool, airpodsRule, /(ANC|PRO\s*3|AIRPODS\s*4|AIRPODS\s*5)/i, 4),
  };
}

function getRulesForLob(
  lob: AppleLobCategory,
  isPro: boolean,
  deviceName: string
): { rules: CategoryRule[]; preferred: RegExp | null } {
  const modelMatch = deviceName.match(/\b(15|16e|16|17e|17|18|air|ipad|pro|mini|macbook|watch|40|42|44|46|49)/gi);
  const preferred = modelMatch ? new RegExp(modelMatch.slice(0, 3).join("|"), "i") : null;

  if (lob === "iPhone") {
    const casingFallbacks: EssentialAccessoryOption[] = isPro
      ? [
          {
            sku: "ZAGG-CP-IP18P",
            brand: "Zagg",
            name: "Zagg Crystal Palace Snap MagSafe (Graphene)",
            price: 749000,
            normalPrice: 799000,
            isBestSeller: true,
            categoryLabel: "Casing",
            tierLabel: "Tier 4–6 Pro",
          },
          {
            sku: "APPMGF34FE/A",
            brand: "Apple Original",
            name: "Apple Clear / Silicone Case with MagSafe & Camera Control",
            price: 1099000,
            normalPrice: 1099000,
            isBestSeller: true,
            categoryLabel: "Casing",
            tierLabel: "Tier 6 Original",
          },
          {
            sku: "UAG-PATH-IP18PM",
            brand: "UAG",
            name: "UAG Pathfinder MagSafe Rugged Armor Case",
            price: 899000,
            normalPrice: 949000,
            isBestSeller: false,
            categoryLabel: "Casing",
            tierLabel: "Tier 5 Rugged",
          },
        ]
      : [
          {
            sku: "MUTURAL-MAG-IP17",
            brand: "Mutural",
            name: "Mutural Clear MagSafe Anti-Yellowing Case",
            price: 529000,
            normalPrice: 579000,
            isBestSeller: true,
            categoryLabel: "Casing",
            tierLabel: "Tier 2 Base",
          },
          {
            sku: "KRATOS-CLR-IP17",
            brand: "Kratos",
            name: "Kratos Slim Clear Anti-Scratch Case",
            price: 459000,
            normalPrice: 499000,
            isBestSeller: false,
            categoryLabel: "Casing",
            tierLabel: "Tier 1 Entry",
          },
          {
            sku: "UNIQ-COMBAT-IP17",
            brand: "UNIQ",
            name: "UNIQ Combat MagClick Shockproof Case",
            price: 619000,
            normalPrice: 659000,
            isBestSeller: false,
            categoryLabel: "Casing",
            tierLabel: "Tier 3 Drop 3m",
          },
        ];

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
            /\b(case|casing)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\b(ipad|macbook|mac\b|watch|airpods|pencil|sleeve|folio|laptop|tablet)\b|13"|14"|15"|16"/i.test(
              `${a.name} ${a.compatibility}`
            ),
          fallbackOptions: casingFallbacks,
        },
        {
          key: "adapter",
          label: "Power Adapter",
          description: "Adaptor fast charging USB-C aman untuk Battery Health",
          matcher: (a) =>
            (/\b(charger|power adapter)\b/i.test(`${a.rawCategory} ${a.name}`) ||
              (/\badapter\b/i.test(a.name) && /\b(20w|25w|30w|35w|40w|45w|65w|gan|pd|wall)\b/i.test(a.name))) &&
            !/\b(watch|car|female|male|otg|usb\s*3\.0|wireless stand)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APPMHJE3ZA/A",
              brand: "Apple Original",
              name: "Apple 20W USB-C Power Adapter",
              price: 449000,
              normalPrice: 499000,
              isBestSeller: true,
              categoryLabel: "Power Adapter",
            },
            {
              sku: "APPMNW23ZA/A",
              brand: "Apple Original",
              name: "Apple 35W Dual USB-C Port Compact Adapter",
              price: 949000,
              normalPrice: 999000,
              isBestSeller: true,
              categoryLabel: "Power Adapter",
            },
            {
              sku: "ANKER-B2697-30W",
              brand: "Anker",
              name: "Anker Nano 30W GaN USB-C Fast Charger",
              price: 299000,
              normalPrice: 349000,
              isBestSeller: false,
              categoryLabel: "Power Adapter",
            },
          ],
        },
        {
          key: "screen_protector",
          label: "Screen Protector",
          description: "Tempered glass & anti-reflective langsung pasang di toko",
          matcher: (a) =>
            /\b(screen|front screen|tempered)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\b(ipad|macbook|watch|lens|camlens|camera)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "PANZ-UWP-IP17",
              brand: "PanzerGlass",
              name: "PanzerGlass Ultra-Wide Fit Tempered Glass",
              price: 449000,
              normalPrice: 499000,
              isBestSeller: true,
              categoryLabel: "Screen Protector",
            },
            {
              sku: "ZAGG-XTR4-IP18P",
              brand: "Zagg",
              name: "Zagg Glass XTR4 Anti-Reflective Screen Protector",
              price: 599000,
              normalPrice: 649000,
              isBestSeller: false,
              categoryLabel: "Screen Protector",
            },
          ],
        },
        {
          key: "lens_protector",
          label: "Lens Protector",
          description: "Pelindung khusus modul lensa kamera iPhone",
          matcher: (a) => /\b(lens|camera glass|hoops|optix)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "UNIQ-OPTIX-IP18P",
              brand: "UNIQ",
              name: "UNIQ Optix Aluminium Camera Lens Protector",
              price: 299000,
              normalPrice: 349000,
              isBestSeller: true,
              categoryLabel: "Lens Protector",
            },
            {
              sku: "PANZ-HOOPS-IP18PM",
              brand: "PanzerGlass",
              name: "PanzerGlass PicturePerfect Camera Lens Hoops",
              price: 359000,
              normalPrice: 399000,
              isBestSeller: false,
              categoryLabel: "Lens Protector",
            },
          ],
        },
        {
          key: "powerbank",
          label: "Powerbank",
          description: "MagSafe wireless & USB-C PD fast powerbank untuk mobilitas",
          matcher: (a) => /\bpowerbank\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "ANK-MAGGO-10K",
              brand: "Anker",
              name: "Anker MagGo Powerbank 10.000mAh Qi2 Wireless",
              price: 999000,
              normalPrice: 1149000,
              isBestSeller: true,
              categoryLabel: "Powerbank",
            },
            {
              sku: "ANK-ZOLO-10K",
              brand: "Anker",
              name: "Anker Zolo Powerbank 10.000mAh Built-In USB-C",
              price: 499000,
              normalPrice: 549000,
              isBestSeller: false,
              categoryLabel: "Powerbank",
            },
          ],
        },
        {
          key: "buds_earpods",
          label: "Buds / Earpods",
          description: "EarPods USB-C & wireless earbuds alternatif harian",
          matcher: (a) =>
            /\b(earphone|earpods|buds|audio)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\bairpods\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-EARPODS-USBC",
              brand: "Apple Original",
              name: "Apple EarPods (USB-C)",
              price: 349000,
              normalPrice: 399000,
              isBestSeller: true,
              categoryLabel: "Buds / Earpods",
            },
            {
              sku: "MRSH-MINOR4-BLK",
              brand: "Marshall",
              name: "Marshall Minor IV True Wireless Earbuds",
              price: 2199000,
              normalPrice: 2399000,
              isBestSeller: false,
              categoryLabel: "Buds / Earpods",
            },
          ],
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Kabel USB-C, MagSafe Wallet, Crossbody Strap & Standing Grip",
          matcher: (a) =>
            /\b(power & cable|wallet|crossbody|standing|magsafe charger|usb-c cable|braided cable)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\b(macbook|watch|hdmi|hub|converter|multiport)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-MAGSAFE-CHG2",
              brand: "Apple Original",
              name: "Apple MagSafe Charger 25W (USB-C 1m)",
              price: 749000,
              normalPrice: 799000,
              isBestSeller: true,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
            {
              sku: "ANK-CABLE-240W",
              brand: "Anker",
              name: "Anker USB-C to USB-C Braided Cable 100W/240W",
              price: 249000,
              normalPrice: 279000,
              isBestSeller: false,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
            {
              sku: "MOFT-MAG-WALLET",
              brand: "MOFT",
              name: "MOFT Snap-On MagSafe Wallet & Stand",
              price: 499000,
              normalPrice: 549000,
              isBestSeller: false,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
          ],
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
          matcher: (a) => /\b(band|watch band|strap)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "APPMXL34FE/A",
              brand: "Apple Original",
              name: "Apple Sport Band / Sport Loop Original",
              price: 899000,
              normalPrice: 899000,
              isBestSeller: true,
              categoryLabel: "Strap",
            },
            {
              sku: "UAG-SCOUT-AW49",
              brand: "UAG",
              name: "UAG Scout Rugged Silicone Strap 44/45/46/49mm",
              price: 649000,
              normalPrice: 699000,
              isBestSeller: false,
              categoryLabel: "Strap",
            },
          ],
        },
        {
          key: "casing",
          label: "Casing",
          description: "Bumper & pelindung bodi Apple Watch anti-bentur",
          matcher: (a) =>
            /\b(case|casing)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(watch|40mm|41mm|42mm|44mm|45mm|46mm|49mm)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "UNIQ-HYBRID-AW",
              brand: "UNIQ",
              name: "UNIQ Hybrid Combat Watch Case Bumper",
              price: 349000,
              normalPrice: 399000,
              isBestSeller: true,
              categoryLabel: "Casing",
            },
            {
              sku: "SKINARMA-KOBO-AW",
              brand: "Skinarma",
              name: "Skinarma Kobo Rugged Armor Watch Case",
              price: 399000,
              normalPrice: 449000,
              isBestSeller: false,
              categoryLabel: "Casing",
            },
          ],
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Watch Screen Protector, Magnetic Fast Charger & Travel Powerbank",
          matcher: (a) =>
            /\b(watch)\b/i.test(a.name) &&
            /\b(charger|screen|glass|protector|powerbank|cable)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ),
          fallbackOptions: [
            {
              sku: "PANZ-AW-GLASS",
              brand: "PanzerGlass",
              name: "PanzerGlass Full Body Watch Screen Protector",
              price: 399000,
              normalPrice: 449000,
              isBestSeller: true,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
            {
              sku: "APP-AW-FASTCHG",
              brand: "Apple Original",
              name: "Apple Watch Magnetic Fast Charger USB-C (1m)",
              price: 549000,
              normalPrice: 599000,
              isBestSeller: false,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
          ],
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
          matcher: (a) => /\b(sleeve)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "MONO-SLV-13",
              brand: "Monocozzi",
              name: 'Monocozzi Slim Water-Repellent Sleeve 13"-14"',
              price: 399000,
              normalPrice: 449000,
              isBestSeller: true,
              categoryLabel: "Sleeve",
            },
            {
              sku: "STM-MYTH-SLV14",
              brand: "STM",
              name: 'STM Myth Fleece-Lined Sleeve 14"/15"',
              price: 699000,
              normalPrice: 749000,
              isBestSeller: false,
              categoryLabel: "Sleeve",
            },
          ],
        },
        {
          key: "tas",
          label: "Tas",
          description: "Laptop backpack & messenger bag dengan kompartemen empuk",
          matcher: (a) => /\b(bags|bag|backpack|briefcase)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "THULE-SUB-BP15",
              brand: "Thule",
              name: 'Thule Subterra Laptop Backpack 14"-16"',
              price: 1899000,
              normalPrice: 2099000,
              isBestSeller: true,
              categoryLabel: "Tas",
            },
            {
              sku: "TUCANO-TUGO-BAG",
              brand: "Tucano",
              name: 'Tucano Work Out Slim Brief Bag 14"',
              price: 899000,
              normalPrice: 999000,
              isBestSeller: false,
              categoryLabel: "Tas",
            },
          ],
        },
        {
          key: "screen_protector",
          label: "Screen Protector",
          description: "Anti-glare & privacy magnetic filter untuk layar Retina MacBook",
          matcher: (a) =>
            /\b(screen|front screen)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(macbook|mac|13|14|15|16)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "PANZ-MAC-PRIVACY",
              brand: "PanzerGlass",
              name: 'PanzerGlass Magnetic Privacy Screen MacBook 13"-14"',
              price: 799000,
              normalPrice: 899000,
              isBestSeller: true,
              categoryLabel: "Screen Protector",
            },
            {
              sku: "WIWU-MAC-AG14",
              brand: "WiWU",
              name: 'WiWU Anti-Glare HD Screen Film MacBook 13"/14"/15"',
              price: 349000,
              normalPrice: 399000,
              isBestSeller: false,
              categoryLabel: "Screen Protector",
            },
          ],
        },
        {
          key: "adapter",
          label: "Adapter",
          description: "Power adapter USB-C high-wattage & MagSafe MacBook",
          matcher: (a) =>
            /\b(charger|adapter|power)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(35w|45w|65w|67w|70w|96w|100w|140w|gan|macbook)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-ADP-70W",
              brand: "Apple Original",
              name: "Apple 70W USB-C Power Adapter Original",
              price: 999000,
              normalPrice: 1099000,
              isBestSeller: true,
              categoryLabel: "Adapter",
            },
            {
              sku: "ANK-PRIME-67W",
              brand: "Anker",
              name: "Anker Prime 67W 3-Port GaN Fast Charger",
              price: 699000,
              normalPrice: 799000,
              isBestSeller: false,
              categoryLabel: "Adapter",
            },
          ],
        },
        {
          key: "converter",
          label: "Converter",
          description: "USB-C Multiport Hub (HDMI, USB-A, SD Card & Gigabit LAN)",
          matcher: (a) =>
            /\b(connector|hub|converter|dongle|multiport)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ),
          fallbackOptions: [
            {
              sku: "APP-AV-MULTIPORT",
              brand: "Apple Original",
              name: "Apple USB-C Digital AV Multiport Adapter",
              price: 1199000,
              normalPrice: 1299000,
              isBestSeller: true,
              categoryLabel: "Converter",
            },
            {
              sku: "ANK-HUB-7IN1",
              brand: "Anker",
              name: "Anker 7-in-1 USB-C Hub (4K HDMI + SD + PD 100W)",
              price: 649000,
              normalPrice: 749000,
              isBestSeller: true,
              categoryLabel: "Converter",
            },
          ],
        },
        {
          key: "memory_eksternal",
          label: "Memory Eksternal",
          description: "SSD eksternal berkecepatan tinggi USB-C untuk backup Time Machine",
          matcher: (a) => /\b(memory|storage|ssd|flash)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "SNDK-SSD-1TB",
              brand: "SanDisk",
              name: "SanDisk Extreme Portable SSD 1TB USB-C (1050MB/s)",
              price: 1799000,
              normalPrice: 1999000,
              isBestSeller: true,
              categoryLabel: "Memory Eksternal",
            },
            {
              sku: "SMS-T7-1TB",
              brand: "Samsung",
              name: "Samsung T7 Shield Portable SSD 1TB USB-C",
              price: 1899000,
              normalPrice: 2099000,
              isBestSeller: false,
              categoryLabel: "Memory Eksternal",
            },
          ],
        },
        {
          key: "powerbank",
          label: "Powerbank",
          description: "Powerbank PD 65W–140W mampu mengisi ulang MacBook saat bepergian",
          matcher: (a) => /\bpowerbank\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "ANK-737-24K",
              brand: "Anker",
              name: "Anker 737 PowerCore 24.000mAh 140W Laptop PD",
              price: 1899000,
              normalPrice: 2199000,
              isBestSeller: true,
              categoryLabel: "Powerbank",
            },
            {
              sku: "ANK-PRIME-20K",
              brand: "Anker",
              name: "Anker Zolo 20.000mAh 30W/65W USB-C Powerbank",
              price: 799000,
              normalPrice: 899000,
              isBestSeller: false,
              categoryLabel: "Powerbank",
            },
          ],
        },
        {
          key: "buds_earpods",
          label: "Buds / Earpods",
          description: "Headphone & earbuds untuk meeting online dan editing audio",
          matcher: (a) =>
            /\b(earphone|headphone|audio)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\bairpods\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "MRSH-MAJOR5-BLK",
              brand: "Marshall",
              name: "Marshall Major V Wireless On-Ear Headphones",
              price: 2599000,
              normalPrice: 2799000,
              isBestSeller: true,
              categoryLabel: "Buds / Earpods",
            },
            {
              sku: "APP-EARPODS-USBC",
              brand: "Apple Original",
              name: "Apple EarPods (USB-C)",
              price: 349000,
              normalPrice: 399000,
              isBestSeller: false,
              categoryLabel: "Buds / Earpods",
            },
          ],
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Magic Mouse, Magic Keyboard, Trackpad & Ergonomic Stand",
          matcher: (a) =>
            /\b(mouse|keyboard|trackpad|stand|standing)\b/i.test(
              `${a.rawCategory} ${a.name}`
            ) && !/\bipad\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-MAGIC-MOUSE3",
              brand: "Apple Original",
              name: "Apple Magic Mouse (USB-C Multi-Touch)",
              price: 1399000,
              normalPrice: 1499000,
              isBestSeller: true,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
            {
              sku: "APP-MAGIC-TPD",
              brand: "Apple Original",
              name: "Apple Magic Trackpad (USB-C)",
              price: 2199000,
              normalPrice: 2299000,
              isBestSeller: false,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
            {
              sku: "LOGI-MXM3S-MAC",
              brand: "Logitech",
              name: "Logitech MX Master 3S for Mac Wireless Mouse",
              price: 1699000,
              normalPrice: 1849000,
              isBestSeller: false,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
          ],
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
            /\b(case|casing|folio|cover)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(ipad)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-FOLIO-IPAD",
              brand: "Apple Original",
              name: 'Apple Smart Folio Original (iPad Air / Pro / 11")',
              price: 1499000,
              normalPrice: 1599000,
              isBestSeller: true,
              categoryLabel: "Casing / Cover",
            },
            {
              sku: "UNIQ-CAMDEN-IPAD",
              brand: "UNIQ",
              name: "UNIQ Camden Click Origami Folio Case with Pencil Slot",
              price: 699000,
              normalPrice: 749000,
              isBestSeller: true,
              categoryLabel: "Casing / Cover",
            },
          ],
        },
        {
          key: "screen_protector",
          label: "Screen Protector",
          description: "Tempered glass & Paperlike matte untuk menulis dengan Apple Pencil",
          matcher: (a) =>
            /\b(screen|front screen|paperlike)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\bipad\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "PAPERLIKE-2-IPAD",
              brand: "Paperlike",
              name: "Paperlike 2.1 Matte Drawing Screen Protector",
              price: 649000,
              normalPrice: 699000,
              isBestSeller: true,
              categoryLabel: "Screen Protector",
            },
            {
              sku: "PANZ-TG-IPAD11",
              brand: "PanzerGlass",
              name: 'PanzerGlass Ultra-Wide Tempered Glass iPad 11"/13"',
              price: 549000,
              normalPrice: 599000,
              isBestSeller: false,
              categoryLabel: "Screen Protector",
            },
          ],
        },
        {
          key: "magic_keyboard",
          label: "Magic Keyboard",
          description: "Keyboard + Trackpad untuk mengubah iPad menjadi pengganti laptop",
          matcher: (a) =>
            /\bkeyboard\b/i.test(`${a.rawCategory} ${a.name}`) &&
            /\b(magic|ipad|folio|combo touch)\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-MK-IPADPRO",
              brand: "Apple Original",
              name: "Apple Magic Keyboard for iPad (Aluminium Trackpad)",
              price: 5299000,
              normalPrice: 5499000,
              isBestSeller: true,
              categoryLabel: "Magic Keyboard",
            },
            {
              sku: "LOGI-COMBO-IPAD",
              brand: "Logitech",
              name: "Logitech Combo Touch Detachable Keyboard Case",
              price: 3299000,
              normalPrice: 3499000,
              isBestSeller: false,
              categoryLabel: "Magic Keyboard",
            },
          ],
        },
        {
          key: "apple_pencil",
          label: "Apple Pencil",
          description: "Stylus resmi Apple dengan latensi ultra-rendah & squeeze gesture",
          matcher: (a) => /\b(stylus|pencil)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "APPMX2D3ZA/A",
              brand: "Apple Original",
              name: "Apple Pencil Pro (Haptic & Barrel Roll)",
              price: 2299000,
              normalPrice: 2399000,
              isBestSeller: true,
              categoryLabel: "Apple Pencil",
            },
            {
              sku: "APPMUWA3ZA/A",
              brand: "Apple Original",
              name: "Apple Pencil (USB-C)",
              price: 1399000,
              normalPrice: 1499000,
              isBestSeller: false,
              categoryLabel: "Apple Pencil",
            },
          ],
        },
        {
          key: "adapter",
          label: "Adapter",
          description: "Power adapter USB-C untuk pengisian cepat iPad",
          matcher: (a) =>
            /\b(charger|adapter)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\bwatch\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APPMNW23ZA/A",
              brand: "Apple Original",
              name: "Apple 35W Dual USB-C Compact Power Adapter",
              price: 949000,
              normalPrice: 999000,
              isBestSeller: true,
              categoryLabel: "Adapter",
            },
            {
              sku: "APPMHJE3ZA/A",
              brand: "Apple Original",
              name: "Apple 20W USB-C Power Adapter",
              price: 449000,
              normalPrice: 499000,
              isBestSeller: false,
              categoryLabel: "Adapter",
            },
          ],
        },
        {
          key: "converter",
          label: "Converter",
          description: "USB-C Hub HDMI, Flash Drive & SD Card Reader untuk iPadOS",
          matcher: (a) => /\b(connector|hub|converter|multiport)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "ANK-HUB-5IN1-IPAD",
              brand: "Anker",
              name: "Anker USB-C Hub 5-in-1 (4K HDMI + SD/MicroSD)",
              price: 499000,
              normalPrice: 549000,
              isBestSeller: true,
              categoryLabel: "Converter",
            },
            {
              sku: "APP-AV-MULTIPORT",
              brand: "Apple Original",
              name: "Apple USB-C Digital AV Multiport Adapter",
              price: 1199000,
              normalPrice: 1299000,
              isBestSeller: false,
              categoryLabel: "Converter",
            },
          ],
        },
        {
          key: "memory_eksternal",
          label: "Memory Eksternal",
          description: "SSD / USB-C Flash Drive untuk file video ProRes & proyek desain besar",
          matcher: (a) => /\b(memory|storage|ssd|flash)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "SNDK-ULTRA-DUAL256",
              brand: "SanDisk",
              name: "SanDisk Ultra Dual Drive Luxe USB-C 256GB",
              price: 399000,
              normalPrice: 449000,
              isBestSeller: true,
              categoryLabel: "Memory Eksternal",
            },
            {
              sku: "SNDK-SSD-1TB",
              brand: "SanDisk",
              name: "SanDisk Extreme Portable SSD 1TB USB-C",
              price: 1799000,
              normalPrice: 1999000,
              isBestSeller: false,
              categoryLabel: "Memory Eksternal",
            },
          ],
        },
        {
          key: "powerbank",
          label: "Powerbank",
          description: "Powerbank USB-C PD 30W+ untuk produktivitas iPad seharian",
          matcher: (a) => /\bpowerbank\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "ANK-ZOLO-20K-30W",
              brand: "Anker",
              name: "Anker Zolo 20.000mAh 30W Fast PD Powerbank",
              price: 699000,
              normalPrice: 749000,
              isBestSeller: true,
              categoryLabel: "Powerbank",
            },
            {
              sku: "ANK-ZOLO-10K",
              brand: "Anker",
              name: "Anker Zolo Powerbank 10.000mAh USB-C",
              price: 499000,
              normalPrice: 549000,
              isBestSeller: false,
              categoryLabel: "Powerbank",
            },
          ],
        },
        {
          key: "buds_earpods",
          label: "Buds / Earpods",
          description: "EarPods USB-C & wireless audio pendukung iPad",
          matcher: (a) =>
            /\b(earphone|audio)\b/i.test(`${a.rawCategory} ${a.name}`) &&
            !/\bairpods\b/i.test(a.name),
          fallbackOptions: [
            {
              sku: "APP-EARPODS-USBC",
              brand: "Apple Original",
              name: "Apple EarPods (USB-C)",
              price: 349000,
              normalPrice: 399000,
              isBestSeller: true,
              categoryLabel: "Buds / Earpods",
            },
            {
              sku: "MRSH-MINOR4-BLK",
              brand: "Marshall",
              name: "Marshall Minor IV True Wireless Earbuds",
              price: 2199000,
              normalPrice: 2399000,
              isBestSeller: false,
              categoryLabel: "Buds / Earpods",
            },
          ],
        },
        {
          key: "other_support",
          label: "Aksesoris Pendukung Lainnya",
          description: "Magnetic iPad Stand & Kabel USB-C braided ekstra panjang",
          matcher: (a) => /\b(stand|standing)\b/i.test(`${a.rawCategory} ${a.name}`),
          fallbackOptions: [
            {
              sku: "MOFT-SNAP-IPAD-STD",
              brand: "MOFT",
              name: "MOFT Snap Float Stand for iPad",
              price: 699000,
              normalPrice: 749000,
              isBestSeller: true,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
            {
              sku: "ANK-CABLE-240W",
              brand: "Anker",
              name: "Anker USB-C to USB-C Braided Cable 2m",
              price: 249000,
              normalPrice: 279000,
              isBestSeller: false,
              categoryLabel: "Aksesoris Pendukung Lainnya",
            },
          ],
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
          /\bairpods\b/i.test(a.name) &&
          /\b(case|casing|armor|silicone|carabiner)\b/i.test(`${a.rawCategory} ${a.name}`),
        fallbackOptions: [
          {
            sku: "UNIQ-LINO-AP4",
            brand: "UNIQ",
            name: "UNIQ Lino Liquid Silicone Case + Carabiner (AirPods)",
            price: 349000,
            normalPrice: 399000,
            isBestSeller: true,
            categoryLabel: "Casing AirPods",
          },
          {
            sku: "UAG-DOT-AP",
            brand: "UAG",
            name: "UAG Rugged Silicone Carabiner Case (AirPods)",
            price: 449000,
            normalPrice: 499000,
            isBestSeller: false,
            categoryLabel: "Casing AirPods",
          },
        ],
      },
      {
        key: "other_support",
        label: "Aksesoris Pendukung Lainnya",
        description: "MagSafe Wireless Charger, Kabel USB-C & Cleaning Kit",
        matcher: (a) => /\b(charger|cable|connector)\b/i.test(`${a.rawCategory} ${a.name}`),
        fallbackOptions: [
          {
            sku: "APP-MAGSAFE-CHG2",
            brand: "Apple Original",
            name: "Apple MagSafe Charger (USB-C)",
            price: 749000,
            normalPrice: 799000,
            isBestSeller: true,
            categoryLabel: "Aksesoris Pendukung Lainnya",
          },
          {
            sku: "WHOOSH-CLEAN-KIT",
            brand: "Whoosh!",
            name: "Whoosh! Screen & AirPods Safe Cleaning Kit",
            price: 199000,
            normalPrice: 249000,
            isBestSeller: false,
            categoryLabel: "Aksesoris Pendukung Lainnya",
          },
        ],
      },
    ],
  };
}

/**
 * Membangun rekomendasi Essential Bundling lengkap per LOB:
 * - Selalu 1 pilihan Proteksi Qoala prioritas 24 Bulan sesuai tier harga unit
 * - Setiap kategori memiliki beberapa pilihan aksesoris + label BEST SELLER
 * - AirPods resmi masuk sebagai Aksesoris pada LOB iPhone, MacBook, iPad, Apple Watch
 */
export function buildEssentialBundlingPlan(params: {
  lob: AppleLobCategory | string;
  deviceName: string;
  devicePrice: number;
  segment?: SegmenTarget;
  accessories: any[];
  qoalaTiers: any[];
}): EssentialBundlingPlan {
  const lob = normalizeAppleLob(String(params.lob || "iPhone"), params.deviceName);
  const resolvedLob: AppleLobCategory = lob === "Other" ? "iPhone" : lob;
  const devicePrice = Math.max(0, Number(params.devicePrice || 0));
  const segment: SegmenTarget =
    params.segment ||
    (/\b(PRO|MAX|ULTRA)\b/i.test(params.deviceName) ? "Pro/Flagship" : "Base/Entry");
  const isPro = segment === "Pro/Flagship";

  const qoala24 = resolveQoala24TierOption(devicePrice, params.qoalaTiers);
  const pool = normalizeSourceAccessories(params.accessories);
  const { rules, preferred } = getRulesForLob(resolvedLob, isPro, params.deviceName);

  const groups: EssentialBundlingGroup[] = rules.map((rule) => ({
    key: rule.key,
    label: rule.label,
    description: rule.description,
    options: pickMultiOptions(pool, rule, preferred, 3),
  }));

  // Aturan Khusus AirPods: wajib muncul pada LOB iPhone, MacBook, iPad, Apple Watch
  if (
    resolvedLob === "iPhone" ||
    resolvedLob === "MacBook" ||
    resolvedLob === "iPad" ||
    resolvedLob === "Apple Watch"
  ) {
    groups.push(getAirPodsGroup(pool));
  }

  return {
    lob: resolvedLob,
    segment,
    deviceName: params.deviceName,
    devicePrice,
    qoala24,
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
