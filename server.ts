import http from "node:http";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";
import {
  isSameOriginHeaders,
  canExecuteStoreOpsAction,
  loadServerStaffDirectory,
  verifyStaffSessionFromCookieHeader,
} from "./src/lib/serverStaffAuth";
import {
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

function headerValue(raw: string | string[] | undefined): string | null {
  if (Array.isArray(raw)) return raw[0] ?? null;
  return typeof raw === "string" ? raw : null;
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

function authenticateNodeRequest(
  req: http.IncomingMessage,
  options?: { requiredRole?: "STAFF" | "SPV"; checkOrigin?: boolean }
) {
  const method = String(req.method || "GET").toUpperCase();
  const shouldCheckOrigin =
    options?.checkOrigin ?? (method !== "GET" && method !== "HEAD" && method !== "OPTIONS");

  if (
    shouldCheckOrigin &&
    !isSameOriginHeaders({
      origin: headerValue(req.headers.origin),
      host: headerValue(req.headers.host),
      xForwardedHost: headerValue(req.headers["x-forwarded-host"]),
    })
  ) {
    return {
      ok: false as const,
      statusCode: 403 as const,
      code: "FORBIDDEN_ORIGIN",
      error: "Origin request tidak valid.",
    };
  }

  return verifyStaffSessionFromCookieHeader({
    cookieHeader: headerValue(req.headers.cookie),
    dailyOps: loadStoreOpsState().dailyOps,
    requiredRole: options?.requiredRole,
  });
}

async function main() {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  await ensureStoreOpsHydratedAsync();
  const wss = new WebSocketServer({ noServer: true });
  const wsCookies = new WeakMap<WebSocket, string | null>();
  let autoEodInFlight: Promise<void> | null = null;

  const broadcastState = () => {
    const current = loadStoreOpsState();
    const frame = JSON.stringify({
      type: "SYNC_STATE",
      state: current,
    });
    wss.clients.forEach((client) => {
      if (client.readyState !== WebSocket.OPEN) return;
      const cookieHeader = wsCookies.get(client);
      const auth = verifyStaffSessionFromCookieHeader({
        cookieHeader,
        dailyOps: current.dailyOps,
      });
      if (!auth.ok) {
        client.close(4401, "Session expired");
        return;
      }
      client.send(frame);
    });
  };

  const runAutoEodCheckAsync = (): Promise<void> => {
    if (autoEodInFlight) return autoEodInFlight;
    autoEodInFlight = (async () => {
      try {
        const { triggered } = await checkAndRunAutoEodServerAsync();
        if (triggered) {
          broadcastState();
        }
      } catch (err) {
        console.error("[server] Auto-EOD async check failed:", err);
      } finally {
        autoEodInFlight = null;
      }
    })();
    return autoEodInFlight;
  };

  // Jalankan pengecekan Auto-EOD awal & rutin tiap 30 detik melalui antrian async Apps Script
  void runAutoEodCheckAsync();
  const eodInterval = setInterval(() => {
    void runAutoEodCheckAsync();
  }, 30_000);

  wss.on("connection", (ws, req) => {
    wsCookies.set(ws, headerValue(req.headers.cookie));
    void runAutoEodCheckAsync();
    ws.send(JSON.stringify({ type: "SYNC_STATE", state: loadStoreOpsState() }));

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        if (msg?.type === "PING") {
          ws.send(JSON.stringify({ type: "PONG" }));
        } else if (msg?.type === "REQUEST_SYNC") {
          const auth = verifyStaffSessionFromCookieHeader({
            cookieHeader: wsCookies.get(ws),
            dailyOps: loadStoreOpsState().dailyOps,
          });
          if (!auth.ok) {
            ws.close(4401, "Session expired");
            return;
          }
          void runAutoEodCheckAsync().then(() => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const recheck = verifyStaffSessionFromCookieHeader({
              cookieHeader: wsCookies.get(ws),
              dailyOps: loadStoreOpsState().dailyOps,
            });
            if (!recheck.ok) {
              ws.close(4401, "Session expired");
              return;
            }
            ws.send(JSON.stringify({ type: "SYNC_STATE", state: loadStoreOpsState() }));
          });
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
          const auth = authenticateNodeRequest(req, { checkOrigin: false });
          if (!auth.ok) {
            return sendJson(res, auth.statusCode, {
              ok: false,
              code: auth.code,
              error: auth.error,
            });
          }

          let knownVersion = 0;
          try {
            const parsedUrl = new URL(
              req.url || "/",
              `http://${req.headers.host || "localhost"}`
            );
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
          const auth = authenticateNodeRequest(req);
          if (!auth.ok) {
            return sendJson(res, auth.statusCode, {
              ok: false,
              code: auth.code,
              error: auth.error,
            });
          }

          const directory = await loadServerStaffDirectory(false);
          const current = directory.find(item => item.nik === auth.user.nik && item.status === "Active");
          if (!current) return sendJson(res,401,{ok:false,code:"UNAUTHORIZED",error:"Sesi tidak aktif."});
          const body = await readJsonBody(req, 4 * 1024 * 1024);
          if (!canExecuteStoreOpsAction(current.role,body?.action)) {
            return sendJson(res, 403, {
              ok: false,
              code: "FORBIDDEN_ROLE",
              error: "Akun tidak memiliki akses untuk aksi ini.",
            });
          }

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

      if (urlPath === "/api/master-bundle") return await handle(req,res);
      if (urlPath === "/api/master-data") {
        if (req.method === "GET") {
          const auth = authenticateNodeRequest(req, { checkOrigin: false });
          if (!auth.ok) {
            return sendJson(res, auth.statusCode, {
              ok: false,
              code: auth.code,
              error: auth.error,
            });
          }
          const result = await loadMasterBundleServerAsync();
          return sendJson(res, result.statusCode, {
            ok: result.ok,
            bundle: result.bundle,
            storageBackend: result.storageBackend,
            serverNowIso: result.serverNowIso,
            ...(result.error ? { error: result.error } : {}),
          });
        }
        if (req.method === "POST") {
          const auth = authenticateNodeRequest(req, { requiredRole: "SPV" });
          if (!auth.ok) {
            return sendJson(res, auth.statusCode, {
              ok: false,
              code: auth.code,
              error: auth.error,
            });
          }
          const directory = await loadServerStaffDirectory(false);
          const current = directory.find(item=>item.nik===auth.user.nik && item.status==="Active" && item.role==="SPV");
          if(!current)return sendJson(res,403,{ok:false,code:"FORBIDDEN_ROLE",error:"Aksi ini khusus SPV."});
          const body = await readJsonBody(req, 15 * 1024 * 1024);
          const result = await saveMasterBundleServerAsync(body?.bundle || null);
          if (result.ok && result.mutated) {
            broadcastState();
          }
          const syncErr = result.syncError || result.lastSyncError;
          return sendJson(res, result.statusCode, {
            ok: result.ok,
            state: result.state,
            storageBackend: result.storageBackend,
            serverNowIso: result.serverNowIso,
            ...(result.error ? { error: result.error } : {}),
            ...(syncErr ? { lastSyncError: syncErr, syncError: syncErr } : {}),
          });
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
      const auth = verifyStaffSessionFromCookieHeader({
        cookieHeader: headerValue(req.headers.cookie),
        dailyOps: loadStoreOpsState().dailyOps,
      });
      if (!auth.ok) {
        const statusText = auth.statusCode === 500 ? "Internal Server Error" : "Unauthorized";
        socket.write(`HTTP/1.1 ${auth.statusCode} ${statusText}\r\nConnection: close\r\n\r\n`);
        socket.destroy();
        return;
      }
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
