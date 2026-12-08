import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {
  PROMO_COLUMN_SYNONYMS,
  STANDARD_PROMO_COLUMNS,
  STANDARD_PROMO_CORE_HEADERS,
  STANDARD_PROMO_SHEET_NAME,
} from "@/config/promoColumnSynonyms";
import {
  activePromosToStandardRows,
  buildStandardPromoWorkbook,
  convertRawPromoMatrix,
  convertRawPromoWorkbook,
  expandWorksheetMerges,
  formatConvertedPromoCsv,
  normalizePromoDateToIso,
  normalizePromoPeriodRange,
  normalizePromoPrice,
} from "./promoImportConverter";
import { parseActivePromoObjects, parseWorkbookSheetsBundle } from "./uploadParser";
import { detectApplicableCartPromos } from "./promoEngine";
import type { CartItem } from "@/types/ascg";

test("normalizePromoPrice strips Rupiah/IDR formatting into pure numbers and rejects invalid text", () => {
  assert.equal(normalizePromoPrice("Rp 1.250.000"), 1250000);
  assert.equal(normalizePromoPrice("IDR 500.000,-"), 500000);
  assert.equal(normalizePromoPrice("649,500"), 649500);
  assert.equal(normalizePromoPrice("Rp 2.499.000,00"), 2499000);
  assert.equal(normalizePromoPrice(386081.6), 386082);
  assert.equal(normalizePromoPrice("Free"), 0);
  assert.equal(normalizePromoPrice(""), null);
  assert.equal(normalizePromoPrice("abc tidak valid"), null);
});

test("normalizePromoDateToIso and normalizePromoPeriodRange standardize diverse dates to YYYY-MM-DD", () => {
  assert.equal(normalizePromoDateToIso("18/11/2026"), "2026-11-18");
  assert.equal(normalizePromoDateToIso("18-11-2026"), "2026-11-18");
  assert.equal(normalizePromoDateToIso("18 November 2026"), "2026-11-18");
  assert.equal(normalizePromoDateToIso("23 Des 2025"), "2025-12-23");
  assert.equal(normalizePromoDateToIso(46344), "2026-11-18");
  assert.equal(normalizePromoDateToIso("31/02/2026"), null);

  const range = normalizePromoPeriodRange("Effective date : 18 November 2026 - 13 January 2027");
  assert.equal(range.isInvalid, false);
  assert.equal(range.startDate, "2026-11-18");
  assert.equal(range.endDate, "2027-01-13");
  assert.equal(range.periodLabel, "2026-11-18 s/d 2027-01-13");
});

test("synonym dictionary is exposed separately and mapped case-insensitively", () => {
  assert.ok(Array.isArray(PROMO_COLUMN_SYNONYMS.code));
  assert.ok(PROMO_COLUMN_SYNONYMS.discountValue.includes("potongan harga"));
  assert.equal(STANDARD_PROMO_COLUMNS.code, "Kode Promo");
});

test("convertRawPromoWorkbook scans top 15 rows, expands vertical merges, normalizes price/dates, and reports row errors without failing file", () => {
  const wb = XLSX.utils.book_new();
  const sheetData: unknown[][] = [
    ["PT DIGIMAP RETAIL INDONESIA"],
    ["MEMORANDUM INTERNAL PROMO TOKO"],
    ["Divisi Merchandising Apple"],
    [],
    ["No.BR", "Program Promo", "Kategori Item", "Skema", "Kode SKU", "Nama Produk", "Jenis Potongan", "Potongan Harga", "Mulai Berlaku", "Berlaku Sampai", "Syarat Device"],
    ["96205 V.1", "PWP Tebus Murah Case", "Accessory", "PWP", "APPMK8T4FE/A", "IPHONE 18 PRO SI CASE", "NOMINAL", "Rp 649.500", "18/11/2026", "13 Januari 2027", "APPMJRP4ID/A, APPMJRU4ID/A"],
    // Merged cells / grouped rows below leave Kode Promo, Program, Kategori, Jenis, and Dates blank -> forward-filled!
    ["", "", "", "", "APPMK8U4FE/A", "IPHONE 18 PRO SI CASE BURGUNDY", "", "649,500", "", "", "APPMJRP4ID/A, APPMJRU4ID/A"],
    // Row 8: invalid empty SKU + keyword -> captured in rowErrors
    ["96205 V.1", "", "", "", "", "", "", "Rp 500.000", "", "", ""],
    // Row 9: invalid price -> captured in rowErrors
    ["96205 V.1", "", "", "", "APPMK8V4FE/A", "IPHONE 18 PRO SI CASE OLIVE", "", "TIDAK VALID", "", "", ""],
    // Row 10: invalid date -> captured in rowErrors
    ["96206 V.1", "Cashback iPhone", "Device", "DISCOUNT", "APPMG8G4ID/A", "iPhone 17 Pro", "NOMINAL", "Rp 750.000", "99/99/2026", "13/01/2027", "TIDAK"],
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  // Vertically merge Promo Code (A6:A7) and Dates (I6:I7, J6:J7) in Excel coordinates (0-indexed: row 5..6)
  ws["!merges"] = [
    { s: { r: 5, c: 0 }, e: { r: 6, c: 0 } },
    { s: { r: 5, c: 8 }, e: { r: 6, c: 8 } },
    { s: { r: 5, c: 9 }, e: { r: 6, c: 9 } },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Promo_Mentah");

  const conversion = convertRawPromoWorkbook(wb);
  assert.equal(conversion.isRawConverted, true);
  assert.equal(conversion.rows.length, 2);
  assert.equal(conversion.rowErrors.length, 3);

  // Verify forward-filled + normalized rows
  assert.equal(conversion.rows[0]["Kode Promo"], "96205 V.1");
  assert.equal(conversion.rows[0]["Nominal Diskon"], 649500);
  assert.equal(conversion.rows[0]["Tanggal Mulai"], "2026-11-18");
  assert.equal(conversion.rows[0]["Tanggal Berakhir"], "2027-01-13");

  assert.equal(conversion.rows[1]["Kode Promo"], "96205 V.1");
  assert.equal(conversion.rows[1]["Nama Promo"], "PWP Tebus Murah Case");
  assert.equal(conversion.rows[1]["Nominal Diskon"], 649500);
  assert.equal(conversion.rows[1]["Tanggal Mulai"], "2026-11-18");
  assert.equal(conversion.rows[1]["Tanggal Berakhir"], "2027-01-13");

  // Verify exact Excel row numbers reported in errors (1-indexed: rows 8, 9, 10)
  assert.deepEqual(
    conversion.rowErrors.map((e) => e.rowNumber),
    [8, 9, 10]
  );

  // Verify 100% compatibility with ActivePromoRule[] and grouping
  const parsed = parseActivePromoObjects(
    conversion.rows as unknown as Record<string, unknown>[],
    [],
    "replace"
  );
  assert.equal(parsed.list.length, 1);
  assert.deepEqual(parsed.list[0].targetSkus, ["APPMK8T4FE/A", "APPMK8U4FE/A"]);
  assert.deepEqual(parsed.list[0].requiredDeviceSkus, ["APPMJRP4ID/A", "APPMJRU4ID/A"]);
  assert.equal(parsed.list[0].discountValue, 649500);
  assert.equal(parsed.list[0].startDate, "2026-11-18");
  assert.equal(parsed.list[0].endDate, "2027-01-13");

  // Verify standard CSV export contains exact 9 standard columns
  const csv = formatConvertedPromoCsv(conversion.rows);
  const firstLine = csv.split("\n")[0];
  assert.equal(
    firstLine,
    "Kode Promo,Nama Promo,Scope,Promo Type,Target SKU,Target Keyword,Tipe Diskon,Nominal Diskon,Required With Device"
  );
});

test("convertRawPromoMatrix parses Bundling Matrix Excel layout into standard schema & ActivePromoRule", () => {
  const matrix: unknown[][] = [
    ["PWP Independence Day - PWP iPhone dan AirPods"],
    ["Effective date : 28 November 2026 - 13 January 2027"],
    ["No.BR : 96783 V.1"],
    [],
    [
      "Article",
      "Desc",
      "Current Price",
      "Bundling with :",
      "Bundling with :",
      "Current Price",
      "Total Price",
      "Benefit Bundling for customer",
    ],
    ["Article", "Desc", "Cash", "Article", "Desc", "Cash", "Cash", "Cash"],
    [
      "APPMJRP4ID/A",
      "iPhone 18 Pro 256GB",
      24999000,
      "APPMXP63ID/A",
      "AirPods 4",
      2499000,
      27498000,
      "Rp 1.000.000",
    ],
    [
      "APPMJRU4ID/A",
      "iPhone 18 Pro Max 256GB",
      26999000,
      "APPMXP93ID/A",
      "AirPods 4 (ANC)",
      3499000,
      30498000,
      1000000,
    ],
  ];

  const bundleRes = parseWorkbookSheetsBundle(
    [{ name: "iPhone + AirPods", rows: [], rawMatrix: matrix }],
    "PROMO",
    {
      devices: [],
      accessories: [],
      qoalaTiers: [],
      bankPromos: [],
      bnplProviders: [],
      tradeInDevices: [],
    },
    "replace"
  );

  assert.ok(bundleRes.bundle?.activePromos);
  assert.ok(bundleRes.promoConversion);
  assert.equal(bundleRes.promoConversion.rows.length, 2);
  assert.equal(bundleRes.promoConversion.rows[0]["Tanggal Mulai"], "2026-11-28");
  assert.equal(bundleRes.promoConversion.rows[0]["Tanggal Berakhir"], "2027-01-13");
  assert.equal(bundleRes.bundle.activePromos.length, 1);
  assert.deepEqual(bundleRes.bundle.activePromos[0].targetSkus, [
    "APPMXP63ID/A",
    "APPMXP93ID/A",
  ]);
  assert.deepEqual(bundleRes.bundle.activePromos[0].requiredDeviceSkus, [
    "APPMJRP4ID/A",
    "APPMJRU4ID/A",
  ]);
});

test("expandWorksheetMerges fills merged ranges accurately", () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ["Header", "Desc"],
    ["CAT-A", "Item 1"],
    ["", "Item 2"],
  ]);
  ws["!merges"] = [{ s: { r: 1, c: 0 }, e: { r: 2, c: 0 } }];
  const expanded = expandWorksheetMerges(ws);
  assert.equal(expanded[2][0], "CAT-A");
});

test("buildStandardPromoWorkbook exports standard Excel template ('Promo Berjalan') and round-trips Device PWP promos", () => {
  const wb = buildStandardPromoWorkbook([
    {
      "Kode Promo": "93704 V.1",
      "Nama Promo": "PWP iPhone & Apple Watch",
      Scope: "Device",
      "Promo Type": "PWP",
      "Target SKU": "APPMEHJ4ID/A",
      "Target Keyword": "APPLE WATCH SE 3 44 S AL S SB ML GPS-IND",
      "Tipe Diskon": "NOMINAL",
      "Nominal Diskon": 300000,
      "Required With Device": "APPMTP03ID/A, APPMTP13ID/A",
    },
  ]);

  assert.deepEqual(wb.SheetNames, [STANDARD_PROMO_SHEET_NAME]);
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[STANDARD_PROMO_SHEET_NAME], {
    header: 1,
  });
  assert.deepEqual(aoa[0], [...STANDARD_PROMO_CORE_HEADERS]);
  assert.equal(aoa[1][7], 300000);

  const reconv = convertRawPromoWorkbook(wb);
  assert.equal(reconv.isRawConverted, false);
  assert.equal(reconv.rowErrors.length, 0);
  assert.equal(reconv.rows.length, 1);
  assert.equal(reconv.rows[0].Scope, "Device");

  const parsed = parseActivePromoObjects(
    reconv.rows as unknown as Record<string, unknown>[],
    [],
    "replace"
  );
  assert.equal(parsed.list.length, 1);
  assert.equal(parsed.list[0].scope, "Device");
  assert.equal(parsed.list[0].promoType, "PWP");
  assert.equal(parsed.list[0].discountValue, 300000);
  assert.deepEqual(parsed.list[0].requiredDeviceSkus, ["APPMTP03ID/A", "APPMTP13ID/A"]);

  const backToRows = activePromosToStandardRows(parsed.list);
  assert.equal(backToRows.length, 1);
  assert.equal(backToRows[0]["Tipe Diskon"], "NOMINAL");
  assert.equal(backToRows[0]["Nominal Diskon"], 300000);
});

test("Gemini Skill .xlsx workbook prioritizes 'Promo Berjalan', ignores 'Ringkasan Sumber', normalizes SKUs, and triggers cart promo detection", () => {
  const wb = XLSX.utils.book_new();
  const promoSheet = XLSX.utils.aoa_to_sheet([
    [
      "Kode Promo",
      "Nama Promo",
      "Scope",
      "Promo Type",
      "Target SKU",
      "Target Keyword",
      "Tipe Diskon",
      "Nominal Diskon",
      "Required With Device",
    ],
    [
      "96205 V.1",
      "PWP Case Silicone iPhone 18 Pro",
      "Accessory",
      "PWP",
      "  appmk8t4fe/a  ",
      "IPHONE 18 PRO SILICONE CASE",
      "NOMINAL",
      500000,
      " appmjrp4id/a , appmjru4id/a ",
    ],
    [
      "96209 V.1",
      "PWP Adapter 20W Persen",
      "Accessory",
      "Bundling",
      "appmhje3za/a",
      "20W USB-C POWER ADAPTER",
      "PERSEN",
      20,
      "appmjrp4id/a",
    ],
  ]);
  const summarySheet = XLSX.utils.aoa_to_sheet([
    ["Ringkasan Sumber Konversi"],
    ["Total Baris Diproses", 2],
    ["Catatan Audit", "Semua baris valid tanpa error"],
    ["Kolom Bermasalah", "TIDAK ADA"],
  ]);

  XLSX.utils.book_append_sheet(wb, promoSheet, "Promo Berjalan");
  XLSX.utils.book_append_sheet(wb, summarySheet, "Ringkasan Sumber");

  const sheets = wb.SheetNames.map((name) => {
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], {
      header: 1,
      defval: "",
    });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[name], {
      defval: "",
    });
    return { name, rows, rawMatrix };
  });

  const emptyContext = {
    devices: [],
    accessories: [],
    qoalaTiers: [],
    bankPromos: [],
    bnplProviders: [],
    tradeInDevices: [],
    activePromos: [],
  };

  for (const mode of ["PROMO", "ALL_SHEETS"] as const) {
    const res = parseWorkbookSheetsBundle(sheets, mode, emptyContext, "replace");
    assert.ok(res.bundle?.activePromos, `Expected activePromos in ${mode} mode`);
    assert.equal(res.errorMsg, undefined);
    assert.equal(res.promoConversion?.rowErrors.length, 0);
    assert.equal(res.bundle.activePromos.length, 2);

    const caseRule = res.bundle.activePromos[0];
    assert.deepEqual(caseRule.targetSkus, ["APPMK8T4FE/A"]);
    assert.deepEqual(caseRule.requiredDeviceSkus, ["APPMJRP4ID/A", "APPMJRU4ID/A"]);
    assert.equal(caseRule.discountType, "FIXED");
    assert.equal(caseRule.discountValue, 500000);

    const adapterRule = res.bundle.activePromos[1];
    assert.deepEqual(adapterRule.targetSkus, ["APPMHJE3ZA/A"]);
    assert.deepEqual(adapterRule.requiredDeviceSkus, ["APPMJRP4ID/A"]);
    assert.equal(adapterRule.discountType, "PERCENT");
    assert.equal(adapterRule.discountValue, 20);
  }

  const rules = parseWorkbookSheetsBundle(sheets, "PROMO", emptyContext, "replace").bundle!
    .activePromos!;
  const cartWithTrigger: CartItem[] = [
    {
      id: "c1",
      sku: "APPMJRP4ID/A",
      name: "iPhone 18 Pro 256GB",
      category: "Device",
      price: 24999000,
      qty: 1,
    },
    {
      id: "c2",
      sku: "APPMK8T4FE/A",
      name: "iPhone 18 Pro Silicone Case",
      category: "Accessory",
      price: 999000,
      qty: 1,
    },
  ];
  const matched = detectApplicableCartPromos({
    items: cartWithTrigger,
    activePromos: rules,
    paymentMethod: "FULL",
  });
  assert.equal(matched.accessoryPromoTotal, 500000);
  assert.equal(matched.matches.length, 1);

  const cartWrongDevice: CartItem[] = [
    {
      id: "c1",
      sku: "APPMAC99ID/A",
      name: "MacBook Air M4",
      category: "Device",
      price: 18999000,
      qty: 1,
    },
    cartWithTrigger[1],
  ];
  const unmatched = detectApplicableCartPromos({
    items: cartWrongDevice,
    activePromos: rules,
    paymentMethod: "FULL",
  });
  assert.equal(unmatched.accessoryPromoTotal, 0);
  assert.equal(unmatched.matches.length, 0);
});

