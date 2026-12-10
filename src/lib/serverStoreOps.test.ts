import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkAndRunAutoEodServer,
  ensureStoreOpsHydratedAsync,
  executeStoreOpsAction,
  executeStoreOpsActionAsync,
  loadMasterBundleServerAsync,
  resetServerStoreOpsForTest,
  resolveKvRestConfig,
  saveMasterBundleServerAsync,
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

test("resolveKvRestConfig, mocked Upstash/Vercel KV REST round-trip persistence, and UPLOAD_PROMO deduplication", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-kv-test-"));
  const origFetch = globalThis.fetch;
  const kvStore = new Map<string, string>();

  process.env.DIGICHOICE_DATA_DIR = tmpDir;
  process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.example.com/";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token-123";
  resetServerStoreOpsForTest();

  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "[]")) as string[];
    const cmd = body[0];
    const key = body[1];
    if (cmd === "SET") {
      kvStore.set(key, body[2]);
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    if (cmd === "GET") {
      return new Response(JSON.stringify({ result: kvStore.get(key) ?? null }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "unknown" }), { status: 400 });
  }) as typeof fetch;

  try {
    const cfg = resolveKvRestConfig();
    assert.deepEqual(cfg, {
      url: "https://mock-upstash.example.com",
      token: "mock-token-123",
    });

    // Save BOD and duplicated promos via async action -> pushes to mocked KV REST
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

    await saveMasterBundleServerAsync({
      devices: [{ Device_ID: "DEV-KV", SAP_Article: "APP-KV", Model_Varian: "iPhone 17 Pro" }],
    });

    // Simulate cold start on a completely empty local directory; KV REST must hydrate everything
    const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), "digichoice-kv-cold-"));
    process.env.DIGICHOICE_DATA_DIR = coldDir;
    resetServerStoreOpsForTest();

    const hydratedOps = await ensureStoreOpsHydratedAsync();
    assert.equal(hydratedOps.dailyOps.bodStartedBy, "NADIVA");
    assert.equal(hydratedOps.activePromos.length, 1);

    const hydratedBundle = await loadMasterBundleServerAsync();
    assert.ok(hydratedBundle);
    assert.equal((hydratedBundle.devices as Array<{ Device_ID: string }>)[0].Device_ID, "DEV-KV");

    // Warm-container check: another device updates KV directly; warm container MUST pick up higher version
    const currentInKv = JSON.parse(kvStore.get("digichoice:store-ops:v1") || "{}");
    const bumpedVersion = Number(currentInKv.version || 1) + 5;
    kvStore.set(
      "digichoice:store-ops:v1",
      JSON.stringify({
        ...currentInKv,
        version: bumpedVersion,
        masterRevision: Number(currentInKv.masterRevision || 0) + 1,
        dailyOps: {
          ...currentInKv.dailyOps,
          bodStartedBy: "DEVICE-B-BOD",
        },
        updatedAt: new Date(Date.now() + 5000).toISOString(),
      })
    );
    const warmRefreshed = await ensureStoreOpsHydratedAsync();
    assert.equal(warmRefreshed.version, bumpedVersion);
    assert.equal(warmRefreshed.dailyOps.bodStartedBy, "DEVICE-B-BOD");

    // SOH upload increments both version and masterRevision
    const beforeSohRev = warmRefreshed.masterRevision || 0;
    const sohRes = await executeStoreOpsActionAsync({
      action: "UPLOAD_SOH",
      sohItems: [
        {
          sku: "APPM-TEST-1",
          productName: "iPhone Test",
          itemType: "Device",
          category: "iPhone",
          lob: "iPhone",
          brand: "Apple",
          onHandQty: 3,
        },
      ],
    });
    assert.equal(sohRes.ok, true);
    assert.ok((sohRes.state.masterRevision || 0) > beforeSohRev);

    fs.rmSync(coldDir, { recursive: true, force: true });
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.DIGICHOICE_DATA_DIR;
    resetServerStoreOpsForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
