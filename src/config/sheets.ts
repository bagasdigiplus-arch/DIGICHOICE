export const SHEETS_FETCH_TIMEOUT_MS = 9_000;
export const SHEETS_FETCH_MAX_RETRIES = 2;
// Hosted Apps Script may legitimately take longer than a 5s mobile request.
export const STORE_OPS_TIMEOUT_MS = 35_000;
export const STORE_OPS_MUTATION_TIMEOUT_MS = 85_000;
// A timed-out POST may already have committed. Never blindly replay mutations.
export const STORE_OPS_MAX_RETRIES = 0;

const SPREADSHEET_ID =
  process.env.NEXT_PUBLIC_SPREADSHEET_ID || "1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4";

const sheetCsvUrl = (gid: string): string => {
  const cleanId = SPREADSHEET_ID.trim();
  const cleanGid = (gid || "").trim();
  if (!cleanId || cleanId === "GANTI_DENGAN_ID_SPREADSHEET_ANDA" || !cleanGid) {
    return "";
  }
  return `https://docs.google.com/spreadsheets/d/${cleanId}/export?format=csv&gid=${encodeURIComponent(cleanGid)}`;
};

const sheetNameCsvUrl = (sheetName: string): string => {
  const cleanId = SPREADSHEET_ID.trim();
  const cleanName = (sheetName || "").trim();
  if (!cleanId || cleanId === "GANTI_DENGAN_ID_SPREADSHEET_ANDA" || !cleanName) {
    return "";
  }
  return `https://docs.google.com/spreadsheets/d/${cleanId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(cleanName)}`;
};

export const SHEET_TAB_GIDS = {
  PRICE_LIST_APPLE_DEVICE: process.env.NEXT_PUBLIC_GID_PRICE_LIST_DEVICE || "895393787",       // Tab: PRICE LIST APPLE DEVICE
  PRICE_LIST_ACCESSORIES: process.env.NEXT_PUBLIC_GID_PRICE_LIST_ACCESSORIES || "1965063687", // Tab: PRICE LIST ACCESSORIES
  PRICE_LIST_QOALA: process.env.NEXT_PUBLIC_GID_PRICE_LIST_QOALA || "",                   // Opsional: gunakan PROTEKSI_QOALA (102) sebagai default
  MASTER_DEVICES: process.env.NEXT_PUBLIC_GID_MASTER_DEVICES || "0",                 // Tab: 1. Master Devices
  COMPARISON_MATRIX: process.env.NEXT_PUBLIC_GID_COMPARISON_MATRIX || "1014601533",           // Tab: 2. Comparison Matrix Apple
  MASTER_ACCESSORIES: process.env.NEXT_PUBLIC_GID_MASTER_ACCESSORIES || "101",         // Tab: 3. Master Accessories
  ESSENTIAL_BUNDLES: process.env.NEXT_PUBLIC_GID_ESSENTIAL_BUNDLES || "103",           // Tab: 4 Essential Bundles
  PROTEKSI_QOALA: process.env.NEXT_PUBLIC_GID_PROTEKSI_QOALA || "102",                 // Tab: 5. Proteksi Qoala
  PROMO_CC_BNPL: process.env.NEXT_PUBLIC_GID_PROMO_CC_BNPL || "104",                   // Tab: 11 Promo CC BNPL
  TRADEIN_LAKU6: process.env.NEXT_PUBLIC_GID_TRADEIN_LAKU6 || "105",                   // Tab: 6 TradeIn Laku6
  SIMULASI_ETP_TESTER: process.env.NEXT_PUBLIC_GID_SIMULASI_ETP_TESTER || "106",       // Tab: 7 Simulasi ETP Tester
  MASTER_PROMO_ACC: process.env.NEXT_PUBLIC_GID_MASTER_PROMO_ACC || "107",             // Tab: 10. Master Promo Acc
  MASTER_VAS: process.env.NEXT_PUBLIC_GID_MASTER_VAS || "108",                         // Tab: 12. Master VAS
  PRODUK_FOKUS:
    process.env.NEXT_PUBLIC_GID_PRODUK_BEST_SELLER ||
    process.env.NEXT_PUBLIC_GID_PRODUK_FOKUS ||
    "934648130", // Tab: 13. Produk Best Seller
  LEGACY_APPLE_DEVICES: process.env.NEXT_PUBLIC_GID_LEGACY_APPLE_DEVICES || "1471052982",     // Tab: 8. Legacy Apple Devices
  STAFF_SALES: process.env.NEXT_PUBLIC_GID_STAFF_SALES || "1602587998",                       // Tab: Daftar Nama Sales Aktif
};

export interface SheetTabRegistryItem {
  key: keyof typeof SHEET_TAB_GIDS;
  tabName: string;
  description: string;
  layoutType: "vertical" | "horizontal-5-blocks";
}

export const SHEET_TAB_REGISTRY: SheetTabRegistryItem[] = [
  {
    key: "PRICE_LIST_APPLE_DEVICE",
    tabName: "PRICE LIST APPLE DEVICE",
    description: "Referensi harga resmi, promo aktif, & SAP Article seluruh unit Apple",
    layoutType: "vertical",
  },
  {
    key: "PRICE_LIST_ACCESSORIES",
    tabName: "PRICE LIST ACCESSORIES",
    description: "Referensi harga & SAP Article 4.200+ SKU aksesoris & AppleCare+ Digimap",
    layoutType: "vertical",
  },
  {
    key: "PRICE_LIST_QOALA",
    tabName: "PRICE LIST QOALA",
    description: "Referensi tarif resmi 8 tier Qoala Full Protection (KLABRONZE–KLAVVIP) tenor 12, 18, & 24 Bulan",
    layoutType: "vertical",
  },
  {
    key: "MASTER_DEVICES",
    tabName: "1. Master Devices",
    description:
      'Data terstruktur 20 kolom (A3:T) mencakup 5 LOB: iPhone, iPad, MacBook (termasuk MacBook Neo 13"), Apple Watch, & AirPods',
    layoutType: "vertical",
  },
  {
    key: "COMPARISON_MATRIX",
    tabName: "2. Comparison Matrix Apple",
    description:
      "Matriks komparasi 26 baris aktif (D5:D30 terhubung dinamis ke 1. Master Devices), harga promo, & Upgrade Delta Cash",
    layoutType: "vertical",
  },
  {
    key: "MASTER_ACCESSORIES",
    tabName: "3. Master Accessories",
    description:
      "Tabel vertikal terpadu 15 kolom (A3:O) untuk Casing, Adapter, Screen Protector, Lens Protector, Strap, & Tier Bundling",
    layoutType: "vertical",
  },
  {
    key: "ESSENTIAL_BUNDLES",
    tabName: "4 Essential Bundles",
    description: "5 blok horizontal paket rekomendasi wajib tersegmentasi per seri & LOB",
    layoutType: "horizontal-5-blocks",
  },
  {
    key: "PROTEKSI_QOALA",
    tabName: "5. Proteksi Qoala",
    description:
      "Skema 8 tier proteksi Qoala (KLABRONZE–KLAVVIP) dengan prioritas penawaran 24 Bulan (opsi 12, 18, & 24 Bulan)",
    layoutType: "vertical",
  },
  {
    key: "PROMO_CC_BNPL",
    tabName: "11. Promo CC & BNPL",
    description:
      "Daftar bank partner CC 0% (3–24 bln) & penyedia BNPL (Triple 0, Double 0, Kredivo, Indodana, SPayLater, HCI)",
    layoutType: "vertical",
  },
  {
    key: "TRADEIN_LAKU6",
    tabName: "6 TradeIn Laku6",
    description: "Estimasi buyback Laku6 / Mau Jual berdasarkan tipe perangkat & Grade A/B/C",
    layoutType: "vertical",
  },
  {
    key: "SIMULASI_ETP_TESTER",
    tabName: "7 Simulasi ETP Tester",
    description: "Struktur perhitungan transaksi kasir ETP, split payment & handover SKU",
    layoutType: "vertical",
  },
  {
    key: "LEGACY_APPLE_DEVICES",
    tabName: "8. Legacy Apple Devices",
    description: "5 blok horizontal perangkat Apple generasi lama vs baru per LOB",
    layoutType: "horizontal-5-blocks",
  },
  {
    key: "MASTER_PROMO_ACC",
    tabName: "10. Master Promo Acc",
    description: "Master promo aksesoris, PWP bundling, cashback perangkat & aturan promo berjalan",
    layoutType: "vertical",
  },
  {
    key: "MASTER_VAS",
    tabName: "12. Master VAS",
    description: "Database lengkap layanan Value Added Services (16 kolom resmi)",
    layoutType: "vertical",
  },
  {
    key: "PRODUK_FOKUS",
    tabName: "13. Produk Best Seller",
    description: "Daftar eksklusif produk best seller penentu badge BEST SELLER (A1:G23)",
    layoutType: "vertical",
  },
  {
    key: "STAFF_SALES",
    tabName: "Daftar Nama Sales Aktif",
    description: "Direktori NIK & nama staff sales / SPV aktif untuk login & batch cart",
    layoutType: "vertical",
  },
];

export const GOOGLE_SHEET_CSV_URLS = {
  PRICE_LIST_APPLE_DEVICE:
    process.env.NEXT_PUBLIC_CSV_PRICE_LIST_DEVICE ||
    sheetCsvUrl(SHEET_TAB_GIDS.PRICE_LIST_APPLE_DEVICE),
  PRICE_LIST_ACCESSORIES:
    process.env.NEXT_PUBLIC_CSV_PRICE_LIST_ACCESSORIES ||
    sheetCsvUrl(SHEET_TAB_GIDS.PRICE_LIST_ACCESSORIES),
  PRICE_LIST_QOALA:
    process.env.NEXT_PUBLIC_CSV_PRICE_LIST_QOALA ||
    sheetCsvUrl(SHEET_TAB_GIDS.PRICE_LIST_QOALA),
  MASTER_DEVICES:
    process.env.NEXT_PUBLIC_CSV_MASTER_DEVICES ||
    sheetCsvUrl(SHEET_TAB_GIDS.MASTER_DEVICES),
  COMPARISON_MATRIX:
    process.env.NEXT_PUBLIC_CSV_COMPARISON_MATRIX ||
    sheetCsvUrl(SHEET_TAB_GIDS.COMPARISON_MATRIX),
  MASTER_ACCESSORIES:
    process.env.NEXT_PUBLIC_CSV_MASTER_ACCESSORIES ||
    sheetCsvUrl(SHEET_TAB_GIDS.MASTER_ACCESSORIES),
  ESSENTIAL_BUNDLES:
    process.env.NEXT_PUBLIC_CSV_ESSENTIAL_BUNDLES ||
    sheetCsvUrl(SHEET_TAB_GIDS.ESSENTIAL_BUNDLES),
  PROTEKSI_QOALA:
    process.env.NEXT_PUBLIC_CSV_PROTEKSI_QOALA ||
    sheetCsvUrl(SHEET_TAB_GIDS.PROTEKSI_QOALA),
  PROMO_CC_BNPL:
    process.env.NEXT_PUBLIC_CSV_PROMO_CC_BNPL ||
    sheetNameCsvUrl("11 Promo CC BNPL"),
  MASTER_VAS:
    process.env.NEXT_PUBLIC_CSV_MASTER_VAS ||
    sheetNameCsvUrl("12. Master VAS"),
  PRODUK_FOKUS:
    process.env.NEXT_PUBLIC_CSV_PRODUK_BEST_SELLER ||
    process.env.NEXT_PUBLIC_CSV_PRODUK_FOKUS ||
    sheetNameCsvUrl("13. Produk Best Seller"),
  PROMO_BANK:
    process.env.NEXT_PUBLIC_CSV_PROMO_BANK || "",
  BNPL_PROMO:
    process.env.NEXT_PUBLIC_CSV_BNPL || "",
  TRADEIN_LAKU6:
    process.env.NEXT_PUBLIC_CSV_TRADEIN_LAKU6 ||
    sheetCsvUrl(SHEET_TAB_GIDS.TRADEIN_LAKU6),
  SIMULASI_ETP_TESTER:
    process.env.NEXT_PUBLIC_CSV_SIMULASI_ETP_TESTER ||
    sheetCsvUrl(SHEET_TAB_GIDS.SIMULASI_ETP_TESTER),
  LEGACY_APPLE_DEVICES:
    process.env.NEXT_PUBLIC_CSV_LEGACY_APPLE_DEVICES ||
    sheetCsvUrl(SHEET_TAB_GIDS.LEGACY_APPLE_DEVICES),
  STAFF_SALES:
    process.env.NEXT_PUBLIC_CSV_STAFF_SALES ||
    sheetCsvUrl(SHEET_TAB_GIDS.STAFF_SALES),
  MASTER_PROMO_ACC:
    process.env.NEXT_PUBLIC_CSV_MASTER_PROMO_ACC ||
    sheetNameCsvUrl("10. Master Promo Acc"),
  // Alias backward-compatible
  LOB_APPLE_DEVICES:
    process.env.NEXT_PUBLIC_CSV_LOB_DEVICES ||
    sheetCsvUrl(SHEET_TAB_GIDS.LEGACY_APPLE_DEVICES),
};

export type SheetCsvSourceType = "custom" | "sheetName" | "gid";

export interface SheetCsvUrlCandidate {
  url: string;
  source: SheetCsvSourceType;
}

const SHEET_NAME_PRIMARY_KEYS = new Set<keyof typeof GOOGLE_SHEET_CSV_URLS>([
  "PROMO_CC_BNPL",
  "MASTER_VAS",
  "PRODUK_FOKUS",
  "MASTER_PROMO_ACC",
]);

const CUSTOM_ENV_CSV_BY_KEY: Partial<Record<keyof typeof GOOGLE_SHEET_CSV_URLS, string | undefined>> = {
  PRICE_LIST_APPLE_DEVICE: process.env.NEXT_PUBLIC_CSV_PRICE_LIST_DEVICE,
  PRICE_LIST_ACCESSORIES: process.env.NEXT_PUBLIC_CSV_PRICE_LIST_ACCESSORIES,
  PRICE_LIST_QOALA: process.env.NEXT_PUBLIC_CSV_PRICE_LIST_QOALA,
  MASTER_DEVICES: process.env.NEXT_PUBLIC_CSV_MASTER_DEVICES,
  COMPARISON_MATRIX: process.env.NEXT_PUBLIC_CSV_COMPARISON_MATRIX,
  MASTER_ACCESSORIES: process.env.NEXT_PUBLIC_CSV_MASTER_ACCESSORIES,
  ESSENTIAL_BUNDLES: process.env.NEXT_PUBLIC_CSV_ESSENTIAL_BUNDLES,
  PROTEKSI_QOALA: process.env.NEXT_PUBLIC_CSV_PROTEKSI_QOALA,
  PROMO_CC_BNPL: process.env.NEXT_PUBLIC_CSV_PROMO_CC_BNPL,
  MASTER_VAS: process.env.NEXT_PUBLIC_CSV_MASTER_VAS,
  PRODUK_FOKUS:
    process.env.NEXT_PUBLIC_CSV_PRODUK_BEST_SELLER ||
    process.env.NEXT_PUBLIC_CSV_PRODUK_FOKUS,
  PROMO_BANK: process.env.NEXT_PUBLIC_CSV_PROMO_BANK,
  BNPL_PROMO: process.env.NEXT_PUBLIC_CSV_BNPL,
  TRADEIN_LAKU6: process.env.NEXT_PUBLIC_CSV_TRADEIN_LAKU6,
  SIMULASI_ETP_TESTER: process.env.NEXT_PUBLIC_CSV_SIMULASI_ETP_TESTER,
  LEGACY_APPLE_DEVICES: process.env.NEXT_PUBLIC_CSV_LEGACY_APPLE_DEVICES,
  STAFF_SALES: process.env.NEXT_PUBLIC_CSV_STAFF_SALES,
  MASTER_PROMO_ACC: process.env.NEXT_PUBLIC_CSV_MASTER_PROMO_ACC,
  LOB_APPLE_DEVICES: process.env.NEXT_PUBLIC_CSV_LOB_DEVICES,
};

const TAB_NAME_BY_KEY: Partial<Record<keyof typeof GOOGLE_SHEET_CSV_URLS, string>> =
  Object.fromEntries(
    SHEET_TAB_REGISTRY.map((item) => [item.key, item.tabName])
  );

export function getSheetTabDisplayName(key: keyof typeof GOOGLE_SHEET_CSV_URLS): string {
  if (key === "PROMO_BANK") return "Promo Bank (2B)";
  if (key === "BNPL_PROMO") return "BNPL Custom (2C)";
  if (key === "LOB_APPLE_DEVICES") return "8. Legacy Apple Devices";
  return TAB_NAME_BY_KEY[key] || String(key);
}

/**
 * Menghasilkan daftar kandidat URL CSV berurutan (Multi-Fallback).
 * Untuk PROMO_CC_BNPL, MASTER_VAS, PRODUK_FOKUS, MASTER_PROMO_ACC:
 *   1. Custom URL dari env / parameter override
 *   2. Fetch berbasis nama tab (`gviz/tq?tqx=out:csv&sheet=...`)
 *   3. Fallback GID (`export?format=csv&gid=...`)
 */
export function getSheetCsvUrlCandidatesByKey(
  key: keyof typeof GOOGLE_SHEET_CSV_URLS,
  customOverrideUrl?: string
): SheetCsvUrlCandidate[] {
  const candidates: SheetCsvUrlCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (url: string | undefined, source: SheetCsvSourceType) => {
    const clean = String(url || "").trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push({ url: clean, source });
  };

  // 1. Explicit override or NEXT_PUBLIC_CSV_* env var
  pushCandidate(customOverrideUrl, "custom");
  pushCandidate(CUSTOM_ENV_CSV_BY_KEY[key], "custom");

  const tabName = TAB_NAME_BY_KEY[key];
  const gidKey = (key === "LOB_APPLE_DEVICES" ? "LEGACY_APPLE_DEVICES" : key) as keyof typeof SHEET_TAB_GIDS;
  const gidValue = SHEET_TAB_GIDS[gidKey];

  if (SHEET_NAME_PRIMARY_KEYS.has(key)) {
    // 2. Sheet name URL -> Fallback alt sheetName -> 3. Fallback GID URL
    if (key === "PROMO_CC_BNPL") {
      pushCandidate(sheetNameCsvUrl("11 Promo CC BNPL"), "sheetName");
    }
    if (tabName) pushCandidate(sheetNameCsvUrl(tabName), "sheetName");
    if (key === "PRODUK_FOKUS") {
      // Fallback ke nama tab lama apabila spreadsheet belum memublikasikan rename terbaru
      pushCandidate(sheetNameCsvUrl("13. Produk Fokus"), "sheetName");
    }
    if (gidValue) pushCandidate(sheetCsvUrl(gidValue), "gid");
  } else {
    // Standard tabs: GID URL -> Sheet name fallback
    if (gidValue) pushCandidate(sheetCsvUrl(gidValue), "gid");
    if (tabName) pushCandidate(sheetNameCsvUrl(tabName), "sheetName");
  }

  // Fallback to legacy resolved static map if still empty
  if (candidates.length === 0 && GOOGLE_SHEET_CSV_URLS[key]) {
    pushCandidate(GOOGLE_SHEET_CSV_URLS[key], "custom");
  }

  return candidates;
}

export function getSheetCsvUrlByKey(
  key: keyof typeof GOOGLE_SHEET_CSV_URLS
): string {
  return GOOGLE_SHEET_CSV_URLS[key] || "";
}

export function hasConfiguredLiveSheets(): boolean {
  return (
    Boolean(SPREADSHEET_ID.trim()) &&
    SPREADSHEET_ID.trim() !== "GANTI_DENGAN_ID_SPREADSHEET_ANDA" &&
    Object.values(GOOGLE_SHEET_CSV_URLS).some((url) => Boolean(url && url.trim()))
  );
}
