import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CartBatch, SohItem } from "@/types/ascg";
import {
  checkAndRunAutoEodServer,
  checkAndRunAutoEodServerAsync,
  ensureStoreOpsHydratedAsync,
  executeStoreOpsAction,
  executeStoreOpsActionAsync,
  getStoreOpsHealthAsync,
  loadMasterBundleServerAsync,
  resetServerStoreOpsForTest,
  resolveKvRestConfig,
  saveMasterBundleServerAsync,
} from "./serverStoreOps";
import { EMPTY_BATCH_CART_STATE, addItemsToBatch, createBatch, setBatchStatus } from "./batchCart";
import { getOperationalDateParts } from "./storeOperations";

function installMockKvFetch(kvStore: Map<string, string>, failMode?: { failGet?: boolean; failSet?: boolean }) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "[]")) as string[];
    const cmd = body[0];
    const key = body[1];
    if (cmd === "SET") {
      if (failMode?.failSet) {
        return new Response(JSON.stringify({ error: "KV write failure" }), { status: 500 });
      }
      kvStore.set(key, body[2]);
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    if (cmd === "GET") {
      if (failMode?.failGet) {
        return new Response(JSON.stringify({ error: "KV read failure" }), { status: 500 });
      }
      return new Response(JSON.stringify({ result: kvStore.get(key) ?? null }), { status: 200 });
    }
    if (cmd === "DEL") {
      kvStore.delete(key);
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "unknown" }), { status: 400 });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = origFetch;
  };
}

test("Server StoreOps BOD_START unlocks cart, REPLACE_BATCHES rejects before BOD and succeeds after BOD", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-ops-test-"));
  process.env.DIGICHOICE_DATA_DIR = tmpDir;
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

test("resolveKvRestConfig, mocked Upstash/Vercel KV REST round-trip persistence, and UPLOAD_PROMO deduplication", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-kv-test-"));
  const kvStore = new Map<string, string>();
  const restoreFetch = installMockKvFetch(kvStore);

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.example.com/";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token-123";
  resetServerStoreOpsForTest();

  try {
    const cfg = resolveKvRestConfig();
    assert.deepEqual(cfg, {
      url: "https://mock-upstash.example.com",
      token: "mock-token-123",
    });

    await executeStoreOpsActionAsync({ action: "BOD_START", staffName: "NADIVA" });
    const promoRes = await executeStoreOpsActionAsync({
      action: "UPLOAD_PROMO",
      activePromos: [
        {
          id: "PRM-1",
          code: "CODE-A",
          title: "Promo Alpha",
          scope: "Accessory",
          promoType: "PWP",
          targetSkus: ["SKU-1"],
          targetKeywords: ["CASE"],
          requiredWithDevice: true,
          discountType: "FIXED",
          discountValue: 100000,
          minTransaction: 0,
          periodLabel: "Promo",
          isActive: true,
        },
        {
          id: "PRM-1-DUP",
          code: "CODE-A",
          title: "Promo Alpha",
          scope: "Accessory",
          promoType: "PWP",
          targetSkus: ["SKU-1"],
          targetKeywords: ["CASE"],
          requiredWithDevice: true,
          discountType: "FIXED",
          discountValue: 100000,
          minTransaction: 0,
          periodLabel: "Promo",
          isActive: true,
        },
      ],
    });
    assert.equal(promoRes.state.activePromos.length, 1);
    assert.equal(promoRes.storageBackend, "kv");

    const bundleSave = await saveMasterBundleServerAsync({
      devices: [{ Device_ID: "DEV-KV", SAP_Article: "APP-KV", Model_Varian: "iPhone 17 Pro" }],
    });
    assert.equal(bundleSave.ok, true);

    const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-kv-cold-"));
    process.env.DIGICHOICE_DATA_DIR = coldDir;
    resetServerStoreOpsForTest();

    const hydratedOps = await ensureStoreOpsHydratedAsync();
    assert.equal(hydratedOps.dailyOps.bodStartedBy, "NADIVA");
    assert.equal(hydratedOps.activePromos.length, 1);

    const hydratedBundle = await loadMasterBundleServerAsync();
    assert.equal(hydratedBundle.ok, true);
    assert.ok(hydratedBundle.bundle);
    assert.equal(
      (hydratedBundle.bundle.devices as Array<{ Device_ID: string }>)[0].Device_ID,
      "DEV-KV"
    );

    const health = await getStoreOpsHealthAsync();
    assert.equal(health.ok, true);
    assert.equal(health.kvConfigured, true);
    assert.equal(health.kvReachable, true);
    assert.equal(health.bodActiveToday, true);
    assert.equal(health.storageBackend, "kv");
    assert.equal("token" in health, false);

    fs.rmSync(coldDir, { recursive: true, force: true });
  } finally {
    restoreFetch();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Multi-instance KV sync preserves 850+ SOH SKUs, 3 Finish batches (no phantom WIJAYA), and monotonic BOD across devices A/B/C", async () => {
  const kvStore = new Map<string, string>();
  const restoreFetch = installMockKvFetch(kvStore);

  process.env.VERCEL = "1";
  process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.example.com";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token-multi";
  resetServerStoreOpsForTest();

  try {
    // Instance A uploads 850 SOH SKUs
    const soh850: SohItem[] = Array.from({ length: 850 }, (_, idx) => ({
      sku: `APP-SOH-${String(idx + 1).padStart(4, "0")}`,
      productName: `iPhone Test ${idx + 1}`,
      itemType: "Device",
      category: "iPhone",
      lob: "iPhone",
      brand: "Apple",
      onHandQty: 3,
      unitPrice: 15_000_000,
    }));

    const uploadRes = await executeStoreOpsActionAsync({
      action: "UPLOAD_SOH",
      sohItems: soh850,
    });
    assert.equal(uploadRes.ok, true);
    assert.equal(uploadRes.state.sohItems.length, 850);

    // Instance A executes BOD and finishes 3 batches for NADIVA, ARIF, CITRA (NO WIJAYA)
    const bodA = await executeStoreOpsActionAsync({
      action: "BOD_START",
      staffName: "NADIVA",
    });
    assert.equal(bodA.ok, true);
    const todayKey = getOperationalDateParts().dateKey;
    assert.equal(bodA.state.dailyOps.bodCompletedDate, todayKey);

    let cartState = EMPTY_BATCH_CART_STATE;
    const staffNames = ["NADIVA", "ARIF", "CITRA"];
    for (let i = 0; i < staffNames.length; i += 1) {
      const staff = staffNames[i];
      const created = createBatch(cartState, { staffName: staff });
      cartState = addItemsToBatch(created.state, created.batch.id, [
        {
          id: `D-${i}`,
          sku: soh850[i].sku,
          name: soh850[i].productName,
          category: "Device",
          price: 15_000_000,
          qty: 1,
        },
      ]);
      cartState = setBatchStatus(cartState, created.batch.id, "Finish");
    }

    const batchRes = await executeStoreOpsActionAsync({
      action: "REPLACE_BATCHES",
      batches: cartState.batches as CartBatch[],
      nextBatchNumber: cartState.nextBatchNumber,
    });
    assert.equal(batchRes.ok, true);

    const eodA = await executeStoreOpsActionAsync({ action: "EOD_RUN", forced: true });
    assert.equal(eodA.ok, true);
    // Start BOD again on instance A to verify multi-device BOD sync
    await executeStoreOpsActionAsync({ action: "BOD_START", staffName: "ARIF" });

    // Instance B (cold start) reads from KV
    resetServerStoreOpsForTest();
    const stateB = await checkAndRunAutoEodServerAsync();
    assert.equal(stateB.ok, true);
    assert.equal(stateB.state.sohItems.length, 850);
    assert.equal(stateB.state.dailyOps.bodCompletedDate, todayKey);
    assert.equal(stateB.state.dailyOps.bodStartedBy, "ARIF");
    assert.equal(stateB.state.activityHistory.length, 1);
    const snapshots = stateB.state.activityHistory[0].batchSnapshots;
    assert.equal(snapshots.length, 3);
    assert.equal(
      snapshots.some((s) => s.staffName.toUpperCase().includes("WIJAYA")),
      false
    );

    // Instance C (cold start) also sees BOD complete today
    resetServerStoreOpsForTest();
    const stateC = await checkAndRunAutoEodServerAsync();
    assert.equal(stateC.ok, true);
    assert.equal(stateC.state.dailyOps.bodCompletedDate, todayKey);
    assert.equal(stateC.state.sohItems.length, 850);
  } finally {
    restoreFetch();
    delete process.env.VERCEL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    resetServerStoreOpsForTest();
  }
});

test("Production mode without KV or with KV failure returns HTTP 503 and never silently succeeds", async () => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.DIGICHOICE_DATA_DIR;
  process.env.VERCEL = "1";
  resetServerStoreOpsForTest();

  try {
    const unconfiguredGet = await checkAndRunAutoEodServerAsync();
    assert.equal(unconfiguredGet.ok, false);
    assert.equal(unconfiguredGet.statusCode, 503);
    assert.equal(unconfiguredGet.storageBackend, "unconfigured");

    const unconfiguredBod = await executeStoreOpsActionAsync({
      action: "BOD_START",
      staffName: "NADIVA",
    });
    assert.equal(unconfiguredBod.ok, false);
    assert.equal(unconfiguredBod.statusCode, 503);
    assert.equal(unconfiguredBod.storageBackend, "unconfigured");

    // Configure KV but simulate write error -> must return 503 kv_error
    process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.example.com";
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token-err";
    const kvStore = new Map<string, string>();
    const restoreFetch = installMockKvFetch(kvStore, { failSet: true });
    try {
      const errBod = await executeStoreOpsActionAsync({
        action: "BOD_START",
        staffName: "NADIVA",
      });
      assert.equal(errBod.ok, false);
      assert.equal(errBod.statusCode, 503);
      assert.equal(errBod.storageBackend, "kv_error");
    } finally {
      restoreFetch();
    }
  } finally {
    delete process.env.VERCEL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    resetServerStoreOpsForTest();
  }
});

test("Large master-bundle (>1.5 MB) round-trips intact via gzip + multi-key chunking in KV", async () => {
  const kvStore = new Map<string, string>();
  const restoreFetch = installMockKvFetch(kvStore);

  process.env.VERCEL = "1";
  process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.example.com";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token-big";
  resetServerStoreOpsForTest();

  try {
    // Generate >1.5 MB payload with incompressible segments to force gzip + multi-key chunking
    const { randomBytes } = await import("node:crypto");
    const devices = Array.from({ length: 4500 }, (_, i) => ({
      Device_ID: `DEV-${i}`,
      SAP_Article: `APP-${i}`,
      Model_Varian: `iPhone 17 Pro Max Variant ${i}`,
      Key_Notes: randomBytes(200).toString("base64"),
    }));
    const rawSize = Buffer.byteLength(JSON.stringify({ devices }), "utf8");
    assert.ok(rawSize > 1_500_000, `Expected >1.5MB payload, got ${rawSize}`);

    const saveRes = await saveMasterBundleServerAsync({ devices });
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.storageBackend, "kv");

    // Verify chunked gzip envelope exists in KV
    const rawManifest = kvStore.get("digichoice:master-bundle:v1") || "";
    assert.ok(rawManifest.includes("gzip-chunks-v1"), `Expected gzip-chunks-v1 manifest, got ${rawManifest.slice(0, 120)}`);
    assert.ok(kvStore.has("digichoice:master-bundle:v1:chunk:0"));
    assert.ok(kvStore.has("digichoice:master-bundle:v1:chunk:1"));

    // Cold-start instance reads back the full bundle intact
    resetServerStoreOpsForTest();
    const loaded = await loadMasterBundleServerAsync();
    assert.equal(loaded.ok, true);
    assert.ok(loaded.bundle);
    const loadedDevices = loaded.bundle.devices as Array<{ Device_ID: string; SAP_Article: string }>;
    assert.equal(loadedDevices.length, 4500);
    assert.equal(loadedDevices[0].Device_ID, "DEV-0");
    assert.equal(loadedDevices[4499].SAP_Article, "APP-4499");
  } finally {
    restoreFetch();
    delete process.env.VERCEL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    resetServerStoreOpsForTest();
  }
});
