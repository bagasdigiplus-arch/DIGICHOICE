import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  ActivePromoRule,
  ActivityHistoryEntry,
  CartBatch,
  DailyOpsState,
  SharedStoreOpsPayload,
  SohItem,
  StorageBackend,
} from "@/types/ascg";
import { STAFF_PRESETS, normalizeStoredBatchState } from "./batchCart";
import { MASTER_CACHE_SCHEMA_VERSION } from "./masterStorage";
import { deduplicateActivePromos } from "./promoEngine";
import {
  INITIAL_DAILY_OPS,
  executeBod,
  executeEodArchiveAndReset,
  getOperationalDateParts,
  isCartLockedByBod,
  reconcileSohWithBatchTransitions,
  shouldTriggerAutoEod,
} from "./storeOperations";

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

const APPS_SCRIPT_READ_TIMEOUT_MS = 12_000;
const APPS_SCRIPT_WRITE_TIMEOUT_MS = 20_000;
const OPS_META_CACHE_TTL_MS = 2_500;
const MAX_CONFLICT_RETRIES = 2;

export interface AppsScriptSyncConfig {
  url: string;
  secret: string;
}

interface OpsMetaCache {
  fetchedAt: number;
  version: number;
  masterRevision: number;
  updatedAt: string;
}

interface AppsScriptOpsResponse {
  ok?: boolean;
  code?: string;
  error?: string;
  empty?: boolean;
  unchanged?: boolean;
  conflict?: boolean;
  version?: number;
  masterRevision?: number;
  updatedAt?: string;
  stateJson?: string;
  state?: Partial<SharedStoreOpsPayload>;
}

type GlobalStoreHolder = typeof globalThis & {
  __digiChoiceStoreState?: SharedStoreOpsPayload;
  __digiChoiceMasterBundle?: Record<string, unknown> | null;
  __digiChoiceResolvedDataDir?: string;
  __digiChoiceOpsMetaCache?: OpsMetaCache;
  __digiChoiceRemoteVersion?: number;
  __digiChoiceAppsScriptQueue?: Promise<void>;
  __digiChoiceLastSyncError?: string | null;
};

const globalHolder = globalThis as GlobalStoreHolder;

export function resetServerStoreOpsForTest(): void {
  delete globalHolder.__digiChoiceStoreState;
  delete globalHolder.__digiChoiceMasterBundle;
  delete globalHolder.__digiChoiceResolvedDataDir;
  delete globalHolder.__digiChoiceOpsMetaCache;
  delete globalHolder.__digiChoiceRemoteVersion;
  delete globalHolder.__digiChoiceAppsScriptQueue;
  delete globalHolder.__digiChoiceLastSyncError;
}

function getPrimaryDataDir(): string {
  return process.env.DIGICHOICE_DATA_DIR || path.join(process.cwd(), ".data");
}

function newRevisionEpoch(): string {
  return `${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
}

export function resolveAppsScriptSyncConfig(): AppsScriptSyncConfig | null {
  const rawUrl = String(
    process.env.GOOGLE_APPS_SCRIPT_URL ||
      process.env.APPS_SCRIPT_PRICE_LIST_URL ||
      process.env.APPS_SCRIPT_WEB_APP_URL ||
      process.env.NEXT_PUBLIC_APPS_SCRIPT_URL ||
      ""
  ).trim();

  if (!rawUrl) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    if (!ALLOWED_APPS_SCRIPT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    return {
      url: parsed.toString(),
      secret: String(process.env.GOOGLE_APPS_SCRIPT_SECRET || "").trim(),
    };
  } catch {
    return null;
  }
}

export function getActiveStorageBackend(): StorageBackend {
  if (resolveAppsScriptSyncConfig()) return "apps_script";
  return resolveWritableDiskDir() ? "disk" : "memory";
}

function resolveWritableDiskDir(): string | null {
  if (globalHolder.__digiChoiceResolvedDataDir) {
    return globalHolder.__digiChoiceResolvedDataDir;
  }

  const candidates = [
    getPrimaryDataDir(),
    path.join(os.tmpdir(), "digichoice-data"),
  ];

  for (const dir of candidates) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const probe = path.join(dir, `.probe-${process.pid}-${Date.now()}`);
      fs.writeFileSync(probe, "1", "utf8");
      fs.unlinkSync(probe);
      globalHolder.__digiChoiceResolvedDataDir = dir;
      return dir;
    } catch {
      // try next writable directory
    }
  }
  return null;
}

function getStoreOpsFilePath(): string | null {
  const dir = resolveWritableDiskDir();
  return dir ? path.join(dir, "store-ops.json") : null;
}

function getMasterBundleFilePath(): string | null {
  const dir = resolveWritableDiskDir();
  return dir ? path.join(dir, "master-bundle.json") : null;
}

function enqueueSyncOp<T>(op: () => Promise<T>): Promise<T> {
  const prev = globalHolder.__digiChoiceAppsScriptQueue || Promise.resolve();
  const next = prev.then(() => op());
  globalHolder.__digiChoiceAppsScriptQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function flushSyncQueue(): Promise<void> {
  if (globalHolder.__digiChoiceAppsScriptQueue) {
    await globalHolder.__digiChoiceAppsScriptQueue;
  }
}

function parseRemoteStatePayload(
  data: AppsScriptOpsResponse
): SharedStoreOpsPayload | null {
  try {
    if (typeof data.stateJson === "string" && data.stateJson.trim()) {
      const parsed = JSON.parse(data.stateJson) as Partial<SharedStoreOpsPayload>;
      if (parsed && typeof parsed === "object") {
        return hydrateStateFromParsed(parsed);
      }
    }
    if (data.state && typeof data.state === "object") {
      return hydrateStateFromParsed(data.state);
    }
    return null;
  } catch (err) {
    console.warn("[apps-script-sync] Failed parsing remote stateJson:", err);
    return null;
  }
}

async function postAppsScriptAction(
  cfg: AppsScriptSyncConfig,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<AppsScriptOpsResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const body: Record<string, unknown> = { ...payload };
  if (cfg.secret) {
    body.secret = cfg.secret;
  }

  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(body),
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Apps Script HTTP ${res.status} (${res.statusText || "Error"})`);
    }

    const rawText = (await res.text()).trim();
    if (!rawText) {
      throw new Error("Respons Google Apps Script kosong.");
    }
    if (/^<(!doctype|html|head|body)/i.test(rawText)) {
      throw new Error(
        "Google Apps Script mengembalikan halaman HTML. Pastikan Web App di-deploy ulang sebagai New version dengan Execute as: Me dan Who has access: Anyone."
      );
    }

    const parsed = JSON.parse(rawText) as AppsScriptOpsResponse;
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Respons JSON Google Apps Script tidak valid.");
    }
    return parsed;
  } finally {
    clearTimeout(timeoutId);
  }
}

function updateOpsMetaCache(state: {
  version: number;
  masterRevision?: number;
  updatedAt?: string;
}): void {
  globalHolder.__digiChoiceOpsMetaCache = {
    fetchedAt: Date.now(),
    version: Math.max(0, Number(state.version || 0)),
    masterRevision: Math.max(0, Number(state.masterRevision || 0)),
    updatedAt: String(state.updatedAt || new Date().toISOString()),
  };
}

function createInitialState(): SharedStoreOpsPayload {
  return {
    version: 1,
    revisionEpoch: newRevisionEpoch(),
    batches: [],
    nextBatchNumber: 1,
    dailyOps: { ...INITIAL_DAILY_OPS },
    activityHistory: [],
    sohItems: [],
    sohDeductionLogs: [],
    activePromos: [],
    staffPresets: [...STAFF_PRESETS],
    sohExplicitlyCleared: false,
    promoExplicitlyCleared: false,
    masterRevision: 0,
    updatedAt: new Date().toISOString(),
  };
}

function cleanStaffPresets(raw: unknown): string[] {
  const cleaned = (Array.isArray(raw) ? raw : [])
    .map((x) => String(x).trim())
    .filter((x) => Boolean(x) && /[A-Za-z]/.test(x) && !/^\d+$/.test(x));
  return cleaned.length > 0 ? cleaned : [...STAFF_PRESETS];
}

function hydrateStateFromParsed(
  parsed: Partial<SharedStoreOpsPayload>
): SharedStoreOpsPayload {
  const normalizedBatches = normalizeStoredBatchState({
    batches: parsed.batches || [],
    nextBatchNumber: parsed.nextBatchNumber || 1,
  });
  return {
    version: Math.max(1, Number(parsed.version || 1)),
    revisionEpoch: parsed.revisionEpoch
      ? String(parsed.revisionEpoch)
      : newRevisionEpoch(),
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
      ? deduplicateActivePromos(parsed.activePromos)
      : [],
    staffPresets: cleanStaffPresets(parsed.staffPresets),
    sohExplicitlyCleared: Boolean(parsed.sohExplicitlyCleared),
    promoExplicitlyCleared: Boolean(parsed.promoExplicitlyCleared),
    masterRevision: Number(parsed.masterRevision || 0),
    updatedAt: String(parsed.updatedAt || new Date().toISOString()),
  };
}

function hasEodAfterBodToday(dailyOps: DailyOpsState, todayKey: string): boolean {
  if (dailyOps.lastEodDate !== todayKey || !dailyOps.lastEodAt) return false;
  if (!dailyOps.bodStartedAt) return true;
  return dailyOps.lastEodAt >= dailyOps.bodStartedAt;
}

/**
 * Ensures bodCompletedDate === todayKey (WIB) is monotonic within 1 operational day:
 * once BOD is completed today and no subsequent EOD_RUN occurred after bodStartedAt,
 * no stale container/remote snapshot may revert it to null.
 */
export function resolveMonotonicDailyOps(
  incoming: DailyOpsState,
  existing: DailyOpsState | undefined,
  todayKey: string = getOperationalDateParts().dateKey
): DailyOpsState {
  if (!existing) return { ...INITIAL_DAILY_OPS, ...incoming };

  const incomingHasEodToday = hasEodAfterBodToday(incoming, todayKey);
  const existingHasEodToday = hasEodAfterBodToday(existing, todayKey);

  if (incomingHasEodToday && !existingHasEodToday) {
    if (
      existing.bodCompletedDate === todayKey &&
      existing.bodStartedAt &&
      incoming.lastEodAt &&
      incoming.lastEodAt < existing.bodStartedAt
    ) {
      return {
        ...incoming,
        bodCompletedDate: existing.bodCompletedDate,
        bodStartedAt: existing.bodStartedAt,
        bodStartedBy: existing.bodStartedBy,
      };
    }
    return { ...INITIAL_DAILY_OPS, ...incoming };
  }

  if (existingHasEodToday && !incomingHasEodToday) {
    if (
      incoming.bodCompletedDate === todayKey &&
      incoming.bodStartedAt &&
      existing.lastEodAt &&
      incoming.bodStartedAt > existing.lastEodAt
    ) {
      return { ...INITIAL_DAILY_OPS, ...incoming };
    }
    return { ...INITIAL_DAILY_OPS, ...existing };
  }

  const existingBodToday =
    existing.bodCompletedDate === todayKey && !existingHasEodToday;
  const incomingBodToday =
    incoming.bodCompletedDate === todayKey && !incomingHasEodToday;

  if (existingBodToday && !incomingBodToday) {
    return {
      ...INITIAL_DAILY_OPS,
      ...incoming,
      bodCompletedDate: existing.bodCompletedDate,
      bodStartedAt: existing.bodStartedAt,
      bodStartedBy: existing.bodStartedBy,
    };
  }

  if (incomingBodToday && !existingBodToday) {
    return { ...INITIAL_DAILY_OPS, ...incoming };
  }

  return { ...INITIAL_DAILY_OPS, ...incoming };
}

function saveStoreOpsStateToDisk(state: SharedStoreOpsPayload): void {
  const file = getStoreOpsFilePath();
  if (!file) return;
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${file}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpFile, file);
  } catch (err) {
    console.warn("[store-ops] Disk persistence skipped:", err);
  }
}

export function loadStoreOpsState(): SharedStoreOpsPayload {
  if (globalHolder.__digiChoiceStoreState) {
    return globalHolder.__digiChoiceStoreState;
  }

  const filePath = getStoreOpsFilePath();
  if (filePath && fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<SharedStoreOpsPayload>;
      const hydrated = hydrateStateFromParsed(parsed);
      globalHolder.__digiChoiceStoreState = hydrated;
      return hydrated;
    } catch (err) {
      console.warn(`[store-ops] Failed reading ${filePath}:`, err);
    }
  }

  const init = createInitialState();
  globalHolder.__digiChoiceStoreState = init;
  saveStoreOpsStateToDisk(init);
  return init;
}

function commitStoreOpsStateInternal(
  nextState: SharedStoreOpsPayload,
  options?: { skipRemoteEnqueue?: boolean }
): SharedStoreOpsPayload {
  const current = loadStoreOpsState();
  const committed: SharedStoreOpsPayload = {
    ...nextState,
    version: Math.max(1, current.version + 1),
    revisionEpoch: nextState.revisionEpoch || current.revisionEpoch || newRevisionEpoch(),
    updatedAt: new Date().toISOString(),
  };
  globalHolder.__digiChoiceStoreState = committed;
  saveStoreOpsStateToDisk(committed);
  if (!options?.skipRemoteEnqueue && resolveAppsScriptSyncConfig()) {
    void enqueuePushStateToAppsScript(committed, current.version).catch((err) => {
      console.warn("[apps-script-sync] Background store-ops write skipped:", err);
    });
  }
  return committed;
}

export function commitStoreOpsState(
  nextState: SharedStoreOpsPayload
): SharedStoreOpsPayload {
  return commitStoreOpsStateInternal(nextState, { skipRemoteEnqueue: false });
}

function mergeRemoteStateIntoLocal(hydrated: SharedStoreOpsPayload): SharedStoreOpsPayload {
  const todayKey = getOperationalDateParts().dateKey;
  const localMem = globalHolder.__digiChoiceStoreState;

  if (!localMem) {
    globalHolder.__digiChoiceStoreState = hydrated;
  } else {
    const remoteSameOrNewer =
      hydrated.version > localMem.version ||
      (hydrated.version === localMem.version &&
        hydrated.updatedAt >= localMem.updatedAt);
    const base = remoteSameOrNewer ? hydrated : localMem;
    const other = remoteSameOrNewer ? localMem : hydrated;
    globalHolder.__digiChoiceStoreState = {
      ...base,
      dailyOps: resolveMonotonicDailyOps(base.dailyOps, other.dailyOps, todayKey),
    };
  }
  saveStoreOpsStateToDisk(globalHolder.__digiChoiceStoreState);
  return globalHolder.__digiChoiceStoreState;
}

async function fetchRemoteMetaCached(
  cfg: AppsScriptSyncConfig,
  forceRefresh = false
): Promise<OpsMetaCache | null> {
  const cached = globalHolder.__digiChoiceOpsMetaCache;
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < OPS_META_CACHE_TTL_MS
  ) {
    return cached;
  }

  const data = await postAppsScriptAction(
    cfg,
    { action: "getOpsMeta" },
    APPS_SCRIPT_READ_TIMEOUT_MS
  );
  if (data.ok === false) {
    throw new Error(data.error || data.code || "getOpsMeta gagal.");
  }
  const meta: OpsMetaCache = {
    fetchedAt: Date.now(),
    version: Math.max(0, Number(data.version || 0)),
    masterRevision: Math.max(0, Number(data.masterRevision || 0)),
    updatedAt: String(data.updatedAt || new Date().toISOString()),
  };
  globalHolder.__digiChoiceOpsMetaCache = meta;
  return meta;
}

export async function ensureStoreOpsHydratedAsync(options?: {
  forceRemote?: boolean;
}): Promise<SharedStoreOpsPayload> {
  const cfg = resolveAppsScriptSyncConfig();
  if (!cfg) {
    return loadStoreOpsState();
  }

  const localState = loadStoreOpsState();
  const knownVersion =
    typeof globalHolder.__digiChoiceRemoteVersion === "number"
      ? globalHolder.__digiChoiceRemoteVersion
      : 0;

  try {
    await flushSyncQueue();

    // Warm 2,500ms meta cache prevents polling bursts from hitting Apps Script repeatedly
    if (!options?.forceRemote && knownVersion > 0) {
      const cachedMeta = globalHolder.__digiChoiceOpsMetaCache;
      if (
        cachedMeta &&
        Date.now() - cachedMeta.fetchedAt < OPS_META_CACHE_TTL_MS &&
        cachedMeta.version === knownVersion
      ) {
        return localState;
      }

      const meta = await fetchRemoteMetaCached(cfg, false);
      if (meta && meta.version === knownVersion) {
        globalHolder.__digiChoiceLastSyncError = null;
        return localState;
      }
      if (meta && meta.version === 0) {
        globalHolder.__digiChoiceRemoteVersion = 0;
        globalHolder.__digiChoiceLastSyncError = null;
        return localState;
      }
    }

    const res = await postAppsScriptAction(
      cfg,
      { action: "getOpsState", knownVersion },
      APPS_SCRIPT_READ_TIMEOUT_MS
    );

    if (res.ok === false && !res.unchanged && !res.empty) {
      throw new Error(res.error || res.code || "getOpsState gagal.");
    }

    globalHolder.__digiChoiceLastSyncError = null;

    if (res.empty) {
      globalHolder.__digiChoiceRemoteVersion = 0;
      updateOpsMetaCache({ version: 0, masterRevision: 0 });
      return localState;
    }

    if (res.unchanged) {
      const v = Math.max(knownVersion, Number(res.version || knownVersion));
      globalHolder.__digiChoiceRemoteVersion = v;
      updateOpsMetaCache({
        version: v,
        masterRevision: Number(res.masterRevision ?? localState.masterRevision ?? 0),
        updatedAt: res.updatedAt || localState.updatedAt,
      });
      return localState;
    }

    const remoteState = parseRemoteStatePayload(res);
    if (remoteState) {
      globalHolder.__digiChoiceRemoteVersion = remoteState.version;
      updateOpsMetaCache(remoteState);
      return mergeRemoteStateIntoLocal(remoteState);
    }

    return localState;
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Apps Script sementara tidak dapat dihubungi.";
    globalHolder.__digiChoiceLastSyncError = msg;
    console.warn("[apps-script-sync] Fallback to local state on read:", msg);
    return localState;
  }
}

interface PushResult {
  synced: boolean;
  conflict: boolean;
  remoteState?: SharedStoreOpsPayload;
  error?: string;
}

async function pushStateToAppsScript(
  cfg: AppsScriptSyncConfig,
  nextState: SharedStoreOpsPayload,
  expectedVersion: number
): Promise<PushResult> {
  try {
    const res = await postAppsScriptAction(
      cfg,
      {
        action: "setOpsState",
        expectedVersion,
        stateJson: JSON.stringify(nextState),
      },
      APPS_SCRIPT_WRITE_TIMEOUT_MS
    );

    if (res.conflict || res.code === "VERSION_CONFLICT") {
      const latest = parseRemoteStatePayload(res);
      if (latest) {
        globalHolder.__digiChoiceStoreState = latest;
        globalHolder.__digiChoiceRemoteVersion = latest.version;
        updateOpsMetaCache(latest);
        saveStoreOpsStateToDisk(latest);
      }
      return {
        synced: false,
        conflict: true,
        remoteState: latest || undefined,
      };
    }

    if (res.ok === false) {
      const msg = res.error || res.code || "setOpsState gagal.";
      globalHolder.__digiChoiceLastSyncError = msg;
      return { synced: false, conflict: false, error: msg };
    }

    const confirmedVersion = Math.max(
      nextState.version,
      Number(res.version || nextState.version)
    );
    const confirmedState: SharedStoreOpsPayload =
      confirmedVersion !== nextState.version
        ? { ...nextState, version: confirmedVersion }
        : nextState;

    globalHolder.__digiChoiceStoreState = confirmedState;
    globalHolder.__digiChoiceRemoteVersion = confirmedVersion;
    globalHolder.__digiChoiceLastSyncError = null;
    updateOpsMetaCache(confirmedState);
    saveStoreOpsStateToDisk(confirmedState);
    return { synced: true, conflict: false, remoteState: confirmedState };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Gagal menulis ke Google Apps Script.";
    globalHolder.__digiChoiceLastSyncError = msg;
    console.warn("[apps-script-sync] Write fallback to local state:", msg);
    return { synced: false, conflict: false, error: msg };
  }
}

function enqueuePushStateToAppsScript(
  nextState: SharedStoreOpsPayload,
  expectedVersion: number
): Promise<PushResult> {
  const cfg = resolveAppsScriptSyncConfig();
  if (!cfg) {
    return Promise.resolve({ synced: false, conflict: false });
  }
  return enqueueSyncOp(() => pushStateToAppsScript(cfg, nextState, expectedVersion));
}

export type StoreOpsActionResult = {
  statusCode: number;
  ok: boolean;
  state: SharedStoreOpsPayload;
  storageBackend: StorageBackend;
  serverNowIso: string;
  error?: string;
  archivedEntry?: ActivityHistoryEntry;
  mutated: boolean;
};

export async function checkAndRunAutoEodServerAsync(): Promise<{
  ok: boolean;
  statusCode: number;
  triggered: boolean;
  storageBackend: StorageBackend;
  serverNowIso: string;
  state: SharedStoreOpsPayload;
  error?: string;
}> {
  const stateBefore = await ensureStoreOpsHydratedAsync();
  const expectedVersion =
    typeof globalHolder.__digiChoiceRemoteVersion === "number"
      ? globalHolder.__digiChoiceRemoteVersion
      : stateBefore.version;
  const result = checkAndRunAutoEodServerInternal({ skipRemoteEnqueue: true });

  if (result.triggered && resolveAppsScriptSyncConfig()) {
    await enqueuePushStateToAppsScript(result.state, expectedVersion);
  }

  return {
    ok: true,
    statusCode: 200,
    triggered: result.triggered,
    storageBackend: getActiveStorageBackend(),
    serverNowIso: new Date().toISOString(),
    state: globalHolder.__digiChoiceStoreState || result.state,
  };
}

export async function executeStoreOpsActionAsync(
  body: Record<string, unknown>
): Promise<StoreOpsActionResult> {
  const cfg = resolveAppsScriptSyncConfig();
  const action = String(body?.action || "");

  await ensureStoreOpsHydratedAsync({ forceRemote: Boolean(cfg) && action !== "SYNC_CLIENT_SNAPSHOT" });

  // SYNC_CLIENT_SNAPSHOT must only push to Apps Script when remote sheet is still empty (remoteVersion === 0)
  const initialRemoteVersion =
    typeof globalHolder.__digiChoiceRemoteVersion === "number"
      ? globalHolder.__digiChoiceRemoteVersion
      : 0;

  if (action === "SYNC_CLIENT_SNAPSHOT" && cfg && initialRemoteVersion > 0) {
    return {
      statusCode: 200,
      ok: true,
      state: loadStoreOpsState(),
      storageBackend: getActiveStorageBackend(),
      serverNowIso: new Date().toISOString(),
      mutated: false,
    };
  }

  let attempt = 0;
  let lastResult: StoreOpsActionResult | null = null;

  while (attempt <= MAX_CONFLICT_RETRIES) {
    const expectedVersion =
      typeof globalHolder.__digiChoiceRemoteVersion === "number"
        ? globalHolder.__digiChoiceRemoteVersion
        : 0;

    const result = executeStoreOpsActionInternal(body, { skipRemoteEnqueue: true });
    lastResult = result;

    if (!result.mutated || !cfg) {
      return {
        ...result,
        storageBackend: getActiveStorageBackend(),
        serverNowIso: new Date().toISOString(),
      };
    }

    const pushRes = await enqueuePushStateToAppsScript(result.state, expectedVersion);
    if (pushRes.synced) {
      return {
        ...result,
        state: pushRes.remoteState || result.state,
        storageBackend: getActiveStorageBackend(),
        serverNowIso: new Date().toISOString(),
      };
    }

    if (pushRes.conflict && attempt < MAX_CONFLICT_RETRIES) {
      // globalHolder.__digiChoiceStoreState & __digiChoiceRemoteVersion already updated from conflict payload
      attempt += 1;
      continue;
    }

    // Apps Script unreachable/slow temporarily: keep local memory/disk state cleanly without HTTP 500
    return {
      ...result,
      state: globalHolder.__digiChoiceStoreState || result.state,
      storageBackend: getActiveStorageBackend(),
      serverNowIso: new Date().toISOString(),
    };
  }

  return {
    ...(lastResult || {
      statusCode: 200,
      ok: true,
      state: loadStoreOpsState(),
      mutated: false,
    }),
    storageBackend: getActiveStorageBackend(),
    serverNowIso: new Date().toISOString(),
  };
}

function checkAndRunAutoEodServerInternal(options?: {
  skipRemoteEnqueue?: boolean;
}): {
  triggered: boolean;
  state: SharedStoreOpsPayload;
} {
  const current = loadStoreOpsState();
  const now = new Date();
  const todayKey = getOperationalDateParts(now).dateKey;

  if (
    current.dailyOps.bodCompletedDate === todayKey &&
    !shouldTriggerAutoEod(current.dailyOps, current.batches, now)
  ) {
    return { triggered: false, state: current };
  }
  if (!shouldTriggerAutoEod(current.dailyOps, current.batches, now)) {
    return { triggered: false, state: current };
  }

  const eod = executeEodArchiveAndReset({
    dailyOps: current.dailyOps,
    batches: current.batches,
    activityHistory: current.activityHistory,
    now,
    forced: false,
  });
  const committed = commitStoreOpsStateInternal(
    {
      ...current,
      dailyOps: eod.dailyOps,
      batches: eod.batches,
      nextBatchNumber: eod.nextBatchNumber,
      activityHistory: eod.activityHistory,
    },
    options
  );
  return { triggered: true, state: committed };
}

export function checkAndRunAutoEodServer(): {
  triggered: boolean;
  state: SharedStoreOpsPayload;
} {
  return checkAndRunAutoEodServerInternal({ skipRemoteEnqueue: false });
}

function executeStoreOpsActionInternal(
  body: Record<string, unknown>,
  options?: { skipRemoteEnqueue?: boolean }
): StoreOpsActionResult {
  const { state: currentAfterAutoEod } = checkAndRunAutoEodServerInternal(options);
  const action = String(body?.action || "");
  const storageBackend = getActiveStorageBackend();
  const serverNowIso = new Date().toISOString();

  if (action === "BOD_START") {
    const staffName = String(body?.staffName || "").trim();
    const nextDaily = executeBod(currentAfterAutoEod.dailyOps, staffName);
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        dailyOps: nextDaily,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "EOD_RUN") {
    const eod = executeEodArchiveAndReset({
      dailyOps: currentAfterAutoEod.dailyOps,
      batches: currentAfterAutoEod.batches,
      activityHistory: currentAfterAutoEod.activityHistory,
      forced: Boolean(body?.forced),
    });
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        dailyOps: eod.dailyOps,
        batches: eod.batches,
        nextBatchNumber: eod.nextBatchNumber,
        activityHistory: eod.activityHistory,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      archivedEntry: eod.archivedEntry,
      mutated: true,
    };
  }

  if (action === "REPLACE_BATCHES") {
    const incomingBatches = Array.isArray(body?.batches)
      ? (body.batches as CartBatch[])
      : [];
    if (
      isCartLockedByBod(currentAfterAutoEod.dailyOps) &&
      incomingBatches.length > 0
    ) {
      return {
        statusCode: 409,
        ok: false,
        error:
          "Keranjang terkunci sebelum Begin of Day (BOD) dijalankan hari ini.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const normalized = normalizeStoredBatchState({
      batches: incomingBatches,
      nextBatchNumber: Number(
        body?.nextBatchNumber || currentAfterAutoEod.nextBatchNumber
      ),
    });

    const reconciled = reconcileSohWithBatchTransitions({
      prevBatches: currentAfterAutoEod.batches,
      nextBatches: normalized.batches,
      sohItems: currentAfterAutoEod.sohItems,
      sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
    });

    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        batches: normalized.batches,
        nextBatchNumber: normalized.nextBatchNumber,
        sohItems: reconciled.sohItems,
        sohDeductionLogs: reconciled.sohDeductionLogs,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "SEED_DEFAULT_SOH") {
    if (
      currentAfterAutoEod.sohItems.length === 0 &&
      !currentAfterAutoEod.sohExplicitlyCleared
    ) {
      const incomingSoh = Array.isArray(body?.sohItems)
        ? (body.sohItems as SohItem[])
        : [];
      if (incomingSoh.length > 0) {
        const updated = commitStoreOpsStateInternal(
          {
            ...currentAfterAutoEod,
            sohItems: incomingSoh,
          },
          options
        );
        return {
          statusCode: 200,
          ok: true,
          state: updated,
          storageBackend,
          serverNowIso,
          mutated: true,
        };
      }
    }
    return {
      statusCode: 200,
      ok: true,
      state: currentAfterAutoEod,
      storageBackend,
      serverNowIso,
      mutated: false,
    };
  }

  if (action === "UPLOAD_SOH") {
    const incomingSoh = Array.isArray(body?.sohItems)
      ? (body.sohItems as SohItem[])
      : [];
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        sohItems: incomingSoh,
        sohExplicitlyCleared: false,
        masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "CLEAR_SOH") {
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        sohItems: [],
        sohExplicitlyCleared: true,
        revisionEpoch: newRevisionEpoch(),
        masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "UPLOAD_PROMO") {
    const incomingPromos = Array.isArray(body?.activePromos)
      ? deduplicateActivePromos(body.activePromos as ActivePromoRule[])
      : [];
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        activePromos: incomingPromos,
        promoExplicitlyCleared: false,
        masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "CLEAR_PROMO") {
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        activePromos: [],
        promoExplicitlyCleared: true,
        revisionEpoch: newRevisionEpoch(),
        masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "TOGGLE_PROMO") {
    const targetId = String(body?.id || "");
    const nextPromos = currentAfterAutoEod.activePromos.map((p) =>
      p.id === targetId ? { ...p, isActive: !p.isActive } : p
    );
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        activePromos: nextPromos,
        masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "UPDATE_STAFF_PRESETS") {
    const presets = Array.isArray(body?.staffPresets)
      ? body.staffPresets
          .map((x: unknown) => String(x).trim())
          .filter(
            (x: string) => Boolean(x) && /[A-Za-z]/.test(x) && !/^\d+$/.test(x)
          )
      : [];
    if (presets.length > 0) {
      const updated = commitStoreOpsStateInternal(
        {
          ...currentAfterAutoEod,
          staffPresets: presets,
        },
        options
      );
      return {
        statusCode: 200,
        ok: true,
        state: updated,
        storageBackend,
        serverNowIso,
        mutated: true,
      };
    }
    return {
      statusCode: 200,
      ok: true,
      state: currentAfterAutoEod,
      storageBackend,
      serverNowIso,
      mutated: false,
    };
  }

  if (action === "NOTIFY_MASTER_UPDATE") {
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  if (action === "SYNC_CLIENT_SNAPSHOT") {
    const todayKey = getOperationalDateParts().dateKey;
    const rawDaily = (body?.dailyOps || {}) as Partial<DailyOpsState>;
    const mergedDaily = resolveMonotonicDailyOps(
      currentAfterAutoEod.dailyOps,
      { ...INITIAL_DAILY_OPS, ...rawDaily },
      todayKey
    );
    const bodChanged =
      mergedDaily.bodCompletedDate !== currentAfterAutoEod.dailyOps.bodCompletedDate;

    const canAdoptBatches =
      currentAfterAutoEod.batches.length === 0 &&
      mergedDaily.bodCompletedDate === todayKey &&
      Array.isArray(body?.batches) &&
      body.batches.length > 0;

    const canAdoptSoh =
      currentAfterAutoEod.sohItems.length === 0 &&
      !currentAfterAutoEod.sohExplicitlyCleared &&
      Array.isArray(body?.sohItems) &&
      body.sohItems.length > 0;

    const canAdoptHistory =
      currentAfterAutoEod.activityHistory.length === 0 &&
      Array.isArray(body?.activityHistory) &&
      body.activityHistory.length > 0;

    const canAdoptPromos =
      currentAfterAutoEod.activePromos.length === 0 &&
      !currentAfterAutoEod.promoExplicitlyCleared &&
      Array.isArray(body?.activePromos) &&
      body.activePromos.length > 0;

    if (
      !bodChanged &&
      !canAdoptBatches &&
      !canAdoptSoh &&
      !canAdoptHistory &&
      !canAdoptPromos
    ) {
      return {
        statusCode: 200,
        ok: true,
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const normalizedBatches = canAdoptBatches
      ? normalizeStoredBatchState({
          batches: body.batches as CartBatch[],
          nextBatchNumber: Number(body?.nextBatchNumber || 1),
        })
      : {
          batches: currentAfterAutoEod.batches,
          nextBatchNumber: currentAfterAutoEod.nextBatchNumber,
        };

    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        dailyOps: mergedDaily,
        batches: normalizedBatches.batches,
        nextBatchNumber: normalizedBatches.nextBatchNumber,
        sohItems: canAdoptSoh
          ? (body.sohItems as SohItem[])
          : currentAfterAutoEod.sohItems,
        activePromos: canAdoptPromos
          ? deduplicateActivePromos(body.activePromos as ActivePromoRule[])
          : currentAfterAutoEod.activePromos,
        activityHistory: canAdoptHistory
          ? (body.activityHistory as ActivityHistoryEntry[])
          : currentAfterAutoEod.activityHistory,
        staffPresets: cleanStaffPresets(
          body?.staffPresets || currentAfterAutoEod.staffPresets
        ),
      },
      options
    );
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      storageBackend,
      serverNowIso,
      mutated: true,
    };
  }

  return {
    statusCode: 400,
    ok: false,
    error: `Unknown action: ${action}`,
    state: currentAfterAutoEod,
    storageBackend,
    serverNowIso,
    mutated: false,
  };
}

export function executeStoreOpsAction(
  body: Record<string, unknown>
): StoreOpsActionResult {
  return executeStoreOpsActionInternal(body, { skipRemoteEnqueue: false });
}

export function loadMasterBundleServer(): Record<string, unknown> | null {
  if (globalHolder.__digiChoiceMasterBundle !== undefined) {
    return globalHolder.__digiChoiceMasterBundle;
  }

  const filePath = getMasterBundleFilePath();
  if (filePath && fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, "utf8");
      const rawParsed = JSON.parse(raw) as Record<string, unknown> | null;
      const parsed =
        rawParsed && typeof rawParsed === "object"
          ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...rawParsed }
          : null;
      globalHolder.__digiChoiceMasterBundle = parsed;
      return parsed;
    } catch {
      // ignore corrupted file
    }
  }

  return null;
}

function saveMasterBundleToDisk(stamped: Record<string, unknown> | null): void {
  const file = getMasterBundleFilePath();
  if (!file) return;
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(stamped), "utf8");
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn("[master-bundle] Disk persistence skipped:", err);
  }
}

export function saveMasterBundleServer(
  bundle: Record<string, unknown> | null
): SharedStoreOpsPayload {
  const stamped =
    bundle && typeof bundle === "object"
      ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...bundle }
      : null;
  globalHolder.__digiChoiceMasterBundle = stamped;
  saveMasterBundleToDisk(stamped);

  const current = loadStoreOpsState();
  return commitStoreOpsStateInternal(
    {
      ...current,
      masterRevision: (current.masterRevision || 0) + 1,
    },
    { skipRemoteEnqueue: false }
  );
}

export async function loadMasterBundleServerAsync(): Promise<{
  ok: boolean;
  statusCode: number;
  bundle: Record<string, unknown> | null;
  storageBackend: StorageBackend;
  serverNowIso: string;
  error?: string;
}> {
  return {
    ok: true,
    statusCode: 200,
    bundle: loadMasterBundleServer(),
    storageBackend: getActiveStorageBackend(),
    serverNowIso: new Date().toISOString(),
  };
}

export async function saveMasterBundleServerAsync(
  bundle: Record<string, unknown> | null
): Promise<StoreOpsActionResult> {
  // Never store large master-bundle.json (~1.5 MB) inside a Google Sheets cell.
  // Persist locally in memory/disk and bump masterRevision via Apps Script setOpsState.
  await ensureStoreOpsHydratedAsync({ forceRemote: Boolean(resolveAppsScriptSyncConfig()) });

  const stamped =
    bundle && typeof bundle === "object"
      ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...bundle }
      : null;
  globalHolder.__digiChoiceMasterBundle = stamped;
  saveMasterBundleToDisk(stamped);

  return executeStoreOpsActionAsync({ action: "NOTIFY_MASTER_UPDATE" });
}

export interface StoreOpsHealthStatus {
  ok: boolean;
  statusCode: number;
  storageBackend: StorageBackend;
  appsScriptConfigured: boolean;
  appsScriptReachable: boolean;
  sohCount: number;
  bodCompletedDate: string | null;
  bodActiveToday: boolean;
  version: number;
  masterRevision: number;
  updatedAt: string;
  serverNowIso: string;
  error?: string;
}

export async function getStoreOpsHealthAsync(): Promise<StoreOpsHealthStatus> {
  const cfg = resolveAppsScriptSyncConfig();
  const appsScriptConfigured = Boolean(cfg);
  const serverNowIso = new Date().toISOString();
  const todayKey = getOperationalDateParts().dateKey;

  const state = await ensureStoreOpsHydratedAsync();
  const lastErr = globalHolder.__digiChoiceLastSyncError || undefined;
  const storageBackend = getActiveStorageBackend();

  return {
    ok: true,
    statusCode: 200,
    storageBackend,
    appsScriptConfigured,
    appsScriptReachable: appsScriptConfigured && !lastErr,
    sohCount: Array.isArray(state.sohItems) ? state.sohItems.length : 0,
    bodCompletedDate: state.dailyOps.bodCompletedDate,
    bodActiveToday: state.dailyOps.bodCompletedDate === todayKey,
    version: state.version,
    masterRevision: Number(state.masterRevision || 0),
    updatedAt: state.updatedAt,
    serverNowIso,
    ...(lastErr ? { error: lastErr } : {}),
  };
}
