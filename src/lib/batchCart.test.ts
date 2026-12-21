import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_BATCH_CART_STATE,
  STAFF_PRESETS,
  addItemsToBatch,
  buildEtpBatchSummary,
  clearBatchItems,
  countTotalBatchItems,
  createBatch,
  deleteBatch,
  normalizeMemberMapPhone,
  normalizeStoredBatchState,
  partitionTargetBatches,
  removeBatchItem,
  resolveEtpItemCodes,
  setBatchStatus,
  summarizeTargetItems,
  syncBatchesWithMasterData,
  updateBatchItemQty,
  updateBatchMetadata,
  validateMemberMapPhone,
} from "./batchCart";
import type { MasterDevice } from "@/types/ascg";

test("STAFF_PRESETS loads the 12 store salesperson names", () => {
  assert.equal(STAFF_PRESETS.length, 12);
  assert.equal(STAFF_PRESETS[0], "WIJAYA");
  assert.equal(STAFF_PRESETS[11], "SEKAR AYU PRAMUDITHA");
});

test("normalizeMemberMapPhone and validateMemberMapPhone handle Indonesian phone formats", () => {
  assert.equal(normalizeMemberMapPhone(" 0812-3456-7890 "), "081234567890");
  assert.equal(normalizeMemberMapPhone("+62 812 3456 7890"), "+6281234567890");

  assert.equal(validateMemberMapPhone("").valid, true);
  assert.equal(validateMemberMapPhone("08123456789").valid, true);
  assert.equal(validateMemberMapPhone("0812").valid, false);
  assert.equal(validateMemberMapPhone("99912345678").valid, false);
});

test("multi-staff batches isolate items by staff and sequential batch number", () => {
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, {
    staffName: "Staf A",
    memberMapPhone: "0812-3456-7890",
  });
  assert.equal(b1.batch.batchNumber, 1);
  assert.equal(b1.batch.staffName, "Staf A");
  assert.equal(b1.batch.memberMapPhone, "081234567890");
  assert.equal(b1.batch.status, "Hold");

  let state = addItemsToBatch(b1.state, b1.batch.id, [
    {
      id: "DEV-1",
      sku: "APP-17P-256",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      price: 23499000,
    },
  ]);

  const b2 = createBatch(state, {
    staffName: "Staf B",
    memberMapPhone: "085611223344",
  });
  assert.equal(b2.batch.batchNumber, 2);
  assert.equal(b2.batch.staffName, "Staf B");
  assert.equal(b2.state.activeBatchId, b2.batch.id);

  state = addItemsToBatch(b2.state, b2.batch.id, [
    {
      id: "ACC-1",
      sku: "CASE-01",
      name: "Apple - Silicone Case",
      category: "Accessory",
      price: 999000,
    },
    {
      id: "ACC-1",
      sku: "CASE-01",
      name: "Apple - Silicone Case",
      category: "Accessory",
      price: 999000,
    },
  ]);

  const batch1 = state.batches.find((b) => b.batchNumber === 1)!;
  const batch2 = state.batches.find((b) => b.batchNumber === 2)!;
  assert.equal(batch1.items.length, 1);
  assert.equal(batch1.items[0].sku, "APP-17P-256");
  assert.equal(batch2.items.length, 1);
  assert.equal(batch2.items[0].qty, 2);
  assert.equal(countTotalBatchItems(state.batches), 3);
});

test("Hold vs Finish status, item qty updates, Member MAP edits, and batch deletion work cleanly", () => {
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "Staf A" });
  const b2 = createBatch(b1.state, { staffName: "Staf B" });

  let state = addItemsToBatch(b2.state, b1.batch.id, [
    { id: "DEV-1", sku: "SKU-1", name: "iPhone", category: "Device", price: 15000000 },
  ]);
  state = updateBatchItemQty(state, b1.batch.id, "DEV-1", 1);
  assert.equal(state.batches[0].items[0].qty, 2);

  state = updateBatchMetadata(state, b1.batch.id, {
    memberMapPhone: "0813 9988 7766",
    paymentConfig: { tenor: 24, voucherAmount: 500000 },
  });
  assert.equal(state.batches[0].memberMapPhone, "081399887766");
  assert.equal(state.batches[0].paymentConfig?.tenor, 24);
  assert.equal(state.batches[1].paymentConfig?.tenor, 12);

  state = setBatchStatus(state, b1.batch.id, "Finish");
  assert.equal(state.batches[0].status, "Finish");
  assert.equal(state.batches[1].status, "Hold");

  state = removeBatchItem(state, b1.batch.id, "DEV-1");
  assert.equal(state.batches[0].items.length, 0);

  state = addItemsToBatch(state, b2.batch.id, [
    { id: "ACC-2", sku: "SKU-2", name: "Case", category: "Accessory", price: 500000 },
  ]);
  state = clearBatchItems(state, b2.batch.id);
  assert.equal(state.batches[1].items.length, 0);

  state = deleteBatch(state, b2.batch.id);
  assert.equal(state.batches.length, 1);
  assert.equal(state.activeBatchId, b1.batch.id);

  // Deleting last batch resets nextBatchNumber back to 1
  state = deleteBatch(state, b1.batch.id);
  assert.equal(state.batches.length, 0);
  assert.equal(state.activeBatchId, null);
  assert.equal(state.nextBatchNumber, 1);
});

test("syncBatchesWithMasterData updates prices across all staff batches and buildEtpBatchSummary includes batch metadata", () => {
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, {
    staffName: "Staf Rina",
    memberMapPhone: "081122334455",
  });
  let state = addItemsToBatch(b1.state, b1.batch.id, [
    {
      id: "DEV-IP17",
      sku: "APPMG8G4ID/A",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      price: 23499000,
    },
  ]);
  state = setBatchStatus(state, b1.batch.id, "Finish");

  const updatedDevice: MasterDevice = {
    Device_ID: "DEV-IP17",
    SAP_Article: "APPMG8G4ID/A",
    Barcode_EAN: "123",
    Kategori: "iPhone",
    Seri_Keluarga: "iPhone 17 Pro",
    Model_Varian: "iPhone 17 Pro",
    Segmen_Target: "Pro/Flagship",
    Storage: "256GB",
    MSRP_Normal: 23499000,
    Harga_SRP_Promo: 21500000,
    Casing_Compatibility_Tier: "Pro Series",
    Layar_Refresh_Rate: "120Hz",
    Chipset_AI: "A19 Pro",
    Kamera_Utama: "48MP",
    Baterai_Port: "USB-C",
    Material: "Titanium",
  };

  const syncedBatches = syncBatchesWithMasterData(state.batches, {
    devices: [updatedDevice],
  });
  assert.equal(syncedBatches[0].items[0].price, 21500000);

  const summary = buildEtpBatchSummary(syncedBatches[0], {
    items: syncedBatches[0].items,
    subtotal: 21500000,
    tradeInValue: 0,
    bankDiscount: 0,
    voucherAmount: 0,
    mapclubPoints: 0,
    netPayable: 21500000,
    splitDpCash: 0,
    paymentMethod: "CC_0",
    tenor: 12,
    monthlyInstallment: 21500000 / 12,
  });

  assert.match(summary, /Batch: #1 \| Staf: Staf Rina \| Status: FINISH/);
  assert.match(summary, /Member MAP \(No\. HP\): 081122334455/);
  assert.match(summary, /iPhone 17 Pro \(256GB\)/);
  assert.doesNotMatch(summary, /APPMG8G4ID\/A/);

  const bnplSummary = buildEtpBatchSummary(syncedBatches[0], {
    items: syncedBatches[0].items,
    subtotal: 21500000,
    tradeInValue: 0,
    bankDiscount: 0,
    bnplCashback: 300000,
    bnplPromoLabel: "Indodana — Triple 0%",
    voucherAmount: 0,
    mapclubPoints: 0,
    netPayable: 21200000,
    splitDpCash: 0,
    paymentMethod: "BNPL",
    tenor: 12,
    monthlyInstallment: 21200000 / 12,
  });
  assert.match(bnplSummary, /Indodana — Triple 0%/);
  assert.match(bnplSummary, /Promo BNPL \(Indodana — Triple 0%\): -Rp/);

  const roundTripped = normalizeStoredBatchState({
    batches: syncedBatches,
    activeBatchId: syncedBatches[0].id,
    nextBatchNumber: 2,
  });
  assert.equal(roundTripped.batches.length, 1);
  assert.equal(roundTripped.batches[0].status, "Finish");
  assert.equal(roundTripped.batches[0].memberMapPhone, "081122334455");
});

test("partitionTargetBatches excludes Finish batches, puts own Hold batches first, and summarizeTargetItems totals qty/price", () => {
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "ANDI", status: "Hold" });
  const b2 = createBatch(b1.state, { staffName: "WIJAYA", status: "Hold" });
  const b3 = createBatch(b2.state, { staffName: "WIJAYA", status: "Hold" });
  const stateWithFinish = setBatchStatus(b3.state, b2.batch.id, "Finish");

  const partitioned = partitionTargetBatches(stateWithFinish.batches, "wijaya", b3.batch.id);
  assert.equal(partitioned.ownBatches.length, 1);
  assert.equal(partitioned.ownBatches[0].id, b3.batch.id);
  assert.equal(partitioned.otherStaffBatches.length, 1);
  assert.equal(partitioned.otherStaffBatches[0].staffName, "ANDI");

  const summary = summarizeTargetItems([
    { id: "1", sku: "SKU-1", name: "iPhone 17 Pro", category: "Device", price: 23499000, qty: 1 },
    { id: "2", sku: "SKU-2", name: "Case", category: "Accessory", price: 799000, qty: 2 },
  ]);
  assert.equal(summary.totalQty, 3);
  assert.equal(summary.totalPrice, 25097000);
});

test("resolveEtpItemCodes resolves UPC and SKU from devices, accessories, and SOH while ignoring blank placeholders", () => {
  const sources = {
    devices: [
      {
        Device_ID: "DEV-1",
        SAP_Article: "MG8G4ID/A",
        UPC: "195950123456",
        Barcode_EAN: "880111",
        Model_Varian: "iPhone 17 Pro",
      },
      {
        Device_ID: "DEV-2",
        SAP_Article: "NO-UPC-1",
        UPC: "-",
        Barcode_EAN: "",
        Model_Varian: "iPad Air",
      },
    ],
    accessories: [
      {
        Acc_ID: "ACC-1",
        SAP_Article: "CASE-99",
        Barcode_EAN: "",
        Serial_Number: "SN-CASE-99",
        Nama_Produk: "Silicone Case",
      },
    ],
    sohItems: [
      {
        sku: "SOH-ONLY-1",
        productName: "Adapter 20W",
        upc: "190199999999",
      },
    ],
  };

  assert.deepEqual(
    resolveEtpItemCodes({ id: "DEV-1", sku: "MG8G4ID/A", name: "iPhone 17 Pro" }, sources),
    { sku: "MG8G4ID/A", upc: "195950123456" }
  );

  assert.deepEqual(
    resolveEtpItemCodes({ id: "DEV-2", sku: "NO-UPC-1", name: "iPad Air" }, sources),
    { sku: "NO-UPC-1" }
  );

  assert.deepEqual(
    resolveEtpItemCodes({ id: "ACC-1", sku: "CASE-99", name: "Silicone Case" }, sources),
    { sku: "CASE-99", upc: "SN-CASE-99" }
  );

  assert.deepEqual(
    resolveEtpItemCodes({ id: "X-1", sku: "-", name: "Adapter 20W" }, sources),
    { upc: "190199999999" }
  );

  assert.deepEqual(
    resolveEtpItemCodes({ id: "M-1", sku: "—", name: "Manual Item" }, sources),
    {}
  );
});

