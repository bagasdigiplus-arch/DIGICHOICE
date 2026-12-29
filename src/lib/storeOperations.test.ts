import test from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_DAILY_OPS,
  augmentAccessoriesFromSoh,
  augmentDevicesFromSoh,
  buildSeedSohItems,
  computeEffectiveSohList,
  buildPickerStockLookup,
  executeBod,
  executeEodArchiveAndReset,
  filterAccessoriesBySoh,
  filterDevicesBySoh,
  getOperationalDateParts,
  getRemainingSohAvailabilityForCartAction,
  isCartLockedByBod,
  lookupSohQty,
  normalizeSkuKey,
  reconcileSohWithBatchTransitions,
  resolveSeedSohUnitPrice,
  shouldTriggerAutoEod,
} from "./storeOperations";
import { SEED_ACCESSORIES, SEED_MASTER_DEVICES } from "@/data/seedData";
import { EMPTY_BATCH_CART_STATE, addItemsToBatch, createBatch, setBatchStatus } from "./batchCart";
import type { AccessoryItem, MasterDevice, SohItem } from "@/types/ascg";

test("BOD lock prevents cart operations until BOD is executed for current Jakarta operational date", () => {
  const fixedMorning = new Date("2026-12-03T02:00:00.000Z"); // 09:00 WIB on 2026-12-03
  assert.equal(isCartLockedByBod(INITIAL_DAILY_OPS, fixedMorning), true);

  const afterBod = executeBod(INITIAL_DAILY_OPS, "WIJAYA", fixedMorning);
  assert.equal(afterBod.bodCompletedDate, "2026-12-03");
  assert.equal(afterBod.bodStartedBy, "WIJAYA");
  assert.equal(isCartLockedByBod(afterBod, fixedMorning), false);

  // Next day morning should be locked again until new BOD
  const nextMorning = new Date("2026-12-04T02:00:00.000Z");
  assert.equal(isCartLockedByBod(afterBod, nextMorning), true);
});

test("Auto-EOD triggers at 23:59 WIB and on date rollover, archiving Hold/Finish counts and resetting active batches", () => {
  const bodTime = new Date("2026-12-03T03:00:00.000Z"); // 10:00 WIB
  const dailyOps = executeBod(INITIAL_DAILY_OPS, "RUSLI SIREGAR", bodTime);

  const b1 = createBatch(EMPTY_BATCH_CART_STATE, {
    staffName: "WIJAYA",
    nowIso: bodTime.toISOString(),
  });
  let state = addItemsToBatch(b1.state, b1.batch.id, [
    { id: "D1", sku: "SKU-IP17", name: "iPhone 17 Pro", category: "Device", price: 23499000 },
  ]);
  const b2 = createBatch(state, {
    staffName: "RUSLI SIREGAR",
    nowIso: bodTime.toISOString(),
  });
  state = addItemsToBatch(b2.state, b2.batch.id, [
    { id: "A1", sku: "SKU-ADP20", name: "Adapter 20W", category: "Accessory", price: 449000 },
  ]);
  state = setBatchStatus(state, b1.batch.id, "Finish");

  // At 23:58 WIB -> should NOT trigger yet
  const at2358 = new Date("2026-12-03T16:58:00.000Z");
  assert.equal(getOperationalDateParts(at2358).hour, 23);
  assert.equal(getOperationalDateParts(at2358).minute, 58);
  assert.equal(shouldTriggerAutoEod(dailyOps, state.batches, at2358), false);

  // At 23:59 WIB -> MUST trigger Auto-EOD
  const at2359 = new Date("2026-12-03T16:59:00.000Z");
  assert.equal(shouldTriggerAutoEod(dailyOps, state.batches, at2359), true);

  const eodRes = executeEodArchiveAndReset({
    dailyOps,
    batches: state.batches,
    activityHistory: [],
    now: at2359,
  });

  assert.equal(eodRes.batches.length, 0);
  assert.equal(eodRes.nextBatchNumber, 1);
  assert.equal(eodRes.archivedEntry.dateKey, "2026-12-03");
  assert.equal(eodRes.archivedEntry.dayName, "Kamis");
  assert.equal(eodRes.archivedEntry.dateLabel, "03 Desember 2026");
  assert.equal(eodRes.archivedEntry.recordedTime, "23:59 WIB");
  assert.equal(eodRes.archivedEntry.totalBatches, 2);
  assert.equal(eodRes.archivedEntry.finishCount, 1);
  assert.equal(eodRes.archivedEntry.holdCount, 1);
  assert.equal(eodRes.archivedEntry.totalItemQty, 2);

  // Should not trigger again on same day once archived
  assert.equal(shouldTriggerAutoEod(eodRes.dailyOps, eodRes.batches, at2359), false);

  // Date rollover catch-up (e.g., server restarted next morning after missing 23:59)
  const nextDayCatchup = new Date("2026-12-04T01:00:00.000Z");
  assert.equal(shouldTriggerAutoEod(dailyOps, state.batches, nextDayCatchup), true);
  const catchupRes = executeEodArchiveAndReset({
    dailyOps,
    batches: state.batches,
    activityHistory: [],
    now: nextDayCatchup,
  });
  assert.equal(catchupRes.archivedEntry.dateKey, "2026-12-03");
  assert.equal(catchupRes.archivedEntry.recordedTime, "23:59 WIB");
  assert.equal(catchupRes.dailyOps.bodCompletedDate, null);
});

test("SOH Hold reservation, Finish permanent deduction, restore, and cross-feature availability filtering", () => {
  const sohItems: SohItem[] = [
    {
      sku: "SKU-DEV-1",
      productName: "iPhone 17 Pro 256GB",
      category: "iPhone",
      itemType: "Device",
      brand: "Apple",
      lob: "iPhone",
      onHandQty: 2,
      updatedAt: "2026-12-03T00:00:00.000Z",
    },
    {
      sku: "SKU-DEV-ZERO",
      productName: "iPhone 17 Air 512GB",
      category: "iPhone",
      itemType: "Device",
      brand: "Apple",
      lob: "iPhone",
      onHandQty: 0,
      updatedAt: "2026-12-03T00:00:00.000Z",
    },
    {
      sku: "SKU-ACC-1",
      productName: "Adapter 20W",
      category: "Adapter",
      itemType: "Accessory",
      brand: "Apple",
      lob: "iPhone",
      onHandQty: 1,
      updatedAt: "2026-12-03T00:00:00.000Z",
    },
  ];

  // Hold batch consumes 1 unit of SKU-ACC-1 -> availableQty becomes 0 (filtered out!)
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "WIJAYA" });
  const holdState = addItemsToBatch(b1.state, b1.batch.id, [
    { id: "D1", sku: "SKU-DEV-1", name: "iPhone 17 Pro 256GB", category: "Device", price: 23499000, qty: 1 },
    { id: "A1", sku: "SKU-ACC-1", name: "Adapter 20W", category: "Accessory", price: 449000, qty: 1 },
  ]);

  const effectiveHold = computeEffectiveSohList(sohItems, holdState.batches);
  assert.equal(effectiveHold[0].heldQty, 1);
  assert.equal(effectiveHold[0].availableQty, 1);
  assert.equal(effectiveHold[2].heldQty, 1);
  assert.equal(effectiveHold[2].availableQty, 0);

  const devices = [
    { Device_ID: "D1", SAP_Article: "SKU-DEV-1", Model_Varian: "iPhone 17 Pro" } as MasterDevice,
    { Device_ID: "D2", SAP_Article: "SKU-DEV-ZERO", Model_Varian: "iPhone 17 Air" } as MasterDevice,
  ];
  const accessories = [
    { Acc_ID: "A1", SAP_Article: "SKU-ACC-1", Nama_Produk: "Adapter 20W" } as AccessoryItem,
  ];

  assert.deepEqual(
    filterDevicesBySoh(devices, sohItems, holdState.batches).map((d) => d.SAP_Article),
    ["SKU-DEV-1"]
  );
  // SKU-ACC-1 is held to 0 available -> removed from accessory catalog
  assert.equal(filterAccessoriesBySoh(accessories, sohItems, holdState.batches).length, 0);

  // Transition Hold -> Finish permanently deducts onHandQty and records DEDUCT log
  const finishState = setBatchStatus(holdState, b1.batch.id, "Finish");
  const deducted = reconcileSohWithBatchTransitions({
    prevBatches: holdState.batches,
    nextBatches: finishState.batches,
    sohItems,
    sohDeductionLogs: [],
  });

  assert.equal(deducted.sohItems[0].onHandQty, 1);
  assert.equal(deducted.sohItems[2].onHandQty, 0);
  assert.equal(deducted.sohDeductionLogs.length, 2);
  assert.equal(deducted.sohDeductionLogs[0].action, "DEDUCT");

  // Effective available after Finish stays 1 & 0 (no double deduction from Hold)
  const effectiveAfterFinish = computeEffectiveSohList(deducted.sohItems, finishState.batches);
  assert.equal(effectiveAfterFinish[0].heldQty, 0);
  assert.equal(effectiveAfterFinish[0].availableQty, 1);
  assert.equal(effectiveAfterFinish[2].availableQty, 0);

  // Reopen Finish -> Hold restores onHandQty and logs RESTORE
  const reopenedState = setBatchStatus(finishState, b1.batch.id, "Hold");
  const restored = reconcileSohWithBatchTransitions({
    prevBatches: finishState.batches,
    nextBatches: reopenedState.batches,
    sohItems: deducted.sohItems,
    sohDeductionLogs: deducted.sohDeductionLogs,
  });
  assert.equal(restored.sohItems[0].onHandQty, 2);
  assert.equal(restored.sohItems[2].onHandQty, 1);
  assert.equal(restored.sohDeductionLogs[0].action, "RESTORE");

  // Seed builder deduplicates SKUs cleanly
  const seeds = buildSeedSohItems(devices, accessories);
  assert.equal(seeds.length, 3);
});

test("augmentDevicesFromSoh & augmentAccessoriesFromSoh surface priced SOH-only SKUs and skip unpriced SKUs", () => {
  const sohItems: SohItem[] = [
    {
      sku: "APPMGNT3ID/A",
      productName: "APPLE MAC MINI M2 256GB SSD",
      category: "DESKTOP",
      itemType: "Device",
      brand: "Apple",
      onHandQty: 3,
      unitPrice: 11499000,
    },
    {
      sku: "IBSIP2026017",
      productName: "IBOX TEMPERED GLASS IPHONE 17 PRO",
      category: "Screen Protector",
      itemType: "Accessory",
      brand: "IBOX",
      onHandQty: 5,
      unitPrice: 149000,
    },
    {
      sku: "FREE-NO-PRICE",
      productName: "UNPRICED PROMO ITEM",
      category: "ACCESSORIES",
      itemType: "Accessory",
      brand: "APPLE",
      onHandQty: 10,
      unitPrice: 0,
    },
  ];

  const augDevs = augmentDevicesFromSoh([], sohItems, []);
  assert.equal(augDevs.length, 1);
  assert.equal(augDevs[0].SAP_Article, "APPMGNT3ID/A");
  assert.equal(augDevs[0].Kategori, "MacBook");
  assert.equal(augDevs[0].Harga_SRP_Promo, 11499000);

  const augAcc = augmentAccessoriesFromSoh([], sohItems, []);
  assert.equal(augAcc.length, 1);
  assert.equal(augAcc[0].SAP_Article, "IBSIP2026017");
  assert.equal(augAcc[0].Harga_Promo, 149000);
});

test("SKU alias matching resolves MPN without APP prefix, slash vs dash, and barcode EAN", () => {
  const devices: MasterDevice[] = [
    {
      Device_ID: "D1",
      SAP_Article: "APPMFYN4ID/A",
      Barcode_EAN: "APPMFYN4ID-A",
      Kategori: "iPhone",
      Seri_Keluarga: "iPhone 17 Pro Max",
      Model_Varian: "IPHONE 17 PRO MAX 256GB COSMIC ORANGE",
      Segmen_Target: "Pro/Flagship",
      Storage: "256GB",
      MSRP_Normal: 25749000,
      Harga_SRP_Promo: 25749000,
      Casing_Compatibility_Tier: "Pro Series",
      Layar_Refresh_Rate: "120Hz",
      Chipset_AI: "A19 Pro",
      Kamera_Utama: "48MP",
      Baterai_Port: "USB-C",
      Material: "Aluminum",
      Status_SKU: "Active",
    },
    {
      Device_ID: "D2",
      SAP_Article: "APPMD4A4PA/A",
      Barcode_EAN: "195950086485",
      Kategori: "iPad",
      Seri_Keluarga: "iPad 11th",
      Model_Varian: "IPAD 11TH WI-FI 128GB BLUE",
      Segmen_Target: "Base/Entry",
      Storage: "128GB",
      MSRP_Normal: 8999000,
      Harga_SRP_Promo: 8999000,
      Casing_Compatibility_Tier: "Base Series",
      Layar_Refresh_Rate: "60Hz",
      Chipset_AI: "A16",
      Kamera_Utama: "12MP",
      Baterai_Port: "USB-C",
      Material: "Aluminum",
      Status_SKU: "Active",
    },
  ];

  // Unpriced SOH upload using stripped APP MPN and barcode EAN should still match master catalog prices cleanly
  const sohItems: SohItem[] = [
    {
      sku: "MFYN4ID/A",
      productName: "IPHONE 17 PRO MAX 256GB COSMIC ORANGE",
      category: "PHONE",
      itemType: "Device",
      brand: "Apple",
      onHandQty: 4,
      unitPrice: 0,
    },
    {
      sku: "195950086485",
      productName: "IPAD 11TH WI-FI 128GB BLUE",
      category: "TABLETS",
      itemType: "Device",
      brand: "Apple",
      onHandQty: 2,
      unitPrice: 0,
    },
  ];

  const matched = augmentDevicesFromSoh(devices, sohItems, []);
  assert.equal(matched.length, 2);
  assert.deepEqual(matched.map((d) => d.SAP_Article), ["APPMFYN4ID/A", "APPMD4A4PA/A"]);

  const qtyMap = new Map<string, number>([
    ["MFYN4ID/A", 4],
    ["195950086485", 2],
  ]);
  assert.equal(lookupSohQty(qtyMap, "APPMFYN4ID/A", "APPMFYN4ID-A"), 4);
  assert.equal(lookupSohQty(qtyMap, "APPMD4A4PA/A", "195950086485"), 2);
});

test("executeBod without selecting staff leaves bodStartedBy empty instead of WIJAYA and preserves UPC/SN from SOH", () => {
  const fixedDate = new Date("2026-12-06T03:00:00.000Z");
  const afterBod = executeBod(INITIAL_DAILY_OPS, "", fixedDate);
  assert.equal(afterBod.bodStartedBy, "");
  assert.equal(isCartLockedByBod(afterBod, fixedDate), false);

  const sohItems: SohItem[] = [
    {
      sku: "APPMRXN3ID/A",
      productName: "MBA 13.6 SPG M3 256GB",
      category: "LAPTOPS",
      itemType: "Device",
      brand: "Apple",
      onHandQty: 2,
      unitPrice: 13999000,
      upc: "195949123456",
    },
    {
      sku: "ACC-SOH-SN-1",
      productName: "ADAPTER USB-C 35W",
      category: "CHARGER",
      itemType: "Accessory",
      brand: "Apple",
      onHandQty: 3,
      unitPrice: 999000,
      serialNumber: "SN-ADAPTER-001",
    },
  ];

  const augDevs = augmentDevicesFromSoh([], sohItems, []);
  assert.equal(augDevs.length, 1);
  assert.equal(augDevs[0].UPC, "195949123456");

  const augAcc = augmentAccessoriesFromSoh([], sohItems, []);
  assert.equal(augAcc.length, 1);
  assert.equal(augAcc[0].Serial_Number, "SN-ADAPTER-001");
});

test("normalizeSkuKey & lookupSohQty ignore slashes, dashes, whitespace, and case differences", () => {
  assert.equal(normalizeSkuKey("app mjxn4-id/a"), "APPMJXN4IDA");
  assert.equal(normalizeSkuKey("APPMJXN4ID/A"), "APPMJXN4IDA");
  const map = new Map<string, number>([
    [normalizeSkuKey("APPMJXN4ID/A"), 5],
  ]);
  assert.equal(lookupSohQty(map, "app mjxn4-id/a"), 5);
  assert.equal(lookupSohQty(map, "APPMJXN4ID/A"), 5);
  assert.equal(lookupSohQty(map, "APPMJXN4ID-A"), 5);
});

test("buildSeedSohItems sets unitPrice and augment*FromSoh resolves seed prices even when stored SOH unitPrice is missing", () => {
  const sampleSeedDev = SEED_MASTER_DEVICES[0];
  const sampleSeedAcc = SEED_ACCESSORIES[0];
  const seeds = buildSeedSohItems([sampleSeedDev], [sampleSeedAcc]);
  assert.equal(seeds.length, 2);
  assert.ok((seeds[0].unitPrice || 0) > 0);
  assert.ok((seeds[1].unitPrice || 0) > 0);

  // Legacy SOH entry with missing unitPrice should still resolve via seed catalog fallback
  const unpricedSeedSoh: SohItem[] = [
    {
      sku: sampleSeedDev.SAP_Article,
      productName: sampleSeedDev.Model_Varian,
      category: sampleSeedDev.Kategori,
      itemType: "Device",
      brand: "Apple",
      onHandQty: 5,
    },
    {
      sku: sampleSeedAcc.SAP_Article,
      productName: sampleSeedAcc.Nama_Produk,
      category: sampleSeedAcc.Kategori_Aksesoris,
      itemType: "Accessory",
      brand: sampleSeedAcc.Merek,
      onHandQty: 8,
    },
  ];
  // Silent seed fallbacks must NOT fabricate prices when stored SOH unitPrice is missing
  assert.equal(resolveSeedSohUnitPrice(unpricedSeedSoh[0]), 0);
  assert.equal(resolveSeedSohUnitPrice(unpricedSeedSoh[1]), 0);

  const surfacedDevs = augmentDevicesFromSoh([], unpricedSeedSoh, []);
  const surfacedAccs = augmentAccessoriesFromSoh([], unpricedSeedSoh, []);
  assert.equal(surfacedDevs.length, 0);
  assert.equal(surfacedAccs.length, 0);

  // When explicit live master rows are passed, augment*FromSoh matches them cleanly
  const matchedDevs = augmentDevicesFromSoh([sampleSeedDev], unpricedSeedSoh, []);
  const matchedAccs = augmentAccessoriesFromSoh([sampleSeedAcc], unpricedSeedSoh, []);
  assert.equal(matchedDevs.length, 1);
  assert.equal(matchedDevs[0].SAP_Article, sampleSeedDev.SAP_Article);
  assert.equal(matchedAccs.length, 1);
  assert.equal(matchedAccs[0].SAP_Article, sampleSeedAcc.SAP_Article);
});

test("getRemainingSohAvailabilityForCartAction enforces SOH stock caps across batches and pending queue while skipping non-SOH items", () => {
  const sohItems: SohItem[] = [
    {
      sku: "APPMD4A4PA/A",
      productName: "iPad 11th 128GB",
      category: "iPad",
      itemType: "Device",
      brand: "Apple",
      onHandQty: 2,
      unitPrice: 8999000,
    },
  ];
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "WIJAYA" });
  const holdState = addItemsToBatch(b1.state, b1.batch.id, [
    {
      id: "D1",
      sku: "APPMD4A4PA/A",
      name: "iPad 11th 128GB",
      category: "Device",
      price: 8999000,
      qty: 1,
    },
  ]);

  const avail1 = getRemainingSohAvailabilityForCartAction({
    sku: "APPMD4A4PA/A",
    category: "Device",
    sohItems,
    batches: holdState.batches,
  });
  assert.equal(avail1.tracked, true);
  assert.equal(avail1.availableQty, 1);

  const availWithPending = getRemainingSohAvailabilityForCartAction({
    sku: "APPMD4A4PA/A",
    category: "Device",
    sohItems,
    batches: holdState.batches,
    pendingItems: [{ sku: "APPMD4A4PA/A", qty: 1 }],
  });
  assert.equal(availWithPending.availableQty, 0);

  // Qoala & Manual services are not SOH-tracked
  const qoalaAvail = getRemainingSohAvailabilityForCartAction({
    sku: "KLAPLATINUM-24M",
    category: "Qoala",
    sohItems,
    batches: holdState.batches,
  });
  assert.equal(qoalaAvail.tracked, false);
  assert.equal(qoalaAvail.availableQty, Number.POSITIVE_INFINITY);
});

test("POS picker index hides missing, zero, reserved and pending stock, with barcode aliases", () => {
  const sohItems: SohItem[] = [
    {sku:"APPABC1PA/A",barcode:"012345678",productName:"Device A",category:"iPhone",itemType:"Device",brand:"Apple",onHandQty:2,unitPrice:100},
    {sku:"ACC-1",barcode:"998877",productName:"Accessory A",category:"Case",itemType:"Accessory",brand:"Brand",onHandQty:2,unitPrice:10},
    {sku:"ZERO",productName:"Zero",category:"Case",itemType:"Accessory",brand:"Brand",onHandQty:0,unitPrice:10},
  ];
  const b=createBatch(EMPTY_BATCH_CART_STATE,{staffName:"QA"});
  const hold=addItemsToBatch(b.state,b.batch.id,[{id:"1",sku:"APPABC1PA/A",name:"Device A",category:"Device",price:100,qty:1}]);
  const pendingItems=[{sku:"998877",qty:2}];
  const lookup=buildPickerStockLookup(computeEffectiveSohList(sohItems,hold.batches),pendingItems);
  for(const [sku,alts,qty] of [
    ["ABC1PA/A",[],1],["DEVICE-ALIAS",["012345678"],1],["ACC-1",[],0],["ZERO",[],0],["MISSING",[],0],
  ] as const){
    assert.equal(lookup(sku,[...alts]),qty);
    assert.equal(lookup(sku,[...alts]),getRemainingSohAvailabilityForCartAction({sku,altSkus:[...alts],category:"Device",sohItems,batches:hold.batches,pendingItems}).availableQty);
  }
  assert.equal(buildPickerStockLookup([],[])("APPABC1PA/A"),0);
  assert.equal(buildPickerStockLookup(computeEffectiveSohList(sohItems,hold.batches),[{sku:"ABC1PA/A",qty:1}])("APPABC1PA/A"),0);
});

test("orphan previous-day batch closes previous day, does not invalidate today's session or archive current-day transactions",()=>{
 const yesterday = new Date("2026-12-28T17:00:00+07:00");
 const today = new Date("2026-12-29T13:00:00+07:00");
 const old=createBatch(EMPTY_BATCH_CART_STATE,{staffName:"QA",nowIso:yesterday.toISOString()});
 const recent=createBatch(old.state,{staffName:"QA",nowIso:today.toISOString()});
 // Deliberately reverse chronological. The server must not trust array ordering.
 const batches=[recent.batch,old.batch];
 assert.equal(shouldTriggerAutoEod(INITIAL_DAILY_OPS,batches,today),true);
 const closed=executeEodArchiveAndReset({dailyOps:INITIAL_DAILY_OPS,batches,activityHistory:[],now:today,forced:false});
 assert.equal(closed.dailyOps.lastEodDate,"2026-12-28");
 assert.equal(closed.archivedEntry.dateKey,"2026-12-28");
 assert.equal(closed.archivedEntry.totalBatches,1);
 assert.deepEqual(closed.batches,[recent.batch]);
 assert.equal(closed.nextBatchNumber,recent.batch.batchNumber+1);
 assert.equal(shouldTriggerAutoEod(closed.dailyOps,closed.batches,today),false);
});
