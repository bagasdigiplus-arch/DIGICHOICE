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

function parseNumericPrice(val: unknown): number {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, "");
  const num = Number(cleaned);
  return isNaN(num) || num <= 0 ? 0 : num;
}

function detectAppleLob(rawCat: string, name: string): string {
  const text = `${rawCat} ${name}`.toUpperCase();
  if (text.includes("IPHONE")) return "iPhone";
  if (text.includes("IPAD")) return "iPad";
  if (text.includes("WATCH")) return "Apple Watch";
  if (text.includes("AIRPODS")) return "AirPods";
  if (
    text.includes("MAC") ||
    text.includes("MBA") ||
    text.includes("MBP") ||
    text.includes("IMAC")
  ) {
    return "MacBook";
  }
  return "Apple Device";
}

function detectBrand(productGroup: "Device" | "Acc" | "Qoala", name: string, explicitBrand?: string): string {
  if (explicitBrand && explicitBrand.trim()) return explicitBrand.trim();
  if (productGroup === "Device") return "Apple";
  if (productGroup === "Qoala") return "Qoala";

  const knownBrands = [
    "Apple",
    "Kora",
    "SwitchEasy",
    "UAG",
    "Spigen",
    "Skinarma",
    "Case-Mate",
    "Kate Spade",
    "Coach",
    "Tech21",
    "OtterBox",
    "Belkin",
    "Anker",
    "Momax",
    "Zagg",
    "PanzerGlass",
    "AmazingThing",
    "Laut",
    "Adam Elements",
  ];
  const upper = name.toUpperCase();
  const found = knownBrands.find((b) => upper.includes(b.toUpperCase()));
  return found || "Digimap Acc";
}

/**
 * 1. Parser Device (Menangani tab PRICE LIST APPLE DEVICE, 1. Master Devices, & CSV Master Database)
 * Termasuk memperbaiki kolom bergeser pada CSV baris 434+ (Infinite Article berisi SAP Article).
 */
export function parseDeviceRows(rows: Record<string, any>[], isLegacy = false): NormalizedPricelistItem[] {
  const items: NormalizedPricelistItem[] = [];

  rows.forEach((row, idx) => {
    const col0 = String(row["Infinite Article"] ?? "").trim();
    const col1 = String(row["SAP Article"] ?? row["SKU"] ?? row["sku"] ?? "").trim();
    const col2 = String(row["SAPDescription"] ?? row["Model"] ?? row["Nama_Produk"] ?? "").trim();
    const col3 = String(row["Category"] ?? row["LOB"] ?? "").trim();
    const col4 = String(row["Unnamed: 4"] ?? "").trim();

    // Skip baris header section (misal: "Macbook Air 2021") atau baris kosong
    if (!col2 || col2.toLowerCase() === "nan" || col3 === "EOL Status" || col3.startsWith("#ERROR")) {
      return;
    }

    // Deteksi pergeseran kolom seperti pada Master_Database_Apple_Smart_Ch.csv baris 434+
    const isShifted =
      (col0.startsWith("APP") || col0.startsWith("MH") || col0.startsWith("MX") || col0.startsWith("M")) &&
      col3.startsWith("APP");

    const sku = isShifted ? col0 : col1 || col4;
    const fullName = isShifted ? col1 : col2;
    const rawCategory = isShifted ? col2 : col3;
    const upcEan = String(
      row["UPC"] ?? row["EAN"] ?? row["UPC/EAN"] ?? row["Barcode"] ?? ""
    ).trim();

    const normalPrice = parseNumericPrice(
      row["Normal Price"] ?? row["SRP"] ?? row["MSRP"] ?? row["Price"] ?? row["price"]
    );
    const promoRaw = parseNumericPrice(
      row["Promotion Price"] ?? row["Promotion   Price"] ?? row["Promo"] ?? row["Promo_Price"]
    );

    if (!sku || (!normalPrice && !promoRaw)) return;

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

/**
 * 2. Parser Accessories (Menangani seluruh 4.200+ baris tab PRICE LIST ACCESSORIES & 3. Master Accessories)
 */
export function parseAccessoryRows(rows: Record<string, any>[]): NormalizedPricelistItem[] {
  const items: NormalizedPricelistItem[] = [];

  rows.forEach((row, idx) => {
    const sku = String(
      row["SAP Article"] ?? row["SKU"] ?? row["sku"] ?? row["Kode_SKU"] ?? ""
    ).trim();
    const fullName = String(
      row["SAPDescription"] ?? row["Nama_Produk"] ?? row["Name"] ?? row["Description"] ?? ""
    ).trim();

    if (!sku || !fullName || fullName.toLowerCase() === "nan") return;

    const rawSub = String(
      row["Kategori_Acc"] ?? row["Category"] ?? row["Tier"] ?? row["SubCategory"] ?? ""
    ).trim();
    const upcEan = String(
      row["UPC"] ?? row["EAN"] ?? row["UPC/EAN"] ?? row["Barcode"] ?? ""
    ).trim();
    const explicitBrand = String(row["Merk"] ?? row["Brand"] ?? "").trim();

    const srp = parseNumericPrice(
      row["MSRP"] ?? row["Normal Price"] ?? row["SRP"] ?? row["Price"]
    );
    const promo = parseNumericPrice(
      row["Harga Jual Promo"] ?? row["Promotion Price"] ?? row["Promo"] ?? row["Net"]
    );

    if (!srp && !promo) return;

    // Normalisasi 5 kategori utama Aksesoris
    let category = rawSub || "Aksesoris Lainnya";
    const upper = `${rawSub} ${fullName}`.toUpperCase();
    if (upper.includes("CASE") || upper.includes("CASING") || upper.includes("COVER")) {
      category = "Casing";
    } else if (upper.includes("ADAPTER") || upper.includes("CHARGER") || upper.includes("CABLE") || upper.includes("MAGSAFE")) {
      category = "Adapter & Power";
    } else if (upper.includes("TEMPERED") || upper.includes("SCREEN") || upper.includes("GLASS")) {
      category = "Screen Protector";
    } else if (upper.includes("LENS")) {
      category = "Lens Protector";
    } else if (upper.includes("STRAP") || upper.includes("BAND")) {
      category = "Strap Watch";
    }

    const hasPromo = promo > 0 && (srp === 0 || promo < srp);

    items.push({
      id: `acc-${sku}-${idx}`,
      sku,
      upcEan: upcEan || undefined,
      productGroup: "Acc",
      category,
      typeName: formatCleanDropdownLabel(fullName),
      fullName,
      brand: detectBrand("Acc", fullName, explicitBrand),
      srp: srp || promo,
      promoPrice: hasPromo ? promo : undefined,
      badge: hasPromo ? "PROMO" : row["Badge"] || undefined,
    });
  });

  return items;
}

/**
 * 3. Parser Proteksi Qoala (Menangani 8 Tier x 3 Tenor dari PRICE LIST QOALA & 5. Proteksi Qoala)
 * Mengurutkan tenor 24 Bulan di posisi teratas (Prioritas Utama).
 */
export function parseQoalaRows(rows: Record<string, any>[]): NormalizedPricelistItem[] {
  const items: NormalizedPricelistItem[] = [];

  rows.forEach((row, idx) => {
    const sku = String(
      row["SKU_ETP"] ?? row["SAP Article"] ?? row["Kode_Artikel"] ?? row["Tier_ID"] ?? ""
    ).trim();
    const rawDuration = String(row["Durasi"] ?? row["Tenor"] ?? "").trim();
    const tierName = String(row["Tier"] ?? row["Nama_Paket"] ?? row["SAPDescription"] ?? "").trim();
    const rangeInfo = String(row["Range_Harga"] ?? row["Keterangan"] ?? "").trim();
    const price = parseNumericPrice(
      row["Premi"] ?? row["Harga"] ?? row["SRP"] ?? row["Normal Price"] ?? row["Price"]
    );

    if (!sku || !price) return;

    const is24M = sku.includes("24M") || rawDuration.includes("24");
    const is18M = sku.includes("18M") || rawDuration.includes("18");
    const durationLabel = is24M ? "24 Bulan" : is18M ? "18 Bulan" : "12 Bulan";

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

  // Prioritaskan paket 24 Bulan terlebih dahulu sesuai Revisi 1
  return items.sort((a, b) => Number(Boolean(b.isPriority24M)) - Number(Boolean(a.isPriority24M)));
}

/**
 * Fallback Master Data Qoala (8 Tier x 3 Tenor, diurutkan prioritas 24 Bulan)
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
