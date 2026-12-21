import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SohItem } from "@/types/ascg";
import {
  checkAndRunAutoEodServer,
  checkAndRunAutoEodServerAsync,
  ensureStoreOpsHydratedAsync,
  executeStoreOpsAction,
  executeStoreOpsActionAsync,
  getStoreOpsHealthAsync,
  loadMasterBundleServerAsync,
  resetServerStoreOpsForTest,
  resolveAppsScriptSyncConfig,
  saveMasterBundleServerAsync,
} from "./serverStoreOps";
import { EMPTY_BATCH_CART_STATE, createBatch } from "./batchCart";
import { getOperationalDateParts } from "./storeOperations";

function clearAppsScriptEnv() {
  delete process.env.GOOGLE_APPS_SCRIPT_URL;
  delete process.env.APPS_SCRIPT_PRICE_LIST_URL;
  delete process.env.APPS_SCRIPT_WEB_APP_URL;
  delete process.env.NEXT_PUBLIC_APPS_SCRIPT_URL;
  delete process.env.GOOGLE_APPS_SCRIPT_SECRET;
}

test("Server StoreOps BOD_START unlocks cart, REPLACE_BATCHES rejects before BOD and succeeds after BOD", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-ops-test-"));
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  clearAppsScriptEnv();
  resetServerStoreOpsForTest();

  try {
    const initial = checkAndRunAutoEodServer();
    assert.equal(initial.state.dailyOps.bodCompletedDate, null);
    assert.equal(initial.state.activePromos.length, 0);

    const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "NADIVA" });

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
      staffName: "NADIVA",
    });
    assert.equal(bodRes.ok, true);
    assert.equal(bodRes.statusCode, 200);
    assert.equal(bodRes.state.dailyOps.bodCompletedDate, getOperationalDateParts().dateKey);
    assert.equal(bodRes.state.dailyOps.bodStartedBy, "NADIVA");

    // After BOD: adding a batch succeeds
    const afterBod = executeStoreOpsAction({
      action: "REPLACE_BATCHES",
      batches: b1.state.batches,
      nextBatchNumber: b1.state.nextBatchNumber,
    });
    assert.equal(afterBod.ok, true);
    assert.equal(afterBod.state.batches.length, 1);

    // Stale client snapshot must NOT shrink populated server state or revert BOD
    const shrunk = executeStoreOpsAction({
      action: "SYNC_CLIENT_SNAPSHOT",
      dailyOps: { bodCompletedDate: null, bodStartedAt: null, lastEodDate: null, lastEodAt: null },
      batches: [],
      nextBatchNumber: 1,
    });
    assert.equal(shrunk.ok, true);
    assert.equal(shrunk.state.dailyOps.bodCompletedDate, getOperationalDateParts().dateKey);
    assert.equal(shrunk.state.batches.length, 1);
  } finally {
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveAppsScriptSyncConfig validates HTTPS script.google.com hosts and secret", () => {
  clearAppsScriptEnv();
  assert.equal(resolveAppsScriptSyncConfig(), null);

  process.env.APPS_SCRIPT_PRICE_LIST_URL = "http://script.google.com/macros/s/abc/exec";
  assert.equal(resolveAppsScriptSyncConfig(), null);

  process.env.APPS_SCRIPT_PRICE_LIST_URL = "https://evil.example.com/exec";
  assert.equal(resolveAppsScriptSyncConfig(), null);

  process.env.APPS_SCRIPT_PRICE_LIST_URL = "https://script.google.com/macros/s/price-list/exec";
  process.env.GOOGLE_APPS_SCRIPT_SECRET = "my-sync-secret";
  assert.deepEqual(resolveAppsScriptSyncConfig(), {
    url: "https://script.google.com/macros/s/price-list/exec",
    secret: "my-sync-secret",
  });

  // GOOGLE_APPS_SCRIPT_URL takes highest priority
  process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/primary/exec";
  assert.equal(
    resolveAppsScriptSyncConfig()?.url,
    "https://script.google.com/macros/s/primary/exec"
  );
  clearAppsScriptEnv();
});

test("Apps Script getOpsState handles unchanged: true cleanly using cached local state", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-gas-unchanged-"));
  const origFetch = globalThis.fetch;
  let calls: Array<{ action: string; knownVersion?: number }> = [];

  const remoteStateJson = JSON.stringify({
    version: 5,
    batches: [],
    nextBatchNumber: 1,
    dailyOps: {
      bodCompletedDate: getOperationalDateParts().dateKey,
      bodStartedAt: new Date().toISOString(),
      bodStartedBy: "NADIVA",
      lastEodDate: null,
      lastEodAt: null,
    },
    activityHistory: [],
    sohItems: [],
    sohDeductionLogs: [],
    activePromos: [],
    staffPresets: ["NADIVA"],
    masterRevision: 2,
    updatedAt: new Date().toISOString(),
  });

  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const reqBody = JSON.parse(String(init?.body || "{}")) as {
      action: string;
      knownVersion?: number;
    };
    calls.push({ action: reqBody.action, knownVersion: reqBody.knownVersion });

    if (reqBody.action === "getOpsMeta") {
      return new Response(
        JSON.stringify({ ok: true, version: 5, masterRevision: 2, updatedAt: new Date().toISOString() }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (reqBody.action === "getOpsState") {
      if (reqBody.knownVersion === 5) {
        return new Response(
          JSON.stringify({ ok: true, unchanged: true, version: 5, masterRevision: 2 }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ ok: true, version: 5, masterRevision: 2, stateJson: remoteStateJson }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ ok: false, code: "UNSUPPORTED_ACTION" }), { status: 400 });
  }) as typeof fetch;

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-gas/exec";
  resetServerStoreOpsForTest();

  try {
    // First hydration pulls full remote state version 5
    const first = await ensureStoreOpsHydratedAsync();
    assert.equal(first.version, 5);
    assert.equal(first.dailyOps.bodStartedBy, "NADIVA");
    assert.equal(calls.filter((c) => c.action === "getOpsState").length, 1);

    // Forced remote read sends knownVersion: 5 and accepts unchanged: true without overwriting local state
    const second = await ensureStoreOpsHydratedAsync({ forceRemote: true });
    assert.equal(second.version, 5);
    assert.equal(second.dailyOps.bodStartedBy, "NADIVA");
    const lastCall = calls[calls.length - 1];
    assert.equal(lastCall.action, "getOpsState");
    assert.equal(lastCall.knownVersion, 5);

    const health = await getStoreOpsHealthAsync();
    assert.equal(health.ok, true);
    assert.equal(health.storageBackend, "apps_script");
    assert.equal(health.appsScriptConfigured, true);
    assert.equal(health.appsScriptReachable, true);
    assert.equal("secret" in health, false);
  } finally {
    globalThis.fetch = origFetch;
    clearAppsScriptEnv();
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Apps Script setOpsState retries on VERSION_CONFLICT and preserves concurrent updates", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-gas-conflict-"));
  const origFetch = globalThis.fetch;

  const todayKey = getOperationalDateParts().dateKey;
  let remoteVersion = 1;
  let remoteState: Record<string, unknown> = {
    version: 1,
    batches: [],
    nextBatchNumber: 1,
    dailyOps: {
      bodCompletedDate: null,
      bodStartedAt: null,
      lastEodDate: null,
      lastEodAt: null,
    },
    activityHistory: [],
    sohItems: [],
    sohDeductionLogs: [],
    activePromos: [],
    staffPresets: ["NADIVA"],
    masterRevision: 0,
    updatedAt: new Date().toISOString(),
  };

  let setAttempts = 0;
  let injectedConflict = false;

  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const reqBody = JSON.parse(String(init?.body || "{}")) as {
      action: string;
      expectedVersion?: number;
      stateJson?: string;
    };

    if (reqBody.action === "getOpsMeta") {
      return new Response(
        JSON.stringify({ ok: true, version: remoteVersion, masterRevision: Number(remoteState.masterRevision || 0) }),
        { status: 200 }
      );
    }

    if (reqBody.action === "getOpsState") {
      return new Response(
        JSON.stringify({ ok: true, version: remoteVersion, stateJson: JSON.stringify(remoteState) }),
        { status: 200 }
      );
    }

    if (reqBody.action === "setOpsState") {
      setAttempts += 1;
      // Simulate another staff device committing version 2 (uploading 1 SOH item) before our first write arrives
      if (!injectedConflict) {
        injectedConflict = true;
        remoteVersion = 2;
        const concurrentSoh: SohItem = {
          sku: "APP-OTHER",
          productName: "iPhone Concurrent",
          itemType: "Device",
          category: "iPhone",
          lob: "iPhone",
          brand: "Apple",
          onHandQty: 4,
          unitPrice: 15_000_000,
        };
        remoteState = {
          ...remoteState,
          version: 2,
          sohItems: [concurrentSoh],
          masterRevision: 1,
        };
        return new Response(
          JSON.stringify({
            ok: false,
            conflict: true,
            code: "VERSION_CONFLICT",
            version: remoteVersion,
            stateJson: JSON.stringify(remoteState),
          }),
          { status: 200 }
        );
      }

      assert.equal(reqBody.expectedVersion, remoteVersion);
      const incoming = JSON.parse(String(reqBody.stateJson || "{}")) as Record<string, unknown>;
      remoteVersion += 1;
      remoteState = { ...incoming, version: remoteVersion };
      return new Response(
        JSON.stringify({ ok: true, version: remoteVersion, updatedAt: new Date().toISOString() }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ ok: false }), { status: 400 });
  }) as typeof fetch;

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-conflict/exec";
  resetServerStoreOpsForTest();

  try {
    const bodRes = await executeStoreOpsActionAsync({
      action: "BOD_START",
      staffName: "CITRA",
    });

    assert.equal(bodRes.ok, true);
    assert.equal(bodRes.storageBackend, "apps_script");
    assert.equal(setAttempts, 2);
    // Both concurrent SOH from remote v2 AND our retried BOD_START must survive!
    assert.equal(bodRes.state.dailyOps.bodCompletedDate, todayKey);
    assert.equal(bodRes.state.dailyOps.bodStartedBy, "CITRA");
    assert.equal(bodRes.state.sohItems.length, 1);
    assert.equal(bodRes.state.sohItems[0].sku, "APP-OTHER");

    // SYNC_CLIENT_SNAPSHOT must NOT overwrite when remote sheet already has version > 0
    const beforeSnapshotAttempts = setAttempts;
    const snapRes = await executeStoreOpsActionAsync({
      action: "SYNC_CLIENT_SNAPSHOT",
      sohItems: [],
      dailyOps: { bodCompletedDate: null, bodStartedAt: null, lastEodDate: null, lastEodAt: null },
    });
    assert.equal(snapRes.ok, true);
    assert.equal(setAttempts, beforeSnapshotAttempts);

    // saveMasterBundleServerAsync persists locally and bumps masterRevision via setOpsState (no giant sheet cell write)
    const bundleRes = await saveMasterBundleServerAsync({
      devices: [{ Device_ID: "DEV-1", SAP_Article: "APP-1", Model_Varian: "iPhone 17" }],
    });
    assert.equal(bundleRes.ok, true);
    assert.equal(bundleRes.storageBackend, "apps_script");
    assert.equal(bundleRes.state.masterRevision, 2);
    assert.equal(remoteState.masterRevision, 2);
    const loadedLocal = await loadMasterBundleServerAsync();
    assert.ok(loadedLocal.bundle);
  } finally {
    globalThis.fetch = origFetch;
    clearAppsScriptEnv();
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Fallback to local memory/disk works cleanly in production mode when Apps Script URL is empty (no Redis/KV error)", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-local-prod-"));
  process.env.VERCEL = "1";
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  clearAppsScriptEnv();
  resetServerStoreOpsForTest();

  try {
    const getRes = await checkAndRunAutoEodServerAsync();
    assert.equal(getRes.ok, true);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.storageBackend, "disk");
    assert.equal(String(getRes.error || "").toLowerCase().includes("redis"), false);
    assert.equal(String(getRes.error || "").toLowerCase().includes("kv"), false);

    const bodRes = await executeStoreOpsActionAsync({
      action: "BOD_START",
      staffName: "ARIF",
    });
    assert.equal(bodRes.ok, true);
    assert.equal(bodRes.statusCode, 200);
    assert.equal(bodRes.state.dailyOps.bodStartedBy, "ARIF");
  } finally {
    delete process.env.VERCEL;
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
