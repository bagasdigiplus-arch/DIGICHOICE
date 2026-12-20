import type {
  ActivePromoRule,
  CartBatch,
  SharedStoreOpsPayload,
  SohItem,
  StorageBackend,
} from "@/types/ascg";

export type SyncActionResponse = {
  ok: boolean;
  statusCode?: number;
  storageBackend?: StorageBackend;
  serverNowIso?: string;
  state?: SharedStoreOpsPayload;
  error?: string;
};

export interface SyncStatusInfo {
  connected: boolean;
  storageBackend: StorageBackend | null;
  lastSyncError: string | null;
  lastSyncedAt: string | null;
}

export interface StoreOpsSnapshotResult {
  ok: boolean;
  statusCode: number;
  storageBackend?: StorageBackend;
  serverNowIso?: string;
  state?: SharedStoreOpsPayload;
  error?: string;
}

// Track in-flight write mutations so 3-second polling cannot race writes.
let activeMutationCount = 0;

export function getActiveMutationCount(): number {
  return activeMutationCount;
}

async function runTrackedMutation<T>(fn: () => Promise<T>): Promise<T> {
  activeMutationCount += 1;
  try {
    return await fn();
  } finally {
    activeMutationCount = Math.max(0, activeMutationCount - 1);
  }
}

export async function fetchStoreOpsSnapshotDetailed(): Promise<StoreOpsSnapshotResult> {
  try {
    const res = await fetch("/api/store-ops", {
      method: "GET",
      cache: "no-store",
      headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
    });
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return {
        ok: false,
        statusCode: res.status,
        storageBackend: "kv_error",
        error: `Endpoint /api/store-ops mengembalikan HTTP ${res.status} (${
          res.statusText || "non-JSON"
        })`,
      };
    }
    const data = (await res.json()) as SyncActionResponse;
    if (!res.ok || !data?.ok || !data.state) {
      return {
        ok: false,
        statusCode: res.status,
        storageBackend: data?.storageBackend || "kv_error",
        serverNowIso: data?.serverNowIso,
        error: data?.error || `HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      statusCode: res.status,
      storageBackend: data.storageBackend,
      serverNowIso: data.serverNowIso,
      state: data.state,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      error: err instanceof Error ? err.message : "Koneksi jaringan ke server gagal",
    };
  }
}

export async function fetchStoreOpsSnapshot(): Promise<SharedStoreOpsPayload | null> {
  const result = await fetchStoreOpsSnapshotDetailed();
  return result.ok && result.state ? result.state : null;
}

export async function postStoreOpsAction(
  payload: Record<string, unknown>
): Promise<SyncActionResponse> {
  return runTrackedMutation(async () => {
    try {
      const res = await fetch("/api/store-ops", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        body: JSON.stringify(payload),
      });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return {
          ok: false,
          statusCode: res.status,
          storageBackend: "kv_error",
          error: `Endpoint /api/store-ops mengembalikan HTTP ${res.status} (${
            res.statusText || "non-JSON"
          })`,
        };
      }
      const data = (await res.json()) as SyncActionResponse;
      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          statusCode: res.status,
          storageBackend: data.storageBackend,
          serverNowIso: data.serverNowIso,
          state: data.state,
          error: data.error || `HTTP ${res.status}`,
        };
      }
      return {
        ...data,
        ok: true,
        statusCode: res.status,
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: 0,
        error: err instanceof Error ? err.message : "Network error",
      };
    }
  });
}

export async function fetchSyncedMasterBundle(): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch("/api/master-bundle", {
      cache: "no-store",
      headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) return null;
    const data = await res.json();
    return data?.ok && data.bundle ? data.bundle : null;
  } catch {
    return null;
  }
}

export async function publishSyncedMasterBundle(
  bundle: Record<string, unknown>
): Promise<SyncActionResponse> {
  return runTrackedMutation(async () => {
    try {
      const res = await fetch("/api/master-bundle", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        body: JSON.stringify({ bundle }),
      });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return {
          ok: false,
          statusCode: res.status,
          storageBackend: "kv_error",
          error: `Endpoint /api/master-bundle mengembalikan HTTP ${res.status} (${
            res.statusText || "non-JSON"
          })`,
        };
      }
      const data = (await res.json()) as SyncActionResponse;
      return {
        ok: res.ok && data?.ok !== false,
        statusCode: res.status,
        storageBackend: data?.storageBackend,
        serverNowIso: data?.serverNowIso,
        state: data?.state,
        error: data?.error || (!res.ok ? `HTTP ${res.status}` : undefined),
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: 0,
        error: err instanceof Error ? err.message : "Network error",
      };
    }
  });
}

export function subscribeStoreOpsRealtime(params: {
  onState: (state: SharedStoreOpsPayload, meta?: SyncStatusInfo) => void;
  onStatusChange?: (connected: boolean) => void;
  onSyncStatus?: (status: SyncStatusInfo) => void;
}): () => void {
  if (typeof window === "undefined") return () => {};

  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pollFallbackTimer: ReturnType<typeof setInterval> | null = null;
  let retryDelay = 1000;
  let consecutiveWsFailures = 0;
  let wsEverConnected = false;
  let pollSeq = 0;

  let currentStatus: SyncStatusInfo = {
    connected: false,
    storageBackend: null,
    lastSyncError: null,
    lastSyncedAt: null,
  };

  const emitStatus = (patch: Partial<SyncStatusInfo>) => {
    currentStatus = { ...currentStatus, ...patch };
    params.onStatusChange?.(currentStatus.connected);
    params.onSyncStatus?.(currentStatus);
  };

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (pollFallbackTimer) {
      clearInterval(pollFallbackTimer);
      pollFallbackTimer = null;
    }
  };

  const performHttpSync = () => {
    if (closed) return;
    // Pause HTTP polling while write mutations are in flight to prevent stale overwrite races.
    if (activeMutationCount > 0) return;

    const mySeq = ++pollSeq;
    const mutationSnapshot = activeMutationCount;
    void fetchStoreOpsSnapshotDetailed().then((result) => {
      if (closed || mySeq !== pollSeq) return;
      if (activeMutationCount > 0 || mutationSnapshot !== activeMutationCount) return;

      if (result.ok && result.state) {
        const nextStatus: SyncStatusInfo = {
          connected: true,
          storageBackend: result.storageBackend ?? currentStatus.storageBackend,
          lastSyncError: null,
          lastSyncedAt: result.serverNowIso || new Date().toISOString(),
        };
        emitStatus(nextStatus);
        params.onState(result.state, nextStatus);
      } else {
        emitStatus({
          connected: false,
          storageBackend: result.storageBackend ?? currentStatus.storageBackend,
          lastSyncError: result.error || `Gagal sinkronisasi server (HTTP ${result.statusCode})`,
        });
      }
    });
  };

  const connect = () => {
    if (closed) return;
    if (!wsEverConnected && consecutiveWsFailures >= 2) {
      return;
    }
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/sync`;

    let openedThisSocket = false;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      consecutiveWsFailures += 1;
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (closed) {
        try {
          ws?.close();
        } catch {}
        return;
      }
      openedThisSocket = true;
      wsEverConnected = true;
      consecutiveWsFailures = 0;
      retryDelay = 1000;
      emitStatus({ connected: true, lastSyncError: null });
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "PING" }));
        }
      }, 20_000);
    };

    ws.onmessage = (evt) => {
      try {
        if (activeMutationCount > 0) return;
        const msg = JSON.parse(String(evt.data || ""));
        if (msg?.type === "SYNC_STATE" && msg.state) {
          const nextStatus: SyncStatusInfo = {
            ...currentStatus,
            connected: true,
            lastSyncError: null,
            lastSyncedAt: new Date().toISOString(),
          };
          emitStatus(nextStatus);
          params.onState(msg.state as SharedStoreOpsPayload, nextStatus);
        }
      } catch {
        // ignore non-json frame
      }
    };

    ws.onerror = () => {
      if (!wsEverConnected) {
        // HTTP polling handles connectivity status on serverless hosts without WS
        return;
      }
      emitStatus({ connected: false });
    };

    ws.onclose = () => {
      if (!openedThisSocket) {
        consecutiveWsFailures += 1;
      }
      if (!closed && (wsEverConnected || consecutiveWsFailures < 2)) {
        scheduleReconnect();
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    if (!wsEverConnected && consecutiveWsFailures >= 2) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delay = retryDelay;
    retryDelay = Math.min(8000, Math.round(retryDelay * 1.5));
    reconnectTimer = setTimeout(() => {
      connect();
    }, delay);
  };

  const triggerImmediateSync = () => {
    if (closed) return;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "REQUEST_SYNC" }));
      } catch {
        // fall through to HTTP snapshot fetch
      }
    }
    performHttpSync();
  };

  triggerImmediateSync();
  connect();

  // Safety HTTP sync every 3s when tab visible in case WS is unavailable (serverless/Vercel) or sleeping
  pollFallbackTimer = setInterval(() => {
    if (
      document.visibilityState === "visible" &&
      (!ws || ws.readyState !== WebSocket.OPEN)
    ) {
      performHttpSync();
    }
  }, 3_000);

  const handleFocusOrVisible = () => {
    if (closed || document.visibilityState === "hidden") return;
    triggerImmediateSync();
  };

  window.addEventListener("focus", handleFocusOrVisible);
  document.addEventListener("visibilitychange", handleFocusOrVisible);

  return () => {
    closed = true;
    clearTimers();
    window.removeEventListener("focus", handleFocusOrVisible);
    document.removeEventListener("visibilitychange", handleFocusOrVisible);
    try {
      if (ws) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        } else if (ws.readyState === WebSocket.CONNECTING) {
          ws.onerror = null;
          ws.onclose = null;
        }
      }
    } catch {
      // ignore
    }
  };
}

export const storeOpsApi = {
  startBod: (staffName: string) =>
    postStoreOpsAction({ action: "BOD_START", staffName }),
  runEod: (forced = true) =>
    postStoreOpsAction({ action: "EOD_RUN", forced }),
  replaceBatches: (batches: CartBatch[], nextBatchNumber: number) =>
    postStoreOpsAction({ action: "REPLACE_BATCHES", batches, nextBatchNumber }),
  seedDefaultSoh: (sohItems: SohItem[]) =>
    postStoreOpsAction({ action: "SEED_DEFAULT_SOH", sohItems }),
  uploadSoh: (sohItems: SohItem[]) =>
    postStoreOpsAction({ action: "UPLOAD_SOH", sohItems }),
  clearSoh: () => postStoreOpsAction({ action: "CLEAR_SOH" }),
  uploadPromo: (activePromos: ActivePromoRule[]) =>
    postStoreOpsAction({ action: "UPLOAD_PROMO", activePromos }),
  clearPromo: () => postStoreOpsAction({ action: "CLEAR_PROMO" }),
  togglePromo: (id: string) =>
    postStoreOpsAction({ action: "TOGGLE_PROMO", id }),
  updateStaffPresets: (staffPresets: string[]) =>
    postStoreOpsAction({ action: "UPDATE_STAFF_PRESETS", staffPresets }),
  syncClientSnapshot: (snapshot: Partial<SharedStoreOpsPayload>) =>
    postStoreOpsAction({ action: "SYNC_CLIENT_SNAPSHOT", ...snapshot }),
};
