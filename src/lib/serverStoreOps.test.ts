import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import type { ActivePromoRule, SharedStoreOpsPayload, SohItem } from "@/types/ascg";
import {
  STORE_OPS_CELL_CHUNK_SIZE,
  STORE_OPS_TAB_NAMES,
  buildIncrementalOpsPatch,
  buildSplitStoreOpsTables,
  checkAndRunAutoEodServer,
  checkAndRunAutoEodServerAsync,
  computeSohDeltas,
  ensureStoreOpsHydratedAsync,
  executeStoreOpsAction,
  executeStoreOpsActionAsync,
  getStoreOpsHealthAsync,
  getSyncEnvConfigWarning,
  loadMasterBundleServerAsync,
  parseSplitStoreOpsTables,
  resetServerStoreOpsForTest,
  resolveAppsScriptSyncConfig,
  saveMasterBundleServerAsync,
} from "./serverStoreOps";
import { EMPTY_BATCH_CART_STATE, createBatch } from "./batchCart";
import { applySohAndPromoUploadsSequentially } from "./realtimeSyncClient";
import { getOperationalDateParts } from "./storeOperations";
import {promoUploadFingerprint} from "./sharedUploadHash";

function clearAppsScriptEnv() {
  delete process.env.GOOGLE_APPS_SCRIPT_URL;
  delete process.env.APPS_SCRIPT_PRICE_LIST_URL;
  delete process.env.APPS_SCRIPT_WEB_APP_URL;
  delete process.env.NEXT_PUBLIC_APPS_SCRIPT_URL;
  delete process.env.GOOGLE_APPS_SCRIPT_SECRET;
  delete process.env.SYNC_SECRET;
}

test("Server StoreOps BOD_START unlocks cart, REPLACE_BATCHES returns 409, and UPSERT_BATCH respects BOD lock", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-ops-test-"));
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  clearAppsScriptEnv();
  resetServerStoreOpsForTest();

  try {
    const initial = checkAndRunAutoEodServer();
    assert.equal(initial.state.dailyOps.bodCompletedDate, null);
    assert.equal(initial.state.activePromos.length, 0);

    const b1 = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "NADIVA" });

    // Legacy REPLACE_BATCHES is permanently rejected with HTTP 409
    const legacyRes = executeStoreOpsAction({
      action: "REPLACE_BATCHES",
      batches: b1.state.batches,
      nextBatchNumber: b1.state.nextBatchNumber,
    });
    assert.equal(legacyRes.ok, false);
    assert.equal(legacyRes.statusCode, 409);
    assert.match(String(legacyRes.error || ""), /muat ulang|refresh/i);

    // Before BOD: UPSERT_BATCH must be blocked with 409
    const blocked = executeStoreOpsAction({
      action: "UPSERT_BATCH",
      batch: b1.batch,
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
    const retryBod=executeStoreOpsAction({action:"BOD_START",staffName:"OTHER STAFF"});
    assert.equal(retryBod.ok,true);
    assert.equal(retryBod.mutated,false);
    assert.equal(retryBod.state.version,bodRes.state.version);
    assert.equal(retryBod.state.dailyOps.bodStartedAt,bodRes.state.dailyOps.bodStartedAt);
    assert.equal(retryBod.state.dailyOps.bodStartedBy,"NADIVA");

    // After BOD: UPSERT_BATCH succeeds
    const afterBod = executeStoreOpsAction({
      action: "UPSERT_BATCH",
      batch: b1.batch,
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
    // A second serverless instance has a different local disk: remote revision
    // exists, but the uploaded master bundle is not in shared storage.
    const secondInstanceDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-second-instance-"));
    try {
      process.env.DIGICHOICE_DATA_DIR = secondInstanceDir;
      resetServerStoreOpsForTest();
      const second = await checkAndRunAutoEodServerAsync();
      assert.equal(second.state.masterRevision,2);
      assert.equal((await loadMasterBundleServerAsync()).bundle,null);
    } finally {
      process.env.DIGICHOICE_DATA_DIR = tmpDir;
      resetServerStoreOpsForTest();
      fs.rmSync(secondInstanceDir,{recursive:true,force:true});
    }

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

test("Apps Script read/write failure returns ok: false + HTTP 503 + syncError and marks health degraded", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-gas-fail-"));
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    return new Response(
      JSON.stringify({ ok: false, code: "TIMEOUT", error: "Apps Script sedang sibuk." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-fail/exec";
  resetServerStoreOpsForTest();

  try {
    const getRes = await checkAndRunAutoEodServerAsync();
    assert.equal(getRes.ok, false);
    assert.equal(getRes.statusCode, 503);
    assert.equal(getRes.storageBackend, "sync_error");
    assert.ok(getRes.syncError && getRes.syncError.includes("500"));

    const health = await getStoreOpsHealthAsync();
    assert.equal(health.ok, false);
    assert.equal(health.degraded, true);
    assert.equal(health.statusCode, 503);
    assert.equal(health.storageBackend, "sync_error");
    assert.equal(health.appsScriptConfigured, true);
    assert.equal(health.appsScriptReachable, false);
    assert.equal(typeof health.batchCount, "number");
    assert.equal(typeof health.promoCount, "number");
    assert.ok(health.lastSyncError);

    // Cold-start instance attempting UPLOAD_PROMO while read fails must ABORT (no blind overwrite)
    const samplePromo: ActivePromoRule = {
      id: "P1",
      code: "PROMO-1",
      title: "Diskon Case",
      scope: "Accessory",
      promoType: "DISCOUNT",
      targetSkus: ["ACC-1"],
      targetKeywords: [],
      discountType: "FIXED",
      discountValue: 50_000,
      minTransaction: 0,
      periodLabel: "Des 2026",
      isActive: true,
    };
    const promoRes = await executeStoreOpsActionAsync({
      action: "UPLOAD_PROMO",
      activePromos: [samplePromo],
    });
    assert.equal(promoRes.ok, false);
    assert.equal(promoRes.statusCode, 503);
    assert.equal(promoRes.mutated, false);
    assert.equal(promoRes.storageBackend, "sync_error");
    assert.ok(promoRes.syncError);
  } finally {
    globalThis.fetch = origFetch;
    clearAppsScriptEnv();
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Cold-start UPLOAD_PROMO preserves existing SOH/batches and write failure returns HTTP 503 without phantom commit", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-gas-promo-"));
  const origFetch = globalThis.fetch;

  const todayKey = getOperationalDateParts().dateKey;
  const existingBatch = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "NADIVA" }).state
    .batches[0];
  const existingSoh: SohItem = {
    sku: "APP-17-PRO",
    productName: "iPhone 17 Pro",
    category: "iPhone",
    itemType: "Device",
    onHandQty: 3,
  };
  let remoteVersion = 7;
  let remoteState: SharedStoreOpsPayload = {
    version: 7,
    batches: [existingBatch],
    nextBatchNumber: 2,
    dailyOps: {
      bodCompletedDate: todayKey,
      bodStartedAt: new Date().toISOString(),
      bodStartedBy: "NADIVA",
      lastEodDate: null,
      lastEodAt: null,
    },
    activityHistory: [],
    sohItems: [existingSoh],
    sohDeductionLogs: [],
    activePromos: [],
    staffPresets: ["NADIVA"],
    sohExplicitlyCleared: false,
    masterRevision: 1,
    updatedAt: new Date().toISOString(),
  };

  let failNextWrite = false;
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const reqBody = JSON.parse(String(init?.body || "{}")) as {
      action: string;
      expectedVersion?:number;
      promoRows?: (string|number|boolean)[][];
    };
    if (reqBody.action === "getOpsMeta") {
      return new Response(
        JSON.stringify({ ok: true, version: remoteVersion, masterRevision: 1 }),
        { status: 200 }
      );
    }
    if (reqBody.action === "getOpsState") {
      return new Response(
        JSON.stringify({ok:true,storageFormat:"split_v1",version:remoteVersion,tables:buildSplitStoreOpsTables(remoteState)}),
        { status: 200 }
      );
    }
    if (reqBody.action === "patchOpsState") {
      if (failNextWrite) {
        return new Response(
          JSON.stringify({ ok: false, code: "LOCK_TIMEOUT", error: "Lock timeout di Sheets." }),
          { status: 200 }
        );
      }
      assert.equal(reqBody.expectedVersion,remoteVersion);
      remoteVersion += 1;
      remoteState = {...remoteState,version:remoteVersion,activePromos:(reqBody.promoRows||[]).map(r=>JSON.parse(String(r[11])))};
      return new Response(
        JSON.stringify({ ok:true,storageFormat:"split_v1",version:remoteVersion,updatedAt:new Date().toISOString() }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 400 });
  }) as typeof fetch;

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-promo/exec";
  resetServerStoreOpsForTest();

  try {
    const promoRule: ActivePromoRule = {
      id: "PR-1",
      code: "PR-1",
      title: "Cashback iPhone",
      scope: "Device",
      promoType: "CASHBACK",
      targetSkus: ["APP-17-PRO"],
      targetKeywords: [],
      discountType: "FIXED",
      discountValue: 500_000,
      minTransaction: 0,
      periodLabel: "Des 2026",
      isActive: true,
    };

    const okRes = await executeStoreOpsActionAsync({
      action: "UPLOAD_PROMO",
      activePromos: [promoRule],
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.state.activePromos.length, 1);
    assert.equal(okRes.state.sohItems.length, 1);
    assert.equal(okRes.state.sohItems[0].sku, "APP-17-PRO");
    assert.equal(okRes.state.batches.length, 1);
    assert.equal(okRes.state.dailyOps.bodCompletedDate, todayKey);

    // Another SPV prepared a preview before the first writer committed. The exact
    // fingerprint guard must reject that stale upload without any remote write.
    const beforeStale=remoteVersion;
    const stale=await executeStoreOpsActionAsync({action:"UPLOAD_PROMO",activePromos:[{...promoRule,discountValue:1000}],expectedPromoFingerprint:promoUploadFingerprint([])});
    assert.equal(stale.ok,false);assert.equal(stale.statusCode,409);assert.equal(remoteVersion,beforeStale);assert.equal(stale.state.activePromos[0].discountValue,500000);

    // Simulate write failure on Apps Script: must return 503 ok: false and keep confirmed state
    failNextWrite = true;
    const failRes = await executeStoreOpsActionAsync({
      action: "UPLOAD_PROMO",
      activePromos: [{...promoRule,discountValue:100_000}],
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.statusCode, 503);
    assert.equal(failRes.storageBackend, "sync_error");
    assert.ok(failRes.syncError?.includes("Lock timeout"));
    assert.equal(failRes.state.activePromos.length, 1);
    assert.equal(failRes.state.sohItems.length, 1);
  } finally {
    globalThis.fetch = origFetch;
    clearAppsScriptEnv();
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Advanced Sheets API adapter for legacy tests; atomic rollback is exercised separately.
function installAtomicTestSpreadsheet(
  sandbox: Record<string, unknown>,
  spreadsheet: {getSheetByName(name:string):any;insertSheet(name:string):any},
  names: () => string[]
) {
  const ids = new Map<string,number>();
  const allocate = (name:string) => {if(!ids.has(name))ids.set(name,ids.size+1);return ids.get(name)!;};
  const decorate = (sheet:any,name:string) => sheet && Object.assign(sheet,{
    getSheetId:()=>allocate(name),getMaxRows:()=>1000,getMaxColumns:()=>30,
    getLastRow:sheet.getLastRow||(()=>100),getLastColumn:()=>12
  });
  const actual={getId:()=>"ops-test",getSheets:()=>names().map(n=>decorate(spreadsheet.getSheetByName(n),n)),
    getSheetByName:(n:string)=>decorate(spreadsheet.getSheetByName(n),n)};
  sandbox.SpreadsheetApp={openById:(id:string)=>{assert.equal(id,"ops-test");return actual;},flush:()=>{}};
  sandbox.PropertiesService={getScriptProperties:()=>({getProperty:(name:string)=>({SYNC_SECRET:"qa-unit-secret",DC_OPS_SPREADSHEET_ID:"ops-test",DC_CATALOG_SPREADSHEET_ID:"catalog-test"} as Record<string,string>)[name]||""})};
  const owner={getEmail:()=>"owner@example.test"};
  sandbox.DriveApp={Access:{PRIVATE:"private"},getFileById:()=>({getOwner:()=>owner,getSharingAccess:()=>"private",getEditors:()=>[],getViewers:()=>[]})};
  sandbox.Sheets={Spreadsheets:{batchUpdate:(body:any,id:string)=>{
    assert.equal(id,"ops-test");
    for(const req of body.requests){
      if(req.addSheet){const p=req.addSheet.properties;ids.set(p.title,p.sheetId);spreadsheet.insertSheet(p.title);}
      if(req.updateCells){const {start,rows}=req.updateCells;const name=Array.from(ids).find(([,v])=>v===start.sheetId)?.[0];assert(name);
        const cells=rows.map((row:any)=>row.values.map((cell:any)=>cell.userEnteredValue?.stringValue??cell.userEnteredValue?.numberValue??cell.userEnteredValue?.boolValue??""));
        spreadsheet.getSheetByName(name).getRange(start.rowIndex+1,start.columnIndex+1,cells.length,cells[0].length).setValues(cells);
      }
    }
  }}};
}

test("google-apps-script/Code.gs setOpsState rejects SOH wipe without sohExplicitlyCleared", () => {
  const code = fs.readFileSync(
    path.join(process.cwd(), "google-apps-script", "Code.gs"),
    "utf8"
  );

  // Minimal in-memory sheet mock for __DC_SYNC_STATE__
  const rows: string[][] = [["0", "0", "", "0"]];
  const mockSheet = {
    hideSheet() {},
    getRange(r: number, c: number, numRows = 1, numCols = 1) {
      return {
        getValues() {
          const out: string[][] = [];
          for (let i = 0; i < numRows; i += 1) {
            const row = rows[r - 1 + i] || [];
            const slice: string[] = [];
            for (let j = 0; j < numCols; j += 1) {
              slice.push(row[c - 1 + j] ?? "");
            }
            out.push(slice);
          }
          return out;
        },
        setValues(values: unknown[][]) {
          for (let i = 0; i < values.length; i += 1) {
            const targetRowIdx = r - 1 + i;
            if (!rows[targetRowIdx]) rows[targetRowIdx] = [];
            for (let j = 0; j < values[i].length; j += 1) {
              rows[targetRowIdx][c - 1 + j] = String(values[i][j]);
            }
          }
        },
        clearContent() {
          for (let i = 0; i < numRows; i += 1) {
            const targetRowIdx = r - 1 + i;
            if (!rows[targetRowIdx]) continue;
            for (let j = 0; j < numCols; j += 1) {
              rows[targetRowIdx][c - 1 + j] = "";
            }
          }
        },
      };
    },
  };

  let createdSyncSheet = false;
  const mockSpreadsheet = {
    getSheetByName(name: string) {
      return name === "__DC_SYNC_STATE__" && createdSyncSheet ? mockSheet : null;
    },
    insertSheet(name: string) {
      if (name === "__DC_SYNC_STATE__") createdSyncSheet = true;
      return mockSheet;
    },
  };

  let lastLockTimeout = 0;
  const sandbox: Record<string, unknown> = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => mockSpreadsheet,
      flush: () => {},
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: (ms: number) => {
          lastLockTimeout = ms;
        },
        releaseLock: () => {},
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name: string) => name === "SYNC_SECRET" ? "qa-unit-secret" : "" }),
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (txt: string) => ({
        setMimeType: () => txt,
      }),
    },
    JSON,
    Date,
    Number,
    String,
    Array,
    Boolean,
    isFinite,
  };

  installAtomicTestSpreadsheet(sandbox,mockSpreadsheet,()=>createdSyncSheet?["__DC_SYNC_STATE__"]:[]);
  vm.runInNewContext(code, sandbox);
  const rawPost = sandbox.doPost as (e: { postData: { contents: string } }) => string;
  const doPost = (e: { postData: { contents: string } }) => rawPost({
    postData: { contents: JSON.stringify({...JSON.parse(e.postData.contents),secret:"qa-unit-secret"}) },
  });
  assert.equal(JSON.parse(rawPost({postData:{contents:JSON.stringify({action:"getOpsState"})}})).code,"UNAUTHORIZED");

  // 1. Seed initial state with 1 SOH item
  const seedOut = JSON.parse(
    doPost({
      postData: {
        contents: JSON.stringify({
          action: "setOpsState",
          expectedVersion: 0,
          stateJson: JSON.stringify({
            version: 1,
            sohItems: [{ sku: "APP-1", productName: "iPhone 17", onHandQty: 2 }],
            batches: [],
            sohExplicitlyCleared: false,
            masterRevision: 1,
          }),
        }),
      },
    })
  );
  assert.equal(seedOut.ok, true);
  assert.equal(seedOut.version, 1);
  assert.equal(lastLockTimeout, 20000);

  // 2. Attempt accidental wipe with empty sohItems and sohExplicitlyCleared: false -> REJECTED!
  const wipeOut = JSON.parse(
    doPost({
      postData: {
        contents: JSON.stringify({
          action: "setOpsState",
          expectedVersion: 1,
          stateJson: JSON.stringify({
            version: 2,
            sohItems: [],
            batches: [],
            sohExplicitlyCleared: false,
            masterRevision: 2,
          }),
        }),
      },
    })
  );
  assert.equal(wipeOut.ok, false);
  assert.equal(wipeOut.code, "PROTECTED_SOH_WIPE");
  assert.equal(wipeOut.version, 1);
  assert.equal(JSON.parse(wipeOut.stateJson).sohItems.length, 1);

  // 3. Explicit clear with sohExplicitlyCleared: true -> ALLOWED!
  const clearOut = JSON.parse(
    doPost({
      postData: {
        contents: JSON.stringify({
          action: "setOpsState",
          expectedVersion: 1,
          actionReason: "CLEAR_SOH",
          stateJson: JSON.stringify({
            version: 2,
            sohItems: [],
            batches: [],
            sohExplicitlyCleared: true,
            masterRevision: 2,
          }),
        }),
      },
    })
  );
  assert.equal(clearOut.ok, true);
  assert.equal(clearOut.version, 2);
});

test("applySohAndPromoUploadsSequentially runs SOH then Promo sequentially and stops on SOH failure", async () => {
  const events: string[] = [];
  const sohSample: SohItem[] = [
    { sku: "APP-1", productName: "iPhone", category: "iPhone", itemType: "Device", onHandQty: 2 },
  ];
  const promoSample: ActivePromoRule[] = [
    {
      id: "P1",
      code: "P1",
      title: "Promo 1",
      scope: "Device",
      promoType: "DISCOUNT",
      targetSkus: ["APP-1"],
      targetKeywords: [],
      discountType: "FIXED",
      discountValue: 100_000,
      minTransaction: 0,
      periodLabel: "Des 2026",
      isActive: true,
    },
  ];
  const baseState: SharedStoreOpsPayload = {
    version: 2,
    batches: [],
    nextBatchNumber: 1,
    dailyOps: {
      bodCompletedDate: null,
      bodStartedAt: null,
      lastEodDate: null,
      lastEodAt: null,
    },
    activityHistory: [],
    sohItems: sohSample,
    sohDeductionLogs: [],
    activePromos: promoSample,
    staffPresets: ["NADIVA"],
    updatedAt: new Date().toISOString(),
  };

  // Case 1: SOH fails -> Promo must NOT be called
  const failSoh = await applySohAndPromoUploadsSequentially({
    sohItems: sohSample,
    activePromos: promoSample,
    uploadSoh: async () => {
      events.push("soh:start");
      events.push("soh:fail");
      return { ok: false, error: "Timeout write SOH", syncError: "Timeout write SOH" };
    },
    uploadPromo: async () => {
      events.push("promo:should-not-run");
      return { ok: true, state: baseState };
    },
  });
  assert.equal(failSoh.ok, false);
  assert.equal(failSoh.failedStep, "soh");
  assert.deepEqual(events, ["soh:start", "soh:fail"]);

  // Case 2: Both succeed strictly sequentially
  events.length = 0;
  const okSeq = await applySohAndPromoUploadsSequentially({
    sohItems: sohSample,
    activePromos: promoSample,
    uploadSoh: async () => {
      events.push("soh:start");
      await new Promise((r) => setTimeout(r, 15));
      events.push("soh:done");
      return { ok: true, state: baseState, storageBackend: "apps_script" };
    },
    uploadPromo: async () => {
      events.push("promo:start");
      events.push("promo:done");
      return { ok: true, state: baseState, storageBackend: "apps_script" };
    },
  });
  assert.equal(okSeq.ok, true);
  assert.equal(okSeq.sohCount, 1);
  assert.equal(okSeq.promoCount, 1);
  assert.deepEqual(events, ["soh:start", "soh:done", "promo:start", "promo:done"]);
});

test("Legacy APPS_SCRIPT_PRICE_LIST_URL without getOpsState falls back cleanly to local disk, while explicit GOOGLE_APPS_SCRIPT_URL returns 503", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-gas-legacy-"));
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(
      JSON.stringify({ ok: false, error: "Action tidak dikenali: getOpsState" }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  clearAppsScriptEnv();
  process.env.APPS_SCRIPT_PRICE_LIST_URL =
    "https://script.google.com/macros/s/legacy-pricelist/exec";
  resetServerStoreOpsForTest();

  try {
    // Legacy Price-List-only URL: must fall back cleanly to local disk without 503/syncError
    const first = await checkAndRunAutoEodServerAsync();
    assert.equal(first.ok, true);
    assert.equal(first.statusCode, 200);
    assert.equal(first.storageBackend, "disk");
    assert.equal(first.syncError, undefined);
    assert.equal(fetchCalls, 1);

    // Subsequent poll within 60s TTL skips re-probing the legacy endpoint
    const health = await getStoreOpsHealthAsync();
    assert.equal(health.ok, true);
    assert.equal(health.degraded, false);
    assert.equal(health.statusCode, 200);
    assert.equal(health.storageBackend, "disk");
    assert.equal(health.appsScriptConfigured, true);
    assert.equal(health.appsScriptReachable, false);
    assert.equal(health.legacyPriceListOnly, true);
    assert.equal(fetchCalls, 1);

    // Explicit GOOGLE_APPS_SCRIPT_URL with old Web App MUST still return strict 503
    clearAppsScriptEnv();
    process.env.GOOGLE_APPS_SCRIPT_URL =
      "https://script.google.com/macros/s/explicit-old/exec";
    resetServerStoreOpsForTest();
    const explicitRes = await checkAndRunAutoEodServerAsync();
    assert.equal(explicitRes.ok, false);
    assert.equal(explicitRes.statusCode, 503);
    assert.equal(explicitRes.storageBackend, "sync_error");
    assert.ok(explicitRes.syncError?.includes("Revisi 14"));

    // UNAUTHORIZED secret mismatch surfaces clear actionable message
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          code: "UNAUTHORIZED",
          error: "Secret sinkronisasi tidak cocok.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;
    resetServerStoreOpsForTest();
    const unauthRes = await checkAndRunAutoEodServerAsync();
    assert.equal(unauthRes.ok, false);
    assert.equal(unauthRes.statusCode, 503);
    assert.ok(unauthRes.syncError?.includes("GOOGLE_APPS_SCRIPT_SECRET"));
    assert.ok(unauthRes.syncError?.includes("SYNC_SECRET"));

    // Preview with only APPS_SCRIPT_PRICE_LIST_URL and NO secret falls back cleanly to local disk
    clearAppsScriptEnv();
    process.env.APPS_SCRIPT_PRICE_LIST_URL =
      "https://script.google.com/macros/s/protected-pricelist/exec";
    resetServerStoreOpsForTest();
    let authFetchCalls = 0;
    globalThis.fetch = (async () => {
      authFetchCalls += 1;
      return new Response(
        JSON.stringify({
          ok: false,
          code: "UNAUTHORIZED",
          error: "Secret sinkronisasi tidak cocok.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const previewRes = await checkAndRunAutoEodServerAsync();
    assert.equal(previewRes.ok, true);
    assert.equal(previewRes.statusCode, 200);
    assert.equal(previewRes.storageBackend, "disk");
    assert.equal(previewRes.syncError, undefined);
    assert.equal(authFetchCalls, 1);

    const previewHealth = await getStoreOpsHealthAsync();
    assert.equal(previewHealth.ok, true);
    assert.equal(previewHealth.degraded, false);
    assert.equal(previewHealth.appsScriptAuthRequired, true);
    assert.equal(previewHealth.appsScriptReachable, false);
    assert.equal(authFetchCalls, 1);

    // Providing a WRONG secret MUST bypass fallback TTL and return strict 503
    process.env.GOOGLE_APPS_SCRIPT_SECRET = "wrong-secret";
    const wrongSecretRes = await checkAndRunAutoEodServerAsync();
    assert.equal(wrongSecretRes.ok, false);
    assert.equal(wrongSecretRes.statusCode, 503);
    assert.equal(wrongSecretRes.storageBackend, "sync_error");
    assert.equal(authFetchCalls, 2);
  } finally {
    globalThis.fetch = origFetch;
    clearAppsScriptEnv();
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Granular batch mutations isolate concurrent batches, keep COMPLETE_ETP idempotent, and restore SOH on delete", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-granular-"));
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  clearAppsScriptEnv();
  resetServerStoreOpsForTest();

  try {
    executeStoreOpsAction({ action: "BOD_START", staffName: "SPV" });
    executeStoreOpsAction({
      action: "UPLOAD_SOH",
      sohItems: [
        {
          sku: "APP-17-PRO",
          productName: "iPhone 17 Pro",
          category: "iPhone",
          itemType: "Device",
          onHandQty: 3,
        },
      ],
    });

    const b1 = createBatch(EMPTY_BATCH_CART_STATE, {
      staffName: "NADIVA",
      items: [
        {
          id: "DEV-1",
          sku: "APP-17-PRO",
          name: "iPhone 17 Pro",
          category: "Device",
          price: 20_000_000,
          qty: 1,
        },
      ],
    });
    const b2 = createBatch(b1.state, { staffName: "WIJAYA" });

    executeStoreOpsAction({ action: "UPSERT_BATCH", batch: b1.batch });
    const afterB2 = executeStoreOpsAction({ action: "UPSERT_BATCH", batch: b2.batch });
    const oversell = { ...b2.batch, items: [{ ...b1.batch.items[0], id:"OTHER", qty: 3 }] };
    assert.equal(executeStoreOpsAction({ action:"UPSERT_BATCH", batch:oversell }).statusCode,409);

    assert.equal(afterB2.state.batches.length, 2);

    // Updating batch 2 must NOT erase or overwrite batch 1
    const finished1 = executeStoreOpsAction({
      action: "SET_BATCH_STATUS",
      batchId: b1.batch.id,
      status: "finished_etp",
    });
    assert.equal(finished1.ok, true);
    assert.equal(finished1.state.batches.length, 2);
    assert.equal(finished1.state.sohItems[0].onHandQty, 2);

    assert.equal(executeStoreOpsAction({ action: "SET_BATCH_STATUS", batchId: b2.batch.id, status: "finished_etp" }).statusCode, 409);
    assert.equal(executeStoreOpsAction({ action: "COMPLETE_ETP", batchId: b1.batch.id }).statusCode, 409);
    assert.equal(executeStoreOpsAction({ action: "SET_BATCH_STATUS", batchId: b1.batch.id, status: "etp_completed" }).statusCode, 409);
    assert.equal(executeStoreOpsAction({ action: "TOGGLE_ETP_CHECK", batchId: b1.batch.id, itemKey: "unknown" }).statusCode, 409);

    // Toggle checklist item on batch 1
    const checked = executeStoreOpsAction({
      action: "TOGGLE_ETP_CHECK",
      batchId: b1.batch.id,
      itemKey: "DEV-1",
      checked: true,
    });
    assert.equal(checked.ok, true);
    assert.equal(
      checked.state.batches.find((b) => b.id === b1.batch.id)?.etpCheckedItemIds?.length,
      1
    );

    const duplicateCheck=executeStoreOpsAction({action:"TOGGLE_ETP_CHECK",batchId:b1.batch.id,itemKey:"DEV-1",checked:true});
    assert.equal(duplicateCheck.ok,true);
    assert.equal(duplicateCheck.mutated,false);
    assert.equal(duplicateCheck.state.batches.find(b=>b.id===b1.batch.id)?.etpCheckedItemIds?.length,1);

    // Repeated COMPLETE_ETP must be idempotent (no duplicate SOH deduction or history)
    const done1 = executeStoreOpsAction({
      action: "COMPLETE_ETP",
      batchId: b1.batch.id,
    });
    assert.equal(done1.ok, true);
    assert.equal(done1.state.sohItems[0].onHandQty, 2);
    assert.equal(done1.state.activityHistory.length, 1);

    const done2 = executeStoreOpsAction({
      action: "COMPLETE_ETP",
      batchId: b1.batch.id,
    });
    assert.equal(done2.ok, true);
    assert.equal(done2.mutated, false);
    assert.equal(done2.state.sohItems[0].onHandQty, 2);
    assert.equal(done2.state.activityHistory.length, 1);

    // Deleting a sold batch restores SOH cleanly while keeping batch 2 intact
    const del = executeStoreOpsAction({
      action: "DELETE_BATCH",
      batchId: b1.batch.id,
    });
    assert.equal(del.ok, true);
    assert.equal(del.state.batches.length, 1);
    assert.equal(del.state.batches[0].id, b2.batch.id);
    assert.equal(del.state.sohItems[0].onHandQty, 3);
  } finally {
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Manual EOD_RUN is debounced against rapid duplicate submissions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-eod-debounce-"));
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  clearAppsScriptEnv();
  resetServerStoreOpsForTest();

  try {
    executeStoreOpsAction({ action: "BOD_START", staffName: "SPV" });
    const first = executeStoreOpsAction({ action: "EOD_RUN", forced: true });
    assert.equal(first.ok, true);
    assert.equal(first.mutated, true);
    assert.equal(first.state.activityHistory.length, 1);

    const second = executeStoreOpsAction({ action: "EOD_RUN", forced: true });
    assert.equal(second.ok, true);
    assert.equal(second.mutated, false);
    assert.equal(second.state.activityHistory.length, 1);
  } finally {
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("getSyncEnvConfigWarning warns in production when APPS_SCRIPT_PRICE_LIST_URL is set without sync URL/secret", () => {
  const origNodeEnv = process.env.NODE_ENV;
  clearAppsScriptEnv();
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.APPS_SCRIPT_PRICE_LIST_URL = "https://script.google.com/macros/s/test/exec";
    const warning = getSyncEnvConfigWarning();
    assert.ok(warning);
    assert.match(warning, /GOOGLE_APPS_SCRIPT_URL/);
    assert.match(warning, /GOOGLE_APPS_SCRIPT_SECRET/);

    process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/ops/exec";
    process.env.GOOGLE_APPS_SCRIPT_SECRET = "secret-value";
    assert.equal(getSyncEnvConfigWarning(), null);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    clearAppsScriptEnv();
  }
});

test("T-05 split tables round-trip Store_Meta, Active_Batches, SOH_Items, Active_Promos and chunk large history cells", () => {
  const b1 = createBatch(EMPTY_BATCH_CART_STATE, {
    staffName: "NADIVA",
    items: [
      {
        id: "DEV-1",
        sku: "880001-001",
        name: "iPhone 17 Pro",
        category: "Device",
        price: 21_000_000,
        qty: 1,
      },
    ],
  }).batch;

  const promo: ActivePromoRule = {
    id: "PROMO-1",
    code: "CB-100",
    title: "Cashback 100K",
    scope: "Device",
    promoType: "CASHBACK",
    targetSkus: ["880001-001"],
    targetKeywords: [],
    discountType: "FIXED",
    discountValue: 100_000,
    minTransaction: 0,
    periodLabel: "Des 2026",
    isActive: true,
  };

  // Large history payload exceeding 1 cell chunk (> 40,000 chars)
  const bigHistory = Array.from({ length: 280 }, (_, i) => ({
    id: `HIST-${i}`,
    entryType: "ETP_COMPLETED" as const,
    dateKey: "2026-12-25",
    dayName: "Jumat",
    dateLabel: "25 Des 2026",
    recordedAt: "2026-12-25T03:00:00.000Z",
    recordedTime: "10:00",
    totalBatches: 1,
    holdCount: 0,
    finishCount: 1,
    totalItemQty: 1,
    totalRevenue: 21_000_000,
    batchSnapshots: [],
    note: "X".repeat(60),
  }));

  const state: SharedStoreOpsPayload = {
    version: 12,
    revisionEpoch: "epoch-t05",
    batches: [b1],
    nextBatchNumber: 2,
    dailyOps: {
      bodCompletedDate: "2026-12-25",
      bodStartedAt: "2026-12-25T02:00:00.000Z",
      bodStartedBy: "NADIVA",
      lastEodDate: null,
      lastEodAt: null,
    },
    activityHistory: bigHistory,
    sohItems: [
      {
        sku: "880001-001",
        productName: "iPhone 17 Pro",
        itemType: "Device",
        category: "iPhone",
        lob: "iPhone",
        brand: "Apple",
        onHandQty: 5,
        unitPrice: 21_000_000,
      },
    ],
    sohDeductionLogs: [],
    activePromos: [promo],
    staffPresets: ["NADIVA", "WIJAYA"],
    sohExplicitlyCleared: false,
    promoExplicitlyCleared: false,
    masterRevision: 3,
    updatedAt: "2026-12-25T03:00:00.000Z",
  };

  const tables = buildSplitStoreOpsTables(state);
  assert.equal(tables.activeBatches.length, 1);
  assert.equal(tables.sohItems.length, 1);
  assert.equal(tables.sohItems[0][0], "880001001"); // normalizedSku
  assert.equal(tables.activePromos.length, 1);

  // Pastikan tidak ada 1 sel pun di Store_Meta melebihi batas chunk 40.000 karakter
  for (const row of tables.storeMeta) {
    assert.ok(String(row[1]).length <= STORE_OPS_CELL_CHUNK_SIZE);
  }
  const historyChunks = tables.storeMeta.filter((r) =>
    String(r[0]).startsWith("activityHistory_")
  );
  assert.ok(historyChunks.length >= 3); // chunkCount + minimal 2 chunk

  const restored = parseSplitStoreOpsTables(tables);
  assert.ok(restored);
  assert.equal(restored.version, 12);
  assert.equal(restored.batches.length, 1);
  assert.equal(restored.batches[0].id, b1.id);
  assert.equal(restored.sohItems.length, 1);
  assert.equal(restored.sohItems[0].sku, "880001-001");
  assert.equal(restored.sohItems[0].onHandQty, 5);
  assert.equal(restored.activePromos.length, 1);
  assert.equal(restored.activePromos[0].id, "PROMO-1");
  assert.equal(restored.activityHistory.length, 280);
});

test("T-05 buildIncrementalOpsPatch sends delta SOH qty on COMPLETE_ETP and rewrites Active_Promos only on UPLOAD_PROMO/CLEAR_PROMO", () => {
  const baseBatch = createBatch(EMPTY_BATCH_CART_STATE, {
    staffName: "NADIVA",
    status: "finished_etp",
  }).batch;
  const completedBatch = { ...baseBatch, status: "etp_completed" as const, version: 2 };

  const baseState: SharedStoreOpsPayload = {
    version: 3,
    batches: [baseBatch],
    nextBatchNumber: 2,
    dailyOps: {
      bodCompletedDate: "2026-12-25",
      bodStartedAt: "2026-12-25T02:00:00.000Z",
      lastEodDate: null,
      lastEodAt: null,
    },
    activityHistory: [],
    sohItems: [
      { sku: "APP 17/PRO", productName: "iPhone 17 Pro", itemType: "Device", category: "iPhone", onHandQty: 4 },
      { sku: "ACC-CASE-1", productName: "Clear Case", itemType: "Accessory", category: "Casing", onHandQty: 10 },
    ],
    sohDeductionLogs: [],
    activePromos: [
      {
        id: "P1",
        code: "P1",
        title: "Promo 1",
        scope: "Device",
        promoType: "DISCOUNT",
        targetSkus: ["APP 17/PRO"],
        targetKeywords: [],
        discountType: "FIXED",
        discountValue: 100_000,
        minTransaction: 0,
        periodLabel: "Des 2026",
        isActive: true,
      },
    ],
    staffPresets: ["NADIVA"],
    updatedAt: "2026-12-25T03:00:00.000Z",
  };

  const afterEtp: SharedStoreOpsPayload = {
    ...baseState,
    version: 4,
    batches: [completedBatch],
    sohItems: [
      { ...baseState.sohItems[0], onHandQty: 3 },
      baseState.sohItems[1],
    ],
  };

  const deltas = computeSohDeltas(baseState.sohItems, afterEtp.sohItems);
  assert.deepEqual(deltas, [
    { normalizedSku: "APP17PRO", sku: "APP 17/PRO", deltaQty: -1, absoluteQty: 3 },
  ]);

  const etpPatch = buildIncrementalOpsPatch({
    prevState: baseState,
    nextState: afterEtp,
    expectedVersion: 3,
    actionReason: "COMPLETE_ETP",
  });
  assert.equal(etpPatch.action, "patchOpsState");
  assert.equal(etpPatch.replaceBatches, false);
  assert.equal(etpPatch.upsertBatches?.length, 1);
  assert.equal(etpPatch.replaceSoh, false);
  assert.equal(etpPatch.sohRows, undefined);
  assert.deepEqual(etpPatch.sohDeltas, deltas);
  assert.equal(etpPatch.replacePromos, false);
  assert.equal(etpPatch.promoRows, undefined);

  // UPLOAD_PROMO rewrites Active_Promos ONLY (SOH & batches untouched)
  const promoPatch = buildIncrementalOpsPatch({
    prevState: afterEtp,
    nextState: {
      ...afterEtp,
      version: 5,
      activePromos: [{ ...afterEtp.activePromos[0], discountValue: 200_000 }],
    },
    expectedVersion: 4,
    actionReason: "UPLOAD_PROMO",
  });
  assert.equal(promoPatch.replacePromos, true);
  assert.equal(promoPatch.promoRows?.length, 1);
  assert.equal(promoPatch.replaceSoh, false);
  assert.equal(promoPatch.sohRows, undefined);
  assert.equal(promoPatch.replaceBatches, false);
  assert.equal(promoPatch.upsertBatches, undefined);

  // CLEAR_PROMO rewrites Active_Promos empty
  const clearPromoPatch = buildIncrementalOpsPatch({
    prevState: afterEtp,
    nextState: {
      ...afterEtp,
      version: 5,
      activePromos: [],
      promoExplicitlyCleared: true,
    },
    expectedVersion: 4,
    actionReason: "CLEAR_PROMO",
  });
  assert.equal(clearPromoPatch.replacePromos, true);
  assert.equal(clearPromoPatch.promoRows?.length, 0);
  assert.equal(clearPromoPatch.replaceSoh, false);

  // TOGGLE_PROMO sends 1-row upsert instead of full rewrite
  const togglePatch = buildIncrementalOpsPatch({
    prevState: afterEtp,
    nextState: {
      ...afterEtp,
      version: 5,
      activePromos: [{ ...afterEtp.activePromos[0], isActive: false }],
    },
    expectedVersion: 4,
    actionReason: "TOGGLE_PROMO",
  });
  assert.equal(togglePatch.replacePromos, false);
  assert.equal(togglePatch.upsertPromos?.length, 1);
});

test("T-05 Code.gs Revisi 15 supports dual-read fallback, 1-click migration, batched patchOpsState, and delta SOH updates", () => {
  const code = fs.readFileSync(
    path.join(process.cwd(), "google-apps-script", "Code.gs"),
    "utf8"
  );

  // In-memory multi-sheet spreadsheet mock
  const sheetStore = new Map<string, unknown[][]>();
  const makeMockSheet = (name: string) => {
    if (!sheetStore.has(name)) sheetStore.set(name, []);
    const getRows = () => sheetStore.get(name)!;
    return {
      hideSheet() {},
      setFrozenRows() {},
      getLastRow() {
        return getRows().length;
      },
      getRange(r: number, c: number, numRows = 1, numCols = 1) {
        return {
          getValues() {
            const rows = getRows();
            const out: unknown[][] = [];
            for (let i = 0; i < numRows; i += 1) {
              const row = rows[r - 1 + i] || [];
              const slice: unknown[] = [];
              for (let j = 0; j < numCols; j += 1) {
                slice.push(row[c - 1 + j] ?? "");
              }
              out.push(slice);
            }
            return out;
          },
          setValues(values: unknown[][]) {
            const rows = getRows();
            for (let i = 0; i < values.length; i += 1) {
              const targetRowIdx = r - 1 + i;
              if (!rows[targetRowIdx]) rows[targetRowIdx] = [];
              for (let j = 0; j < values[i].length; j += 1) {
                rows[targetRowIdx][c - 1 + j] = values[i][j];
              }
            }
          },
          clearContent() {
            const rows = getRows();
            for (let i = 0; i < numRows; i += 1) {
              const targetRowIdx = r - 1 + i;
              if (!rows[targetRowIdx]) continue;
              for (let j = 0; j < numCols; j += 1) {
                rows[targetRowIdx][c - 1 + j] = "";
              }
            }
            // trim completely empty trailing rows so getLastRow() stays accurate
            while (
              rows.length > 0 &&
              rows[rows.length - 1].every((cell) => cell === "" || cell === undefined)
            ) {
              rows.pop();
            }
          },
        };
      },
    };
  };

  const mockSpreadsheet = {
    getSheetByName(name: string) {
      return sheetStore.has(name) ? makeMockSheet(name) : null;
    },
    insertSheet(name: string) {
      return makeMockSheet(name);
    },
  };

  const sandbox: Record<string, unknown> = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => mockSpreadsheet,
      flush: () => {},
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {},
        releaseLock: () => {},
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name: string) => name === "SYNC_SECRET" ? "qa-unit-secret" : "" }),
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (txt: string) => ({ setMimeType: () => txt }),
    },
    Logger: { log: () => {} },
    JSON,
    Date,
    Number,
    String,
    Array,
    Boolean,
    Object,
    Math,
    isFinite,
  };

  installAtomicTestSpreadsheet(sandbox,mockSpreadsheet,()=>Array.from(sheetStore.keys()));
  vm.runInNewContext(code, sandbox);
  const rawPost = sandbox.doPost as (e: { postData: { contents: string } }) => string;
  const doPost = (e: { postData: { contents: string } }) => rawPost({
    postData: { contents: JSON.stringify({...JSON.parse(e.postData.contents),secret:"qa-unit-secret"}) },
  });
  assert.equal(JSON.parse(rawPost({postData:{contents:JSON.stringify({action:"getOpsState"})}})).code,"UNAUTHORIZED");
  const migrateLegacyStateToSplitTabs = sandbox.migrateLegacyStateToSplitTabs as () => {
    ok: boolean;
    migratedVersion: number;
    counts: { metaRows: number; batchRows: number; sohRows: number; promoRows: number };
  };

  // 1. Seed legacy __DC_SYNC_STATE__ tab only
  const legacyBatch = createBatch(EMPTY_BATCH_CART_STATE, { staffName: "NADIVA" }).batch;
  const legacyState = {
    version: 5,
    revisionEpoch: "legacy-ep",
    nextBatchNumber: 2,
    masterRevision: 1,
    dailyOps: { bodCompletedDate: "2026-12-25", bodStartedAt: "2026-12-25T02:00:00Z", bodStartedBy: "NADIVA", lastEodDate: null, lastEodAt: null },
    batches: [legacyBatch],
    sohItems: [{ sku: "APP-17-PRO", productName: "iPhone 17 Pro", itemType: "Device", category: "iPhone", onHandQty: 3 }],
    sohDeductionLogs: [],
    activePromos: [{ id: "PR-1", code: "PR-1", title: "Promo", scope: "Device", promoType: "CASHBACK", targetSkus: [], targetKeywords: [], discountType: "FIXED", discountValue: 50000, minTransaction: 0, periodLabel: "Des", isActive: true }],
    activityHistory: [],
    staffPresets: ["NADIVA"],
    updatedAt: "2026-12-25T02:00:00Z",
  };
  const legacyJson = JSON.stringify(legacyState);
  sheetStore.set(STORE_OPS_TAB_NAMES.LEGACY, [
    [5, 1, "2026-12-25T02:00:00Z", 1],
    [legacyJson],
  ]);

  // 2. Dual-read fallback returns legacy data + warning
  const fallbackRead = JSON.parse(
    doPost({ postData: { contents: JSON.stringify({ action: "getOpsState" }) } })
  );
  assert.equal(fallbackRead.ok, true);
  assert.equal(fallbackRead.storageFormat, "legacy_blob");
  assert.equal(fallbackRead.legacyFallback, true);
  assert.ok(String(fallbackRead.warning || "").includes("Store_Meta"));
  assert.equal(JSON.parse(fallbackRead.stateJson).sohItems[0].onHandQty, 3);

  // 3. Run 1-click migration -> creates all 4 tabs and keeps legacy archive intact
  const migrated = migrateLegacyStateToSplitTabs();
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migratedVersion, 5);
  assert.equal(migrated.counts.batchRows, 1);
  assert.equal(migrated.counts.sohRows, 1);
  assert.equal(migrated.counts.promoRows, 1);
  assert.ok(sheetStore.has(STORE_OPS_TAB_NAMES.LEGACY));

  // 4. Subsequent getOpsState reads split_v1 tables directly (no legacy blob!)
  const splitRead = JSON.parse(
    doPost({ postData: { contents: JSON.stringify({ action: "getOpsState" }) } })
  );
  assert.equal(splitRead.ok, true);
  assert.equal(splitRead.storageFormat, "split_v1");
  assert.equal(splitRead.legacyFallback, undefined);
  assert.equal(splitRead.stateJson, undefined);
  const hydrated = parseSplitStoreOpsTables(splitRead.tables);
  assert.ok(hydrated);
  assert.equal(hydrated.sohItems[0].onHandQty, 3);

  // 5. patchOpsState updates batch + SOH delta qty (-1) WITHOUT touching Active_Promos
  const promosSnapshotBefore = JSON.stringify(sheetStore.get(STORE_OPS_TAB_NAMES.PROMOS));
  const nextCompleted = {
    ...hydrated,
    version: 6,
    batches: [{ ...legacyBatch, status: "etp_completed" as const, version: 2 }],
    sohItems: [{ ...hydrated.sohItems[0], onHandQty: 2 }],
  };
  const patch = buildIncrementalOpsPatch({
    prevState: hydrated,
    nextState: nextCompleted,
    expectedVersion: 5,
    actionReason: "COMPLETE_ETP",
  });
  const patchRes = JSON.parse(
    doPost({ postData: { contents: JSON.stringify(patch) } })
  );
  assert.equal(patchRes.ok, true);
  assert.equal(patchRes.storageFormat, "split_v1");
  assert.equal(patchRes.version, 6);
  assert.equal(
    JSON.stringify(sheetStore.get(STORE_OPS_TAB_NAMES.PROMOS)),
    promosSnapshotBefore
  );
  const afterRead = JSON.parse(
    doPost({ postData: { contents: JSON.stringify({ action: "getOpsState" }) } })
  );
  const afterHydrated = parseSplitStoreOpsTables(afterRead.tables);
  assert.ok(afterHydrated);
  assert.equal(afterHydrated.batches[0].status, "etp_completed");
  assert.equal(afterHydrated.sohItems[0].onHandQty, 2);

  // 6. PROTECTED_SOH_WIPE enforced on patchOpsState
  const wipeAttempt = JSON.parse(
    doPost({
      postData: {
        contents: JSON.stringify({
          action: "patchOpsState",
          expectedVersion: 6,
          replaceSoh: true,
          sohRows: [],
          sohExplicitlyCleared: false,
        }),
      },
    })
  );
  assert.equal(wipeAttempt.ok, false);
  assert.equal(wipeAttempt.code, "PROTECTED_SOH_WIPE");
});

test("T-05 serverStoreOps logs warning on legacy dual-read fallback and uses patchOpsState on split_v1 remote", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-t05-dual-"));
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };

  let lastWriteAction = "";
  const sampleSplitTables = buildSplitStoreOpsTables({
    version: 2,
    revisionEpoch: "ep-split",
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
    sohItems: [{sku:"KEEP-1",productName:"Keep Item",itemType:"Device",category:"iPhone",onHandQty:7}],
    sohDeductionLogs: [],
    activePromos: [],
    staffPresets: ["NADIVA"],
    sohExplicitlyCleared: false,
    promoExplicitlyCleared: false,
    masterRevision: 0,
    updatedAt: new Date().toISOString(),
  });

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-t05/exec";

  try {
    // Phase 1: Remote falls back to legacy blob -> server logs clear warning and preserves data
    resetServerStoreOpsForTest();
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          storageFormat: "legacy_blob",
          legacyFallback: true,
          warning: "Tab Store_Meta belum dibuat; fallback ke __DC_SYNC_STATE__.",
          version: 1,
          stateJson: JSON.stringify({
            version: 1,
            batches: [],
            nextBatchNumber: 1,
            dailyOps: { bodCompletedDate: null, bodStartedAt: null, lastEodDate: null, lastEodAt: null },
            activityHistory: [],
            sohItems: [{ sku: "KEEP-1", productName: "Keep Item", itemType: "Device", category: "iPhone", onHandQty: 7 }],
            sohDeductionLogs: [],
            activePromos: [],
            staffPresets: ["NADIVA"],
            updatedAt: new Date().toISOString(),
          }),
        }),
        { status: 200 }
      )) as typeof fetch;

    const legacyHydrated = await ensureStoreOpsHydratedAsync({ forceRemote: true });
    assert.equal(legacyHydrated.sohItems.length, 1);
    assert.equal(legacyHydrated.sohItems[0].onHandQty, 7);
    assert.ok(warnings.some((w) => w.includes("[store-ops][T-05-DUAL-READ]")));

    const legacyHealth = await getStoreOpsHealthAsync();
    assert.equal(legacyHealth.storageFormat, "legacy_blob");
    assert.equal(legacyHealth.legacyDualReadFallback, true);

    // Phase 2: Remote runs split_v1 -> server uses patchOpsState cleanly
    resetServerStoreOpsForTest();
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { action: string };
      if (body.action === "getOpsMeta") {
        return new Response(
          JSON.stringify({ ok: true, storageFormat: "split_v1", version: 2, masterRevision: 0 }),
          { status: 200 }
        );
      }
      if (body.action === "getOpsState") {
        return new Response(
          JSON.stringify({ ok: true, storageFormat: "split_v1", version: 2, tables: sampleSplitTables }),
          { status: 200 }
        );
      }
      lastWriteAction = body.action;
      return new Response(
        JSON.stringify({ ok: true, storageFormat: "split_v1", version: 3, masterRevision: 0 }),
        { status: 200 }
      );
    }) as typeof fetch;

    const repeat = await executeStoreOpsActionAsync({ action: "BOD_START", staffName: "CITRA" });
    assert.equal(repeat.ok,true);assert.equal(repeat.mutated,false);assert.equal(lastWriteAction,"");
    const changed = await executeStoreOpsActionAsync({ action: "UPDATE_STAFF_PRESETS", staffPresets: ["NADIVA","CITRA"] });
    assert.equal(changed.ok, true);
    assert.equal(lastWriteAction, "patchOpsState");
  } finally {
    console.warn = origWarn;
    globalThis.fetch = origFetch;
    clearAppsScriptEnv();
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});



test("parallel cold hydration coalesces one authoritative Apps Script read",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"dc-coalesce-"));const orig=globalThis.fetch;const prior={...process.env};let calls=0;
 clearAppsScriptEnv();process.env.DIGICHOICE_DATA_DIR=dir;process.env.GOOGLE_APPS_SCRIPT_URL="https://script.google.com/macros/s/test-coalesce/exec";process.env.GOOGLE_APPS_SCRIPT_SECRET="QA-only";
 resetServerStoreOpsForTest();const now=new Date().toISOString();
 const state:SharedStoreOpsPayload={version:7,batches:[],nextBatchNumber:1,dailyOps:{bodCompletedDate:null,bodStartedAt:null,lastEodDate:null,lastEodAt:null},activityHistory:[],sohItems:[],activePromos:[],sohDeductionLogs:[],staffPresets:[],masterRevision:2,updatedAt:now};
 globalThis.fetch=(async(_u,init)=>{calls++;assert.equal(JSON.parse(String(init?.body)).action,"getOpsState");await new Promise(r=>setTimeout(r,20));return new Response(JSON.stringify({ok:true,storageFormat:"split_v1",version:7,tables:buildSplitStoreOpsTables(state)}),{status:200});}) as typeof fetch;
 try{const all=await Promise.all(Array.from({length:8},()=>ensureStoreOpsHydratedAsync()));assert.equal(calls,1);assert(all.every(x=>x.version===7));await ensureStoreOpsHydratedAsync({forceRemote:true});assert.equal(calls,2);}finally{globalThis.fetch=orig;for(const k of ["DIGICHOICE_DATA_DIR","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET"]){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k];}resetServerStoreOpsForTest();fs.rmSync(dir,{recursive:true,force:true});}
});

test("malformed or empty SOH uploads do not replace existing inventory",()=>{
 const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),"dc-upload-validation-"));clearAppsScriptEnv();process.env.DIGICHOICE_DATA_DIR=tmpDir;resetServerStoreOpsForTest();
 const item={sku:"QA-ONE",productName:"QA product",category:"Device",itemType:"Device",onHandQty:7};
 try{
  const first=executeStoreOpsAction({action:"UPLOAD_SOH",sohItems:[item]});
  assert(first.ok);
  for(const records of [[],[{...item,onHandQty:-1}],[item,{...item,sku:"qa-one"}],[{...item,sku:""}]]){
   const rejected=executeStoreOpsAction({action:"UPLOAD_SOH",sohItems:records});
   assert.equal(rejected.ok,false);assert.equal(rejected.statusCode,400);assert.equal(rejected.state.sohItems.length,1);assert.equal(rejected.state.sohItems[0].onHandQty,7);
  }
 }finally{delete process.env.DIGICHOICE_DATA_DIR;resetServerStoreOpsForTest();fs.rmSync(tmpDir,{recursive:true,force:true});}
});

test("batched ETP checklist atomically updates two items once and never deducts SOH again",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"dc-check-batch-"));process.env.DIGICHOICE_DATA_DIR=dir;clearAppsScriptEnv();resetServerStoreOpsForTest();
 try{
  executeStoreOpsAction({action:"BOD_START",staffName:"QA"});
  executeStoreOpsAction({action:"UPLOAD_SOH",sohItems:["SKU-A","SKU-B"].map(sku=>({sku,productName:sku,category:"iPhone",itemType:"Device",onHandQty:3}))});
  const {batch}=createBatch(EMPTY_BATCH_CART_STATE,{staffName:"QA",items:["SKU-A","SKU-B"].map(sku=>({id:sku,sku,name:sku,category:"Device",qty:1,price:1000}))});
  assert.equal(executeStoreOpsAction({action:"UPSERT_BATCH",batch}).ok,true);
  const queued=executeStoreOpsAction({action:"SET_BATCH_STATUS",batchId:batch.id,status:"finished_etp"});assert.equal(queued.ok,true);
  const bad=executeStoreOpsAction({action:"TOGGLE_ETP_CHECK",batchId:batch.id,changes:[{itemKey:"SKU-A",checked:true},{itemKey:"WRONG",checked:true}]});
  assert.equal(bad.ok,false);assert.equal(bad.state.version,queued.state.version);
  const changes=["SKU-A","SKU-B"].map(itemKey=>({itemKey,checked:true}));const request={action:"TOGGLE_ETP_CHECK",batchId:batch.id,changes};
  const checked=executeStoreOpsAction(request);assert.equal(checked.ok,true);assert.equal(checked.state.version,queued.state.version+1);
  assert.equal(checked.state.batches.find(b=>b.id===batch.id)?.etpCheckedItemIds?.length,2);
  assert.deepEqual(checked.state.sohItems,queued.state.sohItems);
  assert.equal(executeStoreOpsAction(request).mutated,false);
  const uncheck=executeStoreOpsAction({action:"TOGGLE_ETP_CHECK",batchId:batch.id,changes:[{itemKey:"SKU-B",checked:false}]});
  assert.deepEqual(uncheck.state.batches.find(b=>b.id===batch.id)?.etpCheckedItemIds,["SKU-A"]);
  assert.equal(executeStoreOpsAction({action:"COMPLETE_ETP",batchId:batch.id}).ok,false);
  assert.equal(executeStoreOpsAction(request).ok,true);
  const done=executeStoreOpsAction({action:"COMPLETE_ETP",batchId:batch.id});assert.equal(done.ok,true);assert.deepEqual(done.state.sohItems.map(s=>s.onHandQty),[2,2]);assert.equal(done.state.activityHistory.length,1);
  assert.equal(executeStoreOpsAction({action:"COMPLETE_ETP",batchId:batch.id}).mutated,false);
 }finally{delete process.env.DIGICHOICE_DATA_DIR;resetServerStoreOpsForTest();fs.rmSync(dir,{recursive:true,force:true});}
});

test("stale automatic EOD requests across multiple devices do not close today's BOD or mutate queue",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"digichoice-multidevice-eod-"));
 process.env.DIGICHOICE_DATA_DIR=dir;clearAppsScriptEnv();resetServerStoreOpsForTest();
 try{
  const first=executeStoreOpsAction({action:"BOD_START",staffName:"QA"});
  const fresh=first.state;
  // Tests could run during the genuine closing minute.
  if(getOperationalDateParts().hour===23&&getOperationalDateParts().minute===59)return;
  for(let i=0;i<4;i++){
   const duplicate=executeStoreOpsAction({action:"EOD_RUN",forced:false});
   assert.equal(duplicate.ok,true);
   assert.equal(duplicate.mutated,false);
   assert.equal(duplicate.state.version,fresh.version);
   assert.deepEqual(duplicate.state.dailyOps,fresh.dailyOps);
   assert.deepEqual(duplicate.state.activityHistory,fresh.activityHistory);
  }
  assert.equal(executeStoreOpsAction({action:"EOD_RUN",forced:true}).mutated,true);
 }finally{delete process.env.DIGICHOICE_DATA_DIR;resetServerStoreOpsForTest();fs.rmSync(dir,{recursive:true,force:true});}
});
