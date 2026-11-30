export interface NormalizedPricelistItem {
  id: string;
  sku: string; // Kode SAP Article / ETP (mis. APPMGN63ID/A atau KLABRONZE-24M)
  upcEan?: string; // Kode Barcode UPC / EAN untuk scan produk
  productGroup: "Device" | "Acc" | "Qoala"; // Untuk filter utama Device / Acc / Qoala
  category: string; // Misal: "iPhone", "MacBook", "iPad", "Apple Watch", "AirPods", "Casing", "Adapter", "Screen Protector", "Lens Protector", "Strap Watch", "24 Bulan"
  typeName: string; // Tipe Device / Tipe Acc (tanpa kapasitas & harga untuk dropdown)
  fullName: string; // Nama lengkap item termasuk kapasitas & warna untuk tabel Master Pricelist
  brand: string; // Misal: "Apple", "Kora", "SwitchEasy", "UAG", "Qoala", dll.
  srp: number; // Normal Price / MSRP
  promoPrice?: number; // Promotion Price / Net Price
  isLegacy?: boolean; // Penanda dari tab 8. Legacy Apple Devices
  isPriority24M?: boolean; // Prioritas tenor 24 bulan untuk Qoala
  badge?: string;
}

/** Temuan saat parsing — ditampilkan di tab Audit, tidak ada lagi baris yang hilang diam-diam. */
export interface ParseIssue {
  level: "error" | "warn";
  sheet: string;
  row?: number; // nomor baris data (perkiraan, 1 = baris data pertama setelah header)
  message: string;
}

type Row = Record<string, any>;

/* =========================================================================
 * Helper dasar
 * ========================================================================= */

/** Normalisasi nama kolom: "Promotion   Price" == "promotion price" == "Promotion_Price" */
const nk = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v).trim());

function indexRow(row: Row): Map<string, any> {
  const m = new Map<string, any>();
  for (const [k, v] of Object.entries(row)) {
    const key = nk(k);
    if (key && !m.has(key)) m.set(key, v);
  }
  return m;
}

/** Ambil nilai pertama yang TIDAK kosong dari daftar alias nama kolom. */
function pick(m: Map<string, any>, ...aliases: string[]): any {
  for (const a of aliases) {
    const v = m.get(nk(a));
    if (v !== undefined && v !== null && str(v) !== "") return v;
  }
  return undefined;
}

/**
 * Membersihkan kapasitas (64GB, 128GB, 256GB, 512GB, 1TB, 2TB) & harga
 * agar pilihan dropdown LOB tampil bersih sesuai Revisi 1.
 */
export function formatCleanDropdownLabel(rawName: string): string {
  return rawName
    .replace(/\b(64|128|256|512)\s?GB\b/gi, "")
    .replace(/\b[1248]\s?TB\b/gi, "")
    .replace(/Rp\s?[\d.,]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\(\s*\)/g, "")
    .trim();
}

/**
 * ✅ FIX UTAMA: kode lama membuang semua titik ("Rp 11.499.000" → "11.499.000" → NaN → 0),
 * sehingga harga berformat Indonesia dianggap 0 dan barisnya hilang.
 * Sekarang mengerti: 11499000 | "11.499.000" | "Rp 11.499.000,-" | "11,499,000" | "11499000.00"
 */
export function parseNumericPrice(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) && val > 0 ? val : 0;
  let s = str(val).replace(/rp|idr/gi, "").replace(/\s/g, "").replace(/[,.]-$/, "");
  if (!s || /^(nan|-|n\/a|null|#.*)$/i.test(s)) return 0;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); // 11.499.000
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ""); // 11,499,000
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", "."); // 1499000,50
  else s = s.replace(/[^0-9.-]/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * ✅ FIX: jika sheet punya baris judul di atas tabel, header terbaca sebagai "__EMPTY_1", "Unnamed: 4", dst.
 * Fungsi ini mencari baris header sebenarnya lalu mengganti nama kolomnya.
 */
const HEADER_HINTS = new Set(
  [
    "sap article", "sku", "sapdescription", "sap description", "description", "nama produk", "nama_produk",
    "normal price", "msrp", "srp", "price", "harga", "promotion price", "premi", "tier", "category",
    "kategori", "infinite article", "upc", "ean", "durasi", "tenor",
  ].map(nk)
);

function repairRows(rows: Row[]): Row[] {
  if (!rows || !rows.length) return [];
  const keys = Object.keys(rows[0]);
  const generic = keys.filter((k) => /^__empty/i.test(k) || /^unnamed/i.test(k) || /^column\d+$/i.test(k)).length;
  if (generic < Math.max(2, keys.length / 2)) return rows; // header sudah benar

  const limit = Math.min(rows.length, 30);
  for (let i = 0; i < limit; i++) {
    const hits = keys.filter((k) => HEADER_HINTS.has(nk(str(rows[i][k])))).length;
    if (hits >= 2) {
      const newKeys = keys.map((k, j) => str(rows[i][k]) || `col${j}`);
      return rows.slice(i + 1).map((r) => {
        const o: Row = {};
        keys.forEach((k, j) => (o[newKeys[j]] = r[k]));
        return o;
      });
    }
  }
  return rows;
}

function detectAppleLob(rawCat: string, name: string): string {
  const text = `${rawCat} ${name}`.toUpperCase();
  if (/IPHONE/.test(text)) return "iPhone";
  if (/IPAD/.test(text)) return "iPad";
  if (/WATCH/.test(text)) return "Apple Watch";
  if (/AIRPODS/.test(text)) return "AirPods";
  // ✅ FIX: sebelumnya includes("MBA") ikut mengenai kata seperti "COMBAT"; sekarang pakai batas kata
  if (/\b(MACBOOK|IMAC|MAC|MBA|MBP)\b/.test(text) || /MACBOOK/.test(text)) return "MacBook";
  return "Apple Device";
}

function detectBrand(productGroup: "Device" | "Acc" | "Qoala", name: string, explicitBrand?: string): string {
  if (explicitBrand && explicitBrand.trim()) return explicitBrand.trim();
  if (productGroup === "Device") return "Apple";
  if (productGroup === "Qoala") return "Qoala";

  const knownBrands = [
    "Apple", "Kora", "SwitchEasy", "UAG", "Spigen", "Skinarma", "Case-Mate", "Kate Spade", "Coach",
    "Tech21", "OtterBox", "Belkin", "Anker", "Momax", "Zagg", "PanzerGlass", "AmazingThing", "Laut",
    "Adam Elements",
  ];
  const upper = name.toUpperCase();
  const found = knownBrands.find((b) => upper.includes(b.toUpperCase()));
  return found || "Digimap Acc";
}

/* =========================================================================
 * 1. Parser Device (PRICE LIST APPLE DEVICE, 1. Master Devices, 8. Legacy Apple Devices, CSV Master Database)
 * Termasuk memperbaiki kolom bergeser pada CSV baris 434+ (Infinite Article berisi SAP Article).
 * ========================================================================= */
export function parseDeviceRows(
  rows: Row[],
  isLegacy = false,
  issues: ParseIssue[] = [],
  sheet = isLegacy ? "Legacy Devices" : "Devices"
): NormalizedPricelistItem[] {
  const items: NormalizedPricelistItem[] = [];

  repairRows(rows).forEach((raw, idx) => {
    const m = indexRow(raw);
    const rowNo = idx + 1;

    const col0 = str(pick(m, "Infinite Article"));
    const col1 = str(pick(m, "SAP Article", "SKU", "Kode SKU", "Material"));
    const col2 = str(pick(m, "SAPDescription", "SAP Description", "Material Description", "Description", "Model", "Nama_Produk"));
    const col3 = str(pick(m, "Category", "LOB", "Kategori"));
    const col4 = str(pick(m, "Unnamed: 4"));

    // Deteksi pergeseran kolom seperti pada Master_Database_Apple_Smart_Ch.csv baris 434+
    const isShifted = /^(APP|M)/i.test(col0) && col3.toUpperCase().startsWith("APP");

    const sku = (isShifted ? col0 : col1 || col4).replace(/\s+/g, "");
    const fullName = isShifted ? col1 : col2; // ✅ FIX: pengecekan kosong sekarang memakai nama SETELAH koreksi geser
    const rawCategory = isShifted ? col2 : col3;

    if (!sku && !fullName) return; // baris kosong
    if (col3 === "EOL Status") return; // baris header yang terulang
    if (/^#(ERROR|REF|N\/A|VALUE|NAME)/i.test(col3) || /^#/.test(fullName)) {
      issues.push({ level: "warn", sheet, row: rowNo, message: `Baris berisi error Excel (${col3 || fullName}) — dilewati. Perbaiki di file master.` });
      return;
    }
    if (!fullName || fullName.toLowerCase() === "nan") return;

    const normalPrice = parseNumericPrice(pick(m, "Normal Price", "SRP", "MSRP", "Price", "Harga", "Retail Price"));
    const promoRaw = parseNumericPrice(pick(m, "Promotion Price", "Promo", "Promo_Price", "Promo Price", "Net Price"));

    if (!sku) {
      // baris judul seksi (mis. "Macbook Air 2021") tanpa harga → normal, abaikan. Ada harga tapi tanpa SKU → laporkan.
      if (normalPrice || promoRaw) issues.push({ level: "warn", sheet, row: rowNo, message: `"${fullName}" punya harga tapi SKU kosong — dilewati.` });
      return;
    }
    if (!normalPrice && !promoRaw) {
      issues.push({ level: "error", sheet, row: rowNo, message: `${sku} "${fullName}" harga kosong/0/tidak terbaca — tidak masuk website.` });
      return;
    }

    const upcEan = str(pick(m, "UPC", "EAN", "UPC/EAN", "Barcode", "UPC EAN"));
    const lob = detectAppleLob(rawCategory, fullName);
    const hasPromo = promoRaw > 0 && (normalPrice === 0 || promoRaw < normalPrice);

    items.push({
      id: `${isLegacy ? "leg" : "dev"}-${sku}-${idx}`,
      sku,
      upcEan: upcEan || undefined,
      productGroup: "Device",
      category: lob,
      typeName: formatCleanDropdownLabel(fullName),
      fullName,
      brand: "Apple",
      srp: normalPrice || promoRaw,
      promoPrice: hasPromo ? promoRaw : undefined,
      isLegacy,
      badge: isLegacy ? "LEGACY" : hasPromo ? "PROMO" : undefined,
    });
  });

  return items;
}

/* =========================================================================
 * 2. Parser Accessories (seluruh 4.200+ baris tab PRICE LIST ACCESSORIES & 3. Master Accessories)
 * ========================================================================= */

/** ✅ FIX urutan: lens & screen dicek DULU (sebelumnya "Lens Protector" jatuh ke Casing karena kata COVER/GLASS). */
function detectAccCategory(rawSub: string, fullName: string): string {
  const upper = `${rawSub} ${fullName}`.toUpperCase();
  if (/\bLENS\b|\bCAMERA\s+(PROTECTOR|COVER|RING)/.test(upper)) return "Lens Protector";
  if (/TEMPERED|SCREEN|GLASS|ANTI[\s-]?GLARE|ANTI[\s-]?SCRATCH/.test(upper)) return "Screen Protector";
  if (/\b(CASE|CASES|CASING|COVER|FOLIO|BUMPER)\b/.test(upper)) return "Casing";
  if (/\b(STRAP|BAND|LOOP)\b/.test(upper)) return "Strap Watch";
  if (/ADAPTER|ADAPTOR|CHARGER|CHARGING|CABLE|KABEL|MAGSAFE|POWER\s?BANK|\bUSB\b/.test(upper)) return "Adapter & Power";
  return rawSub || "Aksesoris Lainnya";
}

export function parseAccessoryRows(
  rows: Row[],
  issues: ParseIssue[] = [],
  sheet = "Accessories"
): NormalizedPricelistItem[] {
  const items: NormalizedPricelistItem[] = [];

  repairRows(rows).forEach((raw, idx) => {
    const m = indexRow(raw);
    const rowNo = idx + 1;

    const sku = str(pick(m, "SAP Article", "SKU", "Kode_SKU", "Kode SKU", "Material", "Article")).replace(/\s+/g, "");
    const fullName = str(pick(m, "SAPDescription", "SAP Description", "Nama_Produk", "Nama Produk", "Name", "Description"));

    if (!sku && !fullName) return;
    if (!fullName || fullName.toLowerCase() === "nan") return;

    const srp = parseNumericPrice(pick(m, "MSRP", "Normal Price", "SRP", "Price", "Harga"));
    const promo = parseNumericPrice(pick(m, "Harga Jual Promo", "Promotion Price", "Promo", "Net", "Net Price"));

    if (!sku) {
      if (srp || promo) issues.push({ level: "warn", sheet, row: rowNo, message: `"${fullName}" punya harga tapi SKU kosong — dilewati.` });
      return;
    }
    if (!srp && !promo) {
      issues.push({ level: "error", sheet, row: rowNo, message: `${sku} "${fullName}" harga kosong/0/tidak terbaca — tidak masuk website.` });
      return;
    }

    const rawSub = str(pick(m, "Kategori_Acc", "Kategori Acc", "Category", "Tier", "SubCategory", "Sub Category"));
    const upcEan = str(pick(m, "UPC", "EAN", "UPC/EAN", "Barcode", "UPC EAN"));
    const explicitBrand = str(pick(m, "Merk", "Brand"));
    const badgeRaw = str(pick(m, "Badge"));
    const hasPromo = promo > 0 && (srp === 0 || promo < srp);

    items.push({
      id: `acc-${sku}-${idx}`,
      sku,
      upcEan: upcEan || undefined,
      productGroup: "Acc",
      category: detectAccCategory(rawSub, fullName),
      typeName: formatCleanDropdownLabel(fullName),
      fullName,
      brand: detectBrand("Acc", fullName, explicitBrand),
      srp: srp || promo,
      promoPrice: hasPromo ? promo : undefined,
      badge: hasPromo ? "PROMO" : badgeRaw || undefined,
    });
  });

  return items;
}

/* =========================================================================
 * 3. Parser Proteksi Qoala (8 Tier x 3 Tenor dari PRICE LIST QOALA & 5. Proteksi Qoala)
 * Mengurutkan tenor 24 Bulan di posisi teratas (Prioritas Utama).
 * ========================================================================= */

/** ✅ FIX: sebelumnya tenor selain 24/18 otomatis dianggap "12 Bulan" (36 bln, dll jadi salah). */
function detectMonths(sku: string, duration: string, tier: string): number {
  const cands = [
    sku.match(/(\d{1,2})\s*M\b/i),
    duration.match(/(\d{1,2})/),
    tier.match(/(\d{1,2})\s*(?:bulan|bln|month|m)\b/i),
  ];
  for (const c of cands) {
    const n = c ? parseInt(c[1], 10) : 0;
    if (n >= 1 && n <= 60) return n;
  }
  return 0;
}

export function parseQoalaRows(
  rows: Row[],
  issues: ParseIssue[] = [],
  sheet = "Qoala"
): NormalizedPricelistItem[] {
  const items: NormalizedPricelistItem[] = [];

  repairRows(rows).forEach((raw, idx) => {
    const m = indexRow(raw);
    const rowNo = idx + 1;

    const sku = str(pick(m, "SKU_ETP", "SKU ETP", "SAP Article", "Kode_Artikel", "Kode Artikel", "Tier_ID", "SKU")).replace(/\s+/g, "");
    const rawDuration = str(pick(m, "Durasi", "Tenor", "Duration", "Bulan"));
    const tierName = str(pick(m, "Tier", "Nama_Paket", "Nama Paket", "SAPDescription", "SAP Description", "Paket", "Plan"));
    const rangeInfo = str(pick(m, "Range_Harga", "Range Harga", "Keterangan"));
    const price = parseNumericPrice(pick(m, "Premi", "Premium", "Harga", "SRP", "Normal Price", "Price"));

    if (!sku && !tierName) return;
    if (!sku) {
      issues.push({ level: "warn", sheet, row: rowNo, message: `Qoala "${tierName}" tanpa SKU ETP — dilewati.` });
      return;
    }
    if (!price) {
      issues.push({ level: "error", sheet, row: rowNo, message: `Qoala ${sku} premi/harga kosong atau tidak terbaca — tidak masuk website.` });
      return;
    }

    const months = detectMonths(sku, rawDuration, tierName);
    if (!months) issues.push({ level: "warn", sheet, row: rowNo, message: `Qoala ${sku}: tenor tidak terbaca.` });
    const durationLabel = months ? `${months} Bulan` : "Tenor ?";
    const is24M = months === 24;

    const fullName = tierName.toLowerCase().includes("qoala")
      ? `${tierName}${rangeInfo ? ` (${rangeInfo})` : ""}`
      : `Proteksi Qoala ${tierName || sku} (${durationLabel})${rangeInfo ? ` - ${rangeInfo}` : ""}`;

    items.push({
      id: `qoa-${sku}-${idx}`,
      sku,
      productGroup: "Qoala",
      category: durationLabel,
      typeName: tierName || sku,
      fullName,
      brand: "Qoala",
      srp: price,
      isPriority24M: is24M,
      badge: is24M ? "PRIORITAS 24 BLN" : undefined,
    });
  });

  // Prioritaskan 24 Bulan, lalu tenor yang lebih panjang (sort stabil → urutan tier dari sheet terjaga)
  const monthsOf = (i: NormalizedPricelistItem) => parseInt(i.category, 10) || 0;
  return items.sort((a, b) => Number(Boolean(b.isPriority24M)) - Number(Boolean(a.isPriority24M)) || monthsOf(b) - monthsOf(a));
}

/**
 * ⚠️ Fallback Master Data Qoala — DATA CADANGAN, bukan dari pricelist.
 * Hanya 4 tier × 3 tenor (komentar kode menyebut 8 tier). Angka ini harus dicocokkan dengan pricelist Qoala resmi.
 * Pakai lewat buildMasterCatalog() supaya pemakaian fallback tercatat di Audit.
 */
export const DEFAULT_QOALA_MASTER: NormalizedPricelistItem[] = [
  { id: "qoa-bronze-24", sku: "KLABRONZE-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLABRONZE", fullName: "Proteksi Qoala KLABRONZE (24 Bulan)", brand: "Qoala", srp: 499000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-silver-24", sku: "KLASILVER-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLASILVER", fullName: "Proteksi Qoala KLASILVER (24 Bulan)", brand: "Qoala", srp: 749000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-gold-24", sku: "KLAGOLD-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLAGOLD", fullName: "Proteksi Qoala KLAGOLD (24 Bulan)", brand: "Qoala", srp: 1199000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-emerald-24", sku: "KLAEMERALD-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLAEMERALD", fullName: "Proteksi Qoala KLAEMERALD (24 Bulan)", brand: "Qoala", srp: 1899000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-bronze-18", sku: "KLABRONZE-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLABRONZE", fullName: "Proteksi Qoala KLABRONZE (18 Bulan)", brand: "Qoala", srp: 399000 },
  { id: "qoa-silver-18", sku: "KLASILVER-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLASILVER", fullName: "Proteksi Qoala KLASILVER (18 Bulan)", brand: "Qoala", srp: 599000 },
  { id: "qoa-gold-18", sku: "KLAGOLD-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLAGOLD", fullName: "Proteksi Qoala KLAGOLD (18 Bulan)", brand: "Qoala", srp: 949000 },
  { id: "qoa-emerald-18", sku: "KLAEMERALD-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLAEMERALD", fullName: "Proteksi Qoala KLAEMERALD (18 Bulan)", brand: "Qoala", srp: 1499000 },
  { id: "qoa-bronze-12", sku: "KLABRONZE-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLABRONZE", fullName: "Proteksi Qoala KLABRONZE (12 Bulan)", brand: "Qoala", srp: 299000 },
  { id: "qoa-silver-12", sku: "KLASILVER-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLASILVER", fullName: "Proteksi Qoala KLASILVER (12 Bulan)", brand: "Qoala", srp: 449000 },
  { id: "qoa-gold-12", sku: "KLAGOLD-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLAGOLD", fullName: "Proteksi Qoala KLAGOLD (12 Bulan)", brand: "Qoala", srp: 699000 },
  { id: "qoa-emerald-12", sku: "KLAEMERALD-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLAEMERALD", fullName: "Proteksi Qoala KLAEMERALD (12 Bulan)", brand: "Qoala", srp: 1099000 },
];

/* =========================================================================
 * 4. BARU — buildMasterCatalog: pengganti pola `sheetData["A"] || sheetData["B"]`
 *    • mencocokkan nama sheet secara fleksibel & menggabungkan SEMUA sheet yang cocok
 *    • membuang SKU ganda (dan mencatat bila harganya berbeda)
 *    • fallback Qoala hanya dipakai bila sheet kosong, dan DICATAT sebagai temuan
 * ========================================================================= */

export type SheetData = Record<string, Row[] | undefined>;
export type CatalogKey = "devices" | "legacy" | "accessories" | "qoala";

export interface MasterCatalog {
  devices: NormalizedPricelistItem[];
  legacy: NormalizedPricelistItem[];
  accessories: NormalizedPricelistItem[];
  qoala: NormalizedPricelistItem[];
  qoalaSource: "sheet" | "fallback";
  issues: ParseIssue[];
  sheetReport: { sheet: string; mappedTo: CatalogKey | null; rows: number; parsed: number; headers: string[] }[];
}

/** Penugasan manual sheet → kategori dari tab Audit ("ignore" = abaikan sheet). */
export type SheetOverrides = Record<string, CatalogKey | "ignore">;

/** Jumlah baris Qoala yang diharapkan (8 tier × 3 tenor). Ubah bila struktur pricelist Qoala berbeda. */
export const EXPECTED_QOALA_ROWS = 24;

export function mapSheetName(name: string): CatalogKey | null {
  const n = name.toLowerCase();
  if (/legacy|lama/.test(n)) return "legacy";
  if (/qoala|proteksi|protection/.test(n)) return "qoala";
  if (/accessor|aksesori|aksesoris/.test(n)) return "accessories";
  if (/device|iphone|ipad|macbook|apple/.test(n)) return "devices";
  return null;
}

function mergeUnique(
  list: NormalizedPricelistItem[],
  label: string,
  issues: ParseIssue[],
  keyFn: (i: NormalizedPricelistItem) => string = (i) => i.sku.toUpperCase()
): NormalizedPricelistItem[] {
  const seen = new Map<string, NormalizedPricelistItem>();
  for (const it of list) {
    const k = keyFn(it);
    const prev = seen.get(k);
    if (!prev) {
      seen.set(k, it);
    } else if (prev.srp !== it.srp) {
      issues.push({ level: "warn", sheet: label, message: `SKU ${it.sku} ganda dengan harga berbeda (${prev.srp} vs ${it.srp}); dipakai yang pertama.` });
    }
  }
  return Array.from(seen.values());
}

export function buildMasterCatalog(sheetData: SheetData, overrides: SheetOverrides = {}): MasterCatalog {
  const issues: ParseIssue[] = [];
  if (!Object.keys(sheetData ?? {}).length) {
    issues.push({
      level: "error",
      sheet: "-",
      message: "Belum ada data master. Klik “Upload Excel” → pilih modul → “Terapkan ke Master Database App”.",
    });
  }
  const bucket: Record<CatalogKey, NormalizedPricelistItem[]> = { devices: [], legacy: [], accessories: [], qoala: [] };
  const sheetReport: MasterCatalog["sheetReport"] = [];

  for (const [sheet, rows] of Object.entries(sheetData ?? {})) {
    const ov = overrides[sheet];
    const key = ov === "ignore" ? null : ov ?? mapSheetName(sheet);
    const count = rows?.length ?? 0;
    const headers = count ? Object.keys(rows![0]).slice(0, 14) : [];
    if (!key) {
      sheetReport.push({ sheet, mappedTo: null, rows: count, parsed: 0, headers });
      if (!ov) issues.push({ level: "warn", sheet, message: "Nama sheet tidak dikenali — pilih kategorinya manual di tab Audit." });
      continue;
    }
    if (!count) {
      issues.push({ level: "warn", sheet, message: "Sheet kosong." });
      sheetReport.push({ sheet, mappedTo: key, rows: 0, parsed: 0, headers });
      continue;
    }
    const parsed =
      key === "devices" ? parseDeviceRows(rows!, false, issues, sheet)
      : key === "legacy" ? parseDeviceRows(rows!, true, issues, sheet)
      : key === "accessories" ? parseAccessoryRows(rows!, issues, sheet)
      : parseQoalaRows(rows!, issues, sheet);
    bucket[key].push(...parsed);
    sheetReport.push({ sheet, mappedTo: key, rows: count, parsed: parsed.length, headers });
    if (count > 10 && parsed.length < count * 0.5) {
      issues.push({ level: "warn", sheet, message: `Hanya ${parsed.length} dari ${count} baris terbaca. Cek nama kolom & format harga.` });
    }
  }

  const devices = mergeUnique(bucket.devices, "Devices", issues);
  const legacy = mergeUnique(bucket.legacy, "Legacy Devices", issues);
  const accessories = mergeUnique(bucket.accessories, "Accessories", issues);
  let qoala = mergeUnique(bucket.qoala, "Qoala", issues, (i) => `${i.sku.toUpperCase()}|${i.fullName}`);

  let qoalaSource: MasterCatalog["qoalaSource"] = "sheet";
  if (!qoala.length) {
    qoala = DEFAULT_QOALA_MASTER;
    qoalaSource = "fallback";
    issues.push({
      level: "error",
      sheet: "Qoala",
      message: "Tidak ada data Qoala yang terbaca dari sheet → website memakai DEFAULT_QOALA_MASTER (data cadangan, harga bisa tidak sesuai pricelist).",
    });
  } else if (qoala.length !== EXPECTED_QOALA_ROWS) {
    issues.push({ level: "warn", sheet: "Qoala", message: `Terbaca ${qoala.length} paket Qoala, diharapkan ${EXPECTED_QOALA_ROWS} (8 tier × 3 tenor).` });
  }

  if (!devices.length) issues.push({ level: "error", sheet: "Devices", message: "Tidak ada device yang terbaca. Cek nama sheet & kolom SKU/harga." });
  if (!accessories.length) issues.push({ level: "error", sheet: "Accessories", message: "Tidak ada aksesoris yang terbaca. Cek nama sheet & kolom SKU/harga." });

  return { devices, legacy, accessories, qoala, qoalaSource, issues, sheetReport };
}


/* =========================================================================
 * 5. BARU — Modul upload (Sync Hub): Devices / Accessories / Promo CC / BNPL / Trade In / Qoala
 *    Modul yang dipilih saat upload menentukan kategori sheet, jadi nama sheet tidak lagi menentukan.
 * ========================================================================= */

export type ModuleKey = "devices" | "accessories" | "promoCC" | "bnpl" | "tradeIn" | "qoala";

export const MODULE_LABEL: Record<ModuleKey, string> = {
  devices: "Devices",
  accessories: "Accessories",
  promoCC: "Promo CC",
  bnpl: "BNPL",
  tradeIn: "Trade In",
  qoala: "Qoala",
};

export interface ModuleData {
  sheetData: SheetData;
  fileNames: string[];
  updatedAt: number;
}
export type ModuleStore = Partial<Record<ModuleKey, ModuleData>>;

/** Bangun katalog dari data per-modul. Sheet bernama "legacy/lama" di modul Devices masuk ke tab Legacy. */
export function buildCatalogFromModules(store: ModuleStore, userOverrides: SheetOverrides = {}): MasterCatalog {
  const sheets: SheetData = {};
  const ov: SheetOverrides = {};
  (["devices", "accessories", "qoala"] as const).forEach((mod) => {
    const d = store[mod];
    if (!d) return;
    for (const [name, rows] of Object.entries(d.sheetData)) {
      const key = `${mod}/${name}`;
      sheets[key] = rows;
      ov[key] = mod === "devices" && /legacy|lama/i.test(name) ? "legacy" : mod;
    }
  });
  return buildMasterCatalog(sheets, { ...ov, ...userOverrides });
}
