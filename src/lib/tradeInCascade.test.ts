import test from "node:test";
import assert from "node:assert/strict";
import {
  computeTradeInBuybackValue,
  deriveTradeInCascadeMeta,
  filterTradeInCascadeItems,
  formatIdrDigits,
  getTradeInFilterOptions,
  parseIdrDigitsInput,
  stripTradeInEstimateSuffix,
} from "./tradeInCascade";
import { buildEtpBatchSummary, normalizeStoredBatchState } from "./batchCart";

test("deriveTradeInCascadeMeta extracts Merk, Kategori Device, Penyimpanan & clean name without Est suffix", () => {
  const items = [
    deriveTradeInCascadeMeta({
      TradeIn_ID: "TI-IP11-64",
      Brand: "Apple",
      Tipe_Device_Lama: "iPhone 11 64GB (Est. Rp 2.850.000)",
      Harga_Grade_A: 2850000,
      Harga_Grade_B: 2500000,
      Harga_Grade_C: 2100000,
    }),
    deriveTradeInCascadeMeta({
      TradeIn_ID: "TI-IPAD10-256",
      Brand: "Apple",
      Tipe_Device_Lama: "iPad Gen 10 256GB",
      Harga_Grade_A: 4500000,
      Harga_Grade_B: 3925000,
      Harga_Grade_C: 3300000,
    }),
    deriveTradeInCascadeMeta({
      TradeIn_ID: "TI-AW10-46",
      Brand: "Apple",
      Tipe_Device_Lama: "Apple Watch Series 10 46mm",
      Harga_Grade_A: 4200000,
    }),
    deriveTradeInCascadeMeta({
      TradeIn_ID: "TI-SAM-S24U-512",
      Brand: "Samsung",
      Tipe_Device_Lama: "Samsung Galaxy S24 Ultra 512GB",
      Harga_Grade_A: 12950000,
      Harga_Grade_B: 11325000,
      Harga_Grade_C: 9525000,
    }),
  ];

  assert.equal(items[0].brand, "Apple");
  assert.equal(items[0].category, "iPhone");
  assert.equal(items[0].storage, "64GB");
  assert.equal(items[0].cleanName, "iPhone 11 64GB");
  assert.equal(stripTradeInEstimateSuffix("iPhone 11 64GB (Est. Rp 2.850.000)"), "iPhone 11 64GB");

  assert.equal(items[1].category, "iPad");
  assert.equal(items[1].storage, "256GB");

  assert.equal(items[2].category, "Apple Watch");
  assert.equal(items[2].storage, "46mm");

  assert.equal(items[3].brand, "Samsung");
  assert.equal(items[3].category, "Galaxy S Series");
  assert.equal(items[3].storage, "512GB");

  const appleOpts = getTradeInFilterOptions(items, "Apple", "Semua");
  assert.deepEqual(appleOpts.brands, ["Apple", "Samsung"]);
  assert.deepEqual(appleOpts.categories, ["iPhone", "iPad", "Apple Watch"]);
  assert.deepEqual(appleOpts.storages, ["64GB", "256GB", "46mm"]);

  const filteredIphone = filterTradeInCascadeItems(items, "Apple", "iPhone", "64GB");
  assert.equal(filteredIphone.length, 1);
  assert.equal(filteredIphone[0].id, "TI-IP11-64");
});

test("computeTradeInBuybackValue uses sheet Grade A/B/C prices, ignores Top-Up Bonus, and prioritizes Harga Manual > 0", () => {
  const device = {
    TradeIn_ID: "TI-IP13-128",
    Tipe_Device_Lama: "iPhone 13 128GB",
    Harga_Grade_A: 7800000,
    Harga_Grade_B: 6825000,
    Harga_Grade_C: 5725000,
  };

  const resA = computeTradeInBuybackValue({ item: device, grade: "A", manualPrice: 0 });
  assert.equal(resA.source, "grade");
  assert.equal(resA.value, 7800000);

  const resB = computeTradeInBuybackValue({ item: device, grade: "B", manualPrice: 0 });
  assert.equal(resB.value, 6825000);

  const resC = computeTradeInBuybackValue({ item: device, grade: "C", manualPrice: 0 });
  assert.equal(resC.value, 5725000);

  // Harga Manual overrides grade A/B/C cleanly
  const resManual = computeTradeInBuybackValue({
    item: device,
    grade: "B",
    manualPrice: 7150000,
  });
  assert.equal(resManual.source, "manual");
  assert.equal(resManual.value, 7150000);

  // Even without selected unit in dropdown, manual price > 0 works
  const resManualOnly = computeTradeInBuybackValue({
    item: null,
    grade: "A",
    manualPrice: 3250000,
  });
  assert.equal(resManualOnly.source, "manual");
  assert.equal(resManualOnly.value, 3250000);
});

test("formatIdrDigits, parseIdrDigitsInput, and stored batch normalization enforce tradeInBonus = 0", () => {
  assert.equal(formatIdrDigits(4500000), "4.500.000");
  assert.equal(formatIdrDigits(0), "");
  assert.equal(parseIdrDigitsInput("4.500.000"), 4500000);
  assert.equal(parseIdrDigitsInput("Rp 2.850.000"), 2850000);
  assert.equal(parseIdrDigitsInput(""), 0);

  const normalized = normalizeStoredBatchState({
    activeBatchId: "BATCH-1",
    batches: [
      {
        id: "BATCH-1",
        batchNumber: 1,
        staffName: "BAGAS TEGAR SAPUTRA",
        memberMapPhone: "081234567890",
        status: "Hold",
        items: [],
        paymentConfig: {
          selectedTradeInId: "TI-IP13-128",
          tradeInGrade: "A",
          tradeInBonus: 1000000,
          tradeInManualPrice: 7200000,
        },
      },
    ],
  });

  assert.equal(normalized.batches[0].paymentConfig?.tradeInBonus, 0);
  assert.equal(normalized.batches[0].paymentConfig?.tradeInManualPrice, 7200000);

  const summary = buildEtpBatchSummary(normalized.batches[0], {
    items: [],
    subtotal: 20000000,
    tradeInValue: 7200000,
    tradeInLabel: "iPhone 13 128GB",
    tradeInGrade: "Harga Manual",
    bankDiscount: 0,
    voucherAmount: 0,
    mapclubPoints: 0,
    netPayable: 12800000,
    splitDpCash: 0,
    paymentMethod: "FULL",
    tenor: 12,
    monthlyInstallment: 12800000,
  });
  assert.ok(summary.includes("Trade-In (iPhone 13 128GB - Harga Manual): -Rp"));
});
