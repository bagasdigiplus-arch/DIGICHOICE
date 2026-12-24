import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_BATCH_CART_STATE,
  addItemsToBatch,
  createBatch,
  normalizeStoredBatchState,
  partitionTargetBatches,
  setBatchStatus,
} from "./batchCart";
import {
  reconcileSohWithBatchTransitions,
} from "./storeOperations";
import {
  getCompletedEtpBatches,
  getEtpChecklistKey,
  getEtpChecklistProgress,
  getNavTabTitle,
  getReadyEtpBatches,
  isBatchInEtpQueue,
  isBatchSoldOrFinished,
  markBatchCompletedEtp,
  recordEtpCompletionInHistory,
  resolveInitialUiMode,
  toggleEtpChecklistItem,
} from "./uiShell";

test("resolveInitialUiMode defaults to new when key is missing or unknown", () => {
  assert.equal(resolveInitialUiMode(null), "new");
  assert.equal(resolveInitialUiMode(undefined), "new");
  assert.equal(resolveInitialUiMode(""), "new");
  assert.equal(resolveInitialUiMode("invalid"), "new");
  assert.equal(resolveInitialUiMode("new"), "new");
  assert.equal(resolveInitialUiMode("legacy"), "legacy");
  assert.equal(getNavTabTitle("CHECK_PRICE"), "Scan Barcode");
});

test("finished_etp queue, interactive checklist, completion archive, and partitionTargetBatches work end to end", () => {
  const created = createBatch(EMPTY_BATCH_CART_STATE, {
    staffName: "BAGAS TEGAR SAPUTRA",
    memberMapPhone: "081234567890",
    nowIso: "2026-12-23T10:00:00+07:00",
  });
  let state = addItemsToBatch(created.state, created.batch.id, [
    { id: "DEV-1", sku: "SKU-IP", name: "iPhone 17 Pro", category: "Device", price: 20000000, qty: 1 },
    { id: "ACC-1", sku: "SKU-CASE", name: "Apple Case", category: "Accessory", price: 900000, qty: 1 },
  ]);

  // Move to finished_etp
  state = setBatchStatus(state, created.batch.id, "finished_etp", "2026-12-23T10:15:00+07:00");
  const finishedBatch = state.batches[0];
  assert.equal(finishedBatch.status, "finished_etp");
  assert.equal(finishedBatch.finishedAt, "2026-12-23T10:15:00+07:00");
  assert.equal(isBatchInEtpQueue(finishedBatch.status), true);
  assert.equal(isBatchSoldOrFinished(finishedBatch.status), true);

  // Ready ETP queue includes both finished_etp and legacy Finish
  const legacyBatch = createBatch(state, { staffName: "WIJAYA", status: "Finish" });
  state = legacyBatch.state;
  const queue = getReadyEtpBatches(state.batches);
  assert.equal(queue.length, 2);

  // Target cart partition excludes finished_etp / Finish / etp_completed
  const partition = partitionTargetBatches(state.batches, "BAGAS TEGAR SAPUTRA");
  assert.equal(partition.ownBatches.length, 0);
  assert.equal(partition.otherStaffBatches.length, 0);

  // Checklist starts at 0/2 and toggles cleanly
  assert.deepEqual(getEtpChecklistProgress(finishedBatch), {
    checked: 0,
    total: 2,
    allChecked: false,
    label: "0/2 item terinput",
    percent: 0,
  });

  const firstKey = getEtpChecklistKey(finishedBatch.items[0], 0);
  state = toggleEtpChecklistItem(state, finishedBatch.id, firstKey);
  const afterOne = state.batches.find((b) => b.id === finishedBatch.id)!;
  assert.equal(getEtpChecklistProgress(afterOne).label, "1/2 item terinput");
  assert.equal(getEtpChecklistProgress(afterOne).percent, 50);

  // Round-trip via normalizeStoredBatchState preserves finished_etp and checklist
  const normalized = normalizeStoredBatchState(state);
  const roundTripBatch = normalized.batches.find((b) => b.id === finishedBatch.id)!;
  assert.equal(roundTripBatch.status, "finished_etp");
  assert.deepEqual(roundTripBatch.etpCheckedItemIds, [firstKey]);

  // Complete ETP -> moves out of queue into completed ETP archive, keeps SOH deducted (no double deduction), records history
  const completedRes = markBatchCompletedEtp(normalized, finishedBatch.id, "2026-12-23T10:20:00+07:00");
  assert.ok(completedRes.completedBatch);
  assert.equal(completedRes.completedBatch?.status, "etp_completed");
  assert.equal(getReadyEtpBatches(completedRes.state.batches).length, 1);
  assert.equal(getCompletedEtpBatches(completedRes.state.batches).length, 1);
  assert.equal(getCompletedEtpBatches(completedRes.state.batches)[0].id, finishedBatch.id);
  assert.equal(getNavTabTitle("COMPLETED_ETP"), "Sudah Diinput ETP");

  const history = recordEtpCompletionInHistory(
    [],
    completedRes.completedBatch!,
    new Date("2026-12-23T10:20:00+07:00")
  );
  assert.equal(history.length, 1);
  assert.equal(history[0].entryType, "ETP_COMPLETED");
  assert.equal(history[0].finishCount, 1);
  assert.equal(history[0].totalRevenue, 20900000);
});

test("SOH deducts once on Hold -> finished_etp and does not double-deduct on finished_etp -> etp_completed", () => {
  const initialSoh = [
    {
      sku: "SKU-IP",
      productName: "iPhone 17 Pro",
      category: "iPhone",
      itemType: "Device" as const,
      onHandQty: 5,
    },
  ];
  const created = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "WIJAYA" });
  const holdState = addItemsToBatch(created.state, created.batch.id, [
    { id: "DEV-1", sku: "SKU-IP", name: "iPhone 17 Pro", category: "Device", price: 20000000, qty: 2 },
  ]);

  const finishedState = setBatchStatus(holdState, created.batch.id, "finished_etp");
  const afterFinish = reconcileSohWithBatchTransitions({
    prevBatches: holdState.batches,
    nextBatches: finishedState.batches,
    sohItems: initialSoh,
    sohDeductionLogs: [],
  });
  assert.equal(afterFinish.sohItems[0].onHandQty, 3);

  const completedState = markBatchCompletedEtp(finishedState, created.batch.id).state;
  const afterComplete = reconcileSohWithBatchTransitions({
    prevBatches: finishedState.batches,
    nextBatches: completedState.batches,
    sohItems: afterFinish.sohItems,
    sohDeductionLogs: afterFinish.sohDeductionLogs,
  });
  assert.equal(afterComplete.sohItems[0].onHandQty, 3);

  // Returning finished_etp -> Hold restores SOH back to 5
  const revertedState = setBatchStatus(finishedState, created.batch.id, "Hold");
  const afterRevert = reconcileSohWithBatchTransitions({
    prevBatches: finishedState.batches,
    nextBatches: revertedState.batches,
    sohItems: afterFinish.sohItems,
    sohDeductionLogs: afterFinish.sohDeductionLogs,
  });
  assert.equal(afterRevert.sohItems[0].onHandQty, 5);
});

test("editing a finished_etp batch marks etpNeedsResync and resending clears it", () => {
  const created = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "WIJAYA" });
  let state = addItemsToBatch(created.state, created.batch.id, [
    { id: "DEV-1", sku: "SKU-IP", name: "iPhone 17 Pro", category: "Device", price: 20000000, qty: 1 },
  ]);
  state = setBatchStatus(state, created.batch.id, "finished_etp", "2026-12-23T10:00:00+07:00");
  assert.equal(state.batches[0].etpNeedsResync, undefined);

  state = addItemsToBatch(state, created.batch.id, [
    { id: "ACC-1", sku: "SKU-C", name: "Case", category: "Accessory", price: 500000, qty: 1 },
  ]);
  assert.equal(state.batches[0].etpNeedsResync, true);
  assert.equal(normalizeStoredBatchState(state).batches[0].etpNeedsResync, true);

  state = setBatchStatus(state, created.batch.id, "finished_etp", "2026-12-23T10:05:00+07:00");
  assert.equal(state.batches[0].etpNeedsResync, undefined);
  assert.equal(state.batches[0].finishedAt, "2026-12-23T10:05:00+07:00");
});
