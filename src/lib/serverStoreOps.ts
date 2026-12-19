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
} from "@/types/ascg";
import { STAFF_PRESETS, normalizeStoredBatchState } from "./batchCart";
import { MASTER_CACHE_SCHEMA_VERSION } from "./masterStorage";
import { SEED_ACTIVE_PROMOS, deduplicateActivePromos } from "./promoEngine";
import {
  INITIAL_DAILY_OPS,
  executeBod,
  executeEodArchiveAndReset,
  getOperationalDateParts,
  isCartLockedByBod,
  reconcileSohWithBatchTransitions,
  resolveSeedSohUnitPrice,
  shouldTriggerAutoEod,
} from "./storeOperations";

function getPrimaryDataDir(): string {
  return process.env.DIGICHOICE_DATA_DIR || path.join(process.cwd(), ".data");
}

const FALLBACK_DATA_DIR = path.join(os.tmpdir(), "digichoice-data");
const KV_STORE_OPS_KEY = "digichoice:store-ops:v1";
const KV_MASTER_BUNDLE_KEY = "digichoice:master-bundle:v1";

type GlobalStoreHolder = typeof globalThis & {
  __digiChoiceStoreState?: SharedStoreOpsPayload;
  __digiChoiceMasterBundle?: Record<string, unknown> | null;
  __digiChoiceResolvedDataDir?: string;
  __digiChoiceStoreOpsKvHydrated?: boolean;
  __digiChoiceMasterBundleKvHydrated?: boolean;
  __digiChoicePendingKvWrite?: Promise<void> | null;
};

const globalHolder = globalThis as GlobalStoreHolder;

export function resetServerStoreOpsForTest(): void {
  delete globalHolder.__digiChoiceStoreState;
  delete globalHolder.__digiChoiceMasterBundle;
  delete globalHolder.__digiChoiceResolvedDataDir;
  delete globalHolder.__digiChoiceStoreOpsKvHydrated;
  delete globalHolder.__digiChoiceMasterBundleKvHydrated;
  delete globalHolder.__digiChoicePendingKvWrite;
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

async function kvGetJson<T>(key: string): Promise<T | null> {
  const cfg = resolveKvRestConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["GET", key]),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: unknown };
    if (data?.result === null || data?.result === undefined) return null;
    if (typeof data.result === "string") {
      return JSON.parse(data.result) as T;
    }
    return data.result as T;
  } catch (err) {
    console.warn(`[kv-store] GET ${key} failed, using local fallback:`, err);
    return null;
  }
}

async function kvSetJson(key: string, payload: unknown): Promise<void> {
  const cfg = resolveKvRestConfig();
  if (!cfg) return;
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", key, JSON.stringify(payload)]),
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`[kv-store] SET ${key} HTTP ${res.status}`);
    }
  } catch (err) {
    console.warn(`[kv-store] SET ${key} failed (local cache kept):`, err);
  }
}

function enqueueKvWrite(key: string, payload: unknown): Promise<void> {
  if (!resolveKvRestConfig()) return Promise.resolve();
  const writePromise = kvSetJson(key, payload);
  globalHolder.__digiChoicePendingKvWrite = writePromise;
  return writePromise;
}

function resolveWritableDataDir(): string {
  if (globalHolder.__digiChoiceResolvedDataDir) {
    return globalHolder.__digiChoiceResolvedDataDir;
  }

  const primaryDir = getPrimaryDataDir();
  const candidates = process.env.DIGICHOICE_DATA_DIR
    ? [primaryDir]
    : [primaryDir, FALLBACK_DATA_DIR];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) {
        fs.mkdirSync(candidate, { recursive: true });
      }
      const probe = path.join(candidate, `.probe-${process.pid}`);
      fs.writeFileSync(probe, "1", "utf8");
      fs.unlinkSync(probe);
      globalHolder.__digiChoiceResolvedDataDir = candidate;
      return candidate;
    } catch {
      // Read-only filesystem (e.g. serverless deployment) — fall back to os.tmpdir()
    }
  }

  globalHolder.__digiChoiceResolvedDataDir = FALLBACK_DATA_DIR;
  return FALLBACK_DATA_DIR;
}

function getStoreOpsFilePath(): string {
  return path.join(resolveWritableDataDir(), "store-ops.json");
}

function getMasterBundleFilePath(): string {
  return path.join(resolveWritableDataDir(), "master-bundle.json");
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
    sohItems: Array.isArray(parsed.sohItems)
      ? parsed.sohItems.map((item) => {
          if (item && (!item.unitPrice || Number(item.unitPrice) <= 0)) {
            const fallbackPrice = resolveSeedSohUnitPrice(item);
            if (fallbackPrice > 0) {
              return { ...item, unitPrice: fallbackPrice };
            }
          }
          return item;
        })
      : [],
    sohDeductionLogs: Array.isArray(parsed.sohDeductionLogs)
      ? parsed.sohDeductionLogs
      : [],
    activePromos: Array.isArray(parsed.activePromos)
      ? deduplicateActivePromos(parsed.activePromos)
      : promoCleared
      ? []
      : [...SEED_ACTIVE_PROMOS],
    staffPresets: cleanStaffPresets(parsed.staffPresets),
    sohExplicitlyCleared: Boolean(parsed.sohExplicitlyCleared),
    promoExplicitlyCleared: promoCleared,
    masterRevision: Number(parsed.masterRevision || 0),
    updatedAt: String(parsed.updatedAt || new Date().toISOString()),
  };
}

function saveStoreOpsStateToDisk(state: SharedStoreOpsPayload): void {
  try {
    const file = getStoreOpsFilePath();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${file}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpFile, file);
  } catch (err) {
    console.warn("[store-ops] Disk persistence skipped (memory state kept):", err);
  }
}

export function loadStoreOpsState(): SharedStoreOpsPayload {
  if (globalHolder.__digiChoiceStoreState) {
    return globalHolder.__digiChoiceStoreState;
  }

  const candidatePaths = process.env.DIGICHOICE_DATA_DIR
    ? [getStoreOpsFilePath()]
    : Array.from(
        new Set([
          getStoreOpsFilePath(),
          path.join(getPrimaryDataDir(), "store-ops.json"),
          path.join(FALLBACK_DATA_DIR, "store-ops.json"),
        ])
      );

  for (const filePath of candidatePaths) {
    try {
      if (!fs.existsSync(filePath)) continue;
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

export function commitStoreOpsState(
  nextState: SharedStoreOpsPayload
): SharedStoreOpsPayload {
  const current = loadStoreOpsState();
  const committed: SharedStoreOpsPayload = {
    ...nextState,
    version: Math.max(1, current.version + 1),
    updatedAt: new Date().toISOString(),
  };
  globalHolder.__digiChoiceStoreState = committed;
  saveStoreOpsStateToDisk(committed);
  void enqueueKvWrite(KV_STORE_OPS_KEY, committed);
  return committed;
}

export async function ensureStoreOpsHydratedAsync(): Promise<SharedStoreOpsPayload> {
  if (resolveKvRestConfig()) {
    if (globalHolder.__digiChoicePendingKvWrite) {
      await globalHolder.__digiChoicePendingKvWrite.catch(() => {});
    }
    const remote = await kvGetJson<Partial<SharedStoreOpsPayload>>(KV_STORE_OPS_KEY);
    if (remote && typeof remote === "object") {
      const hydrated = hydrateStateFromParsed(remote);
      const localMem = globalHolder.__digiChoiceStoreState;
      const todayKey = getOperationalDateParts().dateKey;
      const remoteHasFreshBod =
        Boolean(localMem) &&
        !localMem!.dailyOps.bodCompletedDate &&
        hydrated.dailyOps.bodCompletedDate === todayKey &&
        hydrated.version >= localMem!.version;
      const remoteIsNewer =
        !localMem ||
        hydrated.version > localMem.version ||
        (hydrated.version === localMem.version && hydrated.updatedAt > localMem.updatedAt) ||
        remoteHasFreshBod;
      if (remoteIsNewer) {
        globalHolder.__digiChoiceStoreState = hydrated;
        saveStoreOpsStateToDisk(hydrated);
      }
    }
    globalHolder.__digiChoiceStoreOpsKvHydrated = true;
  }
  return loadStoreOpsState();
}

export async function checkAndRunAutoEodServerAsync(): Promise<{
  triggered: boolean;
  state: SharedStoreOpsPayload;
}> {
  await ensureStoreOpsHydratedAsync();
  const result = checkAndRunAutoEodServer();
  if (result.triggered) {
    await enqueueKvWrite(KV_STORE_OPS_KEY, result.state);
  }
  return result;
}

export async function executeStoreOpsActionAsync(
  body: Record<string, unknown>
): Promise<StoreOpsActionResult> {
  await ensureStoreOpsHydratedAsync();
  const result = executeStoreOpsAction(body);
  if (result.mutated) {
    await enqueueKvWrite(KV_STORE_OPS_KEY, result.state);
  }
  return result;
}

export function checkAndRunAutoEodServer(): {
  triggered: boolean;
  state: SharedStoreOpsPayload;
} {
  const current = loadStoreOpsState();
  const now = new Date();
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
  const committed = commitStoreOpsState({
    ...current,
    dailyOps: eod.dailyOps,
    batches: eod.batches,
    nextBatchNumber: eod.nextBatchNumber,
    activityHistory: eod.activityHistory,
  });
  return { triggered: true, state: committed };
}

export type StoreOpsActionResult = {
  statusCode: number;
  ok: boolean;
  state: SharedStoreOpsPayload;
  error?: string;
  archivedEntry?: ActivityHistoryEntry;
  mutated: boolean;
};

export function executeStoreOpsAction(
  body: Record<string, unknown>
): StoreOpsActionResult {
  const { state: currentAfterAutoEod } = checkAndRunAutoEodServer();
  const action = String(body?.action || "");

  if (action === "BOD_START") {
    const staffName = String(body?.staffName || "").trim();
    const nextDaily = executeBod(currentAfterAutoEod.dailyOps, staffName);
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      dailyOps: nextDaily,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "EOD_RUN") {
    const eod = executeEodArchiveAndReset({
      dailyOps: currentAfterAutoEod.dailyOps,
      batches: currentAfterAutoEod.batches,
      activityHistory: currentAfterAutoEod.activityHistory,
      forced: Boolean(body?.forced),
    });
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      dailyOps: eod.dailyOps,
      batches: eod.batches,
      nextBatchNumber: eod.nextBatchNumber,
      activityHistory: eod.activityHistory,
    });
    return {
      statusCode: 200,
      ok: true,
      state: updated,
      archivedEntry: eod.archivedEntry,
      mutated: true,
    };
  }

  if (action === "REPLACE_BATCHES") {
    const incomingBatches = Array.isArray(body?.batches)
      ? (body.batches as CartBatch[])
      : [];
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps) && incomingBatches.length > 0) {
      return {
        statusCode: 409,
        ok: false,
        error: "Keranjang terkunci sebelum Begin of Day (BOD) dijalankan hari ini.",
        state: currentAfterAutoEod,
        mutated: false,
      };
    }

    const normalized = normalizeStoredBatchState({
      batches: incomingBatches,
      nextBatchNumber: Number(body?.nextBatchNumber || currentAfterAutoEod.nextBatchNumber),
    });

    const reconciled = reconcileSohWithBatchTransitions({
      prevBatches: currentAfterAutoEod.batches,
      nextBatches: normalized.batches,
      sohItems: currentAfterAutoEod.sohItems,
      sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
    });

    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      batches: normalized.batches,
      nextBatchNumber: normalized.nextBatchNumber,
      sohItems: reconciled.sohItems,
      sohDeductionLogs: reconciled.sohDeductionLogs,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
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
        const updated = commitStoreOpsState({
          ...currentAfterAutoEod,
          sohItems: incomingSoh,
        });
        return { statusCode: 200, ok: true, state: updated, mutated: true };
      }
    }
    return { statusCode: 200, ok: true, state: currentAfterAutoEod, mutated: false };
  }

  if (action === "UPLOAD_SOH") {
    const incomingSoh = Array.isArray(body?.sohItems)
      ? (body.sohItems as SohItem[])
      : [];
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      sohItems: incomingSoh,
      sohExplicitlyCleared: false,
      masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "CLEAR_SOH") {
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      sohItems: [],
      sohExplicitlyCleared: true,
      masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "UPLOAD_PROMO") {
    const incomingPromos = Array.isArray(body?.activePromos)
      ? deduplicateActivePromos(body.activePromos as ActivePromoRule[])
      : [];
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      activePromos: incomingPromos,
      promoExplicitlyCleared: false,
      masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "CLEAR_PROMO") {
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      activePromos: [],
      promoExplicitlyCleared: true,
      masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "TOGGLE_PROMO") {
    const targetId = String(body?.id || "");
    const nextPromos = currentAfterAutoEod.activePromos.map((p) =>
      p.id === targetId ? { ...p, isActive: !p.isActive } : p
    );
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      activePromos: nextPromos,
      masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "UPDATE_STAFF_PRESETS") {
    const presets = Array.isArray(body?.staffPresets)
      ? body.staffPresets
          .map((x: unknown) => String(x).trim())
          .filter((x: string) => Boolean(x) && /[A-Za-z]/.test(x) && !/^\d+$/.test(x))
      : [];
    if (presets.length > 0) {
      const updated = commitStoreOpsState({
        ...currentAfterAutoEod,
        staffPresets: presets,
      });
      return { statusCode: 200, ok: true, state: updated, mutated: true };
    }
    return { statusCode: 200, ok: true, state: currentAfterAutoEod, mutated: false };
  }

  if (action === "NOTIFY_MASTER_UPDATE") {
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      masterRevision: (currentAfterAutoEod.masterRevision || 0) + 1,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "SYNC_CLIENT_SNAPSHOT") {
    // Re-hydrates a fresh serverless cold-start instance from the client's cached snapshot
    // ONLY when the server has not progressed past initial state yet.
    const isServerFresh =
      currentAfterAutoEod.version <= 1 &&
      !currentAfterAutoEod.dailyOps.bodCompletedDate &&
      currentAfterAutoEod.batches.length === 0 &&
      currentAfterAutoEod.activityHistory.length === 0;
    if (!isServerFresh) {
      return { statusCode: 200, ok: true, state: currentAfterAutoEod, mutated: false };
    }

    const todayKey = getOperationalDateParts().dateKey;
    const rawDaily = (body?.dailyOps || {}) as Partial<DailyOpsState>;
    const normalizedBatches = normalizeStoredBatchState({
      batches: Array.isArray(body?.batches) ? (body.batches as CartBatch[]) : [],
      nextBatchNumber: Number(body?.nextBatchNumber || 1),
    });
    const nextDaily: DailyOpsState = {
      ...currentAfterAutoEod.dailyOps,
      bodCompletedDate:
        currentAfterAutoEod.dailyOps.bodCompletedDate ||
        (rawDaily.bodCompletedDate === todayKey ? todayKey : null),
      bodStartedAt:
        currentAfterAutoEod.dailyOps.bodStartedAt ||
        (rawDaily.bodCompletedDate === todayKey && rawDaily.bodStartedAt
          ? String(rawDaily.bodStartedAt)
          : null),
      bodStartedBy:
        currentAfterAutoEod.dailyOps.bodStartedBy ||
        (rawDaily.bodCompletedDate === todayKey && rawDaily.bodStartedBy
          ? String(rawDaily.bodStartedBy)
          : undefined),
    };

    const incomingSoh = Array.isArray(body?.sohItems) ? (body.sohItems as SohItem[]) : [];
    const incomingPromos = Array.isArray(body?.activePromos)
      ? (body.activePromos as ActivePromoRule[])
      : currentAfterAutoEod.activePromos;
    const incomingHistory = Array.isArray(body?.activityHistory)
      ? (body.activityHistory as ActivityHistoryEntry[])
      : currentAfterAutoEod.activityHistory;

    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      dailyOps: nextDaily,
      batches:
        nextDaily.bodCompletedDate === todayKey ? normalizedBatches.batches : [],
      nextBatchNumber:
        nextDaily.bodCompletedDate === todayKey ? normalizedBatches.nextBatchNumber : 1,
      sohItems: incomingSoh.length > 0 ? incomingSoh : currentAfterAutoEod.sohItems,
      activePromos: incomingPromos,
      activityHistory: incomingHistory,
      staffPresets: cleanStaffPresets(body?.staffPresets),
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  return {
    statusCode: 400,
    ok: false,
    error: `Unknown action: ${action}`,
    state: currentAfterAutoEod,
    mutated: false,
  };
}

export function loadMasterBundleServer(): Record<string, unknown> | null {
  if (globalHolder.__digiChoiceMasterBundle !== undefined) {
    return globalHolder.__digiChoiceMasterBundle;
  }

  const candidatePaths = process.env.DIGICHOICE_DATA_DIR
    ? [getMasterBundleFilePath()]
    : Array.from(
        new Set([
          getMasterBundleFilePath(),
          path.join(getPrimaryDataDir(), "master-bundle.json"),
          path.join(FALLBACK_DATA_DIR, "master-bundle.json"),
        ])
      );

  for (const filePath of candidatePaths) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const rawParsed = JSON.parse(raw) as Record<string, unknown> | null;
      const parsed =
        rawParsed && typeof rawParsed === "object"
          ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...rawParsed }
          : null;
      globalHolder.__digiChoiceMasterBundle = parsed;
      return parsed;
    } catch {
      // ignore corrupted or unreadable file
    }
  }

  return null;
}

export function saveMasterBundleServer(
  bundle: Record<string, unknown> | null
): SharedStoreOpsPayload {
  const stamped =
    bundle && typeof bundle === "object"
      ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...bundle }
      : null;
  globalHolder.__digiChoiceMasterBundle = stamped;
  try {
    const file = getMasterBundleFilePath();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(stamped), "utf8");
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn("[master-bundle] Disk persistence skipped (memory state kept):", err);
  }

  void enqueueKvWrite(KV_MASTER_BUNDLE_KEY, stamped);

  const current = loadStoreOpsState();
  return commitStoreOpsState({
    ...current,
    masterRevision: (current.masterRevision || 0) + 1,
  });
}

export async function loadMasterBundleServerAsync(): Promise<Record<string, unknown> | null> {
  if (resolveKvRestConfig()) {
    if (globalHolder.__digiChoicePendingKvWrite) {
      await globalHolder.__digiChoicePendingKvWrite.catch(() => {});
    }
    globalHolder.__digiChoiceMasterBundleKvHydrated = true;
    const remoteRaw = await kvGetJson<Record<string, unknown> | null>(KV_MASTER_BUNDLE_KEY);
    if (remoteRaw && typeof remoteRaw === "object") {
      const remote = { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...remoteRaw };
      globalHolder.__digiChoiceMasterBundle = remote;
      try {
        const file = getMasterBundleFilePath();
        const dir = path.dirname(file);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(remote), "utf8");
      } catch {
        // ignore read-only fs errors
      }
      return remote;
    }
  }
  return loadMasterBundleServer();
}

export async function saveMasterBundleServerAsync(
  bundle: Record<string, unknown> | null
): Promise<SharedStoreOpsPayload> {
  await ensureStoreOpsHydratedAsync();
  const state = saveMasterBundleServer(bundle);
  await Promise.all([
    enqueueKvWrite(KV_MASTER_BUNDLE_KEY, bundle || null),
    enqueueKvWrite(KV_STORE_OPS_KEY, state),
  ]);
  return state;
}
