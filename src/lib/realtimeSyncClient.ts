import type {
  ActivePromoRule,
  CartBatch,
  SharedStoreOpsPayload,
  SohItem,
} from "@/types/ascg";

export type SyncActionResponse = {
  ok: boolean;
  state?: SharedStoreOpsPayload;
  error?: string;
};

export async function fetchStoreOpsSnapshot(): Promise<SharedStoreOpsPayload | null> {
  try {
    const res = await fetch("/api/store-ops", {
      method: "GET",
      cache: "no-store",
      headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) return null;
    const data = (await res.json()) as SyncActionResponse;
    return data?.ok && data.state ? data.state : null;
  } catch {
    return null;
  }
}

export async function postStoreOpsAction(
  payload: Record<string, unknown>
): Promise<SyncActionResponse> {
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
        error: `Endpoint /api/store-ops mengembalikan HTTP ${res.status} (${res.statusText || "non-JSON"})`,
      };
    }
    const data = (await res.json()) as SyncActionResponse;
    if (!res.ok && data.ok !== false) {
      return {
        ok: false,
        state: data.state,
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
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
  try {
    const res = await fetch("/api/master-bundle", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify({ bundle }),
    });
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return { ok: res.ok };
    }
    const data = (await res.json()) as SyncActionResponse;
    return {
      ok: res.ok && data?.ok !== false,
      state: data?.state,
      error: data?.error,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

export function subscribeStoreOpsRealtime(params: {
  onState: (state: SharedStoreOpsPayload) => void;
  onStatusChange?: (connected: boolean) => void;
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

  const connect = () => {
    if (closed) return;
    // On serverless hosts (e.g. Vercel) without custom WebSocket upgrade, stop retrying WS after 2 failed attempts and rely on HTTP polling.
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
      params.onStatusChange?.(true);
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "PING" }));
        }
      }, 20_000);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data || ""));
        if (msg?.type === "SYNC_STATE" && msg.state) {
          params.onState(msg.state as SharedStoreOpsPayload);
        }
      } catch {
        // ignore non-json frame
      }
    };

    ws.onerror = () => {
      params.onStatusChange?.(false);
    };

    ws.onclose = () => {
      params.onStatusChange?.(false);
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
    void fetchStoreOpsSnapshot().then((snapshot) => {
      if (snapshot && !closed) {
        params.onState(snapshot);
      }
    });
  };

  // Bootstrap snapshot over HTTP & connect WebSocket
  triggerImmediateSync();
  connect();

  // Safety HTTP sync every 3s when tab visible in case WS is unavailable (serverless/Vercel) or sleeping
  pollFallbackTimer = setInterval(() => {
    if (document.visibilityState === "visible" && (!ws || ws.readyState !== WebSocket.OPEN)) {
      void fetchStoreOpsSnapshot().then((snapshot) => {
        if (snapshot && !closed) {
          params.onState(snapshot);
        }
      });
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
