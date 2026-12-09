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

export interface NormalizedProviderItem {
  id: string;
  jenis: "Bank CC" | "BNPL";
  namaProvider: string;
  program: string;
  tenor: string;
  benefit: string;
  minTransaksi: number;
  keterangan?: string;
}

export interface NormalizedTradeInItem {
  id: string;
  brand: string;
  kategori?: string;
  model: string;
  storage?: string;
  estimasiHarga: number;
  hargaGradeB?: number;
  hargaGradeC?: number;
  kondisi?: string;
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
- Helper dasar
- ========================================================================= */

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
- Membersihkan kapasitas (64GB, 128GB, 256GB, 512GB, 1TB, 2TB) & harga
- agar pilihan dropdown LOB tampil bersih sesuai Revisi 1.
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
- Parsing harga berformat Indonesia & Internasional:
- 11499000 | "11.499.000" | "Rp 11.499.000,-" | "11,499,000" | "11499000.00"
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
- Jika sheet punya baris judul di atas tabel, header terbaca sebagai "__EMPTY_1", "Unnamed: 4", dst.
- Fungsi ini mencari baris header sebenarnya lalu mengganti nama kolomnya.
 */
const HEADER_HINTS = new Set(
  [
    "sap article", "sku", "sapdescription", "sap description", "description", "nama produk", "nama_produk",
    "model_varian", "model varian", "normal price", "msrp", "msrp_normal", "srp", "price", "harga",
    "promotion price", "harga_srp_promo", "harga_promo", "premi", "tier", "kode_tier", "category",
    "kategori", "infinite article", "upc", "ean", "durasi", "tenor", "nama_bank", "nama_provider",
    "tipe_device_lama", "harga_grade_a",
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
- 1. Parser Device (PRICE LIST APPLE DEVICE, 1. Master Devices, 8. Legacy Apple Devices, CSV Master Database)
- ========================================================================= */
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
    const col1 = str(pick(m, "SAP Article", "SAP_Article", "SKU", "Kode SKU", "SKU / Article Code", "Material"));
    const col2 = str(
      pick(
        m,
        "SAPDescription",
        "SAP Description",
        "Material Description",
        "Description",
        "Model_Varian",
        "Model Varian",
        "Model",
        "Nama_Produk",
        "Nama Produk"
      )
    );
    const col3 = str(pick(m, "Category", "LOB", "Kategori"));
    const col4 = str(pick(m, "Unnamed: 4"));

    // Deteksi pergeseran kolom seperti pada Master_Database_Apple_Smart_Ch.csv baris 434+
    const isShifted = /^(APP|M)/i.test(col0) && col3.toUpperCase().startsWith("APP");

    const sku = (isShifted ? col0 : col1 || col4).replace(/\s+/g, "");
    const rawModel = isShifted ? col1 : col2;
    const storageCol = str(pick(m, "Storage", "Kapasitas"));
    const fullName =
      rawModel && storageCol && storageCol !== "-" && !rawModel.toUpperCase().includes(storageCol.toUpperCase())
        ? `${rawModel} (${storageCol})`
        : rawModel;
    const rawCategory = isShifted ? col2 : col3;

    if (!sku && !fullName) return; // baris kosong
    if (col3 === "EOL Status") return; // baris header yang terulang
    if (/^#(ERROR|REF|N\/A|VALUE|NAME)/i.test(col3) || /^#/.test(fullName)) {
      issues.push({
        level: "warn",
        sheet,
        row: rowNo,
        message: `Baris berisi error Excel (${col3 || fullName}) — dilewati. Perbaiki di file master.`,
      });
      return;
    }
    if (!fullName || fullName.toLowerCase() === "nan") return;

    const normalPrice = parseNumericPrice(
      pick(m, "Normal Price", "MSRP_Normal", "Harga_Normal", "SRP", "MSRP", "Price", "Harga", "Retail Price")
    );
    const promoRaw = parseNumericPrice(
      pick(m, "Promotion Price", "Harga_SRP_Promo", "Harga_Promo", "Promo", "Promo_Price", "Promo Price", "Net Price")
    );

    if (!sku) {
      if (normalPrice || promoRaw) {
        issues.push({
          level: "warn",
          sheet,
          row: rowNo,
          message: `"${fullName}" punya harga tapi SKU kosong — dilewati.`,
        });
      }
      return;
    }
    if (!normalPrice && !promoRaw) {
      issues.push({
        level: "error",
        sheet,
        row: rowNo,
        message: `${sku} "${fullName}" harga kosong/0/tidak terbaca — tidak masuk website.`,
      });
      return;
    }

    const upcEan = str(pick(m, "UPC", "EAN", "UPC/EAN", "Barcode", "Barcode_EAN", "UPC EAN"));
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
- 2. Parser Accessories (seluruh 4.200+ baris tab PRICE LIST ACCESSORIES & 3. Master Accessories)
- ========================================================================= */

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

    const sku = str(
      pick(m, "SAP Article", "SAP_Article", "SKU", "Kode_SKU", "Kode SKU", "SKU / Article Code", "Material", "Article")
    ).replace(/\s+/g, "");
    const fullName = str(
      pick(m, "SAPDescription", "SAP Description", "Nama_Produk", "Nama Produk", "Name", "Description")
    );

    if (!sku && !fullName) return;
    if (!fullName || fullName.toLowerCase() === "nan") return;

    const srp = parseNumericPrice(
      pick(m, "MSRP", "Reference SRP", "Normal Price", "Harga_Normal", "SRP", "Price", "Harga")
    );
    const promo = parseNumericPrice(
      pick(m, "Harga Jual Promo", "Harga_Promo", "Repricing Cash", "Promotion Price", "Promo", "Net", "Net Price")
    );

    if (!sku) {
      if (srp || promo) {
        issues.push({
          level: "warn",
          sheet,
          row: rowNo,
          message: `"${fullName}" punya harga tapi SKU kosong — dilewati.`,
        });
      }
      return;
    }
    if (!srp && !promo) {
      issues.push({
        level: "error",
        sheet,
        row: rowNo,
        message: `${sku} "${fullName}" harga kosong/0/tidak terbaca — tidak masuk website.`,
      });
      return;
    }

    const rawSub = str(
      pick(m, "Kategori_Acc", "Kategori Acc", "Kategori_Aksesoris", "Category", "Tier", "SubCategory", "Sub Category")
    );
    const upcEan = str(pick(m, "UPC", "EAN", "UPC/EAN", "Barcode", "Barcode_EAN", "UPC EAN"));
    const explicitBrand = str(pick(m, "Merk", "Merek", "Brand"));
    const badgeRaw = str(pick(m, "Badge", "Label_Best_Seller"));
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
      badge: hasPromo ? "PROMO" : badgeRaw && badgeRaw !== "Regular" ? badgeRaw : undefined,
    });
  });

  return items;
}

/* =========================================================================
- 3. Parser Proteksi Qoala (8 Tier x 3 Tenor dari PRICE LIST QOALA & 5. Proteksi Qoala)
- Mendukung format baris per-tenor (SKU_ETP, Durasi, Premi) maupun format lebar per-tier (Premi_12_Bln, Premi_18_Bln, Premi_24_Bln).
- ========================================================================= */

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

    // Cek format lebar (1 baris berisi Premi_12_Bln, Premi_18_Bln, Premi_24_Bln)
    const p12 = parseNumericPrice(pick(m, "Premi_12_Bln", "Premi 12 Bln", "12 Bulan", "12M"));
    const p18 = parseNumericPrice(pick(m, "Premi_18_Bln", "Premi 18 Bln", "18 Bulan", "18M"));
    const p24 = parseNumericPrice(pick(m, "Premi_24_Bln", "Premi 24 Bln", "24 Bulan", "24M"));
    const kodeTier = str(pick(m, "Kode_Tier", "Kode Tier", "Tier"));

    if (kodeTier && (p12 > 0 || p18 > 0 || p24 > 0)) {
      const namaPaket = str(pick(m, "Nama_Paket", "Nama Paket")) || `Proteksi Qoala ${kodeTier}`;
      const tenors: { months: number; price: number; sku: string }[] = [
        { months: 24, price: p24, sku: str(pick(m, "SKU_24_Bln")) || `${kodeTier}-24M` },
        { months: 18, price: p18, sku: str(pick(m, "SKU_18_Bln")) || `${kodeTier}-18M` },
        { months: 12, price: p12, sku: str(pick(m, "SKU_12_Bln")) || `${kodeTier}-12M` },
      ];
      for (const t of tenors) {
        if (t.price <= 0) continue;
        const is24M = t.months === 24;
        items.push({
          id: `qoa-${t.sku}-${idx}`,
          sku: t.sku,
          productGroup: "Qoala",
          category: `${t.months} Bulan`,
          typeName: kodeTier,
          fullName: `${namaPaket} (${t.months} Bulan)`,
          brand: "Qoala",
          srp: t.price,
          isPriority24M: is24M,
          badge: is24M ? "PRIORITAS 24 BLN" : undefined,
        });
      }
      return;
    }

    // Format standar per-baris (SKU_ETP, Durasi, Premi)
    const sku = str(
      pick(m, "SKU_ETP", "SKU ETP", "SAP Article", "Kode_Artikel", "Kode Artikel", "Tier_ID", "SKU")
    ).replace(/\s+/g, "");
    const rawDuration = str(pick(m, "Durasi", "Tenor", "Duration", "Bulan"));
    const tierName = str(
      pick(m, "Tier", "Kode_Tier", "Nama_Paket", "Nama Paket", "SAPDescription", "SAP Description", "Paket", "Plan")
    );
    const rangeInfo = str(pick(m, "Range_Harga", "Range Harga", "Keterangan"));
    const price = parseNumericPrice(pick(m, "Premi", "Premium", "Harga", "SRP", "Normal Price", "Price"));

    if (!sku && !tierName) return;
    if (!sku) {
      issues.push({ level: "warn", sheet, row: rowNo, message: `Qoala "${tierName}" tanpa SKU ETP — dilewati.` });
      return;
    }
    if (!price) {
      issues.push({
        level: "error",
        sheet,
        row: rowNo,
        message: `Qoala ${sku} premi/harga kosong atau tidak terbaca — tidak masuk website.`,
      });
      return;
    }

    const months = detectMonths(sku, rawDuration, tierName);
    if (!months) {
      issues.push({ level: "warn", sheet, row: rowNo, message: `Qoala ${sku}: tenor tidak terbaca.` });
    }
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

  // Prioritaskan 24 Bulan, lalu tenor yang lebih panjang
  const monthsOf = (i: NormalizedPricelistItem) => parseInt(i.category, 10) || 0;
  return items.sort(
    (a, b) => Number(Boolean(b.isPriority24M)) - Number(Boolean(a.isPriority24M)) || monthsOf(b) - monthsOf(a)
  );
}

/**
- Fallback Master Data Qoala (8 Tier Resmi Terbaru × 3 Tenor = 24 Paket)
 */
export const DEFAULT_QOALA_MASTER: NormalizedPricelistItem[] = [
  // Prioritas 24 Bulan (8 Tier)
  { id: "qoa-bronze-24", sku: "KLABRONZE-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLABRONZE", fullName: "Proteksi Qoala KLABRONZE (24 Bulan)", brand: "Qoala", srp: 280000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-silver-24", sku: "KLASILVER-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLASILVER", fullName: "Proteksi Qoala KLASILVER (24 Bulan)", brand: "Qoala", srp: 490000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-gold-24", sku: "KLAGOLD-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLAGOLD", fullName: "Proteksi Qoala KLAGOLD (24 Bulan)", brand: "Qoala", srp: 700000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-emerald-24", sku: "KLAEMERALD-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLAEMERALD", fullName: "Proteksi Qoala KLAEMERALD (24 Bulan)", brand: "Qoala", srp: 1315000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-diamond-24", sku: "KLADIAMOND-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLADIAMOND", fullName: "Proteksi Qoala KLADIAMOND (24 Bulan)", brand: "Qoala", srp: 1975000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-platinum-24", sku: "KLAPLATINUM-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLAPLATINUM", fullName: "Proteksi Qoala KLAPLATINUM (24 Bulan)", brand: "Qoala", srp: 2645000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-titanium-24", sku: "KLATITANIUM-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLATITANIUM", fullName: "Proteksi Qoala KLATITANIUM (24 Bulan)", brand: "Qoala", srp: 3735000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  { id: "qoa-vvip-24", sku: "KLAVVIP-24M", productGroup: "Qoala", category: "24 Bulan", typeName: "KLAVVIP", fullName: "Proteksi Qoala KLAVVIP (24 Bulan)", brand: "Qoala", srp: 5065000, isPriority24M: true, badge: "PRIORITAS 24 BLN" },
  // 18 Bulan (8 Tier)
  { id: "qoa-bronze-18", sku: "KLABRONZE-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLABRONZE", fullName: "Proteksi Qoala KLABRONZE (18 Bulan)", brand: "Qoala", srp: 250000 },
  { id: "qoa-silver-18", sku: "KLASILVER-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLASILVER", fullName: "Proteksi Qoala KLASILVER (18 Bulan)", brand: "Qoala", srp: 440000 },
  { id: "qoa-gold-18", sku: "KLAGOLD-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLAGOLD", fullName: "Proteksi Qoala KLAGOLD (18 Bulan)", brand: "Qoala", srp: 625000 },
  { id: "qoa-emerald-18", sku: "KLAEMERALD-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLAEMERALD", fullName: "Proteksi Qoala KLAEMERALD (18 Bulan)", brand: "Qoala", srp: 1175000 },
  { id: "qoa-diamond-18", sku: "KLADIAMOND-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLADIAMOND", fullName: "Proteksi Qoala KLADIAMOND (18 Bulan)", brand: "Qoala", srp: 1765000 },
  { id: "qoa-platinum-18", sku: "KLAPLATINUM-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLAPLATINUM", fullName: "Proteksi Qoala KLAPLATINUM (18 Bulan)", brand: "Qoala", srp: 2360000 },
  { id: "qoa-titanium-18", sku: "KLATITANIUM-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLATITANIUM", fullName: "Proteksi Qoala KLATITANIUM (18 Bulan)", brand: "Qoala", srp: 3335000 },
  { id: "qoa-vvip-18", sku: "KLAVVIP-18M", productGroup: "Qoala", category: "18 Bulan", typeName: "KLAVVIP", fullName: "Proteksi Qoala KLAVVIP (18 Bulan)", brand: "Qoala", srp: 4525000 },
  // 12 Bulan (8 Tier)
  { id: "qoa-bronze-12", sku: "KLABRONZE-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLABRONZE", fullName: "Proteksi Qoala KLABRONZE (12 Bulan)", brand: "Qoala", srp: 200000 },
  { id: "qoa-silver-12", sku: "KLASILVER-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLASILVER", fullName: "Proteksi Qoala KLASILVER (12 Bulan)", brand: "Qoala", srp: 350000 },
  { id: "qoa-gold-12", sku: "KLAGOLD-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLAGOLD", fullName: "Proteksi Qoala KLAGOLD (12 Bulan)", brand: "Qoala", srp: 500000 },
  { id: "qoa-emerald-12", sku: "KLAEMERALD-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLAEMERALD", fullName: "Proteksi Qoala KLAEMERALD (12 Bulan)", brand: "Qoala", srp: 940000 },
  { id: "qoa-diamond-12", sku: "KLADIAMOND-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLADIAMOND", fullName: "Proteksi Qoala KLADIAMOND (12 Bulan)", brand: "Qoala", srp: 1410000 },
  { id: "qoa-platinum-12", sku: "KLAPLATINUM-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLAPLATINUM", fullName: "Proteksi Qoala KLAPLATINUM (12 Bulan)", brand: "Qoala", srp: 1890000 },
  { id: "qoa-titanium-12", sku: "KLATITANIUM-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLATITANIUM", fullName: "Proteksi Qoala KLATITANIUM (12 Bulan)", brand: "Qoala", srp: 2670000 },
  { id: "qoa-vvip-12", sku: "KLAVVIP-12M", productGroup: "Qoala", category: "12 Bulan", typeName: "KLAVVIP", fullName: "Proteksi Qoala KLAVVIP (12 Bulan)", brand: "Qoala", srp: 3620000 },
];

/* =========================================================================
- 3B. Parser Provider (Bank CC & BNPL) dan Trade-In
- ========================================================================= */
export function parseProviderRows(
  rows: Row[],
  issues: ParseIssue[] = [],
  sheet = "Providers",
  defaultJenis?: "Bank CC" | "BNPL"
): NormalizedProviderItem[] {
  const items: NormalizedProviderItem[] = [];

  repairRows(rows).forEach((raw, idx) => {
    const m = indexRow(raw);
    const rowNo = idx + 1;

    const metode = str(pick(m, "Metode Pembayaran", "Jenis", "Tipe", "Category"));
    const namaProvider = str(
      pick(m, "Nama_Bank", "Nama Bank", "Nama_Provider", "Nama Provider", "Bank", "Provider", "Merchant")
    );
    const program = str(
      pick(m, "Nama_Program", "Nama Program", "Program", "Jenis_Kartu", "Skema", "Catatan_Promo")
    );
    const tenor = str(pick(m, "Tenor_Tersedia", "Tenor Tersedia", "Tenor", "Cicilan"));
    const benefit = str(pick(m, "Benefit", "Promo", "Cashback", "Catatan_Promo", "Bunga_Bulanan_Pct", "Bunga_Pct"));
    const minTrx = parseNumericPrice(pick(m, "Min_Transaksi", "Min Transaksi", "Minimum Transaksi", "Min_Trx"));
    const keterangan = str(pick(m, "Syarat_Ketentuan", "Keterangan", "Catatan", "Remarks"));
    const id = str(pick(m, "Bank_ID", "BNPL_ID", "Promo_ID", "Provider_ID", "ID")) || `PRV-${idx + 1}`;

    if (!namaProvider && !program) return;
    if (!namaProvider) {
      issues.push({ level: "warn", sheet, row: rowNo, message: `Baris provider tanpa nama bank/BNPL — dilewati.` });
      return;
    }

    const isBnpl =
      defaultJenis === "BNPL" ||
      /bnpl|paylater|kredivo|akulaku|indodana|spaylater|home\s?credit|aeon/i.test(`${metode} ${namaProvider} ${sheet}`);

    items.push({
      id,
      jenis: isBnpl ? "BNPL" : "Bank CC",
      namaProvider,
      program: program || (isBnpl ? "PayLater / Cicilan Tanpa Kartu" : "Cicilan 0% & Promo Bank"),
      tenor: tenor || "3, 6, 12, 24 Bln",
      benefit: benefit || (isBnpl ? "Instan Approval" : "Cicilan 0%"),
      minTransaksi: minTrx,
      keterangan: keterangan || undefined,
    });
  });

  return items;
}

export function parseTradeInPricelistRows(
  rows: Row[],
  issues: ParseIssue[] = [],
  sheet = "Trade-In"
): NormalizedTradeInItem[] {
  const items: NormalizedTradeInItem[] = [];

  repairRows(rows).forEach((raw, idx) => {
    const m = indexRow(raw);
    const rowNo = idx + 1;

    const model = str(
      pick(
        m,
        "Tipe_Device_Lama",
        "Tipe Device Lama",
        "Brand Tipe Lama",
        "Produk/Model",
        "Produk",
        "Model",
        "Model_Varian",
        "Nama_Produk",
        "Device"
      )
    );
    const storage = str(pick(m, "Storage", "Penyimpanan", "Kapasitas"));
    const brand = str(pick(m, "Brand", "Merek")) || "Apple";
    const kategori = str(pick(m, "Kategori", "Kategori Device"));
    const estimasi = parseNumericPrice(
      pick(
        m,
        "Harga_Grade_A",
        "Estimasi Harga Grade A",
        "Harga Grade A",
        "Harga_TradeIn",
        "Estimasi_Harga",
        "Harga",
        "SRP"
      )
    );
    const hargaGradeB = parseNumericPrice(
      pick(m, "Harga_Grade_B", "Estimasi Harga Grade B", "Harga Grade B")
    );
    const hargaGradeC = parseNumericPrice(
      pick(m, "Harga_Grade_C", "Estimasi Harga Grade C", "Harga Grade C")
    );
    const kondisi = str(pick(m, "Kondisi", "Grade"));
    const id = str(pick(m, "TradeIn_ID", "TradeIn ID", "SKU/ID", "SKU", "ID")) || `TI-${idx + 1}`;

    if (!model) return;
    if (!estimasi) {
      issues.push({
        level: "warn",
        sheet,
        row: rowNo,
        message: `Trade-In "${model}" harga estimasi kosong/0 — dilewati.`,
      });
      return;
    }

    items.push({
      id,
      brand,
      kategori: kategori || undefined,
      model,
      storage: storage || undefined,
      estimasiHarga: estimasi,
      hargaGradeB: hargaGradeB || undefined,
      hargaGradeC: hargaGradeC || undefined,
      kondisi: kondisi || undefined,
    });
  });

  return items;
}

/* =========================================================================
- 4. buildMasterCatalog: pengganti pola `sheetData["A"] || sheetData["B"]`
- ========================================================================= */

export type SheetData = Record<string, Row[] | undefined>;
export type CatalogKey = "devices" | "legacy" | "accessories" | "qoala" | "providers" | "tradeIn";

export interface MasterCatalog {
  devices: NormalizedPricelistItem[];
  legacy: NormalizedPricelistItem[];
  accessories: NormalizedPricelistItem[];
  qoala: NormalizedPricelistItem[];
  providers: NormalizedProviderItem[];
  tradeIn: NormalizedTradeInItem[];
  qoalaSource: "sheet" | "fallback";
  issues: ParseIssue[];
  sheetReport: { sheet: string; mappedTo: CatalogKey | null; rows: number; parsed: number; headers: string[] }[];
}

/** Penugasan manual sheet → kategori dari tab Audit ("ignore" = abaikan sheet). */
export type SheetOverrides = Record<string, CatalogKey | "ignore">;

/** Jumlah baris Qoala yang diharapkan (8 tier × 3 tenor). */
export const EXPECTED_QOALA_ROWS = 24;

export function mapSheetName(name: string): CatalogKey | null {
  const n = name.toLowerCase();
  if (/legacy|lama/.test(n)) return "legacy";
  if (/qoala|proteksi|protection/.test(n)) return "qoala";
  if (/accessor|aksesori|aksesoris/.test(n)) return "accessories";
  if (/promo|bank|cc|bnpl|paylater|provider|cicilan/.test(n)) return "providers";
  if (/trade[\s_-]?in|laku6|tukar/.test(n)) return "tradeIn";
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
      issues.push({
        level: "warn",
        sheet: label,
        message: `SKU ${it.sku} ganda dengan harga berbeda (${prev.srp} vs ${it.srp}); dipakai yang pertama.`,
      });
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
  const bucket: Record<Exclude<CatalogKey, "providers" | "tradeIn">, NormalizedPricelistItem[]> = {
    devices: [],
    legacy: [],
    accessories: [],
    qoala: [],
  };
  const providerBucket: NormalizedProviderItem[] = [];
  const tradeInBucket: NormalizedTradeInItem[] = [];
  const sheetReport: MasterCatalog["sheetReport"] = [];

  for (const [sheet, rows] of Object.entries(sheetData ?? {})) {
    const ov = overrides[sheet];
    const key = ov === "ignore" ? null : ov ?? mapSheetName(sheet);
    const count = rows?.length ?? 0;
    const headers = count ? Object.keys(rows![0]).slice(0, 14) : [];
    if (!key) {
      sheetReport.push({ sheet, mappedTo: null, rows: count, parsed: 0, headers });
      if (!ov) {
        issues.push({ level: "warn", sheet, message: "Nama sheet tidak dikenali — pilih kategorinya manual di tab Audit." });
      }
      continue;
    }
    if (!count) {
      issues.push({ level: "warn", sheet, message: "Sheet kosong." });
      sheetReport.push({ sheet, mappedTo: key, rows: 0, parsed: 0, headers });
      continue;
    }

    if (key === "providers") {
      const defaultJenis = sheet.toLowerCase().startsWith("bnpl/") ? "BNPL" : undefined;
      const parsed = parseProviderRows(rows!, issues, sheet, defaultJenis);
      providerBucket.push(...parsed);
      sheetReport.push({ sheet, mappedTo: key, rows: count, parsed: parsed.length, headers });
      continue;
    }

    if (key === "tradeIn") {
      const parsed = parseTradeInPricelistRows(rows!, issues, sheet);
      tradeInBucket.push(...parsed);
      sheetReport.push({ sheet, mappedTo: key, rows: count, parsed: parsed.length, headers });
      continue;
    }

    const parsed =
      key === "devices"
        ? parseDeviceRows(rows!, false, issues, sheet)
        : key === "legacy"
        ? parseDeviceRows(rows!, true, issues, sheet)
        : key === "accessories"
        ? parseAccessoryRows(rows!, issues, sheet)
        : parseQoalaRows(rows!, issues, sheet);
    bucket[key].push(...parsed);
    sheetReport.push({ sheet, mappedTo: key, rows: count, parsed: parsed.length, headers });
    if (count > 10 && parsed.length < count * 0.5) {
      issues.push({
        level: "warn",
        sheet,
        message: `Hanya ${parsed.length} dari ${count} baris terbaca. Cek nama kolom & format harga.`,
      });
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
      message:
        "Tidak ada data Qoala yang terbaca dari sheet → website memakai DEFAULT_QOALA_MASTER (data cadangan, harga bisa tidak sesuai pricelist).",
    });
  } else if (qoala.length !== EXPECTED_QOALA_ROWS) {
    issues.push({
      level: "warn",
      sheet: "Qoala",
      message: `Terbaca ${qoala.length} paket Qoala, diharapkan ${EXPECTED_QOALA_ROWS} (8 tier × 3 tenor).`,
    });
  }

  if (!devices.length) {
    issues.push({ level: "error", sheet: "Devices", message: "Tidak ada device yang terbaca. Cek nama sheet & kolom SKU/harga." });
  }
  if (!accessories.length) {
    issues.push({
      level: "error",
      sheet: "Accessories",
      message: "Tidak ada aksesoris yang terbaca. Cek nama sheet & kolom SKU/harga.",
    });
  }

  return {
    devices,
    legacy,
    accessories,
    qoala,
    providers: providerBucket,
    tradeIn: tradeInBucket,
    qoalaSource,
    issues,
    sheetReport,
  };
}

/* =========================================================================
- 5. Modul upload (Sync Hub): Devices / Accessories / Promo CC / BNPL / Trade In / Qoala
- ========================================================================= */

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

/** Bangun katalog dari data per-modul. Mencakup Devices, Accessories, Qoala, Promo CC, BNPL, dan Trade-In. */
export function buildCatalogFromModules(store: ModuleStore, userOverrides: SheetOverrides = {}): MasterCatalog {
  const sheets: SheetData = {};
  const ov: SheetOverrides = {};
  (["devices", "accessories", "qoala", "promoCC", "bnpl", "tradeIn"] as const).forEach((mod) => {
    const d = store[mod];
    if (!d) return;
    for (const [name, rows] of Object.entries(d.sheetData)) {
      const key = `${mod}/${name}`;
      sheets[key] = rows;
      if (mod === "devices") {
        ov[key] = /legacy|lama/i.test(name) ? "legacy" : "devices";
      } else if (mod === "promoCC" || mod === "bnpl") {
        ov[key] = "providers";
      } else {
        ov[key] = mod;
      }
    }
  });
  return buildMasterCatalog(sheets, { ...ov, ...userOverrides });
}
