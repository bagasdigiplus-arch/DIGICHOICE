// Normalisasi angka dari format Rupiah Excel/CSV (misal "Rp 12.999.000" -> 12999000)
export function parseCleanNumber(val: unknown, fallback = 0): number {
  if (typeof val === "number" && !Number.isNaN(val)) return val;
  if (val === null || val === undefined) return fallback;
  const cleaned = String(val)
    .replace(/rp/gi, "")
    .replace(/\s+/g, "")
    .replace(/\./g, "")
    .replace(/,/g, ".");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

export function normalizeDeviceRows(rows: any[]) {
  return (rows || [])
    .filter((r) => r && (r.Model_Varian || r.Model || r.Nama_Produk || r.SAP_Article))
    .map((r, idx) => {
      const upc = String(
        r.Barcode_EAN ?? r.UPC_EAN ?? r.UPC ?? r.EAN ?? r.Barcode ?? ""
      ).trim();
      const sap = String(r.SAP_Article ?? r.SKU_ETP ?? r.SKU ?? `DEV-SKU-${idx + 1}`).trim();
      const model = String(r.Model_Varian ?? r.Model ?? r.Nama_Produk ?? "").trim();
      const storage = String(r.Storage ?? r.Kapasitas ?? "-").trim();
      const promo = parseCleanNumber(r.Harga_SRP_Promo ?? r.Harga_Promo ?? r.SRP, 0);
      const normal = parseCleanNumber(r.Harga_SRP_Normal ?? r.Harga_Normal ?? promo, promo);

      // Pastikan setiap kombinasi SAP + UPC/EAN memiliki ID unik agar tidak tertimpa
      const uniqueId = String(
        r.Device_ID || `${sap}-${upc || storage || idx}`
      ).trim();

      return {
        ...r,
        Device_ID: uniqueId,
        SAP_Article: sap,
        Barcode_EAN: upc,
        LOB: String(r.LOB ?? r.Kategori ?? "").trim(),
        Model_Varian: model,
        Storage: storage,
        Segmen_Target: String(r.Segmen_Target ?? r.Segmen ?? "Base/Entry").trim(),
        Harga_SRP_Normal: normal,
        Harga_SRP_Promo: promo > 0 ? promo : normal,
      };
    });
}

export function normalizeAccessoryRows(rows: any[]) {
  return (rows || [])
    .filter((r) => r && (r.Nama_Produk || r.Model_Varian || r.SAP_Article))
    .map((r, idx) => {
      const upc = String(
        r.Barcode_EAN ?? r.UPC_EAN ?? r.UPC ?? r.EAN ?? r.Barcode ?? ""
      ).trim();
      const sap = String(r.SAP_Article ?? r.SKU_ETP ?? r.SKU ?? `ACC-SKU-${idx + 1}`).trim();
      const promo = parseCleanNumber(r.Harga_Promo ?? r.SRP ?? r.Harga_Normal, 0);
      const normal = parseCleanNumber(r.Harga_Normal ?? promo, promo);
      const uniqueId = String(r.Acc_ID || `${sap}-${upc || idx}`).trim();

      return {
        ...r,
        Acc_ID: uniqueId,
        SAP_Article: sap,
        Barcode_EAN: upc,
        Kategori_Acc: String(r.Kategori_Acc ?? r.Kategori ?? "Aksesoris").trim(),
        Merek: String(r.Merek ?? r.Brand ?? "Apple").trim(),
        Nama_Produk: String(r.Nama_Produk ?? r.Model_Varian ?? "").trim(),
        Kompatibilitas: String(r.Kompatibilitas ?? r.Tipe_Device ?? "Universal").trim(),
        Harga_Normal: normal,
        Harga_Promo: promo > 0 ? promo : normal,
        Label_Best_Seller: String(r.Label_Best_Seller ?? r.Badge ?? "").trim(),
      };
    });
}

export function normalizeTradeInRows(rows: any[]) {
  return (rows || [])
    .filter((r) => r && (r.Tipe_Device_Lama || r.Model_Lama || r.Model))
    .map((r, idx) => {
      const gradeA = parseCleanNumber(r.Harga_Grade_A ?? r.Estimasi_Buyback);
      return {
        ...r,
        TradeIn_ID: String(r.TradeIn_ID || `TI-${idx + 1}`),
        Tipe_Device_Lama: String(
          r.Tipe_Device_Lama || r.Model_Lama || r.Model || `Device #${idx + 1}`
        ).trim(),
        Harga_Grade_A: gradeA,
        Harga_Grade_B: parseCleanNumber(r.Harga_Grade_B, Math.round(gradeA * 0.85)),
        Harga_Grade_C: parseCleanNumber(r.Harga_Grade_C, Math.round(gradeA * 0.7)),
        Bonus_TopUp: parseCleanNumber(r.Bonus_TopUp ?? r.TopUp_Bonus, 0),
      };
    });
}

export function normalizeBankPromoRows(rows: any[]) {
  return (rows || [])
    .filter((r) => r && r.Nama_Bank)
    .map((r, idx) => ({
      ...r,
      Bank_ID: String(r.Bank_ID || r.Promo_ID || `BANK-${idx + 1}`),
      Nama_Bank: String(r.Nama_Bank).trim(),
      Min_Transaksi: parseCleanNumber(r.Min_Transaksi, 0),
      Nominal_Diskon: parseCleanNumber(r.Nominal_Diskon ?? r.Cashback, 0),
      Bunga_Pct: parseCleanNumber(r.Bunga_Pct, 0),
      Catatan_Promo: String(r.Catatan_Promo || "").trim(),
    }));
}

export function normalizeBnplRows(rows: any[]) {
  return (rows || [])
    .filter((r) => r && (r.Nama_Provider || r.Provider))
    .map((r, idx) => ({
      ...r,
      BNPL_ID: String(r.BNPL_ID || `BNPL-${idx + 1}`),
      Nama_Provider: String(r.Nama_Provider || r.Provider).trim(),
      Bunga_Bulanan_Pct: parseCleanNumber(r.Bunga_Bulanan_Pct ?? r.Bunga_Persen, 1.99),
      Biaya_Admin: parseCleanNumber(r.Biaya_Admin, 0),
      Min_DP_Pct: parseCleanNumber(r.Min_DP_Pct, 0),
    }));
}

export function normalizeMasterBundle(raw: any) {
  return {
    ...raw,
    devices: normalizeDeviceRows(raw?.devices || []),
    accessories: normalizeAccessoryRows(raw?.accessories || []),
    tradeInDevices: normalizeTradeInRows(raw?.tradeInDevices || []),
    bankPromos: normalizeBankPromoRows(raw?.bankPromos || []),
    bnplProviders: normalizeBnplRows(raw?.bnplProviders || []),
  };
}
