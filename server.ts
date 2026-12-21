import http from "node:http";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";
import {
  checkAndRunAutoEodServer,
  checkAndRunAutoEodServerAsync,
  ensureStoreOpsHydratedAsync,
  executeStoreOpsActionAsync,
  loadMasterBundleServerAsync,
  loadStoreOpsState,
  saveMasterBundleServerAsync,
} from "./src/lib/serverStoreOps";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT || 3000);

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

  await ensureStoreOpsHydratedAsync();
  const wss = new WebSocketServer({ noServer: true });

  const broadcastState = () => {
    const current = loadStoreOpsState();
    const frame = JSON.stringify({
      type: "SYNC_STATE",
      state: current,
    });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(frame);
      }
    });
  };

  const runAutoEodCheck = () => {
    const { triggered } = checkAndRunAutoEodServer();
    if (triggered) {
      broadcastState();
    }
  };

  // Jalankan pengecekan Auto-EOD awal & rutin tiap 30 detik (tepat 23:59 WIB)
  runAutoEodCheck();
  const eodInterval = setInterval(() => {
    runAutoEodCheck();
  }, 30_000);

  wss.on("connection", (ws) => {
    runAutoEodCheck();
    ws.send(JSON.stringify({ type: "SYNC_STATE", state: loadStoreOpsState() }));

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        if (msg?.type === "PING") {
          ws.send(JSON.stringify({ type: "PONG" }));
        } else if (msg?.type === "REQUEST_SYNC") {
          runAutoEodCheck();
          ws.send(JSON.stringify({ type: "SYNC_STATE", state: loadStoreOpsState() }));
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
          let knownVersion = 0;
          try {
            const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
            const rawKnown = parsedUrl.searchParams.get("knownVersion");
            if (rawKnown !== null && rawKnown.trim() !== "") {
              const parsed = Number(rawKnown);
              if (Number.isInteger(parsed) && parsed > 0) {
                knownVersion = parsed;
              }
            }
          } catch {
            knownVersion = 0;
          }

          const result = await checkAndRunAutoEodServerAsync();
          if (result.triggered) broadcastState();
          if (
            result.ok &&
            !result.syncError &&
            knownVersion > 0 &&
            result.state.version === knownVersion
          ) {
            return sendJson(res, result.statusCode, {
              ok: true,
              unchanged: true,
              version: result.state.version,
              masterRevision: Number(result.state.masterRevision || 0),
              updatedAt: result.state.updatedAt,
              storageBackend: result.storageBackend,
              serverNowIso: result.serverNowIso,
            });
          }

          const getSyncErr = result.syncError || result.lastSyncError || result.error;
          return sendJson(res, result.statusCode, {
            ok: result.ok,
            state: result.state,
            storageBackend: result.storageBackend,
            serverNowIso: result.serverNowIso,
            ...(getSyncErr
              ? {
                  error: result.error || getSyncErr,
                  lastSyncError: getSyncErr,
                  syncError: getSyncErr,
                }
              : {}),
          });
        }

        if (req.method === "POST") {
          const body = await readJsonBody(req, 4 * 1024 * 1024);
          const result = await executeStoreOpsActionAsync(body || {});
          if (result.mutated) {
            broadcastState();
          }
          const postSyncErr = result.syncError || result.lastSyncError;
          return sendJson(res, result.statusCode, {
            ok: result.ok,
            state: result.state,
            storageBackend: result.storageBackend,
            serverNowIso: result.serverNowIso,
            ...(result.error ? { error: result.error } : {}),
            ...(postSyncErr
              ? { lastSyncError: postSyncErr, syncError: postSyncErr }
              : {}),
            ...(result.archivedEntry ? { archivedEntry: result.archivedEntry } : {}),
          });
        }
      }

      if (urlPath === "/api/master-bundle" || urlPath === "/api/master-data") {
        if (req.method === "GET") {
          const bundle = await loadMasterBundleServerAsync();
          return sendJson(res, 200, { ok: true, bundle });
        }
        if (req.method === "POST") {
          const body = await readJsonBody(req, 15 * 1024 * 1024);
          const updated = await saveMasterBundleServerAsync(body?.bundle || null);
          broadcastState();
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
