import test from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_BATCH_SYNC_GUARD_STATE,
  applyFormattedIdrInputChange,
  beginBatchSyncRequest,
  finishBatchSyncRequest,
  recordLocalBatchMutation,
  shouldApplyRemoteBatchState,
  shouldApplyRemoteStoreOpsVersion,
} from "./batchSyncGuard";

test("out-of-order HTTP responses do not overwrite newer local batch state", () => {
  let guard = INITIAL_BATCH_SYNC_GUARD_STATE;

  // User types "10" and sync #1 starts
  guard = recordLocalBatchMutation(guard, 1000, { debounced: false });
  const req1 = beginBatchSyncRequest(guard);
  guard = req1.nextState;
  assert.equal(req1.requestSeq, 1);

  // While req1 is in flight, user types "1000000" (mutation #2 starts)
  guard = recordLocalBatchMutation(guard, 1080, { debounced: false });
  const req2 = beginBatchSyncRequest(guard);
  guard = req2.nextState;
  assert.equal(req2.requestSeq, 2);

  // req2 finishes first, req1 arrives late out-of-order
  const res2 = finishBatchSyncRequest(guard, req2.requestSeq);
  guard = res2.nextState;
  assert.equal(res2.shouldApplyResponse, true);

  const res1 = finishBatchSyncRequest(guard, req1.requestSeq);
  guard = res1.nextState;
  assert.equal(res1.shouldApplyResponse, false);
  assert.equal(guard.inFlightCount, 0);
});

test("in-flight response is ignored if a newer debounced local edit is queued", () => {
  let guard = INITIAL_BATCH_SYNC_GUARD_STATE;
  guard = recordLocalBatchMutation(guard, 1000, { debounced: false });
  const req1 = beginBatchSyncRequest(guard);
  guard = req1.nextState;

  // User types another digit queued in debounce timer
  guard = recordLocalBatchMutation(guard, 1050, { debounced: true });
  const res1 = finishBatchSyncRequest(guard, req1.requestSeq);
  assert.equal(res1.shouldApplyResponse, false);
});

test("remote WS / polling snapshots are blocked while editing or inside grace window", () => {
  let guard = INITIAL_BATCH_SYNC_GUARD_STATE;
  assert.equal(shouldApplyRemoteBatchState(guard, 5000, 2000), true);

  // Active debounced edit
  guard = recordLocalBatchMutation(guard, 5000, { debounced: true });
  assert.equal(shouldApplyRemoteBatchState(guard, 5100, 2000), false);

  // In flight
  const req = beginBatchSyncRequest(guard);
  guard = req.nextState;
  assert.equal(shouldApplyRemoteBatchState(guard, 5200, 2000), false);

  // Finished, but inside 2000ms grace window
  const fin = finishBatchSyncRequest(guard, req.requestSeq);
  guard = fin.nextState;
  assert.equal(shouldApplyRemoteBatchState(guard, 6000, 2000), false);

  // After grace window expires, remote state can apply cleanly
  assert.equal(shouldApplyRemoteBatchState(guard, 7200, 2000), true);
});

test("applyFormattedIdrInputChange formats digits and preserves caret around thousand dots", () => {
  const step1 = applyFormattedIdrInputChange("1000", 4);
  assert.equal(step1.amount, 1000);
  assert.equal(step1.formatted, "1.000");
  assert.equal(step1.nextCaretPos, 5);

  // User inserts '5' after '1.' -> raw browser value "1.5000", cursor after '5' (index 3, 2 digits before caret)
  const midInsert = applyFormattedIdrInputChange("1.5000", 3);
  assert.equal(midInsert.amount, 15000);
  assert.equal(midInsert.formatted, "15.000");
  assert.equal(midInsert.nextCaretPos, 2);

  // User deletes all digits
  const cleared = applyFormattedIdrInputChange("", 0);
  assert.equal(cleared.amount, 0);
  assert.equal(cleared.formatted, "");
  assert.equal(cleared.nextCaretPos, 0);
});

test("shouldApplyRemoteStoreOpsVersion rejects stale remote versions and older updatedAt timestamps", () => {
  const current = {
    version: 10,
    updatedAt: "2026-12-20T10:00:00.000Z",
    revisionEpoch: "epoch-a",
  };
  assert.equal(shouldApplyRemoteStoreOpsVersion(null, current), true);
  assert.equal(
    shouldApplyRemoteStoreOpsVersion(current, {
      version: 9,
      updatedAt: "2026-12-20T10:05:00.000Z",
      revisionEpoch: "epoch-a",
    }),
    false
  );
  assert.equal(
    shouldApplyRemoteStoreOpsVersion(current, {
      version: 10,
      updatedAt: "2026-12-20T09:59:59.000Z",
      revisionEpoch: "epoch-a",
    }),
    false
  );
  assert.equal(
    shouldApplyRemoteStoreOpsVersion(current, {
      version: 10,
      updatedAt: "2026-12-20T10:00:00.000Z",
      revisionEpoch: "epoch-a",
    }),
    true
  );
  assert.equal(
    shouldApplyRemoteStoreOpsVersion(current, {
      version: 11,
      updatedAt: "2026-12-20T10:00:01.000Z",
      revisionEpoch: "epoch-a",
    }),
    true
  );
  // revisionEpoch changed (e.g. CLEAR_SOH / CLEAR_PROMO) with same or newer version is allowed
  assert.equal(
    shouldApplyRemoteStoreOpsVersion(current, {
      version: 10,
      updatedAt: "2026-12-20T09:59:59.000Z",
      revisionEpoch: "epoch-b",
    }),
    true
  );
  // Older version must still be rejected even if revisionEpoch differs
  assert.equal(
    shouldApplyRemoteStoreOpsVersion(current, {
      version: 9,
      updatedAt: "2026-12-20T10:05:00.000Z",
      revisionEpoch: "epoch-b",
    }),
    false
  );
});

