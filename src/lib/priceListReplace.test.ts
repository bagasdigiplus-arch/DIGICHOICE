import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {
  ALLOWED_PRICE_LIST_TARGET_TABS,
  PRICE_LIST_REPLACE_TARGETS,
  buildPriceListSyncChunks,
  checkPriceListSlotCompatibility,
  extractAndSanitizeFirstSheetMatrix,
  isAllowedPriceListTargetTab,
  normalizeRawSheetMatrix,
  sanitizeSheetCellValue,
} from "./priceListReplace";

test("PRICE_LIST_REPLACE_TARGETS maps exact Master Database tab names including PRICELIST VAS without space", () => {
  assert.equal(PRICE_LIST_REPLACE_TARGETS.DEVICES.sheetName, "PRICE LIST APPLE DEVICE");
  assert.equal(PRICE_LIST_REPLACE_TARGETS.ACCESSORIES.sheetName, "PRICE LIST ACCESSORIES");
  assert.equal(PRICE_LIST_REPLACE_TARGETS.MASTER_VAS.sheetName, "PRICELIST VAS");

  assert.equal(isAllowedPriceListTargetTab("PRICE LIST APPLE DEVICE"), true);
  assert.equal(isAllowedPriceListTargetTab("PRICE LIST ACCESSORIES"), true);
  assert.equal(isAllowedPriceListTargetTab("PRICELIST VAS"), true);
  assert.equal(isAllowedPriceListTargetTab("PRICE LIST VAS"), false);
  assert.equal(isAllowedPriceListTargetTab("1. Master Devices"), false);
  assert.equal(isAllowedPriceListTargetTab("12. Master VAS"), false);
  assert.equal(isAllowedPriceListTargetTab("PRICE LIST QOALA"), false);
  assert.equal(ALLOWED_PRICE_LIST_TARGET_TABS.length, 3);
});

test("extractAndSanitizeFirstSheetMatrix reads ONLY SheetNames[0] and ignores Sheet1 / trailing tabs", () => {
  const wb = XLSX.utils.book_new();
  const ws0 = XLSX.utils.aoa_to_sheet([
    ["PT. MAP ZONA ADIPERKASA"],
    ["DIGIMAP PRICE LIST"],
    [""],
    ["Infinite Article", "SAP Article", "SAPDescription", "Category", "Normal Price", "Promotion Price"],
    ["1001", "APPMJXN4ID/A", "iPhone 18 Pro 256GB", "iPhone", 24999000, 23999000],
    ["", "", "", "", "", ""],
    ["", "", "", "", "", ""],
  ]);
  const ws1 = XLSX.utils.aoa_to_sheet([
    ["OLD STALE SHEET"],
    ["Should Never Be Read"],
  ]);
  const wsSheet1 = XLSX.utils.aoa_to_sheet([
    ["Empty or stray Sheet1"],
  ]);

  XLSX.utils.book_append_sheet(wb, ws0, "Updated Nov 2026");
  XLSX.utils.book_append_sheet(wb, ws1, "Old Data");
  XLSX.utils.book_append_sheet(wb, wsSheet1, "Sheet1");

  const extracted = extractAndSanitizeFirstSheetMatrix(wb);
  assert.equal(extracted.sourceSheetName, "Updated Nov 2026");
  assert.deepEqual(extracted.ignoredSheetNames, ["Old Data", "Sheet1"]);
  // Trailing empty rows stripped, but empty row 3 offset is preserved!
  assert.equal(extracted.rowCount, 5);
  assert.equal(extracted.colCount, 6);
  assert.deepEqual(extracted.values[2], ["", "", "", "", "", ""]);
  assert.equal(extracted.values[4][4], 24999000);
  assert.equal(extracted.values[4][5], 23999000);
  assert.ok(extracted.values.every((r) => r.length === 6));
});

test("sanitizeSheetCellValue handles errors, NaN, Dates, numbers, and leading-zero string SKUs safely", () => {
  assert.equal(sanitizeSheetCellValue(null), "");
  assert.equal(sanitizeSheetCellValue(undefined), "");
  assert.equal(sanitizeSheetCellValue(Number.NaN), "");
  assert.equal(sanitizeSheetCellValue("#N/A"), "");
  assert.equal(sanitizeSheetCellValue("#REF!"), "");
  assert.equal(sanitizeSheetCellValue("#VALUE!"), "");
  assert.equal(sanitizeSheetCellValue("ignored", true), "");
  assert.equal(sanitizeSheetCellValue("  0012345  "), "0012345");
  assert.equal(sanitizeSheetCellValue(14999000), 14999000);
  assert.equal(sanitizeSheetCellValue(new Date("2026-12-01T00:00:00.000Z")), "2026-12-01");
});

test("normalizeRawSheetMatrix converts worksheet error cells (t === 'e') to empty string and pads uneven columns", () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ["Brand", "SAP Article", "Reference SRP", "Promo"],
    ["Apple", "001959", 1999000],
  ]);
  ws["D2"] = { t: "e", v: 0x2a, w: "#N/A" };
  ws["!ref"] = "A1:D2";
  XLSX.utils.book_append_sheet(wb, ws, "PRICE LIST");

  const extracted = extractAndSanitizeFirstSheetMatrix(wb);
  assert.equal(extracted.rowCount, 2);
  assert.equal(extracted.colCount, 4);
  assert.equal(extracted.values[0][3], "Promo");
  assert.equal(extracted.values[1][3], "");
  assert.equal(extracted.values[1][1], "001959");
  assert.equal(extracted.values[1][2], 1999000);

  const normalized = normalizeRawSheetMatrix([
    ["A", "B"],
    ["1", "2", "3", "4"],
    ["", "", "", ""],
  ]);
  assert.equal(normalized.rowCount, 2);
  assert.equal(normalized.colCount, 4);
  assert.deepEqual(normalized.values[0], ["A", "B", "", ""]);
});

test("checkPriceListSlotCompatibility catches mismatched raw files across Device / Accessories / VAS", () => {
  const accMatrix = [
    ["PT. MAP ZONA ADIPERKASA"],
    ["Brand", "SAP Article", "Article Mapemall", "SAP Description", "Current SRP Cash", "Repricing Cash"],
    ["APPLE", "APPMK1", "MAP-1", "iPhone 18 Silicone Case", 799000, 699000],
  ];
  assert.equal(checkPriceListSlotCompatibility("ACCESSORIES", accMatrix).compatible, true);
  const devMismatch = checkPriceListSlotCompatibility("DEVICES", accMatrix);
  assert.equal(devMismatch.compatible, false);
  assert.equal(devMismatch.likelyDataset, "ACCESSORIES");

  const vasMatrix = [
    ["Brand", "SAP Article", "SAP Description", "Bundling Promo", "BR", "Remarks"],
    ["INDOSAT", "VAS-ISAT-01", "IM3 Postpaid Bundling", 100000, "BR-1", "TAMAT"],
  ];
  assert.equal(checkPriceListSlotCompatibility("MASTER_VAS", vasMatrix).compatible, true);
  const accMismatch = checkPriceListSlotCompatibility("ACCESSORIES", vasMatrix);
  assert.equal(accMismatch.compatible, false);
  assert.equal(accMismatch.likelyDataset, "MASTER_VAS");
});

test("buildPriceListSyncChunks splits 4,209 rows cleanly with replace chunk 0 and append_at chunks", () => {
  const rows = Array.from({ length: 4209 }, (_, idx) => [
    "APPLE",
    `SKU-${idx + 1}`,
    100000,
  ]);
  const chunks = buildPriceListSyncChunks({
    dataset: "ACCESSORIES",
    sourceSheetName: "Accessories Raw",
    fileName: "digimap Price List Accessories.xlsx",
    values: rows,
    chunkSize: 400,
  });

  assert.equal(chunks.length, 11);
  assert.equal(chunks[0].action, "replacePriceList");
  assert.equal(chunks[0].sheetName, "PRICE LIST ACCESSORIES");
  assert.equal(chunks[0].mode, "replace");
  assert.equal(chunks[0].startRow, 1);
  assert.equal(chunks[0].rows.length, 400);

  assert.equal(chunks[1].mode, "append_at");
  assert.equal(chunks[1].startRow, 401);
  assert.equal(chunks[1].rows.length, 400);

  assert.equal(chunks[10].mode, "append_at");
  assert.equal(chunks[10].startRow, 4001);
  assert.equal(chunks[10].rows.length, 209);
  assert.equal(chunks[10].totalRows, 4209);
  assert.equal(chunks[10].totalCols, 3);
});
