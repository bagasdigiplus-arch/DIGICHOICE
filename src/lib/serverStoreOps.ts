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
import { SEED_ACTIVE_PROMOS } from "./promoEngine";
import {
  INITIAL_DAILY_OPS,
  executeBod,
  executeEodArchiveAndReset,
  getOperationalDateParts,
  isCartLockedByBod,
  reconcileSohWithBatchTransitions,
  shouldTriggerAutoEod,
} from "./storeOperations";

function getPrimaryDataDir(): string {
  return process.env.DIGICHOICE_DATA_DIR || path.join(process.cwd(), ".data");
}

const FALLBACK_DATA_DIR = path.join(os.tmpdir(), "digichoice-data");

type GlobalStoreHolder = typeof globalThis & {
  __digiChoiceStoreState?: SharedStoreOpsPayload;
  __digiChoiceMasterBundle?: Record<string, unknown> | null;
  __digiChoiceResolvedDataDir?: string;
};

const globalHolder = globalThis as GlobalStoreHolder;

export function resetServerStoreOpsForTest(): void {
  delete globalHolder.__digiChoiceStoreState;
  delete globalHolder.__digiChoiceMasterBundle;
  delete globalHolder.__digiChoiceResolvedDataDir;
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
    sohItems: Array.isArray(parsed.sohItems) ? parsed.sohItems : [],
    sohDeductionLogs: Array.isArray(parsed.sohDeductionLogs)
      ? parsed.sohDeductionLogs
      : [],
    activePromos: Array.isArray(parsed.activePromos)
      ? parsed.activePromos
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
  return committed;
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
    const staffName = String(body?.staffName || "Supervisor / Staf Toko");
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
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "CLEAR_SOH") {
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      sohItems: [],
      sohExplicitlyCleared: true,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "UPLOAD_PROMO") {
    const incomingPromos = Array.isArray(body?.activePromos)
      ? (body.activePromos as ActivePromoRule[])
      : [];
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      activePromos: incomingPromos,
      promoExplicitlyCleared: false,
    });
    return { statusCode: 200, ok: true, state: updated, mutated: true };
  }

  if (action === "CLEAR_PROMO") {
    const updated = commitStoreOpsState({
      ...currentAfterAutoEod,
      activePromos: [],
      promoExplicitlyCleared: true,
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
        rawDaily.bodCompletedDate === todayKey ? todayKey : currentAfterAutoEod.dailyOps.bodCompletedDate,
      bodStartedAt:
        rawDaily.bodCompletedDate === todayKey && rawDaily.bodStartedAt
          ? String(rawDaily.bodStartedAt)
          : currentAfterAutoEod.dailyOps.bodStartedAt,
      bodStartedBy:
        rawDaily.bodCompletedDate === todayKey && rawDaily.bodStartedBy
          ? String(rawDaily.bodStartedBy)
          : currentAfterAutoEod.dailyOps.bodStartedBy,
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
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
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
  globalHolder.__digiChoiceMasterBundle = bundle || null;
  try {
    const file = getMasterBundleFilePath();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(bundle || null), "utf8");
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn("[master-bundle] Disk persistence skipped (memory state kept):", err);
  }

  const current = loadStoreOpsState();
  return commitStoreOpsState({
    ...current,
    masterRevision: (current.masterRevision || 0) + 1,
  });
}
