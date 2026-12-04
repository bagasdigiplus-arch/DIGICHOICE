import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {
  buildAiPromoBatches,
  extractRawSheetsForAi,
  normalizeAiConvertedOutput,
} from "./aiPromoConverter";
import { buildStandardPromoWorkbook } from "./promoImportConverter";
import { parseActivePromoObjects } from "./uploadParser";
import {
  detectApplicableCartPromos,
  detectPwpPromoForAccessory,
} from "./promoEngine";
import { STANDARD_PROMO_CORE_HEADERS, STANDARD_PROMO_SHEET_NAME } from "@/config/promoColumnSynonyms";

test("extractRawSheetsForAi preserves internal empty cells for merged structures and builds batches of 125 rows with header context", () => {
  const wb = XLSX.utils.book_new();
  const rows: unknown[][] = [
    ["MEMORANDUM PROMO APPLE INDONESIA", "", "", "", ""],
    ["Effective date : 01 December 2026 - 31 December 2026", "", "", "", ""],
    ["No. BR", "Program", "Target SKU", "Nama Produk", "Benefit"],
  ];

  // Add 270 data rows with intentional blank cells simulating vertical merges
  for (let i = 1; i <= 270; i++) {
    if (i === 1 || i === 126) {
      rows.push([
        `BR-${i}`,
        "PWP Case Bundle",
        `SKU-${i}`,
        `iPhone Case Variant ${i}`,
        "Rp 250.000",
      ]);
    } else {
      rows.push(["", "", `SKU-${i}`, `iPhone Case Variant ${i}`, ""]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!merges"] = [{ s: { r: 3, c: 0 }, e: { r: 10, c: 0 } }];
  XLSX.utils.book_append_sheet(wb, ws, "RawPromo");

  const extracted = extractRawSheetsForAi(wb);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].sheetName, "RawPromo");
  assert.equal(extracted[0].mergedRanges[0], "A4:A11");

  // Internal blank cells preserved on child row (index 4 = Excel row 5)
  const childRow = extracted[0].rows.find((r) => r.rowNumber === 5);
  assert.ok(childRow);
  assert.equal(childRow.cells.length, 5);
  assert.equal(childRow.cells[0], "");
  assert.equal(childRow.cells[2], "SKU-2");

  // Chunk into batches of 125 rows
  const batches = buildAiPromoBatches(extracted, 125);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].batchIndex, 1);
  assert.equal(batches[0].totalBatches, 3);
  assert.equal(batches[0].dataRows.length, 125);
  assert.equal(batches[1].dataRows.length, 125);
  assert.equal(batches[2].dataRows.length, 20);

  // Every batch retains top banner + column header context
  assert.equal(batches[1].headerContextRows.length, 3);
  assert.equal(batches[2].headerContextRows[2].cells[0], "No. BR");
  assert.ok(batches[1].carryOverRows.length > 0);
});

test("normalizeAiConvertedOutput handles NOMINAL, PERCENTAGE, and FREE_GIFT compatibly with Standard Excel, parser, and promoEngine", () => {
  const conversion = normalizeAiConvertedOutput({
    totalRowsScanned: 5,
    batchResults: [
      {
        sheetName: "Promo_Mentah",
        items: [
          {
            kodePromo: "96205 V.1",
            namaPromo: "PWP Case iPhone 18 Pro",
            scope: "Accessory",
            promoType: "PWP",
            targetSku: "APPMK8T4FE/A",
            targetKeyword: "IPHONE 18 PRO SI CASE",
            tipeDiskon: "NOMINAL",
            nilaiDiskon: 649500,
            requiredWithDevice: "APPMJRP4ID/A",
            periodeMulai: "18 November 2026",
            periodeSelesai: "13 Januari 2027",
            sourceRowNumber: 6,
          },
          {
            kodePromo: "96206 V.1",
            namaPromo: "Diskon Protector 20%",
            scope: "Accessory",
            promoType: "PWP",
            targetSku: "PANZ-UWP-IP17",
            targetKeyword: "PANZERGLASS PROTECTOR",
            tipeDiskon: "PERCENTAGE",
            nilaiDiskon: 20,
            requiredWithDevice: "YA",
            periodeMulai: "2026-12-01",
            periodeSelesai: "2026-12-31",
            sourceRowNumber: 7,
          },
          {
            kodePromo: "96207 V.1",
            namaPromo: "Bonus Free Case Pembelian iPhone",
            scope: "Accessory",
            promoType: "PWP",
            targetSku: "FREE-CASE-IP18",
            targetKeyword: "FREE SILICONE CASE",
            tipeDiskon: "FREE_GIFT",
            nilaiDiskon: 0,
            requiredWithDevice: "APPMJRP4ID/A",
            periodeMulai: "2026-12-01",
            periodeSelesai: "",
            keterangan: "FREE CASE / Gratis Silicone Case Pembelian iPhone",
            sourceRowNumber: 8,
          },
        ],
      },
    ],
  });

  assert.equal(conversion.rows.length, 3);
  assert.equal(conversion.rowErrors.length, 0);
  assert.equal(conversion.rows[0]["Tanggal Mulai"], "2026-11-18");
  assert.equal(conversion.rows[0]["Tanggal Berakhir"], "2027-01-13");
  assert.equal(conversion.rows[2]["Tipe Diskon"], "FREE_GIFT");
  assert.equal(conversion.rows[2]["Nominal Diskon"], 0);

  // Compatible with Standard Excel download
  const wb = buildStandardPromoWorkbook(conversion.rows);
  assert.deepEqual(wb.SheetNames, [STANDARD_PROMO_SHEET_NAME]);
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[STANDARD_PROMO_SHEET_NAME], {
    header: 1,
  });
  assert.deepEqual(aoa[0], [...STANDARD_PROMO_CORE_HEADERS]);
  assert.equal(aoa.length, 4); // 1 header + 3 rows

  // Compatible with parseActivePromoObjects (FREE_GIFT NOT dropped!)
  const parsed = parseActivePromoObjects(
    conversion.rows as unknown as Record<string, unknown>[],
    [],
    "replace"
  );
  assert.equal(parsed.list.length, 3);
  const freeGiftRule = parsed.list.find((r) => r.code === "96207 V.1");
  assert.ok(freeGiftRule);
  assert.equal(freeGiftRule.discountType, "FREE_GIFT");
  assert.equal(freeGiftRule.discountValue, 0);

  // Compatible with promoEngine detection
  const pwpFree = detectPwpPromoForAccessory({
    sku: "FREE-CASE-IP18",
    name: "FREE SILICONE CASE",
    price: 599000,
    deviceLob: "iPhone",
    deviceSku: "APPMJRP4ID/A",
    activePromos: parsed.list,
  });
  assert.ok(pwpFree);
  assert.equal(pwpFree.badgeText, "PWP FREE GIFT");

  const cartEval = detectApplicableCartPromos({
    items: [
      {
        id: "dev",
        sku: "APPMJRP4ID/A",
        name: "iPhone 18 Pro",
        category: "Device",
        price: 24999000,
        qty: 1,
      },
      {
        id: "acc",
        sku: "FREE-CASE-IP18",
        name: "FREE SILICONE CASE",
        category: "Accessory",
        price: 599000,
        qty: 1,
      },
    ],
    activePromos: parsed.list,
    paymentMethod: "FULL",
  });
  assert.equal(cartEval.matches.length, 1);
  assert.equal(cartEval.matches[0].promo.discountType, "FREE_GIFT");
});
