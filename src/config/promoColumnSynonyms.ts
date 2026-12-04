// src/config/promoColumnSynonyms.ts
// Kamus pemetaan sinonim kolom untuk konversi otomatis file Excel promo mentah (.xlsx/.xls/.csv)
// menjadi struktur Template Standar Website DIGI CHOICE.
// Anda dapat menambahkan kata kunci/sinonim baru (huruf kecil/besar bebas, pencocokan case-insensitive)
// pada masing-masing array di bawah ini kapan saja.

export type StandardPromoColumnKey =
  | "code"
  | "title"
  | "scope"
  | "promoType"
  | "targetSku"
  | "targetKeyword"
  | "discountType"
  | "discountValue"
  | "requiredWithDevice"
  | "targetLob"
  | "minTransaction"
  | "period"
  | "startDate"
  | "endDate"
  | "providerName"
  | "notes"
  | "status";

/**
 * Nama sheet baku pada file Excel Template Standar Website (.xlsx).
 */
export const STANDARD_PROMO_SHEET_NAME = "Promo Berjalan";

/**
 * Nama kolom baku sesuai file Excel Template Standar Website (.xlsx).
 */
export const STANDARD_PROMO_COLUMNS: Record<StandardPromoColumnKey, string> = {
  code: "Kode Promo",
  title: "Nama Promo",
  scope: "Scope",
  promoType: "Promo Type",
  targetSku: "Target SKU",
  targetKeyword: "Target Keyword",
  discountType: "Tipe Diskon",
  discountValue: "Nominal Diskon",
  requiredWithDevice: "Required With Device",
  targetLob: "Target LOB",
  minTransaction: "Min Transaksi",
  period: "Periode",
  startDate: "Tanggal Mulai",
  endDate: "Tanggal Berakhir",
  providerName: "Provider",
  notes: "Keterangan",
  status: "Status",
};

/**
 * Urutan 9 kolom inti pada Excel Template Standar (.xlsx, sheet 'Promo Berjalan').
 */
export const STANDARD_PROMO_CORE_HEADERS: readonly string[] = [
  STANDARD_PROMO_COLUMNS.code,
  STANDARD_PROMO_COLUMNS.title,
  STANDARD_PROMO_COLUMNS.scope,
  STANDARD_PROMO_COLUMNS.promoType,
  STANDARD_PROMO_COLUMNS.targetSku,
  STANDARD_PROMO_COLUMNS.targetKeyword,
  STANDARD_PROMO_COLUMNS.discountType,
  STANDARD_PROMO_COLUMNS.discountValue,
  STANDARD_PROMO_COLUMNS.requiredWithDevice,
];

/**
 * Kamus sinonim kolom (case-insensitive).
 * Urutan dari yang paling spesifik hingga paling umum.
 */
export const PROMO_COLUMN_SYNONYMS: Record<StandardPromoColumnKey, string[]> = {
  code: [
    "kode promo",
    "promo code",
    "kode program",
    "no. br",
    "no br",
    "no.br",
    "nobr",
    "br no",
    "br number",
    "promo id",
    "id promo",
    "kode br",
    "code",
  ],
  title: [
    "nama promo",
    "promo title",
    "judul promo",
    "deskripsi promo",
    "nama program",
    "program promo",
    "promo name",
    "program bundling",
    "program",
    "title",
    "judul",
    "campaign",
  ],
  scope: [
    "scope",
    "promo scope",
    "lingkup",
    "lingkup promo",
    "kategori promo",
    "target scope",
    "segmen",
    "kategori item",
  ],
  promoType: [
    "promo type",
    "tipe promo",
    "jenis promo",
    "skema promo",
    "skema",
    "mekanisme",
    "program type",
    "jenis program",
  ],
  targetSku: [
    "target sku",
    "target_sku",
    "sku target",
    "sku / article code",
    "sap article",
    "sap_article",
    "article code",
    "kode sku",
    "sku barang",
    "kode artikel",
    "sku",
    "article",
  ],
  targetKeyword: [
    "target keyword",
    "keyword",
    "produk target",
    "target produk",
    "nama produk lengkap",
    "nama produk",
    "nama barang",
    "deskripsi produk",
    "product name",
    "item name",
    "sap description",
    "sapdescription",
    "desc",
    "description",
  ],
  discountType: [
    "tipe diskon",
    "discount type",
    "jenis diskon",
    "jenis potongan",
    "format diskon",
    "tipe potongan",
    "calc type",
  ],
  discountValue: [
    "nominal diskon",
    "discount value",
    "benefit bundling for customer",
    "benefit bundling",
    "potongan harga",
    "nilai diskon",
    "nilai potongan",
    "nominal potongan",
    "promo price",
    "harga potongan",
    "diskon",
    "potongan",
    "benefit",
    "cashback",
    "nominal",
  ],
  requiredWithDevice: [
    "required with device",
    "wajib dengan device",
    "wajib device",
    "pairing device",
    "pairing sku",
    "device sku",
    "sku device",
    "syarat device",
    "syarat unit",
    "bundling with sku",
    "eligible device",
    "device pendamping",
  ],
  targetLob: [
    "target lob",
    "kategori / lob",
    "lob",
    "device lob",
    "lini produk",
    "line of business",
  ],
  minTransaction: [
    "min transaksi",
    "min. transaksi",
    "min transaction",
    "minimal transaksi",
    "minimal belanja",
    "min belanja",
    "minimum spend",
    "min trx",
  ],
  period: [
    "periode",
    "periode promo",
    "period",
    "masa berlaku",
    "effective date",
    "periode berlaku",
    "tanggal berlaku",
  ],
  startDate: [
    "tanggal mulai",
    "tgl mulai",
    "start date",
    "mulai berlaku",
    "valid from",
    "effective from",
    "dari tanggal",
    "date start",
  ],
  endDate: [
    "tanggal berakhir",
    "tgl berakhir",
    "tanggal selesai",
    "tgl selesai",
    "end date",
    "berlaku sampai",
    "valid until",
    "expired date",
    "sampai tanggal",
    "date end",
  ],
  providerName: [
    "provider",
    "provider partner",
    "nama bank",
    "nama provider",
    "partner",
    "bank / provider",
    "metode pembayaran",
  ],
  notes: [
    "keterangan",
    "syarat & ketentuan",
    "catatan",
    "notes",
    "note",
    "remarks",
    "tnc",
  ],
  status: [
    "status",
    "status promo",
    "aktif",
    "active",
    "state",
  ],
};

/**
 * Sinonim khusus untuk mendeteksi sheet format Matrix Bundling mentah
 * (seperti file PWP Digimap/Digiplus dengan 2 kolom Article/Desc bersebelahan: Utama + Bundling with).
 */
export const RAW_BUNDLING_MATRIX_SYNONYMS = {
  mainArticle: ["article", "sku", "main article", "device sku", "kode artikel"],
  mainDesc: ["desc", "description", "nama produk", "product name"],
  mainPrice: ["current price", "normal price", "retail price", "harga", "price"],
  bundleSection: ["bundling with", "bundling with :", "pairing", "paired with"],
  bundleBenefit: [
    "benefit bundling for customer",
    "benefit bundling",
    "benefit",
    "potongan",
    "diskon",
  ],
  programCol: ["program", "keterangan program", "skema", "remark"],
  noBrCol: ["no. br", "no.br", "no br", "kode promo", "br"],
};

/**
 * Daftar kata kunci gabungan untuk mendeteksi baris header pada 15 baris pertama Excel/CSV.
 */
export const PROMO_HEADER_DETECT_KEYWORDS: string[] = Array.from(
  new Set([
    ...Object.values(PROMO_COLUMN_SYNONYMS).flat(),
    ...RAW_BUNDLING_MATRIX_SYNONYMS.mainArticle,
    ...RAW_BUNDLING_MATRIX_SYNONYMS.mainDesc,
    ...RAW_BUNDLING_MATRIX_SYNONYMS.bundleSection,
    ...RAW_BUNDLING_MATRIX_SYNONYMS.bundleBenefit,
  ])
);
