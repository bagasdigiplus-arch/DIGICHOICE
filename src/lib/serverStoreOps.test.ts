import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkAndRunAutoEodServer,
  executeStoreOpsAction,
  resetServerStoreOpsForTest,
} from "./serverStoreOps";
import { EMPTY_BATCH_CART_STATE, createBatch } from "./batchCart";
import { getOperationalDateParts } from "./storeOperations";

test("Server StoreOps BOD_START unlocks cart, REPLACE_BATCHES rejects before BOD and succeeds after BOD", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-ops-test-"));
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  resetServerStoreOpsForTest();

  try {
    const initial = checkAndRunAutoEodServer();
    assert.equal(initial.state.dailyOps.bodCompletedDate, null);

    const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "WIJAYA" });

    // Before BOD: adding a batch must be blocked with 409
    const blocked = executeStoreOpsAction({
      action: "REPLACE_BATCHES",
      batches: b1.state.batches,
      nextBatchNumber: b1.state.nextBatchNumber,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.statusCode, 409);

    // Execute BOD
    const bodRes = executeStoreOpsAction({
      action: "BOD_START",
      staffName: "WIJAYA",
    });
    assert.equal(bodRes.ok, true);
    assert.equal(bodRes.statusCode, 200);
    assert.equal(bodRes.state.dailyOps.bodCompletedDate, getOperationalDateParts().dateKey);
    assert.equal(bodRes.state.dailyOps.bodStartedBy, "WIJAYA");

    // After BOD: adding a batch succeeds
    const afterBod = executeStoreOpsAction({
      action: "REPLACE_BATCHES",
      batches: b1.state.batches,
      nextBatchNumber: b1.state.nextBatchNumber,
    });
    assert.equal(afterBod.ok, true);
    assert.equal(afterBod.state.batches.length, 1);

    // Cold-start simulation: fresh in-memory state + fresh dir rehydrated by SYNC_CLIENT_SNAPSHOT
    const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-ops-cold-"));
    process.env.DIGICHOICE_DATA_DIR = coldDir;
    resetServerStoreOpsForTest();
    const rehydrated = executeStoreOpsAction({
      action: "SYNC_CLIENT_SNAPSHOT",
      dailyOps: bodRes.state.dailyOps,
      batches: afterBod.state.batches,
      nextBatchNumber: afterBod.state.nextBatchNumber,
    });
    assert.equal(rehydrated.ok, true);
    assert.equal(rehydrated.state.dailyOps.bodCompletedDate, getOperationalDateParts().dateKey);
    assert.equal(rehydrated.state.batches.length, 1);

    fs.rmSync(coldDir, { recursive: true, force: true });
  } finally {
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
