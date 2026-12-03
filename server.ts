import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";
import type {
  ActivePromoRule,
  CartBatch,
  SharedStoreOpsPayload,
  SohItem,
} from "./src/types/ascg";
import { STAFF_PRESETS, normalizeStoredBatchState } from "./src/lib/batchCart";
import { SEED_ACTIVE_PROMOS } from "./src/lib/promoEngine";
import {
  INITIAL_DAILY_OPS,
  executeBod,
  executeEodArchiveAndReset,
  isCartLockedByBod,
  reconcileSohWithBatchTransitions,
  shouldTriggerAutoEod,
} from "./src/lib/storeOperations";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT || 3000);

const DATA_DIR = path.join(process.cwd(), ".data");
const STORE_OPS_FILE = path.join(DATA_DIR, "store-ops.json");
const MASTER_BUNDLE_FILE = path.join(DATA_DIR, "master-bundle.json");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function createInitialState(): SharedStoreOpsPayload {
  return {
    version: 1,
    batches: [],
    nextBatchNumber: 1,
    dailyOps: { ...INITIAL_DAILY_OPS },
    activityHistory: [],
    sohItems: [],
    sohDeductionLogs: [],
    activePromos: [...SEED_ACTIVE_PROMOS],
    staffPresets: [...STAFF_PRESETS],
    sohExplicitlyCleared: false,
    promoExplicitlyCleared: false,
    masterRevision: 0,
    updatedAt: new Date().toISOString(),
  };
}

function loadStoreOpsState(): SharedStoreOpsPayload {
  ensureDataDir();
  if (!fs.existsSync(STORE_OPS_FILE)) {
    const init = createInitialState();
    saveStoreOpsState(init);
    return init;
  }
  try {
    const raw = fs.readFileSync(STORE_OPS_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<SharedStoreOpsPayload>;
    const normalizedBatches = normalizeStoredBatchState({
      batches: parsed.batches || [],
      nextBatchNumber: parsed.nextBatchNumber || 1,
    });
    const promoCleared = Boolean(parsed.promoExplicitlyCleared);
    return {
      version: Math.max(1, Number(parsed.version || 1)),
      batches: normalizedBatches.batches,
      nextBatchNumber: normalizedBatches.nextBatchNumber,
      dailyOps: parsed.dailyOps
        ? { ...INITIAL_DAILY_OPS, ...parsed.dailyOps }
        : { ...INITIAL_DAILY_OPS },
      activityHistory: Array.isArray(parsed.activityHistory)
        ? parsed.activityHistory
        : [],
      sohItems: Array.isArray(parsed.sohItems) ? parsed.sohItems : [],
      sohDeductionLogs: Array.isArray(parsed.sohDeductionLogs)
        ? parsed.sohDeductionLogs
        : [],
      activePromos: Array.isArray(parsed.activePromos)
        ? parsed.activePromos
        : promoCleared
        ? []
        : [...SEED_ACTIVE_PROMOS],
      staffPresets: (() => {
        const cleaned = (Array.isArray(parsed.staffPresets) ? parsed.staffPresets : []).filter(
          (x) => typeof x === "string" && /[A-Za-z]/.test(x) && !/^\d+$/.test(x.trim())
        );
        return cleaned.length > 0 ? cleaned : [...STAFF_PRESETS];
      })(),
      sohExplicitlyCleared: Boolean(parsed.sohExplicitlyCleared),
      promoExplicitlyCleared: promoCleared,
      masterRevision: Number(parsed.masterRevision || 0),
      updatedAt: String(parsed.updatedAt || new Date().toISOString()),
    };
  } catch (err) {
    console.warn("[store-ops] Failed reading persisted state, initializing fresh:", err);
    return createInitialState();
  }
}

function saveStoreOpsState(state: SharedStoreOpsPayload) {
  ensureDataDir();
  const tmpFile = `${STORE_OPS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmpFile, STORE_OPS_FILE);
}

function readJsonBody(req: http.IncomingMessage, maxBytes: number): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

async function main() {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  let storeState = loadStoreOpsState();
  const wss = new WebSocketServer({ noServer: true });

  const broadcastState = () => {
    const frame = JSON.stringify({
      type: "SYNC_STATE",
      state: storeState,
    });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(frame);
      }
    });
  };

  const commitState = (nextState: SharedStoreOpsPayload, broadcast = true) => {
    storeState = {
      ...nextState,
      version: storeState.version + 1,
      updatedAt: new Date().toISOString(),
    };
    saveStoreOpsState(storeState);
    if (broadcast) {
      broadcastState();
    }
    return storeState;
  };

  const checkAndRunAutoEod = (): boolean => {
    const now = new Date();
    if (!shouldTriggerAutoEod(storeState.dailyOps, storeState.batches, now)) {
      return false;
    }
    const eod = executeEodArchiveAndReset({
      dailyOps: storeState.dailyOps,
      batches: storeState.batches,
      activityHistory: storeState.activityHistory,
      now,
      forced: false,
    });
    commitState(
      {
        ...storeState,
        dailyOps: eod.dailyOps,
        batches: eod.batches,
        nextBatchNumber: eod.nextBatchNumber,
        activityHistory: eod.activityHistory,
      },
      true
    );
    return true;
  };

  // Jalankan pengecekan Auto-EOD awal & rutin tiap 30 detik (tepat 23:59 WIB)
  checkAndRunAutoEod();
  const eodInterval = setInterval(() => {
    checkAndRunAutoEod();
  }, 30_000);

  wss.on("connection", (ws) => {
    checkAndRunAutoEod();
    ws.send(JSON.stringify({ type: "SYNC_STATE", state: storeState }));

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        if (msg?.type === "PING") {
          ws.send(JSON.stringify({ type: "PONG" }));
        } else if (msg?.type === "REQUEST_SYNC") {
          checkAndRunAutoEod();
          ws.send(JSON.stringify({ type: "SYNC_STATE", state: storeState }));
        }
      } catch {
        // ignore malformed ws frame
      }
    });
  });

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    try {
      if (urlPath === "/api/store-ops") {
        if (req.method === "GET") {
          checkAndRunAutoEod();
          return sendJson(res, 200, { ok: true, state: storeState });
        }

        if (req.method === "POST") {
          checkAndRunAutoEod();
          const body = await readJsonBody(req, 4 * 1024 * 1024);
          const action = String(body?.action || "");

          if (action === "BOD_START") {
            const staffName = String(body?.staffName || "Supervisor / Staf Toko");
            const nextDaily = executeBod(storeState.dailyOps, staffName);
            const updated = commitState({ ...storeState, dailyOps: nextDaily });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "EOD_RUN") {
            const eod = executeEodArchiveAndReset({
              dailyOps: storeState.dailyOps,
              batches: storeState.batches,
              activityHistory: storeState.activityHistory,
              forced: Boolean(body?.forced),
            });
            const updated = commitState({
              ...storeState,
              dailyOps: eod.dailyOps,
              batches: eod.batches,
              nextBatchNumber: eod.nextBatchNumber,
              activityHistory: eod.activityHistory,
            });
            return sendJson(res, 200, {
              ok: true,
              state: updated,
              archivedEntry: eod.archivedEntry,
            });
          }

          if (action === "REPLACE_BATCHES") {
            const incomingBatches = Array.isArray(body?.batches)
              ? (body.batches as CartBatch[])
              : [];
            if (isCartLockedByBod(storeState.dailyOps) && incomingBatches.length > 0) {
              return sendJson(res, 409, {
                ok: false,
                error: "Keranjang terkunci sebelum Begin of Day (BOD) dijalankan hari ini.",
                state: storeState,
              });
            }

            const normalized = normalizeStoredBatchState({
              batches: incomingBatches,
              nextBatchNumber: Number(body?.nextBatchNumber || storeState.nextBatchNumber),
            });

            const reconciled = reconcileSohWithBatchTransitions({
              prevBatches: storeState.batches,
              nextBatches: normalized.batches,
              sohItems: storeState.sohItems,
              sohDeductionLogs: storeState.sohDeductionLogs,
            });

            const updated = commitState({
              ...storeState,
              batches: normalized.batches,
              nextBatchNumber: normalized.nextBatchNumber,
              sohItems: reconciled.sohItems,
              sohDeductionLogs: reconciled.sohDeductionLogs,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "SEED_DEFAULT_SOH") {
            if (storeState.sohItems.length === 0 && !storeState.sohExplicitlyCleared) {
              const incomingSoh = Array.isArray(body?.sohItems)
                ? (body.sohItems as SohItem[])
                : [];
              if (incomingSoh.length > 0) {
                const updated = commitState({
                  ...storeState,
                  sohItems: incomingSoh,
                });
                return sendJson(res, 200, { ok: true, state: updated });
              }
            }
            return sendJson(res, 200, { ok: true, state: storeState });
          }

          if (action === "UPLOAD_SOH") {
            const incomingSoh = Array.isArray(body?.sohItems)
              ? (body.sohItems as SohItem[])
              : [];
            const updated = commitState({
              ...storeState,
              sohItems: incomingSoh,
              sohExplicitlyCleared: false,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "CLEAR_SOH") {
            const updated = commitState({
              ...storeState,
              sohItems: [],
              sohExplicitlyCleared: true,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "UPLOAD_PROMO") {
            const incomingPromos = Array.isArray(body?.activePromos)
              ? (body.activePromos as ActivePromoRule[])
              : [];
            const updated = commitState({
              ...storeState,
              activePromos: incomingPromos,
              promoExplicitlyCleared: false,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "CLEAR_PROMO") {
            const updated = commitState({
              ...storeState,
              activePromos: [],
              promoExplicitlyCleared: true,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "TOGGLE_PROMO") {
            const targetId = String(body?.id || "");
            const nextPromos = storeState.activePromos.map((p) =>
              p.id === targetId ? { ...p, isActive: !p.isActive } : p
            );
            const updated = commitState({
              ...storeState,
              activePromos: nextPromos,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          if (action === "UPDATE_STAFF_PRESETS") {
            const presets = Array.isArray(body?.staffPresets)
              ? body.staffPresets
                  .map((x: unknown) => String(x).trim())
                  .filter((x) => Boolean(x) && /[A-Za-z]/.test(x) && !/^\d+$/.test(x))
              : [];
            if (presets.length > 0) {
              const updated = commitState({
                ...storeState,
                staffPresets: presets,
              });
              return sendJson(res, 200, { ok: true, state: updated });
            }
            return sendJson(res, 200, { ok: true, state: storeState });
          }

          if (action === "NOTIFY_MASTER_UPDATE") {
            const updated = commitState({
              ...storeState,
              masterRevision: (storeState.masterRevision || 0) + 1,
            });
            return sendJson(res, 200, { ok: true, state: updated });
          }

          return sendJson(res, 400, { ok: false, error: `Unknown action: ${action}` });
        }
      }

      if (urlPath === "/api/master-bundle") {
        if (req.method === "GET") {
          ensureDataDir();
          if (!fs.existsSync(MASTER_BUNDLE_FILE)) {
            return sendJson(res, 200, { ok: true, bundle: null });
          }
          const raw = fs.readFileSync(MASTER_BUNDLE_FILE, "utf8");
          return sendJson(res, 200, { ok: true, bundle: JSON.parse(raw) });
        }
        if (req.method === "POST") {
          const body = await readJsonBody(req, 15 * 1024 * 1024);
          ensureDataDir();
          const tmp = `${MASTER_BUNDLE_FILE}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(body?.bundle || null), "utf8");
          fs.renameSync(tmp, MASTER_BUNDLE_FILE);
          const updated = commitState({
            ...storeState,
            masterRevision: (storeState.masterRevision || 0) + 1,
          });
          return sendJson(res, 200, { ok: true, state: updated });
        }
      }

      await handle(req, res);
    } catch (err) {
      console.error("[server] Error handling request:", err);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: "Internal server error" });
      }
    }
  });

  server.on("upgrade", (req, socket, head) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/ws/sync") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
      return;
    }

    try {
      const upgradeHandler = app.getUpgradeHandler?.();
      if (upgradeHandler) {
        upgradeHandler(req, socket, head);
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  server.on("close", () => {
    clearInterval(eodInterval);
  });

  server.listen(port, hostname, () => {
    console.log(`> DIGI CHOICE Real-Time Server ready on http://${hostname}:${port}`);
  });
}

main().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
