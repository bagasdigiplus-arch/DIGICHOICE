import test from "node:test";
import assert from "node:assert/strict";
import {
  isSpreadsheetHeaderOrJunk,
  normalizeLob,
  parseBankAndBnplRows,
  parseCurrency,
  parseLobDevicesRows,
  parseMasterVasRows,
  parseMergedMasterAccessories,
  parseMergedMasterDevices,
  parsePricelistAccessoriesRows,
  parsePricelistDevicesRows,
  parsePromoCcBnplTableRows,
  parseQoalaTiersRows,
  parseTradeInRows,
  fetchSheetCsvRowsWithFallback,
  isHtmlOrInvalidCsvPayload,
  loadAllAscgSheetData,
} from "./csvParser";
import {
  getSheetCsvUrlCandidatesByKey,
  getSheetTabDisplayName,
  GOOGLE_SHEET_CSV_URLS,
} from "../config/sheets";
import { parseQoalaCsvToTiers } from "../lib/qoalaSheetSync";
import { normalizeAccessoryRows, normalizeDeviceRows } from "../lib/dataNormalizer";

test("isSpreadsheetHeaderOrJunk flags spreadsheet title, section, and error strings", () => {
  assert.equal(isSpreadsheetHeaderOrJunk("DIGIMAP PRICE LIST  23 November  2026"), true);
  assert.equal(isSpreadsheetHeaderOrJunk("SAP Article"), true);
  assert.equal(isSpreadsheetHeaderOrJunk("SKU / Article Code"), true);
  assert.equal(isSpreadsheetHeaderOrJunk("#ERROR!"), true);
  assert.equal(isSpreadsheetHeaderOrJunk("RATA-RATA PREMI PROTEKSI"), true);
  assert.equal(isSpreadsheetHeaderOrJunk("Update 23 November 2026"), true);
  assert.equal(isSpreadsheetHeaderOrJunk("APPMGN63ID/A"), false);
});

test("parsePricelistDevicesRows skips DIGIMAP PRICE LIST banner and zero-price section headers", () => {
  const rows: string[][] = [
    ["", "  ", "", "", "", "", ""],
    ["", "DIGIMAP PRICE LIST  23 November  2026", "", "", "", "", ""],
    ["Infinite Article", "SAP Article", "SAPDescription", "Category", "", " Normal Price", " Promotion   Price"],
    ["", "Macbook Air 2021", "", "", "", "", ""],
    ["", "APPMGN63ID/A", "MBA 13.3 SPG/8C CPU/7C GPU/8GB/256GB-IND", "Apple Device - Mac & Watch", "APPMGN63ID-A", "  16,699,000 ", "  9,999,000 "],
    ["", "MACKBOOK PRO M5 2026", "", "", "", "", "#ERROR!"],
    ["", "APP12345ID/A", "MacBook Pro 14 M5 512GB Silver", "MacBook", "APP12345ID-A", "27,999,000", "26,999,000"],
  ];

  const parsed = parsePricelistDevicesRows(rows);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].SAP_Article, "APPMGN63ID/A");
  assert.equal(parsed[0].Seri_Group, "Macbook Air 2021");
  assert.equal(parsed[0].Promotion_Price, 9999000);
  assert.equal(parsed[1].SAP_Article, "APP12345ID/A");
  assert.equal(parsed[1].Seri_Group, "MACKBOOK PRO M5 2026");

  const merged = parseMergedMasterDevices([], rows);
  assert.equal(merged.length, 2);
  assert.equal(merged.some((d) => /PRICE LIST|Macbook Air 2021|MACKBOOK PRO M5/i.test(d.SAP_Article)), false);
});

test("parsePricelistAccessoriesRows skips headers and zero-price rows", () => {
  const rows: string[][] = [
    ["PT. MAP ZONA ADIPERKASA", "", "", "", "", "", "", ""],
    ["Update 23 November 2026", "", "", "", "", "", "", ""],
    ["Brand", "SAP Article", "Article Mapemall", "SAP Description", "Category", "Reference SRP", "Current SRP Cash", "Repricing Cash"],
    ["APPLE", "ZERO001", "ZERO001", "Zero Price Placeholder", "Case", "0", "0", "0"],
    ["A.ELEMENTS", "AMNAPAADMODAOGGY", "AMNAPAADMODAOGGY", "AEL MODEL A 5 IN 1 WIRELESS GY", "Charger", "1,199,000", "1,199,000", "1,199,000"],
  ];

  const parsed = parsePricelistAccessoriesRows(rows);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].SAP_Article, "AMNAPAADMODAOGGY");
  assert.equal(parsed[0].Repricing_Cash, 1199000);
});

test("Qoala parsers deduplicate tiers and ignore second matrix table and average rows", () => {
  const csvText = [
    "PRICE LIST QOALA - QOALA FULL PROTECTION,,,,,,",
    "Harga Unit Gadget,QOALA Description,12 Months,18 Months,24 Months,,",
    "Rp 0 - Rp 3.000.000,KLABRONZE,\"Rp 200,000\",\"Rp 250,000\",\"Rp 280,000\",,",
    "Rp 3.000.001 - Rp 5.000.000,KLASILVER,\"Rp 350,000\",\"Rp 435,000\",\"Rp 490,000\",,",
    "SKEMA PROTEKSI PERANGKAT QOALA DEVICE PROTECTION,,,,,,",
    "Plan ID,Plan Name,Tenor Proteksi,Min Harga Device,Max Harga Device,Premi Proteksi,Cakupan Proteksi",
    "QOA-12M-BRONZE,Qoala Protection 12 Bulan (KLABRONZE: Rp 0 - Rp 3.000.000),12 Bulan,Rp0,\"Rp3,000,000\",\"Rp200,000\",Full",
    "RATA-RATA PREMI PROTEKSI,24 Opsi Paket,,,,\"Rp1,760,417\",Summary",
  ].join("\n");

  const liveTiers = parseQoalaCsvToTiers(csvText);
  assert.equal(liveTiers.length, 2);
  assert.deepEqual(
    liveTiers.map((t) => t.Kode_Tier),
    ["KLABRONZE", "KLASILVER"]
  );
  assert.equal(liveTiers[0].Premi_12_Bln, 200000);
  assert.equal(liveTiers[0].Premi_18_Bln, 250000);
  assert.equal(liveTiers[0].Premi_24_Bln, 280000);

  const rowTiers = parseQoalaTiersRows([
    ["Rp 0 - Rp 3.000.000", "KLABRONZE", "Rp 210,000", "Rp 260,000", "Rp 290,000"],
    ["QOA-12M-BRONZE", "Qoala Protection 12 Bulan (KLABRONZE)", "12 Bulan", "Rp0", "Rp3,000,000", "Rp200,000"],
  ]);
  assert.equal(rowTiers.length, 8);
  assert.equal(rowTiers[0].Premi_12_Bln, 210000);
});

test("parseBankAndBnplRows and parseTradeInRows parse 10-column Google Sheet layout cleanly", () => {
  const promoRows: string[][] = [
    ["MASTER SKEMA CICILAN BANK (CC 0%) & BNPL SERTA VOUCHER CASHBACK", "", ""],
    ["Promo ID", "Kategori Payment", "Provider Partner", "Tenor Bulan", "Suku Bunga Pct", "Biaya Layanan Admin", "Min Transaksi", "Diskon Cashback Nominal", "Kode Voucher", "Kuota Status"],
    ["CC-BCA-12", "Kartu Kredit", "BCA", "12 Bulan", "0.0%", "Rp0", "Rp10,000,000", "Rp1,000,000", "BCAAPPLE1000", "Kuota Tersedia"],
    ["BNPL-KRD-06", "PayLater & Multifinance", "Kredivo", "6 Bulan", "2.6%", "Rp0", "Rp3,000,000", "Rp500,000", "KREDIVO6M", "Kuota Tersedia"],
    ["RATA-RATA / TOTAL PROMO", "25 Opsi Cicilan & BNPL", "14 Partner Finansial", "", "", "Rp7,960", "Rp8,400,000", "Rp808,000", "", ""],
  ];

  const { bankPromos, bnplProviders } = parseBankAndBnplRows(promoRows);
  assert.equal(bankPromos.length, 1);
  assert.equal(bankPromos[0].Bank_ID, "CC-BCA-12");
  assert.equal(bankPromos[0].Nama_Bank, "BCA");
  assert.equal(bankPromos[0].Min_Transaksi, 10000000);
  assert.equal(bnplProviders.length, 1);
  assert.equal(bnplProviders[0].BNPL_ID, "BNPL-KRD-06");
  assert.equal(bnplProviders[0].Bunga_Bulanan_Pct, 2.6);

  const tiRows: string[][] = [
    [
      "MASTER BUYBACK TRADE-IN LAKU6 (MAU JUAL) & SUBSIDI STORE TradeIn ID",
      "Brand Tipe Lama",
      "Brand",
      "Estimasi Harga Grade A",
      "Estimasi Harga Grade B",
      "Estimasi Harga Grade C",
      "Kriteria Grade A",
      "Kriteria Grade B",
      "Kriteria Grade C",
    ],
    [
      "TI-IP13-128",
      "iPhone 13 128GB",
      "Apple",
      "Rp7,800,000",
      "Rp6,825,000",
      "Rp5,725,000",
      "Layar & body 98-100% mulus",
      "Lecet halus",
      "Lecet terlihat",
    ],
    ["RATA-RATA NILAI TRADE-IN", "471 Tipe Smartphone & Gadget Populer", "", "Rp6,371,423", "Rp5,573,779", "Rp4,682,272", "", "", ""],
  ];
  const tradeIn = parseTradeInRows(tiRows);
  assert.equal(tradeIn.length, 1);
  assert.equal(tradeIn[0].TradeIn_ID, "TI-IP13-128");
  assert.equal(tradeIn[0].Brand, "Apple");
  assert.equal(tradeIn[0].Tipe_Device_Lama, "iPhone 13 128GB");
  assert.equal(tradeIn[0].Harga_Grade_A, 7800000);
  assert.equal(tradeIn[0].Harga_Grade_B, 6825000);
  assert.equal(tradeIn[0].Harga_Grade_C, 5725000);
  assert.equal(tradeIn[0].Bonus_TopUp, 0);
});

test("normalizeDeviceRows and normalizeAccessoryRows reject header rows", () => {
  const devs = normalizeDeviceRows([
    { SAP_Article: "DIGIMAP PRICE LIST 23 November 2026", Model_Varian: "DIGIMAP PRICE LIST 23 November 2026", MSRP_Normal: 0, Harga_SRP_Promo: 0 },
    { SAP_Article: "APPMG8G4ID/A", Model_Varian: "iPhone 17 Pro 256GB", MSRP_Normal: 24999000, Harga_SRP_Promo: 23499000 },
  ]);
  assert.equal(devs.length, 1);
  assert.equal(devs[0].SAP_Article, "APPMG8G4ID/A");

  const accs = normalizeAccessoryRows([
    { SAP_Article: "PT. MAP ZONA ADIPERKASA", Nama_Produk: "Update 23 November 2026", Harga_Normal: 0, Harga_Promo: 0 },
    { SAP_Article: "UNIQ-17P-01", Nama_Produk: "UNIQ Combat Case iPhone 17 Pro", Harga_Normal: 549000, Harga_Promo: 499000 },
  ]);
  assert.equal(accs.length, 1);
  assert.equal(accs[0].SAP_Article, "UNIQ-17P-01");
});

test("parseMergedMasterDevices & parseMergedMasterAccessories handle S/N column without shifting Model_Varian or Kategori", () => {
  assert.equal(normalizeLob("Apple Device - Mac & Watch", "MBA 13.6 SLV/M5/8C GPU/16GB/512GB-IND"), "MacBook");
  assert.equal(normalizeLob("Apple Device - Mac & Watch", "APPLE WATCH 11 46MM JET BLACK"), "Apple Watch");

  const masterDevRows: string[][] = [
    ["MASTER DATABASE - APPLE DEVICES"],
    [
      "SKU / Article Code",
      "Clean SKU / MPN",
      "S/N",
      "Kategori / LOB",
      "Nama Produk Lengkap",
      "Model Series",
      "Kapasitas / Ukuran",
      "Warna / Finish",
      "Harga Normal (SRP)",
      "Harga Jual Aktif",
      "Nominal Diskon",
      "Periode & Kode Promo",
      "Status SKU",
      "Tahun Rilis",
      "Layar & Refresh Rate",
      "Chipset, RAM & Apple Intelligence",
      "Kamera Utama & Depan",
      "Baterai & Port",
      "Material & IP Rating",
      "Key Selling Points",
      "Rekomendasi Bundling",
    ],
    [
      "APPMFYN4ID/A",
      "APPMFYN4ID-A",
      "",
      "iPhone",
      "IPHONE 17 PRO MAX 256GB COSMIC ORANGE",
      "iPhone 17 Pro Max",
      "256GB",
      "Cosmic Orange",
      "Rp25,749,000",
      "Rp25,749,000",
      "Rp0",
      "Active",
      "Active",
      "2025",
      "6.9\" Super Retina XDR 120Hz",
      "A19 Pro • Apple Intelligence",
      "48MP Pro Fusion",
      "USB-C",
      "Titanium",
      "Flagship camera",
      "BND-PRO",
    ],
    [
      "APPMDH74ID/A",
      "APPMDH74ID-A",
      "",
      "Mac & Watch",
      "MBA 13.6 SLV/M5/8C GPU/16GB/512GB-IND",
      "MacBook Air 13 M5",
      "512GB",
      "SLV",
      "Rp23,299,000",
      "Rp23,299,000",
      "Rp0",
      "Active",
      "Active",
      "2026",
      "13.6\" Liquid Retina",
      "Apple M5 • Apple Intelligence",
      "12MP Center Stage",
      "MagSafe 3",
      "Aluminum",
      "Ultra light M5",
      "BND-MAC",
    ],
  ];

  const mergedDevs = parseMergedMasterDevices(masterDevRows, []);
  assert.equal(mergedDevs.length, 2);
  assert.equal(mergedDevs[0].Model_Varian, "IPHONE 17 PRO MAX 256GB COSMIC ORANGE");
  assert.equal(mergedDevs[0].Kategori, "iPhone");
  assert.equal(mergedDevs[0].Storage, "256GB");
  assert.equal(mergedDevs[0].Harga_SRP_Promo, 25749000);
  assert.equal(mergedDevs[1].Model_Varian, "MBA 13.6 SLV/M5/8C GPU/16GB/512GB-IND");
  assert.equal(mergedDevs[1].Kategori, "MacBook");
  assert.equal(mergedDevs[1].Chipset_AI, "Apple M5 • Apple Intelligence");

  const masterAccRows: string[][] = [
    ["MASTER DATABASE - APPLE ACCESSORIES"],
    [
      "SKU / Article Code",
      "S/N",
      "Brand / Merek",
      "Kategori Aksesoris",
      "Nama Produk Lengkap",
      "Kompatibilitas Device",
      "Varian / Spesifikasi Singkat",
      "Harga Normal (SRP)",
      "Harga Jual Aktif",
      "Nominal Diskon",
      "Keterangan Promo",
      "Status SKU",
      "Tier Harga",
      "Material & Fitur Utama",
      "Profil Customer",
      "Prioritas Bundling",
    ],
    [
      "APPMFHP4ID/A",
      "",
      "APPLE",
      "Audio",
      "AIRPODS PRO 3",
      "Universal Apple",
      "USB-C",
      "Rp4,899,000",
      "Rp4,899,000",
      "Rp0",
      "Normal",
      "Ready Stock",
      "Premium",
      "H3 ANC",
      "All",
      "Wajib",
    ],
  ];

  const mergedAccs = parseMergedMasterAccessories(masterAccRows, []);
  assert.equal(mergedAccs.length, 1);
  assert.equal(mergedAccs[0].Nama_Produk, "AIRPODS PRO 3");
  assert.equal(mergedAccs[0].Merek, "APPLE");
  assert.equal(mergedAccs[0].Harga_Promo, 4899000);
});

test("parseMergedMasterDevices extracts UPC, parseMergedMasterAccessories extracts Serial_Number, and forceMode BANK/BNPL parses dynamic tenors & empty sheets", () => {
  const masterDevWithUpc: string[][] = [
    ["SKU / Article Code", "Clean SKU / MPN", "S/N / UPC", "Kategori / LOB", "Nama Produk Lengkap", "Model Series", "Kapasitas / Ukuran", "Warna / Finish", "Harga Normal (SRP)", "Harga Jual Aktif"],
    ["APPMFYN4ID/A", "APPMFYN4ID-A", "195950638974", "iPhone", "IPHONE 17 PRO MAX 256GB COSMIC ORANGE", "iPhone 17 Pro Max", "256GB", "Cosmic Orange", "Rp25,749,000", "Rp24,999,000"],
  ];
  const devs = parseMergedMasterDevices(masterDevWithUpc, []);
  assert.equal(devs.length, 1);
  assert.equal(devs[0].UPC, "195950638974");

  const masterAccWithSn: string[][] = [
    ["SKU / Article Code", "S/N", "Brand / Merek", "Kategori Aksesoris", "Nama Produk Lengkap", "Kompatibilitas Device", "Varian / Spesifikasi Singkat", "Harga Normal (SRP)", "Harga Jual Aktif"],
    ["APPMFHP4ID/A", "SN-ACC-001", "APPLE", "Audio", "AIRPODS PRO 3", "Universal Apple", "USB-C", "Rp4,899,000", "Rp4,899,000"],
  ];
  const accs = parseMergedMasterAccessories(masterAccWithSn, []);
  assert.equal(accs.length, 1);
  assert.equal(accs[0].Serial_Number, "SN-ACC-001");

  const emptyBank = parseBankAndBnplRows([], { forceMode: "BANK" });
  assert.equal(emptyBank.bankPromos.length, 0);

  const bnplRows: string[][] = [
    ["Promo ID", "Kategori Payment", "Provider Partner", "Tenor Bulan", "Suku Bunga Pct", "Biaya Layanan Admin", "Min Transaksi", "Diskon Cashback Nominal", "Kode Voucher", "Kuota Status"],
    ["BNPL-KRD-00", "PayLater", "Kredivo True 0%", "3, 6, 12, 18, 24", "0%", "Rp0", "Rp1,000,000", "Rp0", "", "Aktif"],
  ];
  const parsedBnpl = parseBankAndBnplRows(bnplRows, { forceMode: "BNPL" });
  assert.equal(parsedBnpl.bnplProviders.length, 1);
  assert.equal(parsedBnpl.bnplProviders[0].Bunga_Bulanan_Pct, 0);
  assert.deepEqual(parsedBnpl.bnplProviders[0].Tenor_Tersedia, [3, 6, 12, 18, 24]);
});

test("parsePromoCcBnplTableRows strips banner prefix, preserves rows with empty Promo ID, trims trailing cols, and skips summary rows", () => {
  const rawRows: string[][] = [
    ["MASTER DATABASE - PROMO CC & BNPL SKU / Promo ID", "Kategori Payment", "Provider Partner", "Tenor Bulan", "Suku Bunga Pct", "Biaya Layanan Admin", "Min Transaksi", "Promo Cashback", "Free Cicilan", "Kode Voucher", "Syarat Ketentuan", "", ""],
    ["", "Kartu Kredit", "BCA", "3 Bulan", "0%", "Rp0", "Rp1,000,000", "Rp500,000", "1x Cicilan", "BCA3M", "Khusus iPhone", "", ""],
    ["CC-MDR-12", "Kartu Kredit", "Mandiri", "12 Bulan", "0%", "Rp0", "Rp5,000,000", "Rp750,000", "-", "MDR12", "All Unit", "", ""],
    ["RATA-RATA / TOTAL PROMO", "2 Program", "2 Bank", "", "", "", "", "", "", "", "", "", ""],
  ];

  const table = parsePromoCcBnplTableRows(rawRows);
  assert.equal(table.headers.length, 11);
  assert.equal(table.headers[0], "Promo ID");
  assert.equal(table.headers[8], "Free Cicilan");
  assert.equal(table.headers[10], "Syarat Ketentuan");
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][0], "");
  assert.equal(table.rows[0][2], "BCA");
  assert.equal(table.rows[1][0], "CC-MDR-12");
});

test("parseMasterVasRows parses 16 official Master VAS columns cleanly", () => {
  const rawVas: string[][] = [
    ["MASTER VAS DIGICHOICE SKU / Article Code", "Article Mapemall", "Provider / Brand", "Kategori VAS", "Nama Layanan VAS", "Tipe Layanan & Kuota", "Durasi / Tenor Kontrak", "Kompatibilitas Device", "Harga Normal (SRP)", "Harga Jual Aktif", "Nominal Diskon", "Keterangan Promo & BR", "Status Layanan", "Tier Harga VAS", "Benefit & Cakupan Layanan", "Rekomendasi Bundling Store"],
    ["VAS-XL-12", "MAP-XL-12", "XL Prioritas", "Bundling Pascabayar", "myPRIO Deal 60GB", "60GB", "12 Bulan", "iPhone Series", "Rp1,800,000", "Rp1,500,000", "Rp300,000", "BR-XL", "Active", "Entry", "Unlimited Apps", "iPhone 16e"],
  ];

  const vas = parseMasterVasRows(rawVas);
  assert.equal(vas.length, 1);
  assert.equal(vas[0].sku, "SKU / Article Code".length ? "VAS-XL-12" : "");
  assert.equal(vas[0].provider, "XL Prioritas");
  assert.equal(vas[0].hargaNormal, 1800000);
  assert.equal(vas[0].hargaJualAktif, 1500000);
  assert.equal(vas[0].nominalDiskon, 300000);
  assert.equal(vas[0].rekomendasiBundling, "iPhone 16e");
});

test("getSheetCsvUrlCandidatesByKey orders sheetName -> fallback GID for protected tabs and fetches fallback when HTML returns", async () => {
  const bnplCandidates = getSheetCsvUrlCandidatesByKey("PROMO_CC_BNPL");
  assert.equal(bnplCandidates.length >= 3, true);
  assert.equal(bnplCandidates[0].source, "sheetName");
  assert.match(bnplCandidates[0].url, /11%20Promo|11\.\+?%20Promo|11\.%20Promo/);
  assert.equal(bnplCandidates[1].source, "sheetName");
  assert.equal(bnplCandidates[2].source, "gid");

  const realLayoutBnpl = parseBankAndBnplRows([
    ["Promo ID", "Kategori Payment", "Provider Partner", "Tenor Bulan", "Suku Bunga Pct", "Biaya Layanan Admin", "Min Transaksi", "Promo", "", "Kode Voucher", "Syarat Ketentuan"],
    ["", "", "", "", "", "", "", "Cashback", "Free Cicilan", "", ""],
    ["Triple 0", "PayLater & Multifinance", "Indodana", "14", "0.0%", "0.0%", "Rp7,000,000", "Rp0", "2x", "IPHONETAM1", ""],
    ["Double 0", "PayLater & Multifinance", "Indodana", "12", "0.0%", "9.0%", "Rp7,000,000", "Rp0", "2x", "IPHONETAM2", ""],
  ], { forceMode: "BNPL" });
  assert.equal(realLayoutBnpl.bnplProviders.length, 2);
  assert.equal(realLayoutBnpl.bnplProviders[0].Nama_Promo, "Triple 0");
  assert.equal(realLayoutBnpl.bnplProviders[0].Free_Cicilan, "2x");
  assert.equal(realLayoutBnpl.bnplProviders[1].Nama_Promo, "Double 0");
  assert.equal(realLayoutBnpl.bnplProviders[1].Biaya_Admin, 0);
  assert.equal(realLayoutBnpl.bnplProviders[1].Biaya_Admin_Pct, 9);
  assert.notEqual(realLayoutBnpl.bnplProviders[0].BNPL_ID, realLayoutBnpl.bnplProviders[1].BNPL_ID);

  const promoAccCandidates = getSheetCsvUrlCandidatesByKey("MASTER_PROMO_ACC");
  assert.equal(promoAccCandidates[0].source, "sheetName");
  assert.equal(promoAccCandidates[1].source, "gid");
  assert.match(promoAccCandidates[1].url, /gid=107/);

  assert.equal(isHtmlOrInvalidCsvPayload("<!doctype html><html><body>Login</body></html>"), true);
  assert.equal(isHtmlOrInvalidCsvPayload("Col1,Col2\nVal1,Val2"), false);

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("gviz/tq")) {
      return new Response("<!doctype html><html><body>Google Auth</body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }
    return new Response("Kode Promo,Nama Promo,Target SKU,Nominal Diskon\nP1,Promo Acc,SKU1,50000", {
      status: 200,
      headers: { "content-type": "text/csv" },
    });
  }) as typeof fetch;

  try {
    const fallbackRes = await fetchSheetCsvRowsWithFallback(promoAccCandidates, {
      key: "MASTER_PROMO_ACC",
      tabName: "10. Master Promo Acc",
    });
    assert.equal(fallbackRes.status.status, "fallback_gid");
    assert.equal(fallbackRes.status.usedFallbackGid, true);
    assert.equal(fallbackRes.status.rowCount, 2);

    // Wrong fallback GID headers must be rejected
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("gviz/tq")) {
        return new Response("<!doctype html><html><body>Google Auth</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response("ColA,ColB\nVal1,Val2", {
        status: 200,
        headers: { "content-type": "text/csv" },
      });
    }) as typeof fetch;
    const wrongFallbackRes = await fetchSheetCsvRowsWithFallback(promoAccCandidates, {
      key: "MASTER_PROMO_ACC",
      tabName: "10. Master Promo Acc",
    });
    assert.equal(wrongFallbackRes.status.status, "failed");

    // Custom override URL silently returning Tab 0 (PRICE LIST APPLE DEVICE) must also be rejected
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("11.%20Promo")) {
        return new Response("DIGIMAP PRICE LIST\nUpdate 1 Jan,INFINITE ARTICLE,SAPDESCRIPTION\niPad Air M2 (11\"),3000105397,IPAD AIR", {
          status: 200,
          headers: { "content-type": "text/csv" },
        });
      }
      return new Response("Promo ID,Kategori Payment,Provider Partner\nTriple 0,PayLater & Multifinance,Indodana", {
        status: 200,
        headers: { "content-type": "text/csv" },
      });
    }) as typeof fetch;

    const customWrongTabRes = await fetchSheetCsvRowsWithFallback(
      getSheetCsvUrlCandidatesByKey(
        "PROMO_CC_BNPL",
        "https://docs.google.com/spreadsheets/d/abc/gviz/tq?tqx=out:csv&sheet=11.%20Promo%20CC%20%26%20BNPL"
      ),
      { key: "PROMO_CC_BNPL", tabName: "11 Promo CC BNPL" }
    );
    assert.equal(customWrongTabRes.status.status, "ok");
    assert.equal(customWrongTabRes.status.source, "sheetName");
    assert.equal(parseBankAndBnplRows(customWrongTabRes.rows, { forceMode: "BNPL" }).bnplProviders[0].Nama_Provider, "Indodana");

    const strayPricelistGuard = parseBankAndBnplRows([
      ["iPad Air M2 (11\")", "3000105397", "IPAD AIR M2 11 WIFI 128GB", "11999000", "9999000"],
    ], { forceMode: "BNPL" });
    assert.equal(strayPricelistGuard.bnplProviders.length, 0);

    const quickRes = await loadAllAscgSheetData({ mode: "quick" });
    assert.equal(quickRes.syncMode, "quick");
    const devStatus = quickRes.tabStatuses.find((s) => s.key === "MASTER_DEVICES");
    const accStatus = quickRes.tabStatuses.find((s) => s.key === "MASTER_ACCESSORIES");
    const pfStatus = quickRes.tabStatuses.find((s) => s.key === "PRODUK_FOKUS");
    assert.equal(devStatus?.status, "skipped");
    assert.equal(accStatus?.status, "skipped");
    assert.notEqual(pfStatus?.status, "skipped");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("parseLobDevicesRows maps all 5 LOB horizontal blocks cleanly without column shift or N/A", () => {
  const row: string[] = new Array(70).fill("");
  // Block 0: LOB iPhone (col 0..14)
  row[0] = "LOB-IP-14";
  row[1] = "iPhone 13 Series";
  row[2] = "iPhone 13 Pro";
  row[3] = "2021";
  row[4] = "128GB, 256GB";
  row[5] = '6.1" Super Retina XDR OLED, 120Hz ProMotion';
  row[6] = "A15 Bionic, 6GB RAM";
  row[7] = "Tidak Mendukung";
  row[8] = "Triple 12MP (3x Optical Zoom) + LiDAR";
  row[9] = "12MP TrueDepth";
  row[10] = "Video 22 jam, Lightning, MagSafe 15W";
  row[13] = "Masih notch & Lightning";
  row[14] = "iPhone 17 Pro";

  // Block 1: LOB iPad (col 16..28)
  row[16] = "LOB-IPD-08";
  row[17] = "iPad Air";
  row[18] = 'iPad Air 10.9" (M1)';
  row[19] = "2022";
  row[20] = "64GB, 256GB";
  row[21] = '10.9" Liquid Retina Laminated, 60Hz';
  row[22] = "Apple M1 (8-core), 8GB RAM";
  row[23] = "Mendukung Penuh";
  row[24] = "Apple Pencil (Gen 2)";
  row[25] = "USB-C (10Gbps), Magic Keyboard";
  row[26] = "12MP Belakang / 12MP Portrait Center Stage";

  // Block 2: LOB MacBook (col 30..42)
  row[30] = "LOB-MAC-01";
  row[31] = "MacBook Air";
  row[32] = 'MacBook Air 13" (M1)';
  row[33] = "2020";
  row[35] = '13.3" Retina IPS, 60Hz, 400 nits';
  row[36] = "Apple M1 (8-core CPU, 7/8-core GPU)";
  row[37] = "Mendukung Penuh";
  row[38] = "Fanless (Tanpa Kipas)";
  row[39] = "2x Thunderbolt/USB 4, Jack 3.5mm";
  row[40] = "Video 18 jam, 1.29 kg";

  // Block 3: LOB Apple Watch (col 44..55)
  row[44] = "LOB-AW-01";
  row[45] = "Apple Watch SE";
  row[46] = "Apple Watch SE (Gen 1)";
  row[47] = "2020";
  row[48] = "40mm / 44mm Aluminium";
  row[49] = "Retina LTPO OLED, 1000 nits";
  row[50] = "S5 SiP (Dual-core), Tanpa Double Tap";
  row[51] = "Detak jantung optik, Fall Detection";
  row[52] = "WR50 (Tahan air 50m)";
  row[53] = "18 jam, Pengisian standar";

  // Block 4: LOB AirPods (col 57..68)
  row[57] = "LOB-AP-01";
  row[58] = "AirPods (Open-Ear)";
  row[59] = "AirPods (Gen 1)";
  row[60] = "2016";
  row[61] = "Open-ear tangkai panjang, universal fit";
  row[62] = "Apple W1";
  row[63] = "Tidak Ada (Open-ear pasif)";
  row[64] = "Tanpa Spatial Audio, Dual Optical Sensor";
  row[65] = "Tidak bersertifikat tahan air";
  row[66] = "5 jam dengar (24 jam + Lightning Case)";

  const parsed = parseLobDevicesRows([row]);
  assert.equal(parsed.length, 5);

  const ipad = parsed.find((d) => d.Kategori_LOB === "LOB iPad")!;
  assert.equal(ipad.Port_dan_Koneksi, "USB-C (10Gbps), Magic Keyboard");
  assert.equal(ipad.Kamera_Sensor, "12MP Belakang / 12MP Portrait Center Stage");

  const mac = parsed.find((d) => d.Kategori_LOB === "LOB MacBook")!;
  assert.equal(mac.Port_dan_Koneksi, "2x Thunderbolt/USB 4, Jack 3.5mm");
  assert.equal(mac.Baterai, "Video 18 jam, 1.29 kg");

  const watch = parsed.find((d) => d.Kategori_LOB === "LOB Apple Watch")!;
  assert.equal(watch.Apple_Intelligence, "Tidak Mendukung");
  assert.match(watch.Kamera_Sensor || "", /Fall Detection/);
  assert.equal(watch.Baterai, "18 jam, Pengisian standar");

  const airpods = parsed.find((d) => d.Kategori_LOB === "LOB AirPods")!;
  assert.equal(airpods.Chipset_dan_Spec, "Apple W1");
  assert.equal(airpods.Layar_atau_Desain, "Open-ear tangkai panjang, universal fit");
  assert.equal(airpods.Apple_Intelligence, "Tidak Mendukung");
  assert.match(airpods.Baterai || "", /24 jam/);
});

test("PRODUK_FOKUS targets 13. Produk Best Seller with fallback order (Best Seller -> Produk Fokus -> GID) and rejects wrong tab headers", async () => {
  assert.equal(getSheetTabDisplayName("PRODUK_FOKUS"), "13. Produk Best Seller");
  assert.ok(GOOGLE_SHEET_CSV_URLS.PRODUK_FOKUS.includes("13.%20Produk%20Best%20Seller"));

  const candidates = getSheetCsvUrlCandidatesByKey("PRODUK_FOKUS");
  assert.ok(candidates.length >= 3);
  assert.ok(candidates[0].url.includes("sheet=13.%20Produk%20Best%20Seller"));
  assert.equal(candidates[0].source, "sheetName");
  assert.ok(candidates[1].url.includes("sheet=13.%20Produk%20Fokus"));
  assert.equal(candidates[1].source, "sheetName");
  assert.ok(candidates[2].url.includes("gid=934648130"));
  assert.equal(candidates[2].source, "gid");

  const origFetch = globalThis.fetch;
  try {
    // 1) Primary 13. Produk Best Seller succeeds cleanly
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("sheet=13.%20Produk%20Best%20Seller")) {
        return new Response("13. Produk Best Seller\nAccessories\nRaptic\nSpigen\n", {
          status: 200,
          headers: { "content-type": "text/csv" },
        });
      }
      return new Response("<html>not found</html>", {
        status: 404,
        headers: { "content-type": "text/html" },
      });
    }) as typeof fetch;

    const okRes = await fetchSheetCsvRowsWithFallback(candidates, {
      key: "PRODUK_FOKUS",
      tabName: getSheetTabDisplayName("PRODUK_FOKUS"),
    });
    assert.equal(okRes.status.status, "ok");
    assert.equal(okRes.status.tabName, "13. Produk Best Seller");
    assert.equal(okRes.status.rowCount, 4);

    // 2) Primary returns wrong tab (PRICE LIST APPLE DEVICE) -> rejects & falls back to GID 934648130
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("sheet=13.%20Produk%20Best%20Seller")) {
        return new Response("Infinite Article,SAPDescription,Normal Price\n1001,iPhone 18,19999000", {
          status: 200,
          headers: { "content-type": "text/csv" },
        });
      }
      if (u.includes("sheet=13.%20Produk%20Fokus")) {
        return new Response("<html>missing</html>", {
          status: 404,
          headers: { "content-type": "text/html" },
        });
      }
      if (u.includes("gid=934648130")) {
        return new Response("PRODUK BEST SELLER\nMutural\nCASETiFY\n", {
          status: 200,
          headers: { "content-type": "text/csv" },
        });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    const gidFallbackRes = await fetchSheetCsvRowsWithFallback(candidates, {
      key: "PRODUK_FOKUS",
      tabName: getSheetTabDisplayName("PRODUK_FOKUS"),
    });
    assert.equal(gidFallbackRes.status.status, "fallback_gid");
    assert.equal(gidFallbackRes.status.usedFallbackGid, true);
    assert.equal(gidFallbackRes.status.tabName, "13. Produk Best Seller");
    assert.equal(gidFallbackRes.status.rowCount, 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("parseCurrency, explicit Nominal_Diskon priority, and gviz merged A1 header parsing work accurately", () => {
  assert.equal(parseCurrency("Rp 1.500.000"), 1500000);
  assert.equal(parseCurrency("Rp1,500,000.00"), 1500000);
  assert.equal(parseCurrency("-Rp 250.000"), -250000);

  // gviz merges A1 title into first header cell ("MASTER DATABASE - ... SKU / Article Code")
  const gvizDevRows: string[][] = [
    [
      "MASTER DATABASE - APPLE DEVICES SKU / Article Code",
      "Clean SKU / MPN",
      "S/N / UPC",
      "Kategori / LOB",
      "Nama Produk Lengkap",
      "Model Series",
      "Kapasitas / Ukuran",
      "Warna / Finish",
      "Harga Normal (SRP)",
      "Harga Jual Aktif",
      "Nominal Diskon",
    ],
    [
      "APPMXYZ1ID/A",
      "APPMXYZ1ID-A",
      "195950000001",
      "iPhone",
      "IPHONE 17 PRO 256GB",
      "iPhone 17 Pro",
      "256GB",
      "Silver",
      "Rp23,499,000",
      "Rp23,499,000",
      "-Rp750,000",
    ],
  ];
  const parsedDevs = parseMergedMasterDevices(gvizDevRows, []);
  assert.equal(parsedDevs.length, 1);
  assert.equal(parsedDevs[0].SAP_Article, "APPMXYZ1ID/A");
  assert.equal(parsedDevs[0].Nominal_Diskon, 750000);

  const gvizAccRows: string[][] = [
    [
      "MASTER DATABASE - APPLE ACCESSORIES SKU / Article Code",
      "S/N",
      "Brand / Merek",
      "Kategori Aksesoris",
      "Nama Produk Lengkap",
      "Kompatibilitas Device",
      "Varian / Spesifikasi",
      "Harga Normal (SRP)",
      "Harga Jual Aktif",
      "Nominal Diskon",
    ],
    [
      "ACC-CASE-01",
      "SN-999",
      "APPLE",
      "Casing",
      "Silicone Case iPhone 17 Pro",
      "iPhone 17 Pro",
      "MagSafe",
      "Rp999,000",
      "Rp999,000",
      "Rp200,000",
    ],
  ];
  const parsedAccs = parseMergedMasterAccessories(gvizAccRows, []);
  assert.equal(parsedAccs.length, 1);
  assert.equal(parsedAccs[0].SAP_Article, "ACC-CASE-01");
  assert.equal(parsedAccs[0].Nominal_Diskon, 200000);

  const normDevs = normalizeDeviceRows([
    {
      SAP_Article: "APPMXYZ1ID/A",
      Model_Varian: "iPhone 17 Pro 256GB",
      MSRP_Normal: 23499000,
      Harga_SRP_Promo: 23499000,
      Nominal_Diskon: 750000,
    },
  ]);
  assert.equal(normDevs[0].Nominal_Diskon, 750000);

  const normAccs = normalizeAccessoryRows([
    {
      SAP_Article: "ACC-CASE-01",
      Nama_Produk: "Silicone Case",
      Harga_Normal: 999000,
      Harga_Promo: 999000,
      Nominal_Diskon: 200000,
    },
  ]);
  assert.equal(normAccs[0].Nominal_Diskon, 200000);
});


