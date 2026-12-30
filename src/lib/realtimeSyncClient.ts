import {isConfirmedSessionRejection} from "./sessionVerification";
import {sohStockMatches,pendingSohRequest,clearPendingSohRequest,findSohReceipt} from "./sohUploadVerification";
import {mergeOperationalMasterUpload} from "./operationalMasterUpload";
export {sohStockMatches} from "./sohUploadVerification";
import {bodResponseConfirmsDate} from "./bodUiState";
import {encodeMasterWire,decodeMasterWire} from "./masterWire";
import {isQaDemo,qaState,qaApply,qaMaster,qaPublishMaster,subscribeQa} from "./qaDemo";
import {
  STORE_OPS_MAX_RETRIES,
  STORE_OPS_TIMEOUT_MS,
  STORE_OPS_MUTATION_TIMEOUT_MS,
} from "@/config/sheets";
import {
  fetchWithTimeoutRetry,
  formatFriendlySyncError,
} from "@/lib/fetchWithRetry";
import type {
  ActivePromoRule,
  CartBatch,
  SharedStoreOpsPayload,
  SohItem,
  StorageBackend,
} from "@/types/ascg";

export type SyncActionResponse = {
  ok: boolean;
  code?: string;
  bodConfirmationPending?: boolean;
  uploadConfirmedCount?: number;
  syncPending?:boolean;
  statusCode?: number;
  storageBackend?: StorageBackend;
  serverNowIso?: string;
  unchanged?: boolean;
  version?: number;
  masterRevision?: number;
  masterBundleVersion?:number;
  updatedAt?: string;
  state?: SharedStoreOpsPayload;
  error?: string;
  lastSyncError?: string;
  syncError?: string;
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
  unchanged?: boolean;
  version?: number;
  masterRevision?: number;
  updatedAt?: string;
  state?: SharedStoreOpsPayload;
  error?: string;
  lastSyncError?: string;
  syncError?: string;
}

// Track in-flight write mutations so HTTP polling cannot race writes.
let activeMutationCount = 0;
let mutationEpoch = 0;

// Shared last known store-ops version across HTTP polls & mutations.
let clientLastKnownVersion = 0;

export function getActiveMutationCount(): number {
  return activeMutationCount;
}

export function getClientLastKnownVersion(): number {
  return clientLastKnownVersion;
}

export function setClientLastKnownVersion(version: number): void {
  if (Number.isInteger(version) && version > 0) {
    clientLastKnownVersion = Math.max(clientLastKnownVersion, version);
  }
}

let unauthorizedHandler: (() => void) | null = null;
let unauthorizedNotified = false;
let authHandlerGeneration = 0;

export function setRealtimeUnauthorizedHandler(handler: (() => void) | null): void {
  authHandlerGeneration += 1;
  unauthorizedHandler = handler;
  if (handler) {
    unauthorizedNotified = false;
  }
}

function notifyUnauthorized(generation:number): void {
  if (generation!==authHandlerGeneration || unauthorizedNotified) return;
  unauthorizedNotified = true;
  unauthorizedHandler?.();
}

async function runTrackedMutation<T>(fn: () => Promise<T>): Promise<T> {
  mutationEpoch += 1;
  activeMutationCount += 1;
  try {
    return await fn();
  } finally {
    activeMutationCount = Math.max(0, activeMutationCount - 1);
  }
}

export async function fetchStoreOpsSnapshotDetailed(
  knownVersion?: number, verifyUpload=false
): Promise<StoreOpsSnapshotResult> {
  if(isQaDemo())return {ok:true,statusCode:200,state:qaState(),storageBackend:"memory",serverNowIso:new Date().toISOString()};
  const generation=authHandlerGeneration;
  try {
    const queryVersion =
      typeof knownVersion === "number" && Number.isInteger(knownVersion) && knownVersion > 0
        ? knownVersion
        : 0;
    const url = verifyUpload ? "/api/store-ops?verifyUpload=1" :
      queryVersion > 0
        ? `/api/store-ops?knownVersion=${encodeURIComponent(String(queryVersion))}`
        : "/api/store-ops";

    const res = await fetchWithTimeoutRetry(
      url,
      {
        method: "GET",
        cache: "no-store",
        headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
      },
      {
        timeoutMs: STORE_OPS_TIMEOUT_MS,
        maxRetries: STORE_OPS_MAX_RETRIES,
      }
    );
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return {
        ok: false,
        statusCode: res.status === 401 ? 503 : res.status,
        storageBackend: "sync_error",
        error: formatFriendlySyncError({
          statusCode: res.status === 401 ? 503 : res.status,
          context: "store_ops",
        }),
      };
    }
    const data = (await res.json()) as SyncActionResponse;
    const syncErr = data?.syncError || data?.lastSyncError;
    if (!res.ok || !data?.ok || Boolean(syncErr)) {
      if (isConfirmedSessionRejection(res.status,data)) {
        notifyUnauthorized(generation);
      }
      const errMsg = syncErr || data?.error || `HTTP ${res.status}`;
      return {
        ok: false,
        statusCode: res.status === 401 && !isConfirmedSessionRejection(res.status,data) ? 503 : res.status,
        storageBackend: data?.storageBackend || "sync_error",
        serverNowIso: data?.serverNowIso,
        state: data?.state,
        error: errMsg,
        lastSyncError: errMsg,
        syncError: errMsg,
      };
    }
    if (data.unchanged) {
      if (typeof data.version === "number") {
        setClientLastKnownVersion(data.version);
      }
      return {
        ok: true,
        unchanged: true,
        statusCode: res.status,
        storageBackend: data.storageBackend,
        serverNowIso: data.serverNowIso,
        version: data.version,
        masterRevision: data.masterRevision,
        updatedAt: data.updatedAt,
      };
    }
    if (!data.state) {
      return {
        ok: false,
        statusCode: res.status,
        storageBackend: data.storageBackend || "sync_error",
        serverNowIso: data.serverNowIso,
        error: data.error || "Respons state server kosong.",
      };
    }
    setClientLastKnownVersion(data.state.version);
    return {
      ok: true,
      statusCode: res.status,
      storageBackend: data.storageBackend,
      serverNowIso: data.serverNowIso,
      state: data.state,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
    return {
      ok: false,
      statusCode: 0,
      error: formatFriendlySyncError({
        statusCode: 0,
        context: "store_ops",
        isTimeout,
        isNetwork: !isTimeout,
      }),
    };
  }
}

export async function fetchStoreOpsSnapshot(): Promise<SharedStoreOpsPayload | null> {
  const result = await fetchStoreOpsSnapshotDetailed();
  return result.ok && result.state ? result.state : null;
}

export async function postStoreOpsAction(
  payload: Record<string, unknown>,
  options?: {signal?:AbortSignal}
): Promise<SyncActionResponse> {
  if(isQaDemo())return qaApply(payload);
  const generation=authHandlerGeneration;
  return runTrackedMutation(async () => {
    try {
      const body = JSON.stringify(payload);
      const upload = payload.action === "UPLOAD_SOH" || payload.action === "UPLOAD_PROMO";
      if(upload && new TextEncoder().encode(body).length>4_000_000)return {ok:false,statusCode:413,error:"Data upload melebihi kapasitas aman server (4 MB setelah diproses); data lama tidak diubah."};
      const res = await fetchWithTimeoutRetry(
        "/api/store-ops",
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          body,
          signal:options?.signal,
        },
        {
          timeoutMs: upload ? 175_000 : STORE_OPS_MUTATION_TIMEOUT_MS,
          maxRetries: upload ? 0 : STORE_OPS_MAX_RETRIES,
        }
      );
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return {
          ok: false,
          statusCode: res.status,
          storageBackend: "sync_error",
          error: formatFriendlySyncError({
            statusCode: res.status,
            context: "store_ops",
          }),
        };
      }
      const data = (await res.json()) as SyncActionResponse;
      if (data?.state?.version && res.ok && data.ok !== false && !data.syncError) {
        setClientLastKnownVersion(data.state.version);
      }
      const syncErr = data.syncError || data.lastSyncError;
      if (!res.ok || data.ok === false || Boolean(syncErr)) {
        if (isConfirmedSessionRejection(res.status,data)) {
          notifyUnauthorized(generation);
        }
        const errMsg = syncErr || data.error || `HTTP ${res.status}`;
        return {
          ok: false,
          statusCode: res.status,
          storageBackend: data.storageBackend || "sync_error",
          serverNowIso: data.serverNowIso,
          state: data.state,
          error: errMsg,
          lastSyncError: syncErr || errMsg,
          syncError: syncErr || errMsg,
        };
      }
      return {
        ...data,
        ok: true,
        statusCode: res.status,
      };
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      return {
        ok: false,
        statusCode: 0,
        error: formatFriendlySyncError({
          statusCode: 0,
          context: "store_ops",
          isTimeout,
          isNetwork: !isTimeout,
        }),
      };
    }
  });
}

let masterBundleVersion:number|undefined;
export function knownSharedMasterBundleVersion(){return masterBundleVersion;}
export async function fetchSyncedMasterBundle(knownVersion?:number): Promise<Record<string, unknown> | null> {
  if(isQaDemo())return qaMaster();
  const generation=authHandlerGeneration;
  try {
    const res = await fetchWithTimeoutRetry(
      "/api/master-bundle?wire=1"+(Number.isSafeInteger(knownVersion)&&Number(knownVersion)>0?"&knownVersion="+knownVersion:""),
      {
        cache: "no-store",
        headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
      },
      {
        timeoutMs: STORE_OPS_TIMEOUT_MS,
        maxRetries: STORE_OPS_MAX_RETRIES,
      }
    );
    if (res.status === 401) {
      const errorBody=await res.json().catch(()=>null);
      if(isConfirmedSessionRejection(res.status,errorBody)) notifyUnauthorized(generation);
      return null;
    }
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) return null;
    const data = await res.json();
    if(!data?.ok)return null;
    const bundle=data.bundleWire?decodeMasterWire(data.bundleWire):data.bundle||null;
    if(Number.isSafeInteger(data.masterBundleVersion)){if(masterBundleVersion!==undefined&&data.masterBundleVersion<masterBundleVersion)return null;if(bundle||data.unchanged===true)masterBundleVersion=data.masterBundleVersion;}
    return bundle;
  } catch {
    return null;
  }
}

export async function publishSyncedMasterBundle(
  bundle: Record<string, unknown>,
  options?:{operationalPatch?:boolean;expectedVersion?:number}
): Promise<SyncActionResponse> {
  if(isQaDemo())return qaPublishMaster(options?.operationalPatch?mergeOperationalMasterUpload(qaMaster(),bundle):bundle);
  const generation=authHandlerGeneration;
  return runTrackedMutation(async () => {
    try {
      const res = await fetchWithTimeoutRetry(
        "/api/master-bundle",
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          body: JSON.stringify(options?.operationalPatch?{operationalPatch:bundle,expectedMasterBundleVersion:options.expectedVersion}:{bundleWire:encodeMasterWire(bundle),expectedMasterBundleVersion:masterBundleVersion}),
        },
        {
          timeoutMs: 285_000,
          maxRetries: STORE_OPS_MAX_RETRIES,
        }
      );
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return {
          ok: false,
          statusCode: res.status,
          storageBackend: "sync_error",
          error: formatFriendlySyncError({
            statusCode: res.status,
            context: "master_bundle",
          }),
        };
      }
      const data = (await res.json()) as SyncActionResponse;
      if(data?.ok&&Number.isSafeInteger(data.masterBundleVersion))masterBundleVersion=data.masterBundleVersion;
      if (data?.state?.version) {
        setClientLastKnownVersion(data.state.version);
      }
      if (isConfirmedSessionRejection(res.status,data)) {
        notifyUnauthorized(generation);
      }
      return {
        ok: res.ok && data?.ok !== false,
        statusCode: res.status,
        storageBackend: data?.storageBackend,
        serverNowIso: data?.serverNowIso,
        state: data?.state,
        syncPending:data?.syncPending,
        syncError:data?.syncError,
        lastSyncError:data?.lastSyncError,
        error:
          data?.error ||
          (!res.ok
            ? formatFriendlySyncError({
                statusCode: res.status,
                context: "master_bundle",
              })
            : undefined),
      };
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      return {
        ok: false,
        statusCode: 0,
        error: formatFriendlySyncError({
          statusCode: 0,
          context: "master_bundle",
          isTimeout,
          isNetwork: !isTimeout,
        }),
      };
    }
  });
}

export function subscribeStoreOpsRealtime(params: {
  onState: (state: SharedStoreOpsPayload, meta?: SyncStatusInfo) => void;
  onMasterRevision?: (revision:number)=>void;
  onStatusChange?: (connected: boolean) => void;
  onSyncStatus?: (status: SyncStatusInfo) => void;
  onUnauthorized?: () => void;
  shouldPollFast?:()=>boolean;
}): () => void {
  if (typeof window === "undefined") return () => {};
  if (isQaDemo()) return subscribeQa(params);
  unauthorizedNotified = false;

  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pollFallbackTimer: ReturnType<typeof setInterval> | null = null;
  let retryDelay = 1000;
  let consecutiveWsFailures = 0;
  let wsEverConnected = false;
  let pollSeq = 0;
  let httpSyncInFlight = false;
  let lastKnownVersion = 0;
  let lastHttpStartedAt=-Infinity;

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
    if (activeMutationCount > 0 || httpSyncInFlight) return;
    httpSyncInFlight = true;
    lastHttpStartedAt=performance.now();

    const mySeq = ++pollSeq;
    const mutationSnapshot = mutationEpoch;
    const queryVersion = Math.max(lastKnownVersion, clientLastKnownVersion);

    void fetchStoreOpsSnapshotDetailed(queryVersion).then((result) => {
      if (closed || mySeq !== pollSeq) return;
      if (activeMutationCount > 0 || mutationSnapshot !== mutationEpoch) return;

      if (result.ok && result.unchanged) {
        if(typeof result.masterRevision==="number")params.onMasterRevision?.(result.masterRevision);
        if (typeof result.version === "number" && result.version > 0) {
          lastKnownVersion = Math.max(lastKnownVersion, result.version);
        }
        emitStatus({
          connected: true,
          storageBackend: result.storageBackend ?? currentStatus.storageBackend,
          lastSyncError: null,
          lastSyncedAt: result.serverNowIso || new Date().toISOString(),
        });
        return;
      }

      if (result.ok && result.state) {
        lastKnownVersion = Math.max(lastKnownVersion, Number(result.state.version || 0));
        const nextStatus: SyncStatusInfo = {
          connected: true,
          storageBackend: result.storageBackend ?? currentStatus.storageBackend,
          lastSyncError: null,
          lastSyncedAt: result.serverNowIso || new Date().toISOString(),
        };
        emitStatus(nextStatus);
        params.onState(result.state, nextStatus);
      } else if (result.statusCode === 401) {
        // Keep HTTP polling alive while the independent session check runs.
        // An old request may have used a different cookie than the current tab.
        emitStatus({
          connected: false,
          storageBackend: result.storageBackend ?? currentStatus.storageBackend,
          lastSyncError: result.error || "Sesi staf tidak valid. Silakan login ulang.",
        });
        params.onUnauthorized?.();
      } else {
        emitStatus({
          connected: false,
          storageBackend: result.storageBackend ?? currentStatus.storageBackend,
          lastSyncError:
            result.error ||
            formatFriendlySyncError({
              statusCode: result.statusCode,
              context: "store_ops",
            }),
        });
      }
    }).finally(() => { httpSyncInFlight = false; });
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
          const incomingState = msg.state as SharedStoreOpsPayload;
          if (incomingState.version) {
            lastKnownVersion = Math.max(lastKnownVersion, Number(incomingState.version));
            setClientLastKnownVersion(Number(incomingState.version));
          }
          const nextStatus: SyncStatusInfo = {
            ...currentStatus,
            connected: true,
            lastSyncError: null,
            lastSyncedAt: new Date().toISOString(),
          };
          emitStatus(nextStatus);
          params.onState(incomingState, nextStatus);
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

    ws.onclose = (evt) => {
      if (evt?.code === 4401) {
        if(closed)return;
        // The socket's handshake cookie can be obsolete even though the current
        // HTTP session is healthy. Fall back to authenticated HTTP polling.
        if(pingTimer){clearInterval(pingTimer);pingTimer=null;}
        consecutiveWsFailures=2;
        wsEverConnected=false;
        emitStatus({connected:false,lastSyncError:"Memverifikasi sesi kembali."});
        params.onUnauthorized?.();
        performHttpSync();
        return;
      }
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

  // Awaiting BOD: 10s read-only polling so another device's confirmation
  // becomes visible quickly. Normal operation retains the 20s cadence.
  const startPollingTimer = () => {
    if (closed || pollFallbackTimer || document.visibilityState === "hidden") return;
    pollFallbackTimer = setInterval(() => {
      if (
        !closed &&
        document.visibilityState === "visible" &&
        (!ws || ws.readyState !== WebSocket.OPEN) &&
        (params.shouldPollFast?.() || performance.now()-lastHttpStartedAt>=19_500)
      ) {
        performHttpSync();
      }
    }, 10_000);
  };

  const stopPollingTimer = () => {
    if (pollFallbackTimer) {
      clearInterval(pollFallbackTimer);
      pollFallbackTimer = null;
    }
  };

  startPollingTimer();

  const handleFocusOrVisible = () => {
    if (closed) return;
    if (document.visibilityState === "hidden") {
      stopPollingTimer();
      return;
    }
    startPollingTimer();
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

// A lost or delayed HTTP response is not proof that the write failed.
// One early readback can confirm another device's (or our) completed BOD while
// this single idempotent POST is still awaiting its response. Never resend it.
export async function confirmBodAfterPossibleTimeout(
 staffName:string,expectedDate?:string,options?:{probeDelayMs?:number}
):Promise<SyncActionResponse>{
 const confirms=(result:SyncActionResponse)=>result.ok&&!result.syncError&&!result.lastSyncError&&bodResponseConfirmsDate(result,expectedDate);
 const sharedConfirmation=(result:SyncActionResponse)=>confirms(result)&&result.storageBackend==="apps_script";
 return runTrackedMutation(async()=>{
   if(isQaDemo())return qaApply({action:"BOD_START",staffName});
   const controller=new AbortController();
   const posted=postStoreOpsAction({action:"BOD_START",staffName},{signal:controller.signal});
   let timer:ReturnType<typeof setTimeout>|undefined;
   let probeStarted:Promise<StoreOpsSnapshotResult>|undefined;
   const probe=()=>probeStarted??(probeStarted=fetchStoreOpsSnapshotDetailed(undefined,true));
   const delayedProbe=new Promise<{kind:"probe";result:StoreOpsSnapshotResult}>(resolve=>{
     timer=setTimeout(()=>void probe().then(result=>resolve({kind:"probe",result})),options?.probeDelayMs??7_000);
   });
   let result:SyncActionResponse;
   let usedEarlyProbe=false;
   try {
     const first=await Promise.race([posted.then(result=>({kind:"post" as const,result})),delayedProbe]);
     if(first.kind==="probe"){
       if(sharedConfirmation(first.result)){
         // Server status is now conclusive; do not keep the POS waiting on a
         // lost response. The already-submitted server action is idempotent.
         controller.abort();
         return {...first.result,ok:true};
       }
       result=await posted;
     }else result=first.result;
   }finally{if(timer)clearTimeout(timer);}
   usedEarlyProbe=Boolean(probeStarted);
   if(confirms(result))return result;
   if(!result.statusCode||Number(result.statusCode)>=500||result.ok||(result.statusCode===200&&Boolean(result.syncError||result.lastSyncError))){
      const verified=await probe();
      if(sharedConfirmation(verified))return {...verified,ok:true};
      // If the early read preceded the actual failure it may represent the
      // pre-BOD state. Do a final fresh read, never another POST.
      if(usedEarlyProbe){
        const finalRead=await fetchStoreOpsSnapshotDetailed(undefined,true);
        if(sharedConfirmation(finalRead))return {...finalRead,ok:true};
      }
      const message="Status BOD belum terkonfirmasi di server. Tekan Cek status BOD untuk menyinkronkan data; jangan melakukan BOD berulang.";
      return {...result,ok:false,bodConfirmationPending:true,error:message,syncError:message,lastSyncError:message};
   }
   return result;
 });
}

// A timeout can mean the upload already committed. Never send another write;
// only recover if the authoritative server returns the exact stock fingerprint.
export async function uploadSohWithConfirmation(sohItems:SohItem[],expectedSohBasis?:string):Promise<SyncActionResponse>{
  return runTrackedMutation(async()=>{
    const requestId=await pendingSohRequest(sohItems);
    const r=await postStoreOpsAction({action:"UPLOAD_SOH",sohItems,requestId,expectedSohBasis});
    const totalQty=sohItems.reduce((sum,item)=>sum+item.onHandQty,0);
    const verifiedReceipt=(result:SyncActionResponse)=>{
      const receipt=findSohReceipt(result.state?.sohUploadReceipts,requestId);
      return receipt?.skuCount===sohItems.length&&receipt.totalQty===totalQty;
    };
    if(r.ok&&!r.syncError&&(verifiedReceipt(r)||sohStockMatches(sohItems,r.state?.sohItems))){clearPendingSohRequest(requestId);return {...r,uploadConfirmedCount:sohItems.length};}
    if(r.statusCode===0||Number(r.statusCode)>=500||r.ok){
      const verified=await fetchStoreOpsSnapshotDetailed(undefined,true);
      if(verified.ok&&verified.storageBackend==="apps_script"&&verifiedReceipt(verified)){clearPendingSohRequest(requestId);return {...verified,ok:true,uploadConfirmedCount:sohItems.length};}
      const error="Status upload SOH belum terkonfirmasi. Cek data pusat; pilih file yang sama untuk memeriksa receipt tanpa penulisan ganda.";
      return {...r,ok:false,error,syncError:error,lastSyncError:error};
    }
    if(r.statusCode===400||r.statusCode===409||r.statusCode===413)clearPendingSohRequest(requestId);
    return r;
  });
}

export const storeOpsApi = {
  submitPosCart: (payload:Record<string,unknown>)=>postStoreOpsAction({...payload,action:"SUBMIT_POS_CART"}),
  startBod: (staffName: string,expectedDate?:string) => confirmBodAfterPossibleTimeout(staffName,expectedDate),
  runEod: (forced = true) =>
    postStoreOpsAction({ action: "EOD_RUN", forced }),
  upsertBatch: (batch: CartBatch, nextBatchNumber?: number) =>
    postStoreOpsAction({ action: "UPSERT_BATCH", batch, nextBatchNumber }),
  setBatchStatus: (
    batchId: string,
    status: CartBatch["status"],
    options?: { createFollowUpHold?: boolean; followUpStaffName?: string }
  ) =>
    postStoreOpsAction({
      action: "SET_BATCH_STATUS",
      batchId,
      status,
      ...(options?.createFollowUpHold ? { createFollowUpHold: true } : {}),
      ...(options?.followUpStaffName
        ? { followUpStaffName: options.followUpStaffName }
        : {}),
    }),
  toggleEtpCheck: (batchId: string, itemKey: string, checked: boolean) =>
    postStoreOpsAction({ action: "TOGGLE_ETP_CHECK", batchId, itemKey, checked }),
  setEtpChecks: (batchId: string, changes: Array<{itemKey:string;checked:boolean}>) =>
    postStoreOpsAction({ action: "TOGGLE_ETP_CHECK", batchId, changes }),
  completeEtp: (batchId: string) =>
    postStoreOpsAction({ action: "COMPLETE_ETP", batchId }),
  deleteBatch: (batchId: string) =>
    postStoreOpsAction({ action: "DELETE_BATCH", batchId }),
  seedDefaultSoh: (sohItems: SohItem[]) =>
    postStoreOpsAction({ action: "SEED_DEFAULT_SOH", sohItems }),
  uploadSoh: uploadSohWithConfirmation,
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

export interface SequentialBundleUploadResult {
  ok: boolean;
  failedStep?: "soh" | "promo";
  error?: string;
  sohCount?: number;
  promoCount?: number;
  sohResult?: SyncActionResponse;
  promoResult?: SyncActionResponse;
}

/**
 * Executes uploadSoh and uploadPromo strictly sequentially (never parallel),
 * stopping and reporting server failure immediately if either step is not confirmed.
 */
export async function applySohAndPromoUploadsSequentially(params: {
  sohItems?: SohItem[];
  activePromos?: ActivePromoRule[];
  uploadSoh: (items: SohItem[]) => Promise<SyncActionResponse>;
  uploadPromo: (promos: ActivePromoRule[]) => Promise<SyncActionResponse>;
}): Promise<SequentialBundleUploadResult> {
  let sohResult: SyncActionResponse | undefined;
  let promoResult: SyncActionResponse | undefined;
  let sohCount: number | undefined;
  let promoCount: number | undefined;

  if (params.sohItems !== undefined) {
    const uploadedSoh = params.sohItems;
    sohResult = await params.uploadSoh(uploadedSoh);
    const sohSyncErr = sohResult.syncError || sohResult.lastSyncError;
    const confirmedCount = sohResult.uploadConfirmedCount ?? sohResult.state?.sohItems?.length;

    if (
      !sohResult.ok ||
      Boolean(sohSyncErr) ||
      !sohResult.state ||
      confirmedCount !== uploadedSoh.length
    ) {
      const errText =
        sohSyncErr ||
        sohResult.error ||
        `Jumlah SKU SOH tersimpan (${confirmedCount ?? 0}) tidak cocok dengan unggahan (${uploadedSoh.length}).`;
      return {
        ok: false,
        failedStep: "soh",
        error: errText,
        sohResult,
      };
    }
    sohCount = confirmedCount;
  }

  if (params.activePromos !== undefined) {
    const uploadedPromos = params.activePromos;
    promoResult = await params.uploadPromo(uploadedPromos);
    const promoSyncErr = promoResult.syncError || promoResult.lastSyncError;

    if (!promoResult.ok || Boolean(promoSyncErr) || !promoResult.state) {
      const errText =
        promoSyncErr ||
        promoResult.error ||
        "Koneksi atau penyimpanan server bermasalah saat menyimpan Promo Berjalan.";
      return {
        ok: false,
        failedStep: "promo",
        error: errText,
        sohCount,
        sohResult,
        promoResult,
      };
    }
    promoCount = promoResult.state.activePromos?.length ?? 0;
  }

  return {
    ok: true,
    sohCount,
    promoCount,
    sohResult,
    promoResult,
  };
}
