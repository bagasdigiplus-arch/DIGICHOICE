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
    });
    if (!res.ok) return null;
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
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as SyncActionResponse;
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
    const res = await fetch("/api/master-bundle", { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok && data.bundle ? data.bundle : null;
  } catch {
    return null;
  }
}

export async function publishSyncedMasterBundle(
  bundle: Record<string, unknown>
): Promise<boolean> {
  try {
    const res = await fetch("/api/master-bundle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle }),
    });
    return res.ok;
  } catch {
    return false;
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
  let retryDelay = 800;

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
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/sync`;

    try {
      ws = new WebSocket(wsUrl);
    } catch {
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
      retryDelay = 800;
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
      if (!closed) {
        scheduleReconnect();
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delay = retryDelay;
    retryDelay = Math.min(8000, Math.round(retryDelay * 1.5));
    reconnectTimer = setTimeout(() => {
      connect();
    }, delay);
  };

  // Bootstrap snapshot over HTTP & connect WebSocket
  fetchStoreOpsSnapshot().then((snapshot) => {
    if (snapshot && !closed) {
      params.onState(snapshot);
    }
  });
  connect();

  // Safety HTTP sync every 12s when tab visible in case WS was throttled by mobile sleep
  pollFallbackTimer = setInterval(() => {
    if (document.visibilityState === "visible" && (!ws || ws.readyState !== WebSocket.OPEN)) {
      fetchStoreOpsSnapshot().then((snapshot) => {
        if (snapshot && !closed) {
          params.onState(snapshot);
        }
      });
    }
  }, 12_000);

  return () => {
    closed = true;
    clearTimers();
    try {
      if (ws) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        } else if (ws.readyState === WebSocket.CONNECTING) {
          // Defer close until onopen fires so Chrome doesn't log 'closed before connection established'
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
};
