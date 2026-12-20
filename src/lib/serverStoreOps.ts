import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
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

const KV_STORE_OPS_KEY = "digichoice:store-ops:v1";
const KV_MASTER_BUNDLE_KEY = "digichoice:master-bundle:v1";
const KV_DIRECT_BYTE_LIMIT = 350_000;
const KV_CHUNK_CHAR_SIZE = 300_000;

interface KvGzipChunksEnvelope {
  __dcEnvelope: "gzip-chunks-v1";
  chunkCount: number;
  rawBytes: number;
  gzipBytes: number;
  savedAt: string;
}

interface KvGzipSingleEnvelope {
  __dcEnvelope: "gzip-v1";
  data: string;
  rawBytes: number;
  gzipBytes: number;
  savedAt: string;
}

export class KvStorageError extends Error {
  readonly backend: "unconfigured" | "kv_error";
  readonly statusCode: number;

  constructor(
    backend: "unconfigured" | "kv_error",
    message: string,
    statusCode = 503
  ) {
    super(message);
    this.name = "KvStorageError";
    this.backend = backend;
    this.statusCode = statusCode;
  }
}

type GlobalStoreHolder = typeof globalThis & {
  __digiChoiceStoreState?: SharedStoreOpsPayload;
  __digiChoiceMasterBundle?: Record<string, unknown> | null;
  __digiChoiceResolvedDataDir?: string;
  __digiChoiceStoreOpsKvHydrated?: boolean;
  __digiChoiceMasterBundleKvHydrated?: boolean;
  __digiChoiceKvQueue?: Promise<void>;
};

const globalHolder = globalThis as GlobalStoreHolder;

export function resetServerStoreOpsForTest(): void {
  delete globalHolder.__digiChoiceStoreState;
  delete globalHolder.__digiChoiceMasterBundle;
  delete globalHolder.__digiChoiceResolvedDataDir;
  delete globalHolder.__digiChoiceStoreOpsKvHydrated;
  delete globalHolder.__digiChoiceMasterBundleKvHydrated;
  delete globalHolder.__digiChoiceKvQueue;
}

function getPrimaryDataDir(): string {
  return process.env.DIGICHOICE_DATA_DIR || path.join(process.cwd(), ".data");
}

function newRevisionEpoch(): string {
  return `${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
}

export interface KvRestConfig {
  url: string;
  token: string;
}

export function resolveKvRestConfig(): KvRestConfig | null {
  const upstashUrl = String(process.env.UPSTASH_REDIS_REST_URL || "").trim();
  const upstashToken = String(process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (upstashUrl && upstashToken) {
    return { url: upstashUrl.replace(/\/+$/, ""), token: upstashToken };
  }

  const kvUrl = String(process.env.KV_REST_API_URL || "").trim();
  const kvToken = String(process.env.KV_REST_API_TOKEN || "").trim();
  if (kvUrl && kvToken) {
    return { url: kvUrl.replace(/\/+$/, ""), token: kvToken };
  }

  return null;
}

export function isKvRequired(): boolean {
  if (process.env.DIGICHOICE_REQUIRE_KV === "1") return true;
  if (process.env.DIGICHOICE_DATA_DIR && !process.env.VERCEL) return false;
  return Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.NODE_ENV === "production"
  );
}

export function getActiveStorageBackend(): StorageBackend {
  if (resolveKvRestConfig()) return "kv";
  if (isKvRequired()) return "unconfigured";
  return resolveWritableDiskDir() ? "disk" : "memory";
}

function resolveWritableDiskDir(): string | null {
  if (isKvRequired()) return null;
  if (globalHolder.__digiChoiceResolvedDataDir) {
    return globalHolder.__digiChoiceResolvedDataDir;
  }

  const dir = getPrimaryDataDir();
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const probe = path.join(dir, `.probe-${process.pid}`);
    fs.writeFileSync(probe, "1", "utf8");
    fs.unlinkSync(probe);
    globalHolder.__digiChoiceResolvedDataDir = dir;
    return dir;
  } catch {
    return null;
  }
}

function getStoreOpsFilePath(): string | null {
  const dir = resolveWritableDiskDir();
  return dir ? path.join(dir, "store-ops.json") : null;
}

function getMasterBundleFilePath(): string | null {
  const dir = resolveWritableDiskDir();
  return dir ? path.join(dir, "master-bundle.json") : null;
}

function isGzipChunksEnvelope(val: unknown): val is KvGzipChunksEnvelope {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    (val as KvGzipChunksEnvelope).__dcEnvelope === "gzip-chunks-v1" &&
    Number.isFinite((val as KvGzipChunksEnvelope).chunkCount) &&
    (val as KvGzipChunksEnvelope).chunkCount > 0
  );
}

function isGzipSingleEnvelope(val: unknown): val is KvGzipSingleEnvelope {
  return (
    Boolean(val) &&
    typeof val === "object" &&
    (val as KvGzipSingleEnvelope).__dcEnvelope === "gzip-v1" &&
    typeof (val as KvGzipSingleEnvelope).data === "string"
  );
}

async function kvCommand(
  cfg: KvRestConfig,
  command: string[]
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    });
  } catch (err) {
    throw new KvStorageError(
      "kv_error",
      `Koneksi KV gagal (${command[0]} ${command[1] || ""}): ${
        err instanceof Error ? err.message : "Network error"
      }`
    );
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new KvStorageError(
      "kv_error",
      `KV ${command[0]} ${command[1] || ""} gagal (HTTP ${res.status})${
        detail ? `: ${detail.slice(0, 180)}` : ""
      }`
    );
  }

  let data: { result?: unknown; error?: unknown };
  try {
    data = (await res.json()) as { result?: unknown; error?: unknown };
  } catch (err) {
    throw new KvStorageError(
      "kv_error",
      `Respons JSON KV tidak valid (${command[0]}): ${
        err instanceof Error ? err.message : "Parse error"
      }`
    );
  }

  if (data && typeof data.error === "string" && data.error.trim()) {
    throw new KvStorageError(
      "kv_error",
      `KV ${command[0]} ${command[1] || ""} error: ${data.error}`
    );
  }

  return data?.result ?? null;
}

function assertKvConfiguredForProd(): KvRestConfig | null {
  const cfg = resolveKvRestConfig();
  if (!cfg && isKvRequired()) {
    throw new KvStorageError(
      "unconfigured",
      "Penyimpanan KV/Redis belum dikonfigurasi di server produksi. Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (atau KV_REST_API_URL + KV_REST_API_TOKEN) di environment variables."
    );
  }
  return cfg;
}

export async function kvGetJson<T>(key: string): Promise<T | null> {
  const cfg = assertKvConfiguredForProd();
  if (!cfg) return null;

  const rawResult = await kvCommand(cfg, ["GET", key]);
  if (rawResult === null || rawResult === undefined) return null;

  let parsed: unknown;
  try {
    parsed =
      typeof rawResult === "string" ? JSON.parse(rawResult) : rawResult;
  } catch (err) {
    throw new KvStorageError(
      "kv_error",
      `Data KV untuk ${key} rusak (JSON tidak valid): ${
        err instanceof Error ? err.message : "Parse error"
      }`
    );
  }

  if (isGzipSingleEnvelope(parsed)) {
    try {
      const gunzipped = zlib
        .gunzipSync(Buffer.from(parsed.data, "base64"))
        .toString("utf8");
      return JSON.parse(gunzipped) as T;
    } catch (err) {
      throw new KvStorageError(
        "kv_error",
        `Gagal dekompresi data KV (${key}): ${
          err instanceof Error ? err.message : "Gunzip error"
        }`
      );
    }
  }

  if (isGzipChunksEnvelope(parsed)) {
    const parts: string[] = [];
    for (let i = 0; i < parsed.chunkCount; i += 1) {
      const chunkKey = `${key}:chunk:${i}`;
      const chunkVal = await kvCommand(cfg, ["GET", chunkKey]);
      if (typeof chunkVal !== "string" || chunkVal.length === 0) {
        throw new KvStorageError(
          "kv_error",
          `Chunk KV tidak lengkap untuk ${key} (missing ${chunkKey})`
        );
      }
      parts.push(chunkVal);
    }
    try {
      const b64 = parts.join("");
      const gunzipped = zlib
        .gunzipSync(Buffer.from(b64, "base64"))
        .toString("utf8");
      return JSON.parse(gunzipped) as T;
    } catch (err) {
      throw new KvStorageError(
        "kv_error",
        `Gagal dekompresi chunk KV (${key}): ${
          err instanceof Error ? err.message : "Gunzip error"
        }`
      );
    }
  }

  return parsed as T;
}

export async function kvSetJson(key: string, payload: unknown): Promise<void> {
  const cfg = assertKvConfiguredForProd();
  if (!cfg) return;

  const serialized = JSON.stringify(payload);
  const rawBytes = Buffer.byteLength(serialized, "utf8");

  let prevChunkCount = 0;
  try {
    const existingRaw = await kvCommand(cfg, ["GET", key]);
    if (typeof existingRaw === "string" && existingRaw.includes("gzip-chunks-v1")) {
      const existingParsed = JSON.parse(existingRaw) as unknown;
      if (isGzipChunksEnvelope(existingParsed)) {
        prevChunkCount = existingParsed.chunkCount;
      }
    }
  } catch {
    // Best-effort cleanup inspection; do not mask write path
  }

  let newChunkCount = 0;

  if (rawBytes <= KV_DIRECT_BYTE_LIMIT) {
    await kvCommand(cfg, ["SET", key, serialized]);
  } else {
    const gzBuffer = zlib.gzipSync(Buffer.from(serialized, "utf8"));
    const b64 = gzBuffer.toString("base64");

    if (b64.length <= KV_CHUNK_CHAR_SIZE) {
      const envelope: KvGzipSingleEnvelope = {
        __dcEnvelope: "gzip-v1",
        data: b64,
        rawBytes,
        gzipBytes: gzBuffer.byteLength,
        savedAt: new Date().toISOString(),
      };
      await kvCommand(cfg, ["SET", key, JSON.stringify(envelope)]);
    } else {
      newChunkCount = Math.ceil(b64.length / KV_CHUNK_CHAR_SIZE);
      for (let i = 0; i < newChunkCount; i += 1) {
        const slice = b64.slice(
          i * KV_CHUNK_CHAR_SIZE,
          (i + 1) * KV_CHUNK_CHAR_SIZE
        );
        await kvCommand(cfg, ["SET", `${key}:chunk:${i}`, slice]);
      }
      const manifest: KvGzipChunksEnvelope = {
        __dcEnvelope: "gzip-chunks-v1",
        chunkCount: newChunkCount,
        rawBytes,
        gzipBytes: gzBuffer.byteLength,
        savedAt: new Date().toISOString(),
      };
      await kvCommand(cfg, ["SET", key, JSON.stringify(manifest)]);
    }
  }

  if (prevChunkCount > newChunkCount) {
    for (let i = newChunkCount; i < prevChunkCount; i += 1) {
      await kvCommand(cfg, ["DEL", `${key}:chunk:${i}`]).catch(() => {});
    }
  }
}

function enqueueKvOp<T>(op: () => Promise<T>): Promise<T> {
  const prev = globalHolder.__digiChoiceKvQueue || Promise.resolve();
  const next = prev.then(() => op());
  globalHolder.__digiChoiceKvQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function enqueueKvWrite(key: string, payload: unknown): Promise<void> {
  if (!resolveKvRestConfig()) {
    if (isKvRequired()) {
      return Promise.reject(
        new KvStorageError(
          "unconfigured",
          "Penyimpanan KV/Redis belum dikonfigurasi di server produksi."
        )
      );
    }
    return Promise.resolve();
  }
  return enqueueKvOp(() => kvSetJson(key, payload));
}

async function flushKvQueue(): Promise<void> {
  if (globalHolder.__digiChoiceKvQueue) {
    await globalHolder.__digiChoiceKvQueue;
  }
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

  // If either side explicitly executed EOD after BOD today, respect the newer EOD.
  if (incomingHasEodToday && !existingHasEodToday) {
    if (
      existing.bodCompletedDate === todayKey &&
      existing.bodStartedAt &&
      incoming.lastEodAt &&
      incoming.lastEodAt < existing.bodStartedAt
    ) {
      // Incoming EOD was actually BEFORE existing BOD -> existing BOD wins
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
      // Incoming BOD happened AFTER existing EOD -> incoming BOD wins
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
  if (isKvRequired()) return;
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

  // Never fall back to stale repo `.data/store-ops.json` or os.tmpdir() in prod/serverless.
  if (!isKvRequired()) {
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
  }

  const init = createInitialState();
  globalHolder.__digiChoiceStoreState = init;
  if (!resolveKvRestConfig() && !isKvRequired()) {
    saveStoreOpsStateToDisk(init);
  }
  return init;
}

function commitStoreOpsStateInternal(
  nextState: SharedStoreOpsPayload,
  options?: { skipKvEnqueue?: boolean }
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
  if (!options?.skipKvEnqueue) {
    void enqueueKvWrite(KV_STORE_OPS_KEY, committed).catch((err) => {
      console.error("[kv-store] Background store-ops write failed:", err);
    });
  }
  return committed;
}

export function commitStoreOpsState(
  nextState: SharedStoreOpsPayload
): SharedStoreOpsPayload {
  return commitStoreOpsStateInternal(nextState, { skipKvEnqueue: false });
}

export async function ensureStoreOpsHydratedAsync(): Promise<SharedStoreOpsPayload> {
  const cfg = assertKvConfiguredForProd();
  if (cfg) {
    await flushKvQueue();
    const remote = await kvGetJson<Partial<SharedStoreOpsPayload>>(KV_STORE_OPS_KEY);
    const todayKey = getOperationalDateParts().dateKey;
    if (remote && typeof remote === "object") {
      const hydrated = hydrateStateFromParsed(remote);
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
        const mergedDaily = resolveMonotonicDailyOps(
          base.dailyOps,
          other.dailyOps,
          todayKey
        );

        const mergedState: SharedStoreOpsPayload = {
          ...base,
          dailyOps: mergedDaily,
        };
        globalHolder.__digiChoiceStoreState = mergedState;
      }
      saveStoreOpsStateToDisk(globalHolder.__digiChoiceStoreState);
    } else if (!globalHolder.__digiChoiceStoreState) {
      globalHolder.__digiChoiceStoreState = createInitialState();
    }
    globalHolder.__digiChoiceStoreOpsKvHydrated = true;
    return globalHolder.__digiChoiceStoreState;
  }

  return loadStoreOpsState();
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

function makeEmptyErrorState(): SharedStoreOpsPayload {
  return globalHolder.__digiChoiceStoreState || createInitialState();
}

function resolveStorageErrorResult(err: unknown): StoreOpsActionResult {
  const isKvErr = err instanceof KvStorageError;
  return {
    statusCode: isKvErr ? err.statusCode : 503,
    ok: false,
    storageBackend: isKvErr ? err.backend : "kv_error",
    serverNowIso: new Date().toISOString(),
    error:
      err instanceof Error
        ? err.message
        : "Terjadi kegagalan penyimpanan data di server.",
    state: makeEmptyErrorState(),
    mutated: false,
  };
}

export async function checkAndRunAutoEodServerAsync(): Promise<{
  ok: boolean;
  statusCode: number;
  triggered: boolean;
  storageBackend: StorageBackend;
  serverNowIso: string;
  state: SharedStoreOpsPayload;
  error?: string;
}> {
  try {
    await ensureStoreOpsHydratedAsync();
    const result = checkAndRunAutoEodServerInternal({ skipKvEnqueue: true });
    if (result.triggered) {
      await enqueueKvWrite(KV_STORE_OPS_KEY, result.state);
    }
    return {
      ok: true,
      statusCode: 200,
      triggered: result.triggered,
      storageBackend: getActiveStorageBackend(),
      serverNowIso: new Date().toISOString(),
      state: result.state,
    };
  } catch (err) {
    const errRes = resolveStorageErrorResult(err);
    return {
      ok: false,
      statusCode: errRes.statusCode,
      triggered: false,
      storageBackend: errRes.storageBackend,
      serverNowIso: errRes.serverNowIso,
      state: errRes.state,
      error: errRes.error,
    };
  }
}

export async function executeStoreOpsActionAsync(
  body: Record<string, unknown>
): Promise<StoreOpsActionResult> {
  try {
    await ensureStoreOpsHydratedAsync();
    const result = executeStoreOpsActionInternal(body, { skipKvEnqueue: true });
    if (result.mutated) {
      await enqueueKvWrite(KV_STORE_OPS_KEY, result.state);
    }
    return {
      ...result,
      storageBackend: getActiveStorageBackend(),
      serverNowIso: new Date().toISOString(),
    };
  } catch (err) {
    return resolveStorageErrorResult(err);
  }
}

function checkAndRunAutoEodServerInternal(options?: {
  skipKvEnqueue?: boolean;
}): {
  triggered: boolean;
  state: SharedStoreOpsPayload;
} {
  const current = loadStoreOpsState();
  const now = new Date();
  const todayKey = getOperationalDateParts(now).dateKey;

  // Never let automatic EOD wipe an active BOD for today before 23:59 WIB.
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
  return checkAndRunAutoEodServerInternal({ skipKvEnqueue: false });
}

function executeStoreOpsActionInternal(
  body: Record<string, unknown>,
  options?: { skipKvEnqueue?: boolean }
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
    // Strictly reject arbitrary client overwrites. Perform safe monotonic merge only
    // when the server is missing data (never shrink SOH, batches, history, or revert BOD).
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
  return executeStoreOpsActionInternal(body, { skipKvEnqueue: false });
}

export function loadMasterBundleServer(): Record<string, unknown> | null {
  if (globalHolder.__digiChoiceMasterBundle !== undefined) {
    return globalHolder.__digiChoiceMasterBundle;
  }

  if (!isKvRequired()) {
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
  }

  return null;
}

function saveMasterBundleToDisk(stamped: Record<string, unknown> | null): void {
  if (isKvRequired()) return;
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
  void enqueueKvWrite(KV_MASTER_BUNDLE_KEY, stamped).catch((err) => {
    console.error("[kv-store] Background master-bundle write failed:", err);
  });

  const current = loadStoreOpsState();
  return commitStoreOpsStateInternal(
    {
      ...current,
      masterRevision: (current.masterRevision || 0) + 1,
    },
    { skipKvEnqueue: false }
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
  try {
    const cfg = assertKvConfiguredForProd();
    if (cfg) {
      await flushKvQueue();
      globalHolder.__digiChoiceMasterBundleKvHydrated = true;
      const remoteRaw = await kvGetJson<Record<string, unknown> | null>(
        KV_MASTER_BUNDLE_KEY
      );
      if (remoteRaw && typeof remoteRaw === "object") {
        const remote = {
          schemaVersion: MASTER_CACHE_SCHEMA_VERSION,
          ...remoteRaw,
        };
        globalHolder.__digiChoiceMasterBundle = remote;
        saveMasterBundleToDisk(remote);
        return {
          ok: true,
          statusCode: 200,
          bundle: remote,
          storageBackend: "kv",
          serverNowIso: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        statusCode: 200,
        bundle: null,
        storageBackend: "kv",
        serverNowIso: new Date().toISOString(),
      };
    }
    return {
      ok: true,
      statusCode: 200,
      bundle: loadMasterBundleServer(),
      storageBackend: getActiveStorageBackend(),
      serverNowIso: new Date().toISOString(),
    };
  } catch (err) {
    const errRes = resolveStorageErrorResult(err);
    return {
      ok: false,
      statusCode: errRes.statusCode,
      bundle: null,
      storageBackend: errRes.storageBackend,
      serverNowIso: errRes.serverNowIso,
      error: errRes.error,
    };
  }
}

export async function saveMasterBundleServerAsync(
  bundle: Record<string, unknown> | null
): Promise<StoreOpsActionResult> {
  try {
    await ensureStoreOpsHydratedAsync();
    const stamped =
      bundle && typeof bundle === "object"
        ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...bundle }
        : null;
    globalHolder.__digiChoiceMasterBundle = stamped;
    saveMasterBundleToDisk(stamped);

    const current = loadStoreOpsState();
    const nextState = commitStoreOpsStateInternal(
      {
        ...current,
        masterRevision: (current.masterRevision || 0) + 1,
      },
      { skipKvEnqueue: true }
    );

    if (resolveKvRestConfig() || isKvRequired()) {
      await enqueueKvWrite(KV_MASTER_BUNDLE_KEY, stamped);
      await enqueueKvWrite(KV_STORE_OPS_KEY, nextState);
    }

    return {
      statusCode: 200,
      ok: true,
      state: nextState,
      storageBackend: getActiveStorageBackend(),
      serverNowIso: new Date().toISOString(),
      mutated: true,
    };
  } catch (err) {
    return resolveStorageErrorResult(err);
  }
}

export interface StoreOpsHealthStatus {
  ok: boolean;
  statusCode: number;
  storageBackend: StorageBackend;
  kvConfigured: boolean;
  kvReachable: boolean;
  sohCount: number;
  bodCompletedDate: string | null;
  bodActiveToday: boolean;
  version: number;
  updatedAt: string;
  serverNowIso: string;
  error?: string;
}

export async function getStoreOpsHealthAsync(): Promise<StoreOpsHealthStatus> {
  const cfg = resolveKvRestConfig();
  const kvConfigured = Boolean(cfg);
  const serverNowIso = new Date().toISOString();
  const todayKey = getOperationalDateParts().dateKey;

  try {
    const state = await ensureStoreOpsHydratedAsync();
    const storageBackend = getActiveStorageBackend();
    return {
      ok: true,
      statusCode: 200,
      storageBackend,
      kvConfigured,
      kvReachable: kvConfigured,
      sohCount: Array.isArray(state.sohItems) ? state.sohItems.length : 0,
      bodCompletedDate: state.dailyOps.bodCompletedDate,
      bodActiveToday: state.dailyOps.bodCompletedDate === todayKey,
      version: state.version,
      updatedAt: state.updatedAt,
      serverNowIso,
    };
  } catch (err) {
    const isKvErr = err instanceof KvStorageError;
    const state = makeEmptyErrorState();
    return {
      ok: false,
      statusCode: isKvErr ? err.statusCode : 503,
      storageBackend: isKvErr ? err.backend : "kv_error",
      kvConfigured,
      kvReachable: false,
      sohCount: Array.isArray(state.sohItems) ? state.sohItems.length : 0,
      bodCompletedDate: state.dailyOps.bodCompletedDate,
      bodActiveToday: state.dailyOps.bodCompletedDate === todayKey,
      version: state.version,
      updatedAt: state.updatedAt,
      serverNowIso,
      error:
        err instanceof Error
          ? err.message
          : "Gagal memeriksa kesehatan penyimpanan.",
    };
  }
}
