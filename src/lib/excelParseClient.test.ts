import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import type { MasterDevice } from "@/types/ascg";
import {
  ExcelParseCancelledError,
  evaluateSheetsWithWorker,
  parseUploadFileWithWorker,
  type ExcelParseExistingData,
  type ExcelParseProgress,
  type ExcelParseStage,
} from "./excelParseClient";
import { normalizeSkuKeysSync } from "./excelParseCore";

function makeEmptyExistingData(
  overrides: Partial<ExcelParseExistingData> = {}
): ExcelParseExistingData {
  return {
    devices: [],
    accessories: [],
    masterVas: [],
    qoalaTiers: [],
    bankPromos: [],
    bnplProviders: [],
    tradeInDevices: [],
    sohItems: [],
    activePromos: [],
    ...overrides,
  };
}

function buildDeviceWorkbookBuffer(rows: Record<string, unknown>[]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "PRICE LIST APPLE DEVICE");
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer | Uint8Array;
  const view = out instanceof ArrayBuffer ? new Uint8Array(out) : out;
  const ab = new ArrayBuffer(view.byteLength);
  new Uint8Array(ab).set(view);
  return ab;
}

test("parseUploadFileWithWorker chunked async fallback emits staged progress events in order", async () => {
  const buffer = buildDeviceWorkbookBuffer([
    {
      "Infinite Article": "MYWV3ID/A",
      "SAP Article": "880001001",
      SAPDescription: "IPHONE 16 128GB BLACK",
      "Normal Price": 16499000,
      "Promotion Price": 14999000,
    },
    {
      "Infinite Article": "MYWW3ID/A",
      "SAP Article": "880001002",
      SAPDescription: "IPHONE 16 128GB PINK",
      "Normal Price": 16499000,
      "Promotion Price": 15299000,
    },
  ]);

  const stages: ExcelParseStage[] = [];
  const handle = parseUploadFileWithWorker({
    fileName: "pl-device.xlsx",
    buffer,
    targetType: "DEVICES",
    requestedUpdateMode: "replace",
    existingData: makeEmptyExistingData(),
    disableWorker: true,
    onProgress: (p: ExcelParseProgress) => {
      stages.push(p.stage);
    },
  });

  const result = await handle.promise;
  assert.equal(result.usedWorker, false);
  assert.ok(result.normalizedSkuCount >= 2);
  assert.ok(stages.includes("READING_SHEET"));
  assert.ok(stages.includes("NORMALIZING_SKU"));
  assert.ok(stages.includes("MATCHING_MASTER"));
  assert.equal(stages[stages.length - 1], "DONE");

  const firstReading = stages.indexOf("READING_SHEET");
  const firstNorm = stages.indexOf("NORMALIZING_SKU");
  const firstMatch = stages.indexOf("MATCHING_MASTER");
  assert.ok(firstReading < firstNorm);
  assert.ok(firstNorm < firstMatch);
});

test("parseUploadFileWithWorker preserves exact SAP_Article/SKU prices and curated Master attributes (Revisi 12)", async () => {
  const existingDevices: MasterDevice[] = [
    {
      Device_ID: "MYWV3ID/A",
      SAP_Article: "880001001",
      Barcode_EAN: "195949001001",
      Kategori: "iPhone",
      Seri_Keluarga: "iPhone 16",
      Model_Varian: "iPhone 16 128GB Black",
      Segmen_Target: "Base/Entry",
      Storage: "128GB",
      Warna: "Black",
      MSRP_Normal: 16499000,
      Harga_SRP_Promo: 16499000,
      Casing_Compatibility_Tier: "T1",
      Layar_Refresh_Rate: "60Hz OLED",
      Chipset_AI: "A18 Bionic",
      Kamera_Utama: "48MP Fusion",
      Baterai_Port: "USB-C",
      Material: "Aluminum",
      Key_Selling_Points: "Kurasi Toko Black",
    },
    {
      Device_ID: "MYWW3ID/A",
      SAP_Article: "880001002",
      Barcode_EAN: "195949001002",
      Kategori: "iPhone",
      Seri_Keluarga: "iPhone 16",
      Model_Varian: "iPhone 16 128GB Pink",
      Segmen_Target: "Base/Entry",
      Storage: "128GB",
      Warna: "Pink",
      MSRP_Normal: 16499000,
      Harga_SRP_Promo: 16499000,
      Casing_Compatibility_Tier: "T1",
      Layar_Refresh_Rate: "60Hz OLED",
      Chipset_AI: "A18 Bionic",
      Kamera_Utama: "48MP Fusion",
      Baterai_Port: "USB-C",
      Material: "Aluminum",
      Key_Selling_Points: "Kurasi Toko Pink",
    },
  ];

  // Upload hanya mengubah harga SKU 1 dan SKU 2 dengan harga berbeda antarwarna
  const buffer = buildDeviceWorkbookBuffer([
    {
      "Infinite Article": "MYWV3ID/A",
      "SAP Article": "880001001",
      SAPDescription: "IPHONE 16 128GB BLACK",
      "Normal Price": 16499000,
      "Promotion Price": 14999000,
    },
    {
      "Infinite Article": "MYWW3ID/A",
      "SAP Article": "880001002",
      SAPDescription: "IPHONE 16 128GB PINK",
      "Normal Price": 16499000,
      "Promotion Price": 15499000,
    },
  ]);

  const result = await parseUploadFileWithWorker({
    fileName: "pl-device-revisi12.xlsx",
    buffer,
    targetType: "ALL_SHEETS",
    requestedUpdateMode: "merge",
    existingData: makeEmptyExistingData({ devices: existingDevices }),
    disableWorker: true,
  }).promise;

  const updated = result.evalResult?.bundle?.devices || [];
  const black = updated.find((d) => d.SAP_Article === "880001001");
  const pink = updated.find((d) => d.SAP_Article === "880001002");

  assert.ok(black);
  assert.ok(pink);
  assert.equal(black.Harga_SRP_Promo, 14999000);
  assert.equal(pink.Harga_SRP_Promo, 15499000);
  assert.notEqual(black.Harga_SRP_Promo, pink.Harga_SRP_Promo);
  // Atribut kurasi Master tetap terjaga
  assert.equal(black.Chipset_AI, "A18 Bionic");
  assert.equal(black.Key_Selling_Points, "Kurasi Toko Black");
  assert.equal(pink.Key_Selling_Points, "Kurasi Toko Pink");
  assert.equal(pink.Kamera_Utama, "48MP Fusion");
});

test("normalizeSkuKeysSync is non-destructive and counts unique normalized SKUs", () => {
  const rows = [
    { "SAP Article": "880001-001", "Promotion Price": 14999000 },
    { "SAP Article": "880001 001", "Promotion Price": 14999000 },
    { "SAP Article": "880001/002", "Promotion Price": 15499000 },
  ];
  const uniqueCount = normalizeSkuKeysSync([{ name: "Sheet1", rows }]);
  assert.equal(uniqueCount, 2);
  // String SKU asli dan harga tidak boleh dimutasi
  assert.equal(rows[0]["SAP Article"], "880001-001");
  assert.equal(rows[0]["Promotion Price"], 14999000);
  assert.equal(rows[2]["SAP Article"], "880001/002");
  assert.equal(rows[2]["Promotion Price"], 15499000);
});

test("worker.onerror triggers automatic chunked async fallback without losing buffer", async () => {
  const buffer = buildDeviceWorkbookBuffer([
    {
      "Infinite Article": "MYWV3ID/A",
      "SAP Article": "880001001",
      SAPDescription: "IPHONE 16 128GB BLACK",
      "Normal Price": 16499000,
      "Promotion Price": 14999000,
    },
  ]);

  let terminated = false;
  const fakeWorker: {
    onmessage: ((ev: MessageEvent) => void) | null;
    onerror: ((ev: ErrorEvent) => void) | null;
    onmessageerror: ((ev: MessageEvent) => void) | null;
    postMessage: () => void;
    terminate: () => void;
  } = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage() {
      setTimeout(() => {
        fakeWorker.onerror?.({ message: "Worker bootstrap failed" } as ErrorEvent);
      }, 0);
    },
    terminate() {
      terminated = true;
    },
  };

  const result = await parseUploadFileWithWorker({
    fileName: "fallback-test.xlsx",
    buffer,
    targetType: "DEVICES",
    requestedUpdateMode: "replace",
    existingData: makeEmptyExistingData(),
    workerFactory: () => fakeWorker as unknown as Worker,
  }).promise;

  assert.equal(terminated, true);
  assert.equal(result.usedWorker, false);
  assert.ok(result.firstExtract && result.firstExtract.rowCount >= 2);
});

test("worker happy path sends plain serializable payload and terminates on DONE", async () => {
  const buffer = new ArrayBuffer(16);
  let terminated = false;
  let postedMessage: unknown = null;

  const fakeWorker: {
    onmessage: ((ev: MessageEvent) => void) | null;
    onerror: ((ev: ErrorEvent) => void) | null;
    onmessageerror: ((ev: MessageEvent) => void) | null;
    postMessage: (msg: { requestId: string }) => void;
    terminate: () => void;
  } = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage(msg: { requestId: string }) {
      postedMessage = msg;
      // Harus plain serializable object
      assert.equal(typeof msg, "object");
      assert.doesNotThrow(() =>
        JSON.stringify({
          ...(msg as Record<string, unknown>),
          buffer: "<ArrayBuffer>",
        })
      );
      setTimeout(() => {
        fakeWorker.onmessage?.({
          data: {
            requestId: msg.requestId,
            stage: "READING_SHEET",
            percent: 20,
            message: "Reading...",
          },
        } as MessageEvent);
        fakeWorker.onmessage?.({
          data: {
            requestId: msg.requestId,
            stage: "NORMALIZING_SKU",
            percent: 55,
            message: "Normalizing...",
          },
        } as MessageEvent);
        fakeWorker.onmessage?.({
          data: {
            requestId: msg.requestId,
            stage: "MATCHING_MASTER",
            percent: 85,
            message: "Matching...",
          },
        } as MessageEvent);
        fakeWorker.onmessage?.({
          data: {
            requestId: msg.requestId,
            stage: "DONE",
            percent: 100,
            message: "Done",
            result: {
              sheets: [],
              firstExtract: null,
              slotCompatibility: null,
              detectedTypes: [],
              nextMode: "merge",
              evalResult: null,
              normalizedSkuCount: 5,
              usedWorker: true,
            },
          },
        } as MessageEvent);
      }, 0);
    },
    terminate() {
      terminated = true;
    },
  };

  const stages: ExcelParseStage[] = [];
  const res = await parseUploadFileWithWorker({
    fileName: "worker-happy.xlsx",
    buffer,
    targetType: "ALL_SHEETS",
    requestedUpdateMode: "merge",
    existingData: makeEmptyExistingData(),
    workerFactory: () => fakeWorker as unknown as Worker,
    onProgress: (p) => stages.push(p.stage),
  }).promise;

  assert.ok(postedMessage);
  assert.equal(buffer.byteLength, 16); // buffer tidak ter-detach
  assert.equal(terminated, true);
  assert.equal(res.usedWorker, true);
  assert.equal(res.normalizedSkuCount, 5);
  assert.deepEqual(stages, ["READING_SHEET", "NORMALIZING_SKU", "MATCHING_MASTER", "DONE"]);
});

test("cancel terminates active worker immediately and rejects with ExcelParseCancelledError", async () => {
  let terminated = false;
  const fakeWorker = {
    onmessage: null as ((ev: MessageEvent) => void) | null,
    onerror: null as ((ev: ErrorEvent) => void) | null,
    onmessageerror: null as ((ev: MessageEvent) => void) | null,
    postMessage() {
      // sengaja tidak merespons agar bisa dibatalkan
    },
    terminate() {
      terminated = true;
    },
  } as unknown as Worker;

  const handle = parseUploadFileWithWorker({
    fileName: "cancel-test.xlsx",
    buffer: new ArrayBuffer(8),
    targetType: "ALL_SHEETS",
    requestedUpdateMode: "merge",
    existingData: makeEmptyExistingData(),
    workerFactory: () => fakeWorker,
  });

  handle.cancel();
  assert.equal(terminated, true);
  await assert.rejects(handle.promise, ExcelParseCancelledError);
});

test("evaluateSheetsWithWorker supports mode re-evaluation via chunked async fallback", async () => {
  const rows = [
    {
      SKU: "880001001",
      "Nama Produk Lengkap": "iPhone 16 128GB Black",
      "On Hand": 3,
    },
  ];
  const res = await evaluateSheetsWithWorker({
    sheets: [{ name: "SOH Toko", rows }],
    firstExtract: null,
    targetType: "SOH",
    requestedUpdateMode: "replace",
    existingData: makeEmptyExistingData(),
    disableWorker: true,
  }).promise;

  assert.equal(res.usedWorker, false);
  assert.equal(res.nextMode, "replace");
  assert.equal(res.normalizedSkuCount, 1);
  assert.ok(res.evalResult?.bundle?.sohItems?.length);
});
