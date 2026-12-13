import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanUploadNum,
  matrixToObjects,
  detectSheetDatasetType,
  parseAccessoryObjects,
  parseActivePromoObjects,
  parseDeviceObjects,
  parseMasterVasObjects,
  parseQoalaObjects,
  parseSohObjects,
  parseWorkbookSheetsBundle,
  syncCartWithMasterData,
} from "./uploadParser";
import { normalizeMasterVasRows, normalizeTradeInRows } from "./dataNormalizer";
import type {
  MasterDevice,
  AccessoryItem,
  QoalaTier,
  CartItem,
} from "@/types/ascg";

const sampleDevices: MasterDevice[] = [
  {
    Device_ID: "DEV-IP17PRO-256",
    SAP_Article: "APPMG8G4ID/A",
    Barcode_EAN: "195950173256",
    Kategori: "iPhone",
    Seri_Keluarga: "iPhone 17 Pro",
    Model_Varian: "iPhone 17 Pro",
    Segmen_Target: "Pro/Flagship",
    Storage: "256GB",
    MSRP_Normal: 24999000,
    Harga_SRP_Promo: 23499000,
    Casing_Compatibility_Tier: "Tier 4 - Tier 6",
    Layar_Refresh_Rate: '6.3" 120Hz',
    Chipset_AI: "A19 Pro",
    Kamera_Utama: "48MP Triple",
    Baterai_Port: "USB-C",
    Material: "Aluminium",
  },
];

const sampleAccessories: AccessoryItem[] = [
  {
    Acc_ID: "ACC-1",
    SAP_Article: "ACC-CASE-01",
    Barcode_EAN: "888001",
    Kategori_Aksesoris: "Casing",
    Tier_Casing: "Tier 4 - Tier 6",
    Merek: "UNIQ",
    Nama_Produk: "UNIQ Combat MagSafe Case",
    Label_Best_Seller: "BEST SELLER",
    Tag_Value_Utama: ["Casing", "UNIQ"],
    Kompatibilitas_Segmen: "iPhone 17 Pro",
    Harga_Normal: 699000,
    Harga_Promo: 599000,
    Material_Proteksi: "Polycarbonate",
  },
];

const sampleQoala: QoalaTier[] = [
  {
    Tier_ID: "QOA-01",
    Kode_Tier: "KLABRONZE",
    Nama_Paket: "Qoala KLABRONZE",
    Min_Harga: 0,
    Max_Harga: 3000000,
    Premi_12_Bln: 200000,
    Premi_18_Bln: 250000,
    Premi_24_Bln: 280000,
    SKU_12_Bln: "KLABRONZE-12M",
    SKU_18_Bln: "KLABRONZE-18M",
    SKU_24_Bln: "KLABRONZE-24M",
    Deductible: "10%",
    Cakupan: "Full Protection",
  },
];

test("matrixToObjects skips leading DIGIMAP banner rows and parses real header", () => {
  const matrix = [
    ["DIGIMAP PRICE LIST 23 November 2026", "", "", ""],
    ["", "", "", ""],
    ["SKU / Article Code", "Nama Produk Lengkap", "Harga Normal (SRP)", "Harga Jual Aktif"],
    ["APPMG8G4ID/A", "iPhone 17 Pro 256GB", "Rp 24.999.000", "Rp 21.500.000"],
  ];
  const objs = matrixToObjects(matrix);
  assert.equal(objs.length, 1);
  assert.equal(objs[0]["SKU / Article Code"], "APPMG8G4ID/A");
  assert.equal(objs[0]["Harga Jual Aktif"], "Rp 21.500.000");
});

test("detectSheetDatasetType classifies generic CSV/Sheet1 names by columns", () => {
  assert.equal(
    detectSheetDatasetType("update_harga_april.csv", [
      { "SKU / Article Code": "APP1", "Nama Produk Lengkap": "iPhone 18 Pro 256GB", "Harga Jual Aktif": "25000000" },
    ]),
    "DEVICES"
  );
  assert.equal(
    detectSheetDatasetType("Sheet1", [
      { "SKU / Article Code": "ACC1", "Brand / Merek": "UNIQ", "Kategori Aksesoris": "Casing", "Harga Jual Aktif": "499000" },
    ]),
    "ACCESSORIES"
  );
  assert.equal(
    detectSheetDatasetType("tarif.csv", [
      { "Harga Unit Gadget": "Rp 0 - Rp 3.000.000", "QOALA Description": "KLABRONZE", "12 Months": "210000", "24 Months": "310000" },
    ]),
    "QOALA"
  );
  assert.equal(
    detectSheetDatasetType("promo.csv", [
      { "Promo ID": "CC-TEST-01", "Provider Partner": "BCA", "Tenor Bulan": "12", "Min Transaksi": "5000000" },
    ]),
    "PROMO_CC_BNPL"
  );
  assert.equal(
    detectSheetDatasetType("buyback.csv", [
      { "TradeIn ID": "TI-99", "Brand Tipe Lama": "iPhone 14 Pro", "Estimasi Harga Grade A": "8500000" },
    ]),
    "TRADE_IN"
  );
});

test("parseDeviceObjects tracks price diffs, preserves existing MSRP when omitted, and supports replace mode", () => {
  const rows = [
    { "SKU / Article Code": "APPMG8G4ID/A", "Nama Produk Lengkap": "iPhone 17 Pro 256GB", "Harga Jual Aktif": "21500000" },
    { "SKU / Article Code": "APP-NEW-999", "Nama Produk Lengkap": "iPhone 18 Air Custom 512GB", "Harga Normal (SRP)": "20999000", "Harga Jual Aktif": "19999000" },
    { "SKU / Article Code": "DIGIMAP PRICE LIST 23 November 2026", "Nama Produk Lengkap": "DIGIMAP PRICE LIST 23 November 2026", "Harga Jual Aktif": "0" },
  ];

  const merged = parseDeviceObjects(rows, sampleDevices, "merge");
  assert.equal(merged.list.length, 2);
  assert.equal(merged.matchedCount, 1);
  assert.equal(merged.priceChangedCount, 1);
  assert.equal(merged.newCount, 1);
  assert.equal(merged.list[0].MSRP_Normal, 24999000);
  assert.equal(merged.list[0].Harga_SRP_Promo, 21500000);
  assert.equal(merged.changes[0].oldPrice, 23499000);
  assert.equal(merged.changes[0].newPrice, 21500000);

  const replaced = parseDeviceObjects([rows[1]], sampleDevices, "replace");
  assert.equal(replaced.list.length, 1);
  assert.equal(replaced.list[0].SAP_Article, "APP-NEW-999");
});

test("parseWorkbookSheetsBundle applies single CSV and multi-sheet workbooks in ALL_SHEETS mode", () => {
  const res = parseWorkbookSheetsBundle(
    [
      {
        name: "update_lengkap.csv",
        rows: [
          { "SKU / Article Code": "APPMG8G4ID/A", "Nama Produk Lengkap": "iPhone 17 Pro 256GB", "Harga Jual Aktif": "21500000" },
        ],
      },
      {
        name: "PRICE LIST QOALA",
        rows: [
          { "Harga Unit Gadget": "Rp 0 - Rp 3.000.000", "QOALA Description": "KLABRONZE", "12 Months": "220000", "18 Months": "270000", "24 Months": "310000" },
        ],
      },
      {
        name: "6 TradeIn Laku6",
        rows: [
          { "TradeIn ID": "TI-NEW", "Brand Tipe Lama": "iPhone 15 Pro", Kapasitas: "256GB", "Estimasi Harga Grade A": "11000000", "TopUp Subsidi Store": "500000" },
        ],
      },
    ],
    "ALL_SHEETS",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
    },
    "merge"
  );

  assert.ok(res.bundle);
  assert.equal(res.bundle.devices?.[0].Harga_SRP_Promo, 21500000);
  assert.equal(res.bundle.qoala?.[0].Premi_24_Bln, 310000);
  assert.equal(res.bundle.tradeIn?.[0].Tipe_Device_Lama, "iPhone 15 Pro 256GB");
});

test("syncCartWithMasterData updates Device, Accessory, and Qoala prices in existing cart", () => {
  const cart: CartItem[] = [
    {
      id: "DEV-IP17PRO-256",
      sku: "APPMG8G4ID/A",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      price: 23499000,
      qty: 1,
    },
    {
      id: "ACC-1",
      sku: "ACC-CASE-01",
      name: "UNIQ - UNIQ Combat MagSafe Case",
      category: "Accessory",
      price: 599000,
      qty: 2,
    },
    {
      id: "QOA-01-24M",
      sku: "KLABRONZE-24M",
      name: "Proteksi Qoala KLABRONZE (24 Bulan)",
      category: "Qoala",
      price: 280000,
      qty: 1,
    },
  ];

  const synced = syncCartWithMasterData(cart, {
    devices: [{ ...sampleDevices[0], Harga_SRP_Promo: 21500000 }],
    accessories: [{ ...sampleAccessories[0], Harga_Promo: 499000 }],
    qoalaTiers: [{ ...sampleQoala[0], Premi_24_Bln: 310000 }],
  });

  assert.equal(synced[0].price, 21500000);
  assert.equal(synced[1].price, 499000);
  assert.equal(synced[2].price, 310000);
});

test("parseSohObjects and parseActivePromoObjects handle SOH and Promo Berjalan sheets", () => {
  assert.equal(
    detectSheetDatasetType("SOH Toko Hari Ini", [
      { "SKU / Article Code": "APPMG8G4ID/A", "Nama Produk": "iPhone 17 Pro 256GB", "On Hand": "4" },
    ]),
    "SOH"
  );
  assert.equal(
    detectSheetDatasetType("Sheet1", [
      { "Kode Promo": "PWP-20W", "Scope": "Accessory", "Promo Type": "PWP", "Nama Promo": "PWP Adapter", "Nominal Diskon": "150000" },
    ]),
    "PROMO"
  );

  const sohRes = parseSohObjects(
    [
      { "SKU / Article Code": "APPMG8G4ID/A", "Nama Produk": "iPhone 17 Pro 256GB", "On Hand": "3" },
      { "SKU / Article Code": "APPMHJE3ZA/A", "Nama Produk": "Apple 20W Adapter", "On Hand": "0" },
    ],
    [],
    "replace"
  );
  assert.equal(sohRes.list.length, 2);
  assert.equal(sohRes.list[0].itemType, "Device");
  assert.equal(sohRes.list[0].onHandQty, 3);
  assert.equal(sohRes.list[1].itemType, "Accessory");
  assert.equal(sohRes.list[1].onHandQty, 0);

  const promoRes = parseActivePromoObjects(
    [
      {
        "Kode Promo": "PWP-CASE",
        "Nama Promo": "PWP Casing 25%",
        Scope: "Accessory",
        "Promo Type": "PWP",
        "Target Keyword": "CASE,CASING",
        "Tipe Diskon": "PERCENT",
        "Nominal Diskon": "25%",
        "Required With Device": "YA",
      },
    ],
    [],
    "replace"
  );
  assert.equal(promoRes.list.length, 1);
  assert.equal(promoRes.list[0].scope, "Accessory");
  assert.equal(promoRes.list[0].promoType, "PWP");
  assert.equal(promoRes.list[0].discountType, "PERCENT");
  assert.equal(promoRes.list[0].discountValue, 25);
  assert.equal(promoRes.list[0].requiredWithDevice, true);
});

test("cleanUploadNum handles decimal strings and Indonesian thousands separators accurately", () => {
  assert.equal(cleanUploadNum("1.0"), 1);
  assert.equal(cleanUploadNum("1,0"), 1);
  assert.equal(cleanUploadNum("2.50"), 3);
  assert.equal(cleanUploadNum("24.999.000"), 24999000);
  assert.equal(cleanUploadNum("Rp 24.999.000,00"), 24999000);
});

test("raw headerless stockpositionreportdetail matrix sums serialized/multi-location SKUs and excludes DEMO & SUPPORTING", () => {
  const rawMatrix = [
    ["Store :", "Digimap AAR Pondok Indah Mall 2", "User :", "Date :", 46359, "Time :", 0.37, "Report Title :", "Stock Position Report For 03-12-2026 For The Period "],
    [],
    ["APPLE", "HEALTH EQUIPMENT", "DEVICES", "LAPTOPS", "APPMD4E4PA/A / MACBOOK PRO 14", "195950039993", 36999000, 1, 36999000, "L001"],
    ["APPLE", "HEALTH EQUIPMENT", "DEVICES", "LAPTOPS", "APPMD4E4PA/A / MACBOOK PRO 14", "195950039993", 36999000, 1, 36999000, "L001"],
    ["APPLE", "HEALTH EQUIPMENT", "DEVICES", "LAPTOPS", "APPMD4E4PA/A / MACBOOK PRO 14", "195950039993", 36999000, 1, 36999000, "L001"],
    ["APPLE", "HEALTH EQUIPMENT", "DEVICES", "PHONE", "APPMFYP4ID/A / IPHONE 17 PRO MAX 256GB DEEP BLUE", "195950639179", 24999000, 3, 74997000, "L001"],
    ["APPLE", "HEALTH EQUIPMENT", "DEVICES", "PHONE", "APPMFYP4ID/A / IPHONE 17 PRO MAX 256GB DEEP BLUE", "195950639179", 24999000, 1, 24999000, "L002"],
    ["APPLE", "HEALTH EQUIPMENT", "ACCESSORIES", "EARPHONES", "APPMFHP4ID/A / AIRPODS PRO 3", "195950543742", 4499000, 15, 67485000, "L001"],
    ["KOA", "HEALTH EQUIPMENT", "ACCESSORIES", "Screen Protector", "KOASP-MBP13 / Screen Macbook Pro / Air 13 M1", "100018000001", 349000, 2, 698000, "L001"],
    ["APPLE", "HEALTH EQUIPMENT", "DEMO", "PHONE", "DEMOIP17 / DEMO IPHONE 17", "100000000001", 0, 1, 0, "L001"],
    ["NON MD DIGIMAP", "NON-MD", "SUPPORTING", "PRINTING MATERIAL", "ZMZPRDIGIMAP / Warranty Card Apple", "100013798355", 0, 9, 0, "L002"],
    ["Grand Total For Stock Quantity & Value", 33, "Average Selling Price", 10000000],
    [1],
  ];

  const rows = matrixToObjects(rawMatrix);
  assert.equal(rows.length, 9);
  assert.equal(detectSheetDatasetType("Sheet1", rows), "SOH");

  const bundleRes = parseWorkbookSheetsBundle(
    [{ name: "Sheet1", rows }],
    "ALL_SHEETS",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
      sohItems: [
        { sku: "STALE-OLD", productName: "Old", category: "iPhone", itemType: "Device", onHandQty: 9 },
      ],
    },
    "replace"
  );

  assert.ok(bundleRes.bundle?.sohItems);
  const soh = bundleRes.bundle.sohItems;
  // 4 unique sellable SKUs (DEMO & SUPPORTING excluded)
  assert.equal(soh.length, 4);

  const mbp = soh.find((s) => s.sku === "APPMD4E4PA/A");
  assert.equal(mbp?.onHandQty, 3);
  assert.equal(mbp?.itemType, "Device");
  assert.equal(mbp?.unitPrice, 36999000);
  assert.deepEqual(mbp?.locations, ["L001"]);

  const ip17pm = soh.find((s) => s.sku === "APPMFYP4ID/A");
  assert.equal(ip17pm?.onHandQty, 4);
  assert.deepEqual(ip17pm?.locations, ["L001", "L002"]);

  const airpods = soh.find((s) => s.sku === "APPMFHP4ID/A");
  assert.equal(airpods?.itemType, "Accessory");
  assert.equal(airpods?.onHandQty, 15);

  const internalSlash = soh.find((s) => s.sku === "KOASP-MBP13");
  assert.equal(internalSlash?.productName, "Screen Macbook Pro / Air 13 M1");
  assert.equal(internalSlash?.onHandQty, 2);

  // Merge mode keeps untouched SKUs but does not double-sum existing uploaded SKU qty
  const merged = parseSohObjects(rows, soh, "merge");
  assert.equal(merged.list.find((s) => s.sku === "APPMD4E4PA/A")?.onHandQty, 3);
});

test("PROMO_VAS upload sets scope VAS, preserves existing Device/Accessory promos in replace mode, and detects Tradein Lak6 sheets", () => {
  assert.equal(
    detectSheetDatasetType("Tradein Lak6", [
      { "TradeIn ID": "TI-101", "Brand Tipe Lama": "iPhone 15 128GB", "Estimasi Harga Grade A": "9500000" },
    ]),
    "TRADE_IN"
  );

  const existingPromos = [
    {
      id: "DEV-EXISTING-1",
      code: "DEV-17",
      title: "Cashback iPhone 17",
      scope: "Device" as const,
      promoType: "DISCOUNT" as const,
      targetSkus: [],
      targetKeywords: ["IPHONE 17"],
      discountType: "FIXED" as const,
      discountValue: 1000000,
      minTransaction: 0,
      periodLabel: "Promo Aktif",
      requiredWithDevice: false,
      isActive: true,
    },
    {
      id: "VAS-OLD-1",
      code: "OLD-VAS",
      title: "Promo Operator Lama",
      scope: "Provider" as const,
      promoType: "DISCOUNT" as const,
      targetSkus: [],
      targetKeywords: ["TELKOMSEL"],
      discountType: "FIXED" as const,
      discountValue: 50000,
      minTransaction: 0,
      periodLabel: "Promo Aktif",
      requiredWithDevice: false,
      isActive: true,
    },
  ];

  const vasRes = parseWorkbookSheetsBundle(
    [
      {
        name: "Promo VAS",
        rows: [
          {
            "Kode Promo": "VAS-QOALA-12M",
            "Nama Promo": "Diskon Proteksi Qoala 12 Bulan",
            Provider: "QOALA",
            "Promo Type": "DISCOUNT",
            "Target Keyword": "QOALA",
            "Tipe Diskon": "FIXED",
            "Nominal Diskon": "150000",
          },
        ],
      },
    ],
    "PROMO_VAS",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
      activePromos: existingPromos,
    },
    "replace"
  );

  assert.ok(vasRes.bundle?.activePromos);
  const promos = vasRes.bundle.activePromos;
  assert.equal(promos.some((p) => p.id === "DEV-EXISTING-1"), true);
  assert.equal(promos.some((p) => p.id === "VAS-OLD-1"), false);
  const newVas = promos.find((p) => p.code === "VAS-QOALA-12M");
  assert.ok(newVas);
  assert.equal(newVas.scope, "VAS");
  assert.equal(newVas.discountValue, 150000);
});

test("detectSheetDatasetType and parseWorkbookSheetsBundle support 12. Master VAS in single and ALL_SHEETS mode", () => {
  assert.equal(
    detectSheetDatasetType("12. Master VAS", [
      {
        "SKU / Article Code": "VAS-TSEL-24M",
        "Article Mapemall": "MAP-VAS-01",
        "Provider / Brand": "Telkomsel Halo+",
        "Kategori VAS": "Bundling Pascabayar",
        "Nama Layanan VAS": "Halo+ Apple Plan 100GB",
        "Tipe Layanan & Kuota": "100GB / Bulan",
        "Durasi / Tenor Kontrak": "24 Bulan",
        "Kompatibilitas Device": "iPhone 16 & 17 Series",
        "Harga Normal (SRP)": "Rp3,600,000",
        "Harga Jual Aktif": "Rp2,400,000",
        "Nominal Diskon": "Rp1,200,000",
        "Keterangan Promo & BR": "BR-VAS-01",
        "Status Layanan": "Active",
        "Tier Harga VAS": "Mid Tier",
        "Benefit & Cakupan Layanan": "Kuota 100GB + Roaming",
        "Rekomendasi Bundling Store": "iPhone 17 Pro",
      },
    ]),
    "MASTER_VAS"
  );

  const singleRes = parseWorkbookSheetsBundle(
    [
      {
        name: "12. Master VAS",
        rows: [
          {
            "SKU / Article Code": "VAS-TSEL-24M",
            "Article Mapemall": "MAP-VAS-01",
            "Provider / Brand": "Telkomsel Halo+",
            "Kategori VAS": "Bundling Pascabayar",
            "Nama Layanan VAS": "Halo+ Apple Plan 100GB",
            "Tipe Layanan & Kuota": "100GB / Bulan",
            "Durasi / Tenor Kontrak": "24 Bulan",
            "Kompatibilitas Device": "iPhone 16 & 17 Series",
            "Harga Normal (SRP)": "3600000",
            "Harga Jual Aktif": "2400000",
            "Nominal Diskon": "1200000",
            "Keterangan Promo & BR": "BR-VAS-01",
            "Status Layanan": "Active",
            "Tier Harga VAS": "Mid Tier",
            "Benefit & Cakupan Layanan": "Kuota 100GB + Roaming",
            "Rekomendasi Bundling Store": "iPhone 17 Pro",
          },
        ],
      },
    ],
    "MASTER_VAS",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      masterVas: [],
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
    },
    "replace"
  );

  assert.ok(singleRes.bundle?.masterVas);
  assert.equal(singleRes.bundle.masterVas.length, 1);
  assert.equal(singleRes.bundle.masterVas[0].sku, "VAS-TSEL-24M");
  assert.equal(singleRes.bundle.masterVas[0].provider, "Telkomsel Halo+");
  assert.equal(singleRes.bundle.masterVas[0].hargaJualAktif, 2400000);
  assert.equal(singleRes.bundle.masterVas[0].nominalDiskon, 1200000);
  assert.equal(singleRes.bundle.masterVas[0].rekomendasiBundling, "iPhone 17 Pro");
});

test("parseActivePromoObjects deduplicates duplicate rows in replace mode and normalizeTradeInRows omits Bonus_TopUp", () => {
  const promoRes = parseActivePromoObjects(
    [
      {
        "Kode Promo": "PWP-DUP",
        "Nama Promo": "PWP Duplikat",
        Scope: "Accessory",
        "Promo Type": "PWP",
        "Target SKU": "ACC-1",
        "Tipe Diskon": "FIXED",
        "Nominal Diskon": "100000",
      },
      {
        "Kode Promo": "PWP-DUP",
        "Nama Promo": "PWP Duplikat",
        Scope: "Accessory",
        "Promo Type": "PWP",
        "Target SKU": "ACC-1",
        "Tipe Diskon": "FIXED",
        "Nominal Diskon": "100000",
      },
    ],
    [],
    "replace"
  );
  assert.equal(promoRes.list.length, 1);

  const normalizedTi = normalizeTradeInRows([
    {
      TradeIn_ID: "TI-17",
      "Brand Tipe Lama": "iPhone 15 Pro",
      Brand: "Apple",
      "Estimasi Harga Grade A": "12000000",
      Bonus_TopUp: 500000,
    },
  ]);
  assert.equal(normalizedTi.length, 1);
  assert.equal("Bonus_TopUp" in normalizedTi[0], false);
  assert.equal(normalizedTi[0].Harga_Grade_A, 12000000);
});

test("parseDeviceObjects syncs strictly by exact SKU so color variants keep distinct prices and curated Master attributes", () => {
  const existingMaster: MasterDevice[] = [
    {
      Device_ID: "DEV-IP18P-BLK",
      SAP_Article: "APP18P256-BLK",
      Barcode_EAN: "1990001",
      Kategori: "iPhone",
      Seri_Keluarga: "iPhone 18 Pro",
      Model_Varian: "iPhone 18 Pro",
      Segmen_Target: "Pro/Flagship",
      Storage: "256GB",
      Warna: "Hitam",
      MSRP_Normal: 24999000,
      Harga_SRP_Promo: 24999000,
      Casing_Compatibility_Tier: "Tier 5 Pro",
      Layar_Refresh_Rate: '6.3" 120Hz ProMotion',
      Chipset_AI: "A20 Pro",
      Kamera_Utama: "48MP Triple",
      Baterai_Port: "USB-C",
      Material: "Titanium",
    },
    {
      Device_ID: "DEV-IP18P-BRG",
      SAP_Article: "APP18P256-BRG",
      Barcode_EAN: "1990002",
      Kategori: "iPhone",
      Seri_Keluarga: "iPhone 18 Pro",
      Model_Varian: "iPhone 18 Pro",
      Segmen_Target: "Pro/Flagship",
      Storage: "256GB",
      Warna: "Burgundy",
      MSRP_Normal: 24999000,
      Harga_SRP_Promo: 24999000,
      Casing_Compatibility_Tier: "Tier 5 Pro",
      Layar_Refresh_Rate: '6.3" 120Hz ProMotion',
      Chipset_AI: "A20 Pro",
      Kamera_Utama: "48MP Triple",
      Baterai_Port: "USB-C",
      Material: "Titanium",
    },
  ];

  // Upload updates ONLY Hitam using Repricing Cash, while Burgundy has "-" in Repricing Cash & fallback Current SRP Cash
  const uploadRows = [
    {
      "SAP Article": "app18p256-blk",
      "Nama Produk": "iPhone 18 Pro 256GB Hitam",
      "Reference SRP": "24.999.000",
      "Current SRP Cash": "24.499.000",
      "Repricing Cash": "22.999.000",
    },
    {
      "SAP Article": "APP18P256-BRG",
      "Nama Produk": "iPhone 18 Pro 256GB Burgundy",
      "Reference SRP": "24.999.000",
      "Current SRP Cash": "23.999.000",
      "Repricing Cash": "-",
    },
  ];

  const merged = parseDeviceObjects(uploadRows, existingMaster, "merge");
  assert.equal(merged.matchedCount, 2);
  assert.equal(merged.priceChangedCount, 2);
  assert.equal(merged.newCount, 0);

  const black = merged.list.find((d) => d.SAP_Article === "APP18P256-BLK")!;
  const burgundy = merged.list.find((d) => d.SAP_Article === "APP18P256-BRG")!;
  assert.equal(black.Harga_SRP_Promo, 22999000);
  assert.equal(burgundy.Harga_SRP_Promo, 23999000);
  // Preserves curated Master fields
  assert.equal(black.Chipset_AI, "A20 Pro");
  assert.equal(black.Casing_Compatibility_Tier, "Tier 5 Pro");
  // Variant diff includes storage & color label
  assert.match(merged.changes[0].name, /256GB/);
  assert.match(merged.changes[0].name, /Hitam/);
});

test("parseWorkbookSheetsBundle parses 11. Promo CC & BNPL multi-promo BNPL entries with complete promo metadata", () => {
  const res = parseWorkbookSheetsBundle(
    [
      {
        name: "11. Promo CC & BNPL",
        rows: [
          {
            "Promo ID": "BNPL-IND-T0",
            "Kategori Payment": "PayLater / BNPL",
            "Provider Partner": "Indodana",
            "Nama Promo": "Triple 0% Indodana",
            "Tenor Bulan": "3/6/12",
            "Bunga (%)": "0%",
            "Biaya Admin": "0",
            "Min Transaksi": "Rp 3.000.000",
            Cashback: "Rp 300.000",
            "Free Cicilan": "1x Cicilan",
            "Kode Voucher": "TRIPLE0IND",
            "Kuota Status": "Active",
            "Syarat Ketentuan": "Khusus iPhone Series",
          },
          {
            "Promo ID": "BNPL-IND-D0",
            "Kategori Payment": "PayLater / BNPL",
            "Provider Partner": "Indodana",
            "Nama Promo": "Double 0% Indodana",
            "Tenor Bulan": "6",
            "Bunga (%)": "0%",
            "Biaya Admin": "0",
            "Min Transaksi": "Rp 1.500.000",
            Cashback: "Rp 150.000",
            "Free Cicilan": "-",
            "Kode Voucher": "DOUBLE0IND",
            "Kuota Status": "Active",
            "Syarat Ketentuan": "All Item",
          },
        ],
      },
    ],
    "BNPL",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
    },
    "replace"
  );

  assert.ok(res.bundle?.bnpl);
  assert.equal(res.bundle.bnpl.length, 2);
  assert.equal(res.bundle.bnpl[0].Nama_Promo, "Triple 0% Indodana");
  assert.equal(res.bundle.bnpl[0].Nominal_Diskon, 300000);
  assert.equal(res.bundle.bnpl[0].Min_Transaksi, 3000000);
  assert.equal(res.bundle.bnpl[0].Kode_Voucher, "TRIPLE0IND");
  assert.equal(res.bundle.bnpl[1].Nama_Promo, "Double 0% Indodana");

  const multiSpay = parseWorkbookSheetsBundle(
    [
      {
        name: "11 Promo CC BNPL",
        rows: [
          {
            "Promo ID": "Double 0",
            "Kategori Payment": "PayLater & Multifinance",
            "Provider Partner": "SPayLater",
            "Tenor Bulan": "6",
            "Suku Bunga Pct": "0.0%",
            "Biaya Layanan Admin": "6.0%",
            "Kode Voucher": "ALLDIGIMAP6",
          },
          {
            "Promo ID": "Double 0",
            "Kategori Payment": "PayLater & Multifinance",
            "Provider Partner": "SPayLater",
            "Tenor Bulan": "6",
            "Suku Bunga Pct": "0.0%",
            "Biaya Layanan Admin": "9.0%",
            "Kode Voucher": "DIGIMAP6DEC",
          },
        ],
      },
    ],
    "BNPL",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
    },
    "replace"
  );
  assert.equal(multiSpay.bundle?.bnpl?.length, 2);
  assert.notEqual(multiSpay.bundle?.bnpl?.[0].BNPL_ID, multiSpay.bundle?.bnpl?.[1].BNPL_ID);
  assert.equal(multiSpay.bundle?.bnpl?.[0].Biaya_Admin, 0);
  assert.equal(multiSpay.bundle?.bnpl?.[0].Biaya_Admin_Pct, 6);
  assert.equal(multiSpay.bundle?.bnpl?.[1].Biaya_Admin_Pct, 9);
});

test("parseMasterVasObjects & normalizeMasterVasRows support PRICELIST VAS SAP columns and auto-detect category/duration", () => {
  const sapVasRows = [
    {
      "SAP Article": "VASTSEL-HALO12",
      "Article Mapemall": "MAP-HALO-12",
      Brand: "Telkomsel",
      "SAP Description": "Halo+ iPhone Plan Netflix Spotify 12Bln",
      "Reference SRP": "Rp 1.800.000",
      "Current SRP Cash": "Rp 1.500.000",
      "Repricing Cash": "Rp 1.200.000",
    },
    {
      "SAP Article": "KLAVVIP(12-65)",
      "Article Mapemall": "MAP-QOA-VVIP12",
      Brand: "QOALA",
      "SAP Description": "Proteksi Gadget Qoala VVIP 12 Bulan",
      "Reference SRP": "Rp 2.500.000",
      "Current SRP Cash": "Rp 2.250.000",
      "Repricing Cash": "-",
    },
  ];

  assert.equal(detectSheetDatasetType("PRICELIST VAS", sapVasRows), "MASTER_VAS");

  const parsed = parseMasterVasObjects(sapVasRows, [], "replace");
  assert.equal(parsed.list.length, 2);

  const halo = parsed.list.find((v) => v.sku === "VASTSEL-HALO12")!;
  assert.equal(halo.provider, "Telkomsel");
  assert.equal(halo.namaLayananVas, "Halo+ iPhone Plan Netflix Spotify 12Bln");
  assert.equal(halo.kategoriVas, "Paket Operator");
  assert.equal(halo.durasiTenor, "12 Bulan");
  assert.equal(halo.hargaNormal, 1800000);
  assert.equal(halo.hargaJualAktif, 1200000);

  const qoa = parsed.list.find((v) => v.sku === "KLAVVIP(12-65)")!;
  assert.equal(qoa.kategoriVas, "Proteksi Gadget");
  assert.equal(qoa.durasiTenor, "12 Bulan");
  assert.equal(qoa.hargaJualAktif, 2250000);

  // Also test normalizeMasterVasRows directly with SAP columns (no pre-parsing)
  const normalizedDirect = normalizeMasterVasRows(sapVasRows);
  assert.equal(normalizedDirect.length, 2);
  assert.equal(normalizedDirect[0].sku, "VASTSEL-HALO12");
  assert.equal(normalizedDirect[0].kategoriVas, "Paket Operator");
  assert.equal(normalizedDirect[0].durasiTenor, "12 Bulan");
  assert.equal(normalizedDirect[0].hargaJualAktif, 1200000);
});

test("parseQoalaObjects supports both Matrix Tier and SAP pricelist format (ELITE, DUO, VVIP, ACCY TIER)", () => {
  const sapQoalaRows = [
    {
      Brand: "QOALA",
      "SAP Article": "KLAVVIP(12-65)",
      "SAP Description": "Proteksi Qoala VVIP 12 Bulan",
      "Reference SRP": "2500000",
      "Current SRP Cash": "2400000",
      "Repricing Cash": "2100000",
    },
    {
      Brand: "QOALA",
      "SAP Article": "KLABRONZE(24-3)",
      "SAP Description": "Proteksi Qoala Bronze 24 Bulan",
      "Reference SRP": "350000",
      "Current SRP Cash": "310000",
      "Repricing Cash": "-",
    },
    {
      Brand: "QOALA",
      "SAP Article": "KLAELITE(12-80)",
      "SAP Description": "Proteksi Qoala Elite 12 Bulan",
      "Reference SRP": "3200000",
      "Current SRP Cash": "2950000",
      "Repricing Cash": "2750000",
    },
    {
      Brand: "QOALA",
      "SAP Article": "KLADUO(24-50)",
      "SAP Description": "Proteksi Qoala Duo 24 Bulan",
      "Reference SRP": "1900000",
      "Current SRP Cash": "1750000",
      "Repricing Cash": "-",
    },
    {
      Brand: "QOALA",
      "SAP Article": "KLAACCY TIER 1",
      "SAP Description": "Proteksi Qoala Accy Tier 1 12 Bulan",
      "Reference SRP": "150000",
      "Current SRP Cash": "120000",
      "Repricing Cash": "99000",
    },
  ];

  assert.equal(detectSheetDatasetType("PRICE LIST QOALA", sapQoalaRows), "QOALA");
  const parsed = parseQoalaObjects(sapQoalaRows, sampleQoala);

  const bronze = parsed.list.find((q) => q.Kode_Tier === "KLABRONZE")!;
  assert.equal(bronze.Premi_24_Bln, 310000);
  assert.equal(bronze.SKU_24_Bln, "KLABRONZE(24-3)");

  const vvip = parsed.list.find((q) => q.Kode_Tier === "KLAVVIP")!;
  assert.equal(vvip.Premi_12_Bln, 2100000);
  assert.equal(vvip.SKU_12_Bln, "KLAVVIP(12-65)");

  const elite = parsed.list.find((q) => q.Kode_Tier === "KLAELITE")!;
  assert.equal(elite.Premi_12_Bln, 2750000);
  assert.equal(elite.Max_Harga, 80000000);

  const duo = parsed.list.find((q) => q.Kode_Tier === "KLADUO")!;
  assert.equal(duo.Premi_24_Bln, 1750000);

  const accy = parsed.list.find((q) => q.Kode_Tier === "KLAACCY TIER 1")!;
  assert.equal(accy.Premi_12_Bln, 99000);
  assert.equal(accy.SKU_12_Bln, "KLAACCY TIER 1");
});

test("parseDeviceObjects & parseAccessoryObjects match slash/dash SKUs, preserve Master specs against '-' cells, and skip group title rows", () => {
  const existingDevs: MasterDevice[] = [
    {
      Device_ID: "DEV-MBA-M1",
      SAP_Article: "APPMGN63ID/A",
      Barcode_EAN: "194252056028",
      Kategori: "MacBook",
      Seri_Keluarga: "MacBook Air M1",
      Model_Varian: "MacBook Air 13-inch M1",
      Segmen_Target: "Base/Entry",
      Storage: "256GB",
      Warna: "Space Gray",
      MSRP_Normal: 12999000,
      Harga_SRP_Promo: 11999000,
      Casing_Compatibility_Tier: "MacBook Air 13",
      Layar_Refresh_Rate: '13.3" Retina IPS',
      Chipset_AI: "Apple M1 8-Core",
      Kamera_Utama: "720p FaceTime HD",
      Baterai_Port: "49.9Wh / 2x Thunderbolt",
      Material: "100% Recycled Aluminum",
    },
  ];

  const deviceUploadRows = [
    { "SAP Article": "Macbook Air 2021", "SAP Description": "Macbook Air 2021", "Reference SRP": "", "Current SRP Cash": "" },
    { "SAP Article": "MBA M2 15", "SAP Description": "MBA M2 15", "Reference SRP": "-", "Current SRP Cash": "-" },
    { "SAP Article": "MBA M4 2025", "SAP Description": "MBA M4 2025" },
    {
      "SAP Article": "APPMGN63ID-A",
      "SAP Description": "MacBook Air 13 M1 256GB Space Gray",
      Storage: "-",
      Chipset_AI: "-",
      "Reference SRP": "12.999.000",
      "Current SRP Cash": "10.999.000",
      "Repricing Cash": "10.499.000",
    },
  ];

  const devRes = parseDeviceObjects(deviceUploadRows, existingDevs, "merge");
  assert.equal(devRes.list.length, 1);
  assert.equal(devRes.matchedCount, 1);
  assert.equal(devRes.priceChangedCount, 1);
  assert.equal(devRes.list[0].SAP_Article, "APPMGN63ID/A");
  assert.equal(devRes.list[0].Harga_SRP_Promo, 10499000);
  // Master attributes must survive "-" cells
  assert.equal(devRes.list[0].Storage, "256GB");
  assert.equal(devRes.list[0].Chipset_AI, "Apple M1 8-Core");
  assert.equal(devRes.list[0].Layar_Refresh_Rate, '13.3" Retina IPS');
  assert.equal(devRes.list[0].Material, "100% Recycled Aluminum");

  const existingAccs: AccessoryItem[] = [
    {
      Acc_ID: "ACC-CASE-SLASH",
      SAP_Article: "APPMK8T4FE/A",
      Barcode_EAN: "1959500001",
      Kategori_Aksesoris: "Casing",
      Tier_Casing: "Premium / Original Tier",
      Merek: "Apple",
      Nama_Produk: "iPhone 18 Pro Silicone Case Magenta",
      Label_Best_Seller: "BEST SELLER",
      Tag_Value_Utama: ["MagSafe", "Silicone"],
      Kompatibilitas_Segmen: "iPhone 18 Pro",
      Harga_Normal: 999000,
      Harga_Promo: 899000,
      Material_Proteksi: "Liquid Silicone + Microfiber",
    },
  ];

  const accRes = parseAccessoryObjects(
    [
      { "SAP Article": "Apple Cases 2025", "SAP Description": "Apple Cases 2025" },
      {
        "SAP Article": "APPMK8T4FE-A",
        "SAP Description": "SILICONE CASE MAGENTA",
        Material_Proteksi: "-",
        "Reference SRP": "999.000",
        "Current SRP Cash": "799.000",
      },
    ],
    existingAccs,
    "merge"
  );
  assert.equal(accRes.list.length, 1);
  assert.equal(accRes.matchedCount, 1);
  assert.equal(accRes.list[0].SAP_Article, "APPMK8T4FE/A");
  assert.equal(accRes.list[0].Harga_Promo, 799000);
  assert.equal(accRes.list[0].Material_Proteksi, "Liquid Silicone + Microfiber");
  assert.equal(accRes.list[0].Label_Best_Seller, "BEST SELLER");
});

test("parseWorkbookSheetsBundle syncs Qoala rows in PRICELIST VAS to both masterVas and qoala modules", () => {
  const res = parseWorkbookSheetsBundle(
    [
      {
        name: "PRICE LIST APPLE DEVICE",
        rows: [
          {
            "SAP Article": "APPMG8G4ID-A",
            "SAP Description": "iPhone 17 Pro 256GB",
            "Reference SRP": "24999000",
            "Repricing Cash": "22499000",
          },
        ],
      },
      {
        name: "PRICE LIST ACCESSORIES",
        rows: [
          {
            "SAP Article": "ACC-CASE-01",
            "SAP Description": "UNIQ Combat MagSafe Case",
            "Reference SRP": "699000",
            "Current SRP Cash": "549000",
          },
        ],
      },
      {
        name: "PRICELIST VAS",
        rows: [
          {
            "SAP Article": "KLAVVIP(12-65)",
            Brand: "QOALA",
            "SAP Description": "Proteksi Qoala VVIP 12 Bulan",
            "Reference SRP": "2500000",
            "Repricing Cash": "2150000",
          },
          {
            "SAP Article": "VAS-NETFLIX-12",
            Brand: "Telkomsel",
            "SAP Description": "Halo+ Netflix Bundling 12Bln",
            "Reference SRP": "1500000",
            "Current SRP Cash": "1100000",
          },
        ],
      },
    ],
    "ALL_SHEETS",
    {
      devices: sampleDevices,
      accessories: sampleAccessories,
      masterVas: [],
      qoalaTiers: sampleQoala,
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
    },
    "merge"
  );

  assert.ok(res.bundle);
  assert.equal(res.bundle.devices?.[0].Harga_SRP_Promo, 22499000);
  assert.equal(res.bundle.accessories?.[0].Harga_Promo, 549000);
  assert.equal(res.bundle.masterVas?.length, 2);
  const vvipFromVas = res.bundle.qoala?.find((q) => q.Kode_Tier === "KLAVVIP");
  assert.ok(vvipFromVas);
  assert.equal(vvipFromVas.Premi_12_Bln, 2150000);
});


