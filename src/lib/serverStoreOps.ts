import {catalogMembership} from "./catalogMembership";
import {applyEtpCheckChanges} from "./etpCheckChanges";
import {encodeMasterWire,MASTER_WIRE_LIMIT} from "./masterWire";
import {normalizeCatalogQuarantine,assertQuarantineTransition,blockedSaleItem,activeQuarantine} from "./catalogQuarantine";
import {hashUpload,promoUploadFingerprint} from "./sharedUploadHash";
import {sohStockSignature,sohQuantityBasis,findSohReceipt} from "./sohUploadVerification";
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
import {
  STAFF_PRESETS,
  createBatch,
  deleteBatch,
  normalizeStoredBatchState,
  setBatchStatus,
} from "./batchCart";
import { isSessionInvalidatedByEod, isSessionValidForDate, type StaffSessionUser } from "./staffAuth";
import { normalizeMasterBundle } from "./dataNormalizer";
import { buildQuickPosBatch } from "./quickPos";
import { MASTER_CACHE_SCHEMA_VERSION } from "./masterStorage";
import { deduplicateActivePromos } from "./promoEngine";
import {
  getEtpChecklistProgress,
  isBatchInEtpQueue,
  markBatchCompletedEtp,
  recordEtpCompletionInHistory,
} from "./uiShell";
import {
  INITIAL_DAILY_OPS,
  executeBod,
  executeEodArchiveAndReset,
  getOperationalDateParts,
  isCartLockedByBod,
  normalizeSkuKey,
  reconcileSohWithBatchTransitions,
  shouldTriggerAutoEod,
} from "./storeOperations";

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

const APPS_SCRIPT_READ_TIMEOUT_MS = 28_000;
const APPS_SCRIPT_WRITE_TIMEOUT_MS = 32_000;
const OPS_META_CACHE_TTL_MS = 2_500;
const LEGACY_PRICE_LIST_PROBE_TTL_MS = 60_000;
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

export const STORE_OPS_SCHEMA_VERSION = "t05-v1";
export const STORE_OPS_CELL_CHUNK_SIZE = 40_000;

export const STORE_OPS_TAB_NAMES = {
  META: "Store_Meta",
  BATCHES: "Active_Batches",
  SOH: "SOH_Items",
  PROMOS: "Active_Promos",
  LEGACY: "__DC_SYNC_STATE__",
} as const;

export const STORE_OPS_HEADERS = {
  META: ["key", "value", "updatedAt"],
  BATCHES: [
    "batchId",
    "batchNumber",
    "staffName",
    "status",
    "version",
    "updatedAt",
    "createdAt",
    "etpCompletedAt",
    "itemsCount",
    "payloadJson",
  ],
  SOH: [
    "normalizedSku",
    "sku",
    "productName",
    "itemType",
    "category",
    "lob",
    "brand",
    "onHandQty",
    "unitPrice",
    "updatedAt",
    "extraJson",
  ],
  PROMOS: [
    "promoId",
    "code",
    "title",
    "scope",
    "promoType",
    "isActive",
    "discountType",
    "discountValue",
    "minTransaction",
    "periodLabel",
    "updatedAt",
    "payloadJson",
  ],
} as const;

export type RemoteStorageFormat = "split_v1" | "legacy_blob";

export type SheetCellValue = string | number | boolean;

export interface SplitStoreOpsTables {
  storeMeta: SheetCellValue[][];
  activeBatches: SheetCellValue[][];
  sohItems: SheetCellValue[][];
  activePromos: SheetCellValue[][];
}

export interface SohDeltaPatch {
  normalizedSku: string;
  sku: string;
  deltaQty: number;
  absoluteQty: number;
}

export interface IncrementalOpsPatchPayload {
  action: "patchOpsState";
  schemaVersion: string;
  expectedVersion: number;
  actionReason?: string;
  metaRows: SheetCellValue[][];
  replaceMetaKeys?: string[];
  replaceBatches: boolean;
  batchRows?: SheetCellValue[][];
  upsertBatches?: SheetCellValue[][];
  deleteBatchIds?: string[];
  replaceSoh: boolean;
  sohRows?: SheetCellValue[][];
  sohDeltas?: SohDeltaPatch[];
  sohExplicitlyCleared: boolean;
  replacePromos: boolean;
  promoRows?: SheetCellValue[][];
  upsertPromos?: SheetCellValue[][];
  promoExplicitlyCleared: boolean;
  version: number;
  masterRevision: number;
  updatedAt: string;
}

interface AppsScriptOpsResponse {
  ok?: boolean;
  code?: string;
  error?: string;
  warning?: string;
  empty?: boolean;
  unchanged?: boolean;
  conflict?: boolean;
  legacyFallback?: boolean;
  storageFormat?: RemoteStorageFormat;
  version?: number;
  masterRevision?: number;
  masterBundleVersion?: number;
  masterBundleJson?: string;
  masterBundleSha?: string;
  quarantineGuardVersion?:number;
  updatedAt?: string;
  stateJson?: string;
  state?: Partial<SharedStoreOpsPayload>;
  tables?: Partial<SplitStoreOpsTables>;
}

type GlobalStoreHolder = typeof globalThis & {
  __digiChoiceStoreState?: SharedStoreOpsPayload;
  __digiChoiceMasterBundle?: Record<string, unknown> | null;
  __digiChoiceResolvedDataDir?: string;
  __digiChoiceOpsMetaCache?: OpsMetaCache;
  __digiChoiceHydrateInFlight?: Promise<StoreOpsHydrationResult>;
  __digiChoiceRemoteVersion?: number;
  __digiChoiceRemoteHydrated?: boolean;
  __digiChoiceRemoteStorageFormat?: RemoteStorageFormat;
  __digiChoiceLegacyFallbackWarned?: boolean;
  __digiChoiceSplitWriteFallbackWarned?: boolean;
  __digiChoiceAppsScriptQueue?: Promise<void>;
  __digiChoiceLastSyncError?: string | null;
  __digiChoiceLegacyPriceListOnlyUntil?: number;
  __digiChoiceLegacyPriceListLogged?: boolean;
  __digiChoiceAuthRequiredUntil?: number;
  __digiChoiceAuthRequiredLogged?: boolean;
  __digiChoiceSyncConfigWarnLogged?: boolean;
};

const globalHolder = globalThis as GlobalStoreHolder;

export function resetServerStoreOpsForTest(): void {
  delete globalHolder.__digiChoiceStoreState;
  delete globalHolder.__digiChoiceMasterBundle;
  delete globalHolder.__digiChoiceResolvedDataDir;
  delete globalHolder.__digiChoiceOpsMetaCache;
  delete globalHolder.__digiChoiceHydrateInFlight;
  delete globalHolder.__digiChoiceRemoteVersion;
  delete globalHolder.__digiChoiceRemoteHydrated;
  delete globalHolder.__digiChoiceRemoteStorageFormat;
  delete globalHolder.__digiChoiceLegacyFallbackWarned;
  delete globalHolder.__digiChoiceSplitWriteFallbackWarned;
  delete globalHolder.__digiChoiceAppsScriptQueue;
  delete globalHolder.__digiChoiceLastSyncError;
  delete globalHolder.__digiChoiceLegacyPriceListOnlyUntil;
  delete globalHolder.__digiChoiceLegacyPriceListLogged;
  delete globalHolder.__digiChoiceAuthRequiredUntil;
  delete globalHolder.__digiChoiceAuthRequiredLogged;
  delete globalHolder.__digiChoiceSyncConfigWarnLogged;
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
      secret: String(
        process.env.GOOGLE_APPS_SCRIPT_SECRET || process.env.SYNC_SECRET || ""
      ).trim(),
    };
  } catch {
    return null;
  }
}

function isExplicitStoreOpsUrlConfigured(): boolean {
  return Boolean(String(process.env.GOOGLE_APPS_SCRIPT_URL || "").trim());
}

function isLegacyPriceListOnlyActive(): boolean {
  return (
    !isExplicitStoreOpsUrlConfigured() &&
    typeof globalHolder.__digiChoiceLegacyPriceListOnlyUntil === "number" &&
    Date.now() < globalHolder.__digiChoiceLegacyPriceListOnlyUntil
  );
}

function isAppsScriptAuthRequiredActive(): boolean {
  const cfg = resolveAppsScriptSyncConfig();
  return (
    !isExplicitStoreOpsUrlConfigured() &&
    !cfg?.secret &&
    typeof globalHolder.__digiChoiceAuthRequiredUntil === "number" &&
    Date.now() < globalHolder.__digiChoiceAuthRequiredUntil
  );
}

function getEffectiveAppsScriptSyncConfig(): AppsScriptSyncConfig | null {
  if (isLegacyPriceListOnlyActive() || isAppsScriptAuthRequiredActive()) {
    return null;
  }
  return resolveAppsScriptSyncConfig();
}

function isUnsupportedOpsActionError(code?: string, error?: string): boolean {
  if (code === "UNSUPPORTED_ACTION") return true;
  const msg = String(error || "");
  return /action\b.*\btidak dikenali|unsupported\s+action/i.test(msg);
}

const MANUAL_EOD_DEBOUNCE_MS = 60_000;

export function getSyncEnvConfigWarning(): string | null {
  if (process.env.NODE_ENV !== "production") return null;
  const priceListUrl = String(process.env.APPS_SCRIPT_PRICE_LIST_URL || "").trim();
  if (!priceListUrl) return null;

  const missing: string[] = [];
  if (!String(process.env.GOOGLE_APPS_SCRIPT_URL || "").trim()) {
    missing.push("GOOGLE_APPS_SCRIPT_URL");
  }
  if (
    !String(
      process.env.GOOGLE_APPS_SCRIPT_SECRET || process.env.SYNC_SECRET || ""
    ).trim()
  ) {
    missing.push("GOOGLE_APPS_SCRIPT_SECRET");
  }
  if (missing.length === 0) return null;

  return `Konfigurasi sinkronisasi production tidak lengkap: APPS_SCRIPT_PRICE_LIST_URL terisi tetapi ${missing.join(
    " dan "
  )} kosong. Aplikasi berisiko jatuh ke disk/memori lokal.`;
}

function logSyncEnvConfigWarningIfNeeded(): void {
  const warning = getSyncEnvConfigWarning();
  if (!warning) return;
  if (!globalHolder.__digiChoiceSyncConfigWarnLogged) {
    globalHolder.__digiChoiceSyncConfigWarnLogged = true;
    console.error(`[store-ops][ENV-WARNING] ${warning}`);
  }
}

export function getActiveStorageBackend(): StorageBackend {
  logSyncEnvConfigWarningIfNeeded();
  if (getEffectiveAppsScriptSyncConfig()) return "apps_script";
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

export function chunkStringForSheetCells(
  raw: string,
  maxLen: number = STORE_OPS_CELL_CHUNK_SIZE
): string[] {
  if (!raw) return [];
  const safeMax = Math.max(1000, Math.floor(maxLen));
  const parts: string[] = [];
  for (let offset = 0; offset < raw.length; offset += safeMax) {
    parts.push(raw.slice(offset, offset + safeMax));
  }
  return parts;
}

function serializeChunkedMetaEntries(
  prefix: string,
  value: unknown,
  updatedAt: string
): SheetCellValue[][] {
  const json = JSON.stringify(Array.isArray(value) ? value : []);
  const chunks = chunkStringForSheetCells(json, STORE_OPS_CELL_CHUNK_SIZE);
  const rows: SheetCellValue[][] = [[`${prefix}_chunkCount`, chunks.length, updatedAt]];
  chunks.forEach((chunk, idx) => {
    rows.push([`${prefix}_${idx}`, chunk, updatedAt]);
  });
  return rows;
}

function deserializeChunkedMetaEntries<T>(
  map: Map<string, string>,
  prefix: string
): T[] {
  const rawCount = Number(map.get(`${prefix}_chunkCount`) || 0);
  if (Number.isFinite(rawCount) && rawCount > 0) {
    let joined = "";
    for (let i = 0; i < rawCount; i++) {
      joined += map.get(`${prefix}_${i}`) || "";
    }
    try {
      const parsed = JSON.parse(joined);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  const single = map.get(prefix);
  if (single) {
    try {
      const parsed = JSON.parse(single);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function serializeBatchRow(batch: CartBatch, fallbackUpdatedAt: string): SheetCellValue[] {
  const updatedAt = String(batch.updatedAt || fallbackUpdatedAt);
  const itemsCount = Array.isArray(batch.items) ? batch.items.length : 0;
  return [
    String(batch.id || ""),
    Number(batch.batchNumber || 0),
    String(batch.staffName || ""),
    String(batch.status || "Hold"),
    Number(batch.version || 1),
    updatedAt,
    String(batch.createdAt || ""),
    String(batch.etpCompletedAt || ""),
    itemsCount,
    JSON.stringify(batch),
  ];
}

function serializeSohRow(item: SohItem, updatedAt: string): SheetCellValue[] {
  const sku = String(item.sku || "").trim();
  const normalizedSku = normalizeSkuKey(sku);
  const {
    sku: _s,
    productName,
    itemType,
    category,
    lob,
    brand,
    onHandQty,
    unitPrice,
    ...rest
  } = item as SohItem & Record<string, unknown>;
  void _s;
  const extraKeys = Object.keys(rest).filter((k) => rest[k] !== undefined);
  const extraJson =
    extraKeys.length > 0
      ? JSON.stringify(
          extraKeys.reduce<Record<string, unknown>>((acc, k) => {
            acc[k] = rest[k];
            return acc;
          }, {})
        )
      : "";
  return [
    normalizedSku,
    sku,
    String(productName || ""),
    String(itemType || ""),
    String(category || ""),
    String(lob || ""),
    String(brand || ""),
    Number.isFinite(Number(onHandQty)) ? Number(onHandQty) : 0,
    Number.isFinite(Number(unitPrice)) ? Number(unitPrice) : 0,
    updatedAt,
    extraJson,
  ];
}

function serializePromoRow(promo: ActivePromoRule, updatedAt: string): SheetCellValue[] {
  return [
    String(promo.id || ""),
    String(promo.code || ""),
    String(promo.title || ""),
    String(promo.scope || ""),
    String(promo.promoType || ""),
    Boolean(promo.isActive),
    String(promo.discountType || ""),
    Number.isFinite(Number(promo.discountValue)) ? Number(promo.discountValue) : 0,
    Number.isFinite(Number(promo.minTransaction)) ? Number(promo.minTransaction) : 0,
    String(promo.periodLabel || ""),
    updatedAt,
    JSON.stringify(promo),
  ];
}

function buildCoreMetaRows(state: SharedStoreOpsPayload): SheetCellValue[][] {
  const updatedAt = String(state.updatedAt || new Date().toISOString());
  return [
    ["schemaVersion", STORE_OPS_SCHEMA_VERSION, updatedAt],
    ["version", Number(state.version || 1), updatedAt],
    ["revisionEpoch", String(state.revisionEpoch || ""), updatedAt],
    ["nextBatchNumber", Number(state.nextBatchNumber || 1), updatedAt],
    ["masterRevision", Number(state.masterRevision || 0), updatedAt],
    ["updatedAt", updatedAt, updatedAt],
    ["sohExplicitlyCleared", Boolean(state.sohExplicitlyCleared) ? "true" : "false", updatedAt],
    ["promoExplicitlyCleared", Boolean(state.promoExplicitlyCleared) ? "true" : "false", updatedAt],
    ["dailyOps", JSON.stringify(state.dailyOps || INITIAL_DAILY_OPS), updatedAt],
    ["staffPresets", JSON.stringify(state.staffPresets || STAFF_PRESETS), updatedAt],
    ["sohUploadReceipts", JSON.stringify(state.sohUploadReceipts || []), updatedAt],
  ];
}

export function buildSplitStoreOpsTables(
  state: SharedStoreOpsPayload
): SplitStoreOpsTables {
  const updatedAt = String(state.updatedAt || new Date().toISOString());
  const storeMeta: SheetCellValue[][] = [
    ...buildCoreMetaRows(state),
    ...serializeChunkedMetaEntries("activityHistory", state.activityHistory, updatedAt),
    ...serializeChunkedMetaEntries("sohDeductionLogs", state.sohDeductionLogs, updatedAt),
  ];
  const activeBatches = (Array.isArray(state.batches) ? state.batches : [])
    .filter((b) => Boolean(b && b.id))
    .map((b) => serializeBatchRow(b, updatedAt));
  const sohItems = (Array.isArray(state.sohItems) ? state.sohItems : [])
    .filter((s) => Boolean(s && normalizeSkuKey(s.sku)))
    .map((s) => serializeSohRow(s, updatedAt));
  const activePromos = (Array.isArray(state.activePromos) ? state.activePromos : [])
    .filter((p) => Boolean(p && p.id))
    .map((p) => serializePromoRow(p, updatedAt));

  return { storeMeta, activeBatches, sohItems, activePromos };
}

export function parseSplitStoreOpsTables(
  tables: Partial<SplitStoreOpsTables>
): SharedStoreOpsPayload | null {
  const metaRows = Array.isArray(tables.storeMeta) ? tables.storeMeta : [];
  if (metaRows.length === 0) {
    return null;
  }

  const metaMap = new Map<string, string>();
  for (const row of metaRows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const key = String(row[0] ?? "").trim();
    if (!key || key === "key") continue;
    metaMap.set(key, String(row[1] ?? ""));
  }

  const version = Number(metaMap.get("version") || 0);
  if (!Number.isFinite(version) || version <= 0) {
    return null;
  }

  let dailyOps: DailyOpsState = { ...INITIAL_DAILY_OPS };
  const rawDaily = metaMap.get("dailyOps");
  if (rawDaily) {
    try {
      const parsed = JSON.parse(rawDaily) as Partial<DailyOpsState>;
      if (parsed && typeof parsed === "object") {
        dailyOps = { ...INITIAL_DAILY_OPS, ...parsed };
      }
    } catch {
      // keep initial dailyOps fallback
    }
  }

  let staffPresets: string[] = [...STAFF_PRESETS];
  const rawPresets = metaMap.get("staffPresets");
  if (rawPresets) {
    try {
      staffPresets = cleanStaffPresets(JSON.parse(rawPresets));
    } catch {
      staffPresets = [...STAFF_PRESETS];
    }
  }

  const activityHistory = deserializeChunkedMetaEntries<ActivityHistoryEntry>(
    metaMap,
    "activityHistory"
  );
  const sohDeductionLogs = deserializeChunkedMetaEntries<
    SharedStoreOpsPayload["sohDeductionLogs"][number]
  >(metaMap, "sohDeductionLogs");

  const batches: CartBatch[] = [];
  for (const row of Array.isArray(tables.activeBatches) ? tables.activeBatches : []) {
    if (!Array.isArray(row) || row.length === 0) continue;
    const id = String(row[0] ?? "").trim();
    if (!id || id === "batchId") continue;
    const payloadJson = String(row[9] ?? "").trim();
    if (!payloadJson) continue;
    try {
      const parsed = JSON.parse(payloadJson) as CartBatch;
      if (parsed && typeof parsed === "object" && parsed.id) {
        batches.push(parsed);
      }
    } catch {
      // skip malformed single row without corrupting entire store
    }
  }

  const sohItems: SohItem[] = [];
  for (const row of Array.isArray(tables.sohItems) ? tables.sohItems : []) {
    if (!Array.isArray(row) || row.length < 8) continue;
    const normSku = String(row[0] ?? "").trim();
    const sku = String(row[1] ?? "").trim() || normSku;
    if (!normSku || normSku === "normalizedSku") continue;
    const extraRaw = String(row[10] ?? "").trim();
    let extraObj: Record<string, unknown> = {};
    if (extraRaw) {
      try {
        const parsed = JSON.parse(extraRaw);
        if (parsed && typeof parsed === "object") {
          extraObj = parsed as Record<string, unknown>;
        }
      } catch {
        extraObj = {};
      }
    }
    const unitPriceRaw = Number(row[8] ?? 0);
    sohItems.push({
      ...extraObj,
      sku,
      productName: String(row[2] ?? ""),
      itemType: (String(row[3] ?? "Device") || "Device") as SohItem["itemType"],
      category: String(row[4] ?? ""),
      ...(row[5] !== "" && row[5] !== undefined ? { lob: String(row[5]) } : {}),
      ...(row[6] !== "" && row[6] !== undefined ? { brand: String(row[6]) } : {}),
      onHandQty: Number.isFinite(Number(row[7])) ? Number(row[7]) : 0,
      ...(Number.isFinite(unitPriceRaw) && unitPriceRaw > 0
        ? { unitPrice: unitPriceRaw }
        : {}),
    });
  }

  const activePromos: ActivePromoRule[] = [];
  for (const row of Array.isArray(tables.activePromos) ? tables.activePromos : []) {
    if (!Array.isArray(row) || row.length === 0) continue;
    const id = String(row[0] ?? "").trim();
    if (!id || id === "promoId") continue;
    const payloadJson = String(row[11] ?? "").trim();
    if (!payloadJson) continue;
    try {
      const parsed = JSON.parse(payloadJson) as ActivePromoRule;
      if (parsed && typeof parsed === "object" && parsed.id) {
        activePromos.push(parsed);
      }
    } catch {
      // skip malformed promo row
    }
  }

  let sohUploadReceipts:SharedStoreOpsPayload["sohUploadReceipts"]=[];
  try{sohUploadReceipts=JSON.parse(metaMap.get("sohUploadReceipts")||"[]");}catch{}
  return hydrateStateFromParsed({
    sohUploadReceipts,
    version,
    revisionEpoch: metaMap.get("revisionEpoch") || newRevisionEpoch(),
    nextBatchNumber: Number(metaMap.get("nextBatchNumber") || 1),
    masterRevision: Number(metaMap.get("masterRevision") || 0),
    updatedAt: metaMap.get("updatedAt") || new Date().toISOString(),
    sohExplicitlyCleared: metaMap.get("sohExplicitlyCleared") === "true",
    promoExplicitlyCleared: metaMap.get("promoExplicitlyCleared") === "true",
    dailyOps,
    staffPresets,
    activityHistory,
    sohDeductionLogs,
    batches,
    sohItems,
    activePromos,
  });
}

export function computeSohDeltas(
  prevSohItems: SohItem[],
  nextSohItems: SohItem[]
): SohDeltaPatch[] {
  const prevMap = new Map<string, SohItem>();
  for (const item of Array.isArray(prevSohItems) ? prevSohItems : []) {
    const key = normalizeSkuKey(item.sku);
    if (key) prevMap.set(key, item);
  }
  const nextMap = new Map<string, SohItem>();
  for (const item of Array.isArray(nextSohItems) ? nextSohItems : []) {
    const key = normalizeSkuKey(item.sku);
    if (key) nextMap.set(key, item);
  }

  const deltas: SohDeltaPatch[] = [];
  nextMap.forEach((nextItem, normSku) => {
    const prevItem = prevMap.get(normSku);
    const prevQty = Number.isFinite(Number(prevItem?.onHandQty))
      ? Number(prevItem!.onHandQty)
      : 0;
    const nextQty = Number.isFinite(Number(nextItem.onHandQty))
      ? Number(nextItem.onHandQty)
      : 0;
    const deltaQty = nextQty - prevQty;
    if (deltaQty !== 0) {
      deltas.push({
        normalizedSku: normSku,
        sku: String(nextItem.sku || prevItem?.sku || normSku),
        deltaQty,
        absoluteQty: nextQty,
      });
    }
  });
  return deltas;
}

export function buildIncrementalOpsPatch(params: {
  prevState: SharedStoreOpsPayload | null;
  nextState: SharedStoreOpsPayload;
  expectedVersion: number;
  actionReason?: string;
}): IncrementalOpsPatchPayload {
  const { prevState, nextState, expectedVersion, actionReason } = params;
  const updatedAt = String(nextState.updatedAt || new Date().toISOString());
  const reason = String(actionReason || "");

  const metaRows: SheetCellValue[][] = [...buildCoreMetaRows(nextState)];
  const replaceMetaKeys: string[] = [];

  const historyChanged =
    !prevState ||
    JSON.stringify(prevState.activityHistory) !==
      JSON.stringify(nextState.activityHistory);
  if (historyChanged) {
    metaRows.push(
      ...serializeChunkedMetaEntries(
        "activityHistory",
        nextState.activityHistory,
        updatedAt
      )
    );
    replaceMetaKeys.push("activityHistory_");
  }

  const logsChanged =
    !prevState ||
    JSON.stringify(prevState.sohDeductionLogs) !==
      JSON.stringify(nextState.sohDeductionLogs);
  if (logsChanged) {
    metaRows.push(
      ...serializeChunkedMetaEntries(
        "sohDeductionLogs",
        nextState.sohDeductionLogs,
        updatedAt
      )
    );
    replaceMetaKeys.push("sohDeductionLogs_");
  }

  // Active_Batches: per batch.id incremental upsert/delete; full replace on EOD or initial migration
  const replaceBatches =
    !prevState ||
    reason === "EOD_RUN" ||
    reason === "EOD_AUTO" ||
    reason === "SYNC_CLIENT_SNAPSHOT";
  let batchRows: SheetCellValue[][] | undefined;
  let upsertBatches: SheetCellValue[][] | undefined;
  let deleteBatchIds: string[] | undefined;

  if (replaceBatches) {
    batchRows = (nextState.batches || [])
      .filter((b) => Boolean(b && b.id))
      .map((b) => serializeBatchRow(b, updatedAt));
  } else {
    const prevBatchMap = new Map<string, string>();
    for (const b of prevState.batches || []) {
      prevBatchMap.set(b.id, JSON.stringify(b));
    }
    const nextBatchIds = new Set<string>();
    const changed: SheetCellValue[][] = [];
    for (const b of nextState.batches || []) {
      if (!b?.id) continue;
      nextBatchIds.add(b.id);
      if (prevBatchMap.get(b.id) !== JSON.stringify(b)) {
        changed.push(serializeBatchRow(b, updatedAt));
      }
    }
    const removed: string[] = [];
    prevBatchMap.forEach((_val, id) => {
      if (!nextBatchIds.has(id)) removed.push(id);
    });
    if (changed.length > 0) upsertBatches = changed;
    if (removed.length > 0) deleteBatchIds = removed;
  }

  // SOH_Items: full replace ONLY on UPLOAD_SOH / CLEAR_SOH / SEED_DEFAULT_SOH / initial snapshot;
  // otherwise send compact per-normalizedSku delta qty patches (e.g. COMPLETE_ETP, finished_etp, DELETE_BATCH).
  const replaceSoh =
    !prevState ||
    reason === "UPLOAD_SOH" ||
    reason === "CLEAR_SOH" ||
    reason === "SEED_DEFAULT_SOH" ||
    (reason === "SYNC_CLIENT_SNAPSHOT" &&
      prevState.sohItems.length === 0 &&
      nextState.sohItems.length > 0);
  let sohRows: SheetCellValue[][] | undefined;
  let sohDeltas: SohDeltaPatch[] | undefined;

  if (replaceSoh) {
    sohRows = (nextState.sohItems || [])
      .filter((s) => Boolean(s && normalizeSkuKey(s.sku)))
      .map((s) => serializeSohRow(s, updatedAt));
  } else {
    const computed = computeSohDeltas(prevState.sohItems, nextState.sohItems);
    if (computed.length > 0) sohDeltas = computed;
  }

  // Active_Promos: rewritten ONLY on UPLOAD_PROMO / CLEAR_PROMO (or initial adoption);
  // TOGGLE_PROMO sends a single-row upsert. All other ops leave Active_Promos untouched.
  const replacePromos =
    !prevState ||
    reason === "UPLOAD_PROMO" ||
    reason === "CLEAR_PROMO" ||
    (reason === "SYNC_CLIENT_SNAPSHOT" &&
      prevState.activePromos.length === 0 &&
      nextState.activePromos.length > 0);
  let promoRows: SheetCellValue[][] | undefined;
  let upsertPromos: SheetCellValue[][] | undefined;

  if (replacePromos) {
    promoRows = (nextState.activePromos || [])
      .filter((p) => Boolean(p && p.id))
      .map((p) => serializePromoRow(p, updatedAt));
  } else if (reason === "TOGGLE_PROMO") {
    const prevPromoMap = new Map<string, string>();
    for (const p of prevState.activePromos || []) {
      prevPromoMap.set(p.id, JSON.stringify(p));
    }
    const changed = (nextState.activePromos || [])
      .filter((p) => p?.id && prevPromoMap.get(p.id) !== JSON.stringify(p))
      .map((p) => serializePromoRow(p, updatedAt));
    if (changed.length > 0) upsertPromos = changed;
  }

  return {
    action: "patchOpsState",
    schemaVersion: STORE_OPS_SCHEMA_VERSION,
    expectedVersion,
    ...(actionReason ? { actionReason } : {}),
    metaRows,
    ...(replaceMetaKeys.length > 0 ? { replaceMetaKeys } : {}),
    replaceBatches,
    ...(batchRows ? { batchRows } : {}),
    ...(upsertBatches ? { upsertBatches } : {}),
    ...(deleteBatchIds ? { deleteBatchIds } : {}),
    replaceSoh,
    ...(sohRows ? { sohRows } : {}),
    ...(sohDeltas ? { sohDeltas } : {}),
    sohExplicitlyCleared: Boolean(nextState.sohExplicitlyCleared),
    replacePromos,
    ...(promoRows ? { promoRows } : {}),
    ...(upsertPromos ? { upsertPromos } : {}),
    promoExplicitlyCleared: Boolean(nextState.promoExplicitlyCleared),
    version: Number(nextState.version || 1),
    masterRevision: Number(nextState.masterRevision || 0),
    updatedAt,
  };
}

function warnLegacyDualReadFallback(detail?: string): void {
  if (globalHolder.__digiChoiceLegacyFallbackWarned) return;
  globalHolder.__digiChoiceLegacyFallbackWarned = true;
  console.warn(
    `[store-ops][T-05-DUAL-READ] ${
      detail ||
      `Tab split T-05 (${STORE_OPS_TAB_NAMES.META}, ${STORE_OPS_TAB_NAMES.BATCHES}, ${STORE_OPS_TAB_NAMES.SOH}, ${STORE_OPS_TAB_NAMES.PROMOS}) belum dibuat atau masih kosong; membaca format lama (${STORE_OPS_TAB_NAMES.LEGACY}). Data operasional aktif tetap aman. Jalankan migrateLegacyStateToSplitTabs() pada Code.gs Revisi 15.`
    }`
  );
}

function parseRemoteStatePayload(
  data: AppsScriptOpsResponse
): SharedStoreOpsPayload | null {
  try {
    if (data.tables && typeof data.tables === "object") {
      const fromTables = parseSplitStoreOpsTables(data.tables);
      if (fromTables) {
        globalHolder.__digiChoiceRemoteStorageFormat = "split_v1";
        return fromTables;
      }
    }
    if (typeof data.stateJson === "string" && data.stateJson.trim()) {
      const parsed = JSON.parse(data.stateJson) as Partial<SharedStoreOpsPayload>;
      if (parsed && typeof parsed === "object") {
        globalHolder.__digiChoiceRemoteStorageFormat = "legacy_blob";
        warnLegacyDualReadFallback(data.warning);
        return hydrateStateFromParsed(parsed);
      }
    }
    if (data.state && typeof data.state === "object") {
      globalHolder.__digiChoiceRemoteStorageFormat = "legacy_blob";
      warnLegacyDualReadFallback(data.warning);
      return hydrateStateFromParsed(data.state);
    }
    return null;
  } catch (err) {
    console.warn("[apps-script-sync] Failed parsing remote state payload:", err);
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

export async function requestRawCatalogBackend(payload:Record<string,unknown>,timeoutMs=100_000):Promise<{
 ok?:boolean;code?:string;error?:string;rawCatalogProtocol?:number;rawSha?:string;masterBundleVersion?:number;pending?:boolean;token?:string;derivedRows?:unknown[][];derivedSha?:string;alreadyCommitted?:boolean;masterBundleSha?:string
}> {
 const cfg=getEffectiveAppsScriptSyncConfig();
 if(!cfg?.secret||process.env.DIGICHOICE_SHARED_MASTER!=="1")return {ok:false,error:"Backend bersama RAW belum dikonfigurasi."};
 if(!["rawCatalogStatus","rawCatalogBegin","rawCatalogFinalize","rawCatalogRollback"].includes(String(payload.action)))return {ok:false,error:"Action RAW tidak diizinkan."};
 try{return await postAppsScriptAction(cfg,payload,timeoutMs);}
 catch(err){const aborted=err instanceof Error&&err.name==="AbortError";return {ok:false,...(aborted?{code:"RAW_BACKEND_TIMEOUT"}:{}),error:aborted?"Google Sheets belum menyelesaikan permintaan.":err instanceof Error?err.message:"Backend RAW belum terkonfirmasi."};}
}

function sharedMasterEnabled():boolean {return process.env.DIGICHOICE_SHARED_MASTER==="1";}
async function readSharedMasterSnapshot(cfg:AppsScriptSyncConfig):Promise<{bundle:Record<string,unknown>|null;version:number;quarantineGuardVersion?:number;sha?:string}>{
  if(!cfg.secret)throw new Error("SYNC_SECRET wajib untuk Master Database.");
  const res=await postAppsScriptAction(cfg,{action:"getMasterBundle"},APPS_SCRIPT_READ_TIMEOUT_MS);
  const version=Number(res.masterBundleVersion);
  if(res.ok!==true||!Number.isSafeInteger(version)||version<0)throw new Error(res.error||"Backend Master Revisi 16 belum aktif.");
  if(version===0&&res.empty===true)return {bundle:null,version:0};
  const raw=res.masterBundleJson||"";const sha=crypto.createHash("sha256").update(raw,"utf8").digest("hex");
  if(version<1||!raw||sha!==res.masterBundleSha)throw new Error("Checksum Master Database tidak cocok.");
  const value=JSON.parse(raw);
  if(!value||!Array.isArray(value.devices)||!value.devices.length||!Array.isArray(value.accessories)||!value.accessories.length)throw new Error("Master bersama tidak lengkap.");
  normalizeCatalogQuarantine(value.catalogQuarantine);
  return {bundle:{...value,sharedMasterVersion:version},version,quarantineGuardVersion:res.quarantineGuardVersion,sha};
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
    sohUploadReceipts: Array.isArray(parsed.sohUploadReceipts)?parsed.sohUploadReceipts.slice(0,20):[],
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
  if (!options?.skipRemoteEnqueue && getEffectiveAppsScriptSyncConfig()) {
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

function isEmptyColdStartSnapshot(state: SharedStoreOpsPayload): boolean {
  return (
    state.version <= 1 &&
    state.sohItems.length === 0 &&
    state.batches.length === 0 &&
    !state.sohExplicitlyCleared
  );
}

function mergeRemoteStateIntoLocal(hydrated: SharedStoreOpsPayload): SharedStoreOpsPayload {
  const todayKey = getOperationalDateParts().dateKey;
  const localMem = globalHolder.__digiChoiceStoreState;

  if (!localMem) {
    globalHolder.__digiChoiceStoreState = hydrated;
  } else {
    const incomingColdEmpty = isEmptyColdStartSnapshot(hydrated);
    const localHasOperationalData =
      localMem.sohItems.length > 0 ||
      localMem.batches.length > 0 ||
      localMem.activityHistory.length > 0;

    const remoteSameOrNewer =
      !(incomingColdEmpty && localHasOperationalData) &&
      (hydrated.version > localMem.version ||
        (hydrated.version === localMem.version &&
          hydrated.updatedAt >= localMem.updatedAt));

    const base = remoteSameOrNewer ? hydrated : localMem;
    const other = remoteSameOrNewer ? localMem : hydrated;
    const mergedDailyOps = resolveMonotonicDailyOps(base.dailyOps, other.dailyOps, todayKey);

    // Protect non-empty SOH unless explicitly cleared via CLEAR_SOH
    const keepOtherSoh =
      base.sohItems.length === 0 &&
      other.sohItems.length > 0 &&
      !base.sohExplicitlyCleared;

    // Protect non-empty active batches unless a newer EOD cleared them or base is genuinely newer non-empty-cold-start
    const baseHasNewerEod = Boolean(
      base.dailyOps.lastEodAt &&
        (!other.dailyOps.lastEodAt || base.dailyOps.lastEodAt > other.dailyOps.lastEodAt) &&
        (!base.dailyOps.bodStartedAt || base.dailyOps.lastEodAt >= base.dailyOps.bodStartedAt)
    );
    const keepOtherBatches =
      base.batches.length === 0 &&
      other.batches.length > 0 &&
      !baseHasNewerEod &&
      (isEmptyColdStartSnapshot(base) || !base.dailyOps.bodCompletedDate);

    // Activity history is append-only; never replace populated history with []
    const keepOtherHistory =
      base.activityHistory.length === 0 && other.activityHistory.length > 0;

    globalHolder.__digiChoiceStoreState = {
      ...base,
      dailyOps: mergedDailyOps,
      sohItems: keepOtherSoh ? other.sohItems : base.sohItems,
      sohDeductionLogs: keepOtherSoh ? other.sohDeductionLogs : base.sohDeductionLogs,
      sohExplicitlyCleared: keepOtherSoh ? false : base.sohExplicitlyCleared,
      batches: keepOtherBatches ? other.batches : base.batches,
      nextBatchNumber: keepOtherBatches ? other.nextBatchNumber : base.nextBatchNumber,
      activityHistory: keepOtherHistory ? other.activityHistory : base.activityHistory,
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
    const err = new Error(data.error || data.code || "getOpsMeta gagal.") as Error & {
      appsScriptCode?: string;
    };
    err.appsScriptCode = data.code;
    throw err;
  }
  const meta: OpsMetaCache = {
    fetchedAt: Date.now(),
    version: Math.max(0, Number(data.version || 0)),
    masterRevision: Math.max(0, Number(data.masterRevision || 0)),
    updatedAt: String(data.updatedAt || new Date().toISOString()),
  };
  if (data.storageFormat === "split_v1") {
    globalHolder.__digiChoiceRemoteStorageFormat = "split_v1";
  } else if (data.legacyFallback || data.storageFormat === "legacy_blob") {
    globalHolder.__digiChoiceRemoteStorageFormat = "legacy_blob";
    warnLegacyDualReadFallback(data.warning);
  }
  globalHolder.__digiChoiceOpsMetaCache = meta;
  return meta;
}

/** Read current shared EOD directly, not a speculative worker/browser snapshot.
 * Used on a session-rejection signal; does not trigger EOD or write store data. */
export async function readAuthoritativeSessionDailyOps(): Promise<SharedStoreOpsPayload["dailyOps"]> {
  const cfg = getEffectiveAppsScriptSyncConfig();
  if (!cfg) {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production") {
      throw new Error("Store session verification temporarily unavailable.");
    }
    return loadStoreOpsState().dailyOps;
  }
  const res = await postAppsScriptAction(cfg,{action:"getOpsState",knownVersion:0},APPS_SCRIPT_READ_TIMEOUT_MS);
  if (res.ok === false || res.unchanged) throw new Error("Shared EOD verification unavailable.");
  if (res.empty) return {...INITIAL_DAILY_OPS};
  const remote = parseRemoteStatePayload(res);
  if (!remote) throw new Error("Shared EOD verification unavailable.");
  return remote.dailyOps;
}

export interface StoreOpsHydrationResult {
  ok: boolean;
  state: SharedStoreOpsPayload;
  syncError?: string;
  remoteVersion: number;
  source: "local" | "remote" | "remote_empty" | "remote_error";
}

export async function ensureStoreOpsHydratedDetailedAsync(options?: {
  forceRemote?: boolean;
}): Promise<StoreOpsHydrationResult> {
  if(options?.forceRemote){
    // Never reuse a cached read for a mutation. Let an already-started read finish before the fresh read.
    await globalHolder.__digiChoiceHydrateInFlight;
    return hydrateStoreOpsRemote(options);
  }
  if(globalHolder.__digiChoiceHydrateInFlight)return globalHolder.__digiChoiceHydrateInFlight;
  const pending=hydrateStoreOpsRemote(options);
  globalHolder.__digiChoiceHydrateInFlight=pending;
  try{return await pending;}finally{if(globalHolder.__digiChoiceHydrateInFlight===pending)delete globalHolder.__digiChoiceHydrateInFlight;}
}
async function hydrateStoreOpsRemote(options?: {forceRemote?:boolean}):Promise<StoreOpsHydrationResult>{
  const cfg = getEffectiveAppsScriptSyncConfig();
  if (!cfg) {
    return {
      ok: true,
      state: loadStoreOpsState(),
      remoteVersion: 0,
      source: "local",
    };
  }

  let localState=loadStoreOpsState();
  let knownVersion=0;
  let hadPriorError=Boolean(globalHolder.__digiChoiceLastSyncError);
  try {
    await flushSyncQueue();
    localState=loadStoreOpsState();
    hadPriorError=Boolean(globalHolder.__digiChoiceLastSyncError);
    const remoteVersion=globalHolder.__digiChoiceRemoteVersion;
    knownVersion=!hadPriorError&&typeof remoteVersion==="number"&&remoteVersion===localState.version?remoteVersion:0;

    // Warm 2,500ms meta cache prevents polling bursts from hitting Apps Script repeatedly
    // Bypass cache if a prior sync error occurred so recovery/failure is always truthful.
    if (!options?.forceRemote && !hadPriorError && knownVersion > 0) {
      const cachedMeta = globalHolder.__digiChoiceOpsMetaCache;
      if (
        cachedMeta &&
        Date.now() - cachedMeta.fetchedAt < OPS_META_CACHE_TTL_MS &&
        cachedMeta.version === knownVersion
      ) {
        return {
          ok: true,
          state: localState,
          remoteVersion: knownVersion,
          source: "remote",
        };
      }

      // getOpsState with knownVersion already returns metadata-only when unchanged.
      // Avoid a serial getOpsMeta + getOpsState round trip when data has changed.

    }

    const res = await postAppsScriptAction(
      cfg,
      { action: "getOpsState", knownVersion },
      APPS_SCRIPT_READ_TIMEOUT_MS
    );

    if (res.ok === false && !res.unchanged && !res.empty) {
      const err = new Error(res.error || res.code || "getOpsState gagal.") as Error & {
        appsScriptCode?: string;
      };
      err.appsScriptCode = res.code;
      throw err;
    }

    globalHolder.__digiChoiceLastSyncError = null;
    globalHolder.__digiChoiceRemoteHydrated = true;
    delete globalHolder.__digiChoiceLegacyPriceListOnlyUntil;
    delete globalHolder.__digiChoiceLegacyPriceListLogged;
    delete globalHolder.__digiChoiceAuthRequiredUntil;
    delete globalHolder.__digiChoiceAuthRequiredLogged;

    if (res.storageFormat === "split_v1") {
      globalHolder.__digiChoiceRemoteStorageFormat = "split_v1";
    } else if (res.legacyFallback || res.storageFormat === "legacy_blob") {
      globalHolder.__digiChoiceRemoteStorageFormat = "legacy_blob";
      warnLegacyDualReadFallback(res.warning);
    }

    if (res.empty) {
      globalHolder.__digiChoiceRemoteVersion = 0;
      updateOpsMetaCache({ version: 0, masterRevision: 0 });
      return {
        ok: true,
        state: localState,
        remoteVersion: 0,
        source: "remote_empty",
      };
    }

    if (res.unchanged) {
      const v = Math.max(knownVersion, Number(res.version || knownVersion));
      globalHolder.__digiChoiceRemoteVersion = v;
      updateOpsMetaCache({
        version: v,
        masterRevision: Number(res.masterRevision ?? localState.masterRevision ?? 0),
        updatedAt: res.updatedAt || localState.updatedAt,
      });
      return {
        ok: true,
        state: localState,
        remoteVersion: v,
        source: "remote",
      };
    }

    const remoteState = parseRemoteStatePayload(res);
    if (remoteState) {
      if(res.storageFormat==="split_v1"){
        // Split tables were read under the Apps Script lock. A higher cache
        // cursor may reflect an abandoned local write; never serve or publish it.
        if(!remoteState.sohItems.length&&localState.sohItems.length&&!remoteState.sohExplicitlyCleared){
          const syncError="SOH pusat tiba-tiba kosong tanpa Clear SOH. Data lokal dipertahankan hanya untuk tampilan; operasi dibatalkan.";
          globalHolder.__digiChoiceLastSyncError=syncError;
          return {ok:false,state:localState,remoteVersion:remoteState.version,source:"remote_error",syncError};
        }
        installVerifiedUploadState(remoteState);
        return {ok:true,state:remoteState,remoteVersion:remoteState.version,source:"remote"};
      }
      globalHolder.__digiChoiceRemoteVersion = remoteState.version;
      updateOpsMetaCache(remoteState);
      return {
        ok: true,
        state: mergeRemoteStateIntoLocal(remoteState),
        remoteVersion: remoteState.version,
        source: "remote",
      };
    }

    return {
      ok: false,
      state: localState,
      syncError: "Payload state dari Google Apps Script tidak dapat diparse.",
      remoteVersion: knownVersion,
      source: "remote_error",
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : "Apps Script sementara tidak dapat dihubungi.";
    const code = (err as { appsScriptCode?: string } | null)?.appsScriptCode;

    // When only legacy APPS_SCRIPT_PRICE_LIST_URL is configured (without GOOGLE_APPS_SCRIPT_URL)
    // and the deployed Web App only supports replacePriceList, fall back cleanly to local disk/memory
    // so store-ops keeps working while surfacing the amber temporary-storage banner in the UI.
    if (
      !isExplicitStoreOpsUrlConfigured() &&
      isUnsupportedOpsActionError(code, rawMsg)
    ) {
      globalHolder.__digiChoiceLegacyPriceListOnlyUntil =
        Date.now() + LEGACY_PRICE_LIST_PROBE_TTL_MS;
      globalHolder.__digiChoiceLastSyncError = null;
      if (!globalHolder.__digiChoiceLegacyPriceListLogged) {
        globalHolder.__digiChoiceLegacyPriceListLogged = true;
        console.info(
          "[apps-script-sync] APPS_SCRIPT_PRICE_LIST_URL belum mendukung getOpsState (versi Price List lama). Fallback ke penyimpanan lokal sementara hingga Code.gs Revisi 14 di-deploy ulang atau GOOGLE_APPS_SCRIPT_URL diatur."
        );
      }
      return {
        ok: true,
        state: localState,
        remoteVersion: 0,
        source: "local",
      };
    }

    const isUnauthorized =
      code === "UNAUTHORIZED" ||
      /secret\s+sinkronisasi\s+tidak\s+cocok/i.test(rawMsg);

    // When only APPS_SCRIPT_PRICE_LIST_URL is configured (without GOOGLE_APPS_SCRIPT_URL)
    // and NO secret is configured on this server instance (e.g. preview environment),
    // fall back cleanly to local disk/memory instead of spamming HTTP 503/console warnings.
    // Never swallow UNAUTHORIZED when GOOGLE_APPS_SCRIPT_URL or a secret was explicitly set.
    if (
      isUnauthorized &&
      !isExplicitStoreOpsUrlConfigured() &&
      !cfg.secret
    ) {
      globalHolder.__digiChoiceAuthRequiredUntil =
        Date.now() + LEGACY_PRICE_LIST_PROBE_TTL_MS;
      globalHolder.__digiChoiceLastSyncError = null;
      if (!globalHolder.__digiChoiceAuthRequiredLogged) {
        globalHolder.__digiChoiceAuthRequiredLogged = true;
        console.info(
          "[apps-script-sync] Apps Script memerlukan SYNC_SECRET, namun GOOGLE_APPS_SCRIPT_SECRET belum diatur di instance ini. Menggunakan penyimpanan lokal sementara (disk/memory) agar preview tetap berjalan; tambahkan GOOGLE_APPS_SCRIPT_SECRET untuk mengaktifkan sinkronisasi multi-device."
        );
      }
      return {
        ok: true,
        state: localState,
        remoteVersion: 0,
        source: "local",
      };
    }

    const msg = isUnauthorized
      ? "Secret sinkronisasi tidak cocok (UNAUTHORIZED): Apps Script memakai Script Property SYNC_SECRET, sedangkan server belum memiliki GOOGLE_APPS_SCRIPT_SECRET yang sama. Samakan nilai GOOGLE_APPS_SCRIPT_SECRET di .env.local / Vercel lalu restart/redeploy."
      : isUnsupportedOpsActionError(code, rawMsg)
      ? `${rawMsg}. Redeploy google-apps-script/Code.gs (Revisi 14) sebagai New version.`
      : rawMsg;
    globalHolder.__digiChoiceLastSyncError = msg;
    globalHolder.__digiChoiceRemoteHydrated = false;
    console.warn("[apps-script-sync] Read failed:", msg);
    return {
      ok: false,
      state: localState,
      syncError: msg,
      remoteVersion: knownVersion,
      source: "remote_error",
    };
  }
}

export async function ensureStoreOpsHydratedAsync(options?: {
  forceRemote?: boolean;
}): Promise<SharedStoreOpsPayload> {
  const result = await ensureStoreOpsHydratedDetailedAsync(options);
  return result.state;
}

interface PushResult {
  synced: boolean;
  conflict: boolean;
  code?: string;
  remoteState?: SharedStoreOpsPayload;
  error?: string;
}

async function readAuthoritativeUploadState(cfg:AppsScriptSyncConfig):Promise<SharedStoreOpsPayload>{
  const response=await postAppsScriptAction(cfg,{action:"getOpsState",knownVersion:0},APPS_SCRIPT_READ_TIMEOUT_MS);
  if(response.ok!==true||response.storageFormat!=="split_v1"||response.empty||response.unchanged||!response.tables)throw new Error("Tab operasional privat belum terverifikasi; upload dibatalkan.");
  const state=parseSplitStoreOpsTables(response.tables);
  if(!state||state.version!==Number(response.version)||!Array.isArray(response.tables.sohItems)||!Array.isArray(response.tables.activePromos)||!Array.isArray(response.tables.activeBatches))throw new Error("Readback Google Sheet tidak lengkap.");
  const keys=new Set<string>();
  if(state.sohItems.some(item=>{const key=normalizeSkuKey(item.sku);if(!key||keys.has(key)||!Number.isSafeInteger(item.onHandQty)||item.onHandQty<0)return true;keys.add(key);return false;}))throw new Error("SOH pusat berisi SKU atau Qty yang tidak valid; jangan timpa sebelum rekonsiliasi.");
  return state;
}

export async function verifyStoreOpsUploadState():Promise<SharedStoreOpsPayload>{
  const cfg=getEffectiveAppsScriptSyncConfig();
  if(!cfg?.secret)throw new Error("Penyimpanan pusat belum terhubung.");
  return readAuthoritativeUploadState(cfg);
}

function installVerifiedUploadState(state:SharedStoreOpsPayload){
  globalHolder.__digiChoiceStoreState=state;
  globalHolder.__digiChoiceRemoteVersion=state.version;
  globalHolder.__digiChoiceRemoteStorageFormat="split_v1";
  globalHolder.__digiChoiceRemoteHydrated=true;
  globalHolder.__digiChoiceLastSyncError=null;
  updateOpsMetaCache(state);
  saveStoreOpsStateToDisk(state);
}
async function pushStateToAppsScript(
  cfg: AppsScriptSyncConfig,
  nextState: SharedStoreOpsPayload,
  expectedVersion: number,
  actionReason?: string,
  prevState?: SharedStoreOpsPayload | null,
  expectedMasterBundleVersion?:number
): Promise<PushResult> {
  try {
    const upload=actionReason==="UPLOAD_SOH"||actionReason==="UPLOAD_PROMO";
    const preferSplitPatch =
      globalHolder.__digiChoiceRemoteStorageFormat !== "legacy_blob";

    let res: AppsScriptOpsResponse;
    if (preferSplitPatch) {
      const patchPayload = buildIncrementalOpsPatch({
        prevState: prevState ?? null,
        nextState,
        expectedVersion,
        actionReason,
      });
      res = await postAppsScriptAction(
        cfg,
        {...patchPayload,...(expectedMasterBundleVersion!==undefined?{expectedMasterBundleVersion}:{})} as unknown as Record<string, unknown>,
        APPS_SCRIPT_WRITE_TIMEOUT_MS
      );

      // Seamless fallback to legacy setOpsState when remote Web App is still Revisi 14
      if (isUnsupportedOpsActionError(res.code, res.error)) {
        if(upload||actionReason==="SUBMIT_POS_CART"||expectedMasterBundleVersion!==undefined)return {synced:false,conflict:false,code:"MASTER_BACKEND_UNREADY",error:"Backend privat split diperlukan; tidak ada fallback upload."};
        globalHolder.__digiChoiceRemoteStorageFormat = "legacy_blob";
        if (!globalHolder.__digiChoiceSplitWriteFallbackWarned) {
          globalHolder.__digiChoiceSplitWriteFallbackWarned = true;
          console.warn(
            "[store-ops][T-05-DUAL-WRITE-FALLBACK] Apps Script remote belum mendukung patchOpsState (masih Revisi 14). Menggunakan fallback setOpsState sementara. Redeploy google-apps-script/Code.gs Revisi 15 untuk mengaktifkan penyimpanan 4 tab terpisah."
          );
        }
        const legacyPayload: Record<string, unknown> = {
          action: "setOpsState",
          expectedVersion,
          stateJson: JSON.stringify(nextState),
        };
        if (actionReason) legacyPayload.actionReason = actionReason;
        res = await postAppsScriptAction(
          cfg,
          legacyPayload,
          APPS_SCRIPT_WRITE_TIMEOUT_MS
        );
      } else if (res.ok !== false && res.storageFormat === "split_v1") {
        globalHolder.__digiChoiceRemoteStorageFormat = "split_v1";
      }
    } else {
      if(upload||actionReason==="SUBMIT_POS_CART"||expectedMasterBundleVersion!==undefined)return {synced:false,conflict:false,code:"MASTER_BACKEND_UNREADY",error:"Storage split privat diperlukan; tidak ada fallback upload."};
      const legacyPayload: Record<string, unknown> = {
        action: "setOpsState",
        expectedVersion,
        stateJson: JSON.stringify(nextState),
      };
      if (actionReason) {
        legacyPayload.actionReason = actionReason;
      }
      res = await postAppsScriptAction(
        cfg,
        legacyPayload,
        APPS_SCRIPT_WRITE_TIMEOUT_MS
      );
    }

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
        code: "VERSION_CONFLICT",
        remoteState: latest || undefined,
      };
    }

    if (res.code === "PROTECTED_SOH_WIPE") {
      const latest = parseRemoteStatePayload(res);
      if (latest) {
        globalHolder.__digiChoiceStoreState = latest;
        globalHolder.__digiChoiceRemoteVersion = latest.version;
        updateOpsMetaCache(latest);
        saveStoreOpsStateToDisk(latest);
      }
      const msg =
        res.error ||
        "Penulisan ditolak oleh pengaman SOH di Google Sheets (PROTECTED_SOH_WIPE).";
      globalHolder.__digiChoiceLastSyncError = msg;
      return {
        synced: false,
        conflict: false,
        code: "PROTECTED_SOH_WIPE",
        remoteState: latest || undefined,
        error: msg,
      };
    }

    if (res.ok === false) {
      const msg = res.error || res.code || "Penulisan state ke Apps Script gagal.";
      globalHolder.__digiChoiceLastSyncError = msg;
      return { synced: false, conflict: false, code: res.code, error: msg };
    }

    if(upload){
      const readback=await readAuthoritativeUploadState(cfg);
      const expectedReceipt=nextState.sohUploadReceipts?.[0];
      const receipt=expectedReceipt&&findSohReceipt(readback.sohUploadReceipts,expectedReceipt.id);
      const verified=readback.version>=expectedVersion+1&&(actionReason==="UPLOAD_SOH"
        ? (expectedReceipt ? receipt?.fingerprint===expectedReceipt.fingerprint && (readback.version>expectedVersion+1 || hashUpload(sohStockSignature(readback.sohItems))===expectedReceipt.fingerprint) : sohStockSignature(readback.sohItems)===sohStockSignature(nextState.sohItems))
        : promoUploadFingerprint(readback.activePromos)===promoUploadFingerprint(nextState.activePromos));
      installVerifiedUploadState(readback);
      if(!verified)return {synced:false,conflict:false,remoteState:readback,error:"Data tersimpan belum cocok dengan hasil upload. Periksa data pusat; jangan ulangi penulisan."};
      return {synced:true,conflict:false,remoteState:readback};
    }
    const confirmedVersion = Number(res.version);
    if(!Number.isSafeInteger(confirmedVersion)||confirmedVersion!==expectedVersion+1)return {synced:false,conflict:false,error:"Versi hasil simpan tidak terkonfirmasi oleh server."};
    const confirmedState:SharedStoreOpsPayload={...nextState,version:confirmedVersion,updatedAt:res.updatedAt||nextState.updatedAt};

    globalHolder.__digiChoiceStoreState = confirmedState;
    globalHolder.__digiChoiceRemoteVersion = confirmedVersion;
    globalHolder.__digiChoiceRemoteHydrated = true;
    globalHolder.__digiChoiceLastSyncError = null;
    updateOpsMetaCache(confirmedState);
    saveStoreOpsStateToDisk(confirmedState);
    return { synced: true, conflict: false, remoteState: confirmedState };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Gagal menulis ke Google Apps Script.";
    globalHolder.__digiChoiceLastSyncError = msg;
    console.warn("[apps-script-sync] Write failed:", msg);
    return { synced: false, conflict: false, error: msg };
  }
}

function enqueuePushStateToAppsScript(
  nextState: SharedStoreOpsPayload,
  expectedVersion: number,
  actionReason?: string,
  prevState?: SharedStoreOpsPayload | null,
  expectedMasterBundleVersion?:number
): Promise<PushResult> {
  const cfg = getEffectiveAppsScriptSyncConfig();
  if (!cfg) {
    return Promise.resolve({ synced: false, conflict: false });
  }
  return enqueueSyncOp(() =>
    pushStateToAppsScript(cfg, nextState, expectedVersion, actionReason, prevState, expectedMasterBundleVersion)
  );
}

export type StoreOpsActionResult = {
  statusCode: number;
  ok: boolean;
  state: SharedStoreOpsPayload;
  storageBackend: StorageBackend;
  serverNowIso: string;
  error?: string;
  lastSyncError?: string;
  syncError?: string;
  archivedEntry?: ActivityHistoryEntry;
  code?:string;
  mutated: boolean;
};

function getHostedStorageBlocker(): string | null {
  if (process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT !== "production") return null;
  const cfg = getEffectiveAppsScriptSyncConfig();
  if (!cfg?.secret) return "Penyimpanan toko belum terhubung dengan aman. Operasi dibatalkan agar data tidak hilang.";
  return null;
}

export async function checkAndRunAutoEodServerAsync(): Promise<{
  ok: boolean;
  statusCode: number;
  triggered: boolean;
  storageBackend: StorageBackend;
  serverNowIso: string;
  state: SharedStoreOpsPayload;
  error?: string;
  lastSyncError?: string;
  syncError?: string;
}> {
  const blocked = getHostedStorageBlocker();
  if (blocked) return { ok: false, statusCode: 503, triggered: false,
    storageBackend: "sync_error", serverNowIso: new Date().toISOString(), state: loadStoreOpsState(),
    error: blocked, lastSyncError: blocked, syncError: blocked };
  const hydration = await ensureStoreOpsHydratedDetailedAsync();
  const cfg = getEffectiveAppsScriptSyncConfig();
  const serverNowIso = new Date().toISOString();

  if (cfg && !hydration.ok) {
    const errMsg =
      hydration.syncError ||
      globalHolder.__digiChoiceLastSyncError ||
      "Gagal membaca state dari Google Apps Script.";
    return {
      ok: false,
      statusCode: 503,
      triggered: false,
      storageBackend: "sync_error",
      serverNowIso,
      state: hydration.state,
      error: errMsg,
      lastSyncError: errMsg,
      syncError: errMsg,
    };
  }

  const expectedVersion = hydration.remoteVersion;
  const preAutoEodState = hydration.state;
  const result = checkAndRunAutoEodServerInternal({ skipRemoteEnqueue: true });

  if (result.triggered && cfg) {
    const pushRes = await enqueuePushStateToAppsScript(
      result.state,
      expectedVersion,
      "EOD_AUTO",
      preAutoEodState
    );
    if (!pushRes.synced) {
      if (!pushRes.conflict && !pushRes.remoteState) {
        globalHolder.__digiChoiceStoreState = preAutoEodState;
        saveStoreOpsStateToDisk(preAutoEodState);
      }
      const errMsg =
        pushRes.error ||
        (pushRes.conflict
          ? "Konflik versi saat menjalankan Auto-EOD di Google Sheets."
          : "Gagal menyimpan Auto-EOD ke Google Apps Script.");
      return {
        ok: false,
        statusCode: pushRes.conflict ? 502 : 503,
        triggered: false,
        storageBackend: "sync_error",
        serverNowIso: new Date().toISOString(),
        state: pushRes.remoteState || preAutoEodState,
        error: errMsg,
        lastSyncError: errMsg,
        syncError: errMsg,
      };
    }
  }

  const activeSyncErr = globalHolder.__digiChoiceLastSyncError || undefined;
  return {
    ok: !activeSyncErr,
    statusCode: activeSyncErr ? 503 : 200,
    triggered: result.triggered,
    storageBackend: activeSyncErr ? "sync_error" : getActiveStorageBackend(),
    serverNowIso: new Date().toISOString(),
    state: globalHolder.__digiChoiceStoreState || result.state,
    ...(activeSyncErr
      ? {
          error: activeSyncErr,
          lastSyncError: activeSyncErr,
          syncError: activeSyncErr,
        }
      : {}),
  };
}

export async function executeStoreOpsActionAsync(
  body: Record<string, unknown>,
  session?: StaffSessionUser
): Promise<StoreOpsActionResult> {
  const action = String(body?.action || "");
  const blocked = getHostedStorageBlocker();
  if (blocked) return { ok: false, statusCode: 503, mutated: false,
    storageBackend: "sync_error", serverNowIso: new Date().toISOString(), state: loadStoreOpsState(),
    error: blocked, lastSyncError: blocked, syncError: blocked };

  const cfg = getEffectiveAppsScriptSyncConfig();
  // Independent reads for a new quick-POS transaction can overlap. Never reuse
  // the result after a CAS conflict; the durable write still verifies both versions.
  const initialMasterRead=action==="SUBMIT_POS_CART"&&sharedMasterEnabled()&&cfg?.secret
    ?readSharedMasterSnapshot(cfg).then(value=>({value}),error=>({error}))
    :null;
  const isUpload=action==="UPLOAD_SOH"||action==="UPLOAD_PROMO";
  let hydration:StoreOpsHydrationResult;
  if(cfg&&isUpload){
    try{
      await flushSyncQueue();
      const state=await readAuthoritativeUploadState(cfg);
      installVerifiedUploadState(state);
      hydration={ok:true,state,remoteVersion:state.version,source:"remote"};
    }catch(err){
      const error=err instanceof Error?err.message:"Penyimpanan pusat belum terverifikasi.";
      return {ok:false,statusCode:503,state:loadStoreOpsState(),storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error,syncError:error,mutated:false};
    }
  }else hydration=await ensureStoreOpsHydratedDetailedAsync({
    forceRemote: Boolean(cfg) && action !== "SYNC_CLIENT_SNAPSHOT",
  });

  // Never allow blind writes (especially UPLOAD_PROMO, UPDATE_STAFF_PRESETS, NOTIFY_MASTER_UPDATE)
  // when Apps Script is configured and remote read/hydration failed.
  if (cfg && !hydration.ok) {
    const errMsg =
      hydration.syncError ||
      globalHolder.__digiChoiceLastSyncError ||
      "Gagal membaca data dari Google Apps Script. Operasi dibatalkan agar data tidak tertimpa.";
    return {
      statusCode: 503,
      ok: false,
      state: hydration.state,
      storageBackend: "sync_error",
      serverNowIso: new Date().toISOString(),
      error: errMsg,
      lastSyncError: errMsg,
      syncError: errMsg,
      mutated: false,
    };
  }

  const classicCatalogWrite=sharedMasterEnabled()&&(action==="UPSERT_BATCH"||action==="SET_BATCH_STATUS");
  if ((action === "SUBMIT_POS_CART"||classicCatalogWrite) && (!sharedMasterEnabled() || !cfg?.secret || getActiveStorageBackend()!=="apps_script" || !hydration.ok || globalHolder.__digiChoiceRemoteStorageFormat!=="split_v1")) {
    const error="Penyimpanan pusat belum terverifikasi. Transaksi tidak dikirim.";
    return {ok:false,statusCode:503,state:hydration.state,storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error,syncError:error,mutated:false};
  }

  // SYNC_CLIENT_SNAPSHOT must only push to Apps Script when remote sheet is still empty (remoteVersion === 0)
  const initialRemoteVersion = hydration.remoteVersion;

  if (action === "SYNC_CLIENT_SNAPSHOT" && cfg && (initialRemoteVersion > 0||sharedMasterEnabled())) {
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
    if(cfg&&isUpload&&attempt>0){
      try{installVerifiedUploadState(await readAuthoritativeUploadState(cfg));}
      catch(err){const error=err instanceof Error?err.message:"Penyimpanan pusat belum terverifikasi.";return {ok:false,statusCode:503,state:loadStoreOpsState(),storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error,syncError:error,mutated:false};}
    }
    const expectedVersion =
      typeof globalHolder.__digiChoiceRemoteVersion === "number"
        ? globalHolder.__digiChoiceRemoteVersion
        : 0;
    const preAttemptState = loadStoreOpsState();
    if(session){
      const now=new Date();
      let code:string|undefined;
      if(!isSessionValidForDate(session,now))code="UNAUTHORIZED";
      else if(isSessionInvalidatedByEod(session,preAttemptState.dailyOps,now)){
        try{
          if(isSessionInvalidatedByEod(session,await readAuthoritativeSessionDailyOps(),new Date()))code="SESSION_INVALIDATED_EOD";
        }catch{return {ok:false,statusCode:503,code:"AUTH_VERIFICATION_UNAVAILABLE",state:preAttemptState,storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error:"Status sesi EOD sedang diverifikasi.",mutated:false};}
      }
      if(code)return {ok:false,statusCode:401,code,state:preAttemptState,storageBackend:getActiveStorageBackend(),serverNowIso:new Date().toISOString(),error:"Sesi staf telah berakhir. Silakan login ulang.",mutated:false};
    }
    if(action==="UPLOAD_PROMO"&&body.expectedPromoFingerprint!==undefined&&body.expectedPromoFingerprint!==promoUploadFingerprint(preAttemptState.activePromos||[])){
      return {ok:false,statusCode:409,state:preAttemptState,storageBackend:getActiveStorageBackend(),serverNowIso:new Date().toISOString(),error:"Promo telah berubah. Cek ulang file sebelum simpan.",mutated:false};
    }

    let verifiedMaster:Record<string,unknown>|null=null;
    let expectedMasterBundleVersion:number|undefined;
    if((action==="SUBMIT_POS_CART"||classicCatalogWrite)&&cfg){
      // A request already durably saved can be retried without using stale prices.
      // Every new CAS attempt gets the latest private master, never local cache.
      const existing=action==="SUBMIT_POS_CART"?preAttemptState.batches.find(b=>b.id===String(body.requestId||"")):undefined;
      if(!existing){
        try{
          const first=attempt===0&&initialMasterRead?await initialMasterRead:null;
          if(first&&"error" in first)throw first.error;
          const remoteMaster=first&&"value" in first?first.value:await readSharedMasterSnapshot(cfg);
          verifiedMaster=remoteMaster.bundle;expectedMasterBundleVersion=remoteMaster.version;
          if(!verifiedMaster)throw new Error("Master Database bersama belum diinisialisasi.");
          if(verifiedMaster.catalogQuarantine&&remoteMaster.quarantineGuardVersion!==1)throw new Error("Backend karantina belum terverifikasi. Transaksi tidak dikirim.");

        }catch(err){
          const error=err instanceof Error?err.message:"Master bersama belum terverifikasi.";
          return {ok:false,statusCode:503,storageBackend:"sync_error",state:preAttemptState,serverNowIso:new Date().toISOString(),error,syncError:error,mutated:false};
        }
      }
    }
    const result = executeStoreOpsActionInternal(body, { skipRemoteEnqueue: true, verifiedMaster });

    lastResult = result;

    if (!result.mutated || !cfg) {
      return {
        ...result,
        storageBackend: getActiveStorageBackend(),
        serverNowIso: new Date().toISOString(),
      };
    }

    const pushRes = await enqueuePushStateToAppsScript(
      result.state,
      expectedVersion,
      action,
      preAttemptState,
      expectedMasterBundleVersion
    );
    if (pushRes.synced) {
      return {
        ...result,
        state: pushRes.remoteState || result.state,
        storageBackend: getActiveStorageBackend(),
        serverNowIso: new Date().toISOString(),
      };
    }

    if (pushRes.conflict && attempt < (isUpload?1:MAX_CONFLICT_RETRIES) && (!isUpload || (action==="UPLOAD_SOH"?typeof body.expectedSohBasis==="string":typeof body.expectedPromoFingerprint==="string"))) {
      // globalHolder.__digiChoiceStoreState & __digiChoiceRemoteVersion already updated from conflict payload
      attempt += 1;
      continue;
    }

    // Roll back unconfirmed local mutation so container memory never diverges from Apps Script
    if (!pushRes.conflict && !pushRes.remoteState) {
      globalHolder.__digiChoiceStoreState = preAttemptState;
      saveStoreOpsStateToDisk(preAttemptState);
    }

    const statusCode =
      (pushRes.code === "PROTECTED_SOH_WIPE" || pushRes.code === "MASTER_VERSION_CONFLICT")
        ? 409
        : pushRes.conflict
        ? (isUpload?409:502)
        : 503;
    const errMsg =
      pushRes.error ||
      (pushRes.conflict
        ? `Konflik versi Google Sheets belum terselesaikan setelah ${
            MAX_CONFLICT_RETRIES + 1
          } percobaan. Silakan coba lagi.`
        : "Gagal menyimpan perubahan ke Google Apps Script.");
    globalHolder.__digiChoiceLastSyncError = errMsg;

    return {
      ...result,
      ok: false,
      statusCode,
      mutated: false,
      state: pushRes.remoteState || preAttemptState,
      storageBackend: "sync_error",
      serverNowIso: new Date().toISOString(),
      error: errMsg,
      lastSyncError: errMsg,
      syncError: errMsg,
    };
  }

  const fallbackErr = "Konflik versi Google Sheets belum terselesaikan.";
  globalHolder.__digiChoiceLastSyncError = fallbackErr;
  return {
    ...(lastResult || {
      statusCode: 502,
      ok: false,
      state: loadStoreOpsState(),
      mutated: false,
    }),
    ok: false,
    statusCode: 502,
    mutated: false,
    storageBackend: "sync_error",
    serverNowIso: new Date().toISOString(),
    error: fallbackErr,
    lastSyncError: fallbackErr,
    syncError: fallbackErr,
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
      nextBatchNumber: eod.batches.length ? Math.max(current.nextBatchNumber, eod.nextBatchNumber) : eod.nextBatchNumber,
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
  options?: { skipRemoteEnqueue?: boolean; verifiedMaster?:Record<string,unknown>|null }
): StoreOpsActionResult {
  const { state: currentAfterAutoEod, triggered: autoEodTriggered } = checkAndRunAutoEodServerInternal(options);
  const action = String(body?.action || "");
  const storageBackend = getActiveStorageBackend();
  const serverNowIso = new Date().toISOString();

  if (action === "BOD_START") {
    // One daily BOD only, including retries on another device after a lost commit response.
    if(currentAfterAutoEod.dailyOps.bodCompletedDate===getOperationalDateParts().dateKey){
      return {ok:true,statusCode:200,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    }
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
    const forced = body?.forced === true;
    // A delayed/duplicated automatic request must not close the current day.
    // The server already evaluated the authoritative date and state above.
    if (!forced) return {ok:true,statusCode:200,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:autoEodTriggered};
    const now = new Date();
    const lastEodMs = currentAfterAutoEod.dailyOps.lastEodAt
      ? Date.parse(currentAfterAutoEod.dailyOps.lastEodAt)
      : NaN;
    const withinDebounce =
      Number.isFinite(lastEodMs) &&
      now.getTime() - lastEodMs >= 0 &&
      now.getTime() - lastEodMs < MANUAL_EOD_DEBOUNCE_MS;

    if (forced && withinDebounce) {
      return {
        statusCode: 200,
        ok: true,
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const eod = executeEodArchiveAndReset({
      dailyOps: currentAfterAutoEod.dailyOps,
      batches: currentAfterAutoEod.batches,
      activityHistory: currentAfterAutoEod.activityHistory,
      now,
      forced,
    });
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        dailyOps: eod.dailyOps,
        batches: eod.batches,
        nextBatchNumber: eod.batches.length ? Math.max(currentAfterAutoEod.nextBatchNumber, eod.nextBatchNumber) : eod.nextBatchNumber,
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
    return {
      statusCode: 409,
      ok: false,
      error:
        "Versi aplikasi sudah usang (REPLACE_BATCHES tidak lagi didukung). Muat ulang (refresh) halaman DigiChoice agar sinkronisasi keranjang tetap aman.",
      state: currentAfterAutoEod,
      storageBackend,
      serverNowIso,
      mutated: false,
    };
  }

  const rejectBatch = (error: string): StoreOpsActionResult => ({
    ok: false, statusCode: 409, error, state: currentAfterAutoEod,
    storageBackend, serverNowIso, mutated: false,
  });

  // Check physical items against the same authoritative state used by CAS writes.
  // Existing sold quantities are already deducted, so credit only this batch's
  // previous sold quantity when validating edits, never another device's hold.
  const stockError = (batch: CartBatch): string | null => {
    const stock = new Map<string, number>();
    for (const item of currentAfterAutoEod.sohItems) {
      const key = normalizeSkuKey(item.sku);
      stock.set(key, (stock.get(key) || 0) + Math.max(0, Number(item.onHandQty || 0)));
    }
    const existing = currentAfterAutoEod.batches.find((b) => b.id === batch.id);
    const physical = (item: CartBatch["items"][number]) => item.category === "Device" || item.category === "Accessory";
    if (existing && isBatchInEtpQueue(existing.status)) {
      for (const item of existing.items.filter(physical)) {
        const key = normalizeSkuKey(item.sku);
        if (stock.has(key)) stock.set(key, stock.get(key)! + Number(item.qty));
      }
    }
    for (const other of currentAfterAutoEod.batches) {
      if (other.id === batch.id || other.status !== "Hold") continue;
      for (const item of other.items.filter(physical)) {
        const key = normalizeSkuKey(item.sku);
        if (stock.has(key)) stock.set(key, stock.get(key)! - Number(item.qty));
      }
    }
    const requested = new Map<string, number>();
    for (const item of batch.items.filter(physical)) {
      const sku = normalizeSkuKey(item.sku);
      if (!sku || !Number.isSafeInteger(item.qty) || item.qty <= 0 || !stock.has(sku)) {
        return "Stok SKU belum terverifikasi. Silakan sinkronkan SOH dan pilih item kembali.";
      }
      requested.set(sku, (requested.get(sku) || 0) + item.qty);
    }
    for (const [sku, qty] of Array.from(requested.entries())) {
      if (qty > (stock.get(sku) || 0)) return "Stok tidak cukup atau sudah direservasi perangkat lain. Muat ulang keranjang.";
    }
    return null;
  };

  if (action === "SUBMIT_POS_CART") {
    if (process.env.NEXT_PUBLIC_DIGICHOICE_POS_MOBILE !== "1") return rejectBatch("Mode POS belum aktif untuk data toko.");
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps)) return rejectBatch("BOD belum aktif.");
    const built = buildQuickPosBatch({state:currentAfterAutoEod,payload:body,master:options?.verifiedMaster||null,today:getOperationalDateParts().dateKey,now:serverNowIso});
    if ("error" in built) return rejectBatch(built.error);
    if (built.existing) return {statusCode:200,ok:true,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    const batch=built.batch;
    const inventoryBlock=stockError(batch);
    if(inventoryBlock) return rejectBatch(inventoryBlock);
    const nextBatches=[...currentAfterAutoEod.batches,batch];
    const reconciled=reconcileSohWithBatchTransitions({prevBatches:currentAfterAutoEod.batches,nextBatches,sohItems:currentAfterAutoEod.sohItems,sohDeductionLogs:currentAfterAutoEod.sohDeductionLogs});
    const updated=commitStoreOpsStateInternal({...currentAfterAutoEod,batches:nextBatches,nextBatchNumber:batch.batchNumber+1,sohItems:reconciled.sohItems,sohDeductionLogs:reconciled.sohDeductionLogs},options);
    return {statusCode:200,ok:true,state:updated,storageBackend,serverNowIso,mutated:true};
  }

  if (action === "UPSERT_BATCH") {
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps)) {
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

    const rawBatch = body?.batch;
    if (!rawBatch || typeof rawBatch !== "object") {
      return {
        statusCode: 400,
        ok: false,
        error: "Data batch tidak valid.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const normalizedOne = normalizeStoredBatchState({
      batches: [rawBatch],
      nextBatchNumber: Math.max(
        currentAfterAutoEod.nextBatchNumber,
        Number(body?.nextBatchNumber || 1)
      ),
    });
    const incoming = normalizedOne.batches[0];
    if (!incoming || !incoming.id) {
      return {
        statusCode: 400,
        ok: false,
        error: "ID batch wajib diisi.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const existingIdx = currentAfterAutoEod.batches.findIndex(
      (b) => b.id === incoming.id
    );
    const nextBatches = [...currentAfterAutoEod.batches];
    if ((existingIdx < 0 && incoming.status !== "Hold") ||
        incoming.status === "etp_completed" ||
        (existingIdx >= 0 && nextBatches[existingIdx].status === "etp_completed")) {
      return rejectBatch("Status transaksi selesai tidak dapat dibuat atau diubah melalui edit keranjang.");
    }

    if(options?.verifiedMaster){
      const bundle=normalizeMasterBundle(options.verifiedMaster),previous=existingIdx>=0?nextBatches[existingIdx]:null,membership=catalogMembership(bundle);
      const blocked=incoming.items.filter(i=>!membership(i)||blockedSaleItem(bundle.catalogQuarantine,i.sku,{...bundle,sohItems:currentAfterAutoEod.sohItems}));
      for(const item of blocked){const old=previous?.items.filter(i=>normalizeSkuKey(i.sku)===normalizeSkuKey(item.sku)&&i.price===item.price)||[];const total=incoming.items.filter(i=>normalizeSkuKey(i.sku)===normalizeSkuKey(item.sku)).reduce((n,i)=>n+i.qty,0);if(incoming.status!=="Hold"||!previous||previous.status!=="Hold"||total>old.reduce((n,i)=>n+i.qty,0))return rejectBatch("SKU tidak tersedia atau dikarantina di Master terbaru. Hapus item dari keranjang sebelum menjual.");}
    }
    const inventoryBlock = stockError(incoming);
    if (inventoryBlock) return rejectBatch(inventoryBlock);
    if (existingIdx >= 0) {
      const existing = nextBatches[existingIdx];
      const existingVer = Math.max(0, Number(existing.version || 0));
      const incomingVer = Math.max(0, Number(incoming.version || 0));
      const existingMs = Date.parse(existing.updatedAt || "");
      const incomingMs = Date.parse(incoming.updatedAt || "");

      const isStaleVersion =
        incomingVer > 0 && existingVer > 0 && incomingVer < existingVer;
      const isStaleTimestamp =
        (incomingVer === 0 || existingVer === 0 || incomingVer === existingVer) &&
        Number.isFinite(existingMs) &&
        Number.isFinite(incomingMs) &&
        incomingMs < existingMs;

      if (isStaleVersion || isStaleTimestamp) {
        return {
          statusCode: 200,
          ok: true,
          state: currentAfterAutoEod,
          storageBackend,
          serverNowIso,
          mutated: false,
        };
      }

      const mergedBatch: CartBatch = {
        ...incoming,
        version: Math.max(existingVer, incomingVer) + 1,
        updatedAt:
          Number.isFinite(incomingMs) && incomingMs > Date.parse(serverNowIso)
            ? incoming.updatedAt
            : serverNowIso,
      };
      nextBatches[existingIdx] = mergedBatch;
    } else {
      nextBatches.push({
        ...incoming,
        version: Math.max(1, Number(incoming.version || 1)),
        updatedAt: incoming.updatedAt || serverNowIso,
      });
    }

    const maxNum = nextBatches.reduce(
      (m, b) => Math.max(m, Number(b.batchNumber || 0)),
      0
    );
    const nextBatchNumber = Math.max(
      currentAfterAutoEod.nextBatchNumber,
      maxNum + 1,
      Number(body?.nextBatchNumber || 1)
    );

    const reconciled = reconcileSohWithBatchTransitions({
      prevBatches: currentAfterAutoEod.batches,
      nextBatches,
      sohItems: currentAfterAutoEod.sohItems,
      sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
    });

    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        batches: nextBatches,
        nextBatchNumber,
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

  if (action === "SET_BATCH_STATUS") {
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps)) {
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

    const batchId = String(body?.batchId || "").trim();
    const rawStatus = String(body?.status || "");
    const status =
      rawStatus === "etp_completed"
        ? "etp_completed"
        : rawStatus === "finished_etp"
        ? "finished_etp"
        : rawStatus === "Finish"
        ? "Finish"
        : rawStatus === "Hold"
        ? "Hold"
        : null;
    if (!batchId || !status) {
      return {
        statusCode: 400,
        ok: false,
        error: "batchId dan status batch wajib valid.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const target = currentAfterAutoEod.batches.find((b) => b.id === batchId);
    if (!target) {
      return {
        statusCode: 404,
        ok: false,
        error: "Batch tidak ditemukan di server.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    if (target.status === "etp_completed" && status !== "etp_completed") {
      return rejectBatch("Transaksi yang sudah selesai tidak dapat dibuka ulang.");
    }
    if (status === "etp_completed" && target.status !== "etp_completed") {
      return rejectBatch("Selesaikan transaksi melalui checklist ETP.");
    }
    if ((status === "finished_etp" || status === "Finish") && target.items.length === 0) {
      return rejectBatch("Keranjang masih kosong. Tambahkan item sebelum kirim ke ETP.");
    }

    if(target.status===status&&!body?.createFollowUpHold)return {statusCode:200,ok:true,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    if (status === "finished_etp" || status === "Finish") {
      if(options?.verifiedMaster){const bundle=normalizeMasterBundle(options.verifiedMaster),membership=catalogMembership(bundle);if(target.items.some(i=>!membership(i)||blockedSaleItem(bundle.catalogQuarantine,i.sku,{...bundle,sohItems:currentAfterAutoEod.sohItems})))return rejectBatch("SKU tidak tersedia atau dikarantina di Master terbaru. Kembali ke Hold dan hapus item sebelum kirim ke ETP.");}
      const inventoryBlock = stockError(target);
      if (inventoryBlock) return rejectBatch(inventoryBlock);
    }
    if (target.status === status && !body?.createFollowUpHold) {
      return {
        statusCode: 200,
        ok: true,
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    if (status === "etp_completed") {
      if (target.status === "etp_completed") {
        return {
          statusCode: 200,
          ok: true,
          state: currentAfterAutoEod,
          storageBackend,
          serverNowIso,
          mutated: false,
        };
      }
      const now = new Date();
      const nowIso = now.toISOString();
      const completed = markBatchCompletedEtp(
        {
          batches: currentAfterAutoEod.batches,
          activeBatchId: batchId,
          nextBatchNumber: currentAfterAutoEod.nextBatchNumber,
        },
        batchId,
        nowIso
      );
      const nextBatches = completed.state.batches.map((b) =>
        b.id === batchId ? { ...b, version: Math.max(0, Number(b.version || 0)) + 1 } : b
      );
      const nextHistory = completed.completedBatch
        ? recordEtpCompletionInHistory(
            currentAfterAutoEod.activityHistory,
            completed.completedBatch,
            now
          )
        : currentAfterAutoEod.activityHistory;
      const reconciled = reconcileSohWithBatchTransitions({
        prevBatches: currentAfterAutoEod.batches,
        nextBatches,
        sohItems: currentAfterAutoEod.sohItems,
        sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
      });
      const updated = commitStoreOpsStateInternal(
        {
          ...currentAfterAutoEod,
          batches: nextBatches,
          sohItems: reconciled.sohItems,
          sohDeductionLogs: reconciled.sohDeductionLogs,
          activityHistory: nextHistory,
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

    let cartState = setBatchStatus(
      {
        batches: currentAfterAutoEod.batches,
        activeBatchId: batchId,
        nextBatchNumber: currentAfterAutoEod.nextBatchNumber,
      },
      batchId,
      status,
      serverNowIso
    );
    cartState = {
      ...cartState,
      batches: cartState.batches.map((b) =>
        b.id === batchId ? { ...b, version: Math.max(0, Number(b.version || 0)) + 1 } : b
      ),
    };

    if (
      body?.createFollowUpHold === true &&
      (status === "finished_etp" || status === "Finish") &&
      !cartState.batches.some((b) => b.id !== batchId && b.status === "Hold")
    ) {
      const followUpStaff =
        String(body?.followUpStaffName || target.staffName || "Staf").trim() || "Staf";
      const created = createBatch(cartState, {
        staffName: followUpStaff,
        status: "Hold",
        nowIso: serverNowIso,
      });
      cartState = {
        ...created.state,
        batches: created.state.batches.map((b) =>
          b.id === created.batch.id ? { ...b, version: 1 } : b
        ),
      };
    }

    const reconciled = reconcileSohWithBatchTransitions({
      prevBatches: currentAfterAutoEod.batches,
      nextBatches: cartState.batches,
      sohItems: currentAfterAutoEod.sohItems,
      sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
    });

    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        batches: cartState.batches,
        nextBatchNumber: cartState.nextBatchNumber,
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

  if (action === "TOGGLE_ETP_CHECK") {
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps)) {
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

    const batchId = String(body?.batchId || "").trim();
    const itemKey = String(body?.itemKey || "").trim();
    if (!batchId) return {statusCode:400,ok:false,error:"batchId wajib diisi.",state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    const target = currentAfterAutoEod.batches.find(b=>b.id===batchId);
    if (!target) return {statusCode:404,ok:false,error:"Batch tidak ditemukan di server.",state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    // Single-item clients remain compatible. New clients submit only explicit changed bits.
    const changes=body.changes===undefined?[{itemKey,checked:typeof body.checked==="boolean"?body.checked:!target.etpCheckedItemIds?.includes(itemKey)}]:body.changes;
    const applied=applyEtpCheckChanges(target,changes);
    if(!applied)return rejectBatch("Checklist hanya berlaku untuk item yang ada dalam antrean ETP.");
    if(!applied.changed)return {statusCode:200,ok:true,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    const nextBatches=currentAfterAutoEod.batches.map(b=>b.id===batchId?{...applied.batch,updatedAt:serverNowIso,version:Math.max(0,Number(b.version||0))+1}:b);
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        batches: nextBatches,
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

  if (action === "COMPLETE_ETP") {
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps)) {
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

    const batchId = String(body?.batchId || "").trim();
    if (!batchId) {
      return {
        statusCode: 400,
        ok: false,
        error: "batchId wajib diisi.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const target = currentAfterAutoEod.batches.find((b) => b.id === batchId);
    if (!target) {
      return {
        statusCode: 404,
        ok: false,
        error: "Batch tidak ditemukan di server.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    // Strictly idempotent: repeated COMPLETE_ETP never double-deducts SOH or duplicates history
    if (target.status === "etp_completed") {
      return {
        statusCode: 200,
        ok: true,
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    if (!isBatchInEtpQueue(target.status) || target.etpNeedsResync ||
        target.items.length === 0 || !getEtpChecklistProgress(target).allChecked) {
      return rejectBatch("Pastikan semua item sudah dicentang dan perubahan keranjang sudah dikirim ke ETP.");
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const completed = markBatchCompletedEtp(
      {
        batches: currentAfterAutoEod.batches,
        activeBatchId: batchId,
        nextBatchNumber: currentAfterAutoEod.nextBatchNumber,
      },
      batchId,
      nowIso
    );
    const nextBatches = completed.state.batches.map((b) =>
      b.id === batchId ? { ...b, version: Math.max(0, Number(b.version || 0)) + 1 } : b
    );
    const nextHistory = completed.completedBatch
      ? recordEtpCompletionInHistory(
          currentAfterAutoEod.activityHistory,
          completed.completedBatch,
          now
        )
      : currentAfterAutoEod.activityHistory;
    const reconciled = reconcileSohWithBatchTransitions({
      prevBatches: currentAfterAutoEod.batches,
      nextBatches,
      sohItems: currentAfterAutoEod.sohItems,
      sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
    });
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        batches: nextBatches,
        sohItems: reconciled.sohItems,
        sohDeductionLogs: reconciled.sohDeductionLogs,
        activityHistory: nextHistory,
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

  if (action === "DELETE_BATCH") {
    if (isCartLockedByBod(currentAfterAutoEod.dailyOps)) {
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

    const batchId = String(body?.batchId || "").trim();
    if (!batchId) {
      return {
        statusCode: 400,
        ok: false,
        error: "batchId wajib diisi.",
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    if (!currentAfterAutoEod.batches.some((b) => b.id === batchId)) {
      return {
        statusCode: 200,
        ok: true,
        state: currentAfterAutoEod,
        storageBackend,
        serverNowIso,
        mutated: false,
      };
    }

    const deleted = deleteBatch(
      {
        batches: currentAfterAutoEod.batches,
        activeBatchId: null,
        nextBatchNumber: currentAfterAutoEod.nextBatchNumber,
      },
      batchId
    );
    const reconciled = reconcileSohWithBatchTransitions({
      prevBatches: currentAfterAutoEod.batches,
      nextBatches: deleted.batches,
      sohItems: currentAfterAutoEod.sohItems,
      sohDeductionLogs: currentAfterAutoEod.sohDeductionLogs,
    });
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        batches: deleted.batches,
        nextBatchNumber: deleted.nextBatchNumber,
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
    const keys = new Set<string>();
    if (!incomingSoh.length || incomingSoh.some(item => {
      if (!item || typeof item.sku !== "string" || !item.sku.trim() || !["Device","Accessory"].includes(item.itemType) || typeof item.productName !== "string" || !item.productName.trim() || !Number.isSafeInteger(item.onHandQty) || item.onHandQty < 0) return true;
      const key=normalizeSkuKey(item.sku);if(!key||keys.has(key))return true;keys.add(key);return false;
    })) return {ok:false,statusCode:400,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false,error:"SOH kosong, duplikat SKU, atau jumlah tidak valid. Data sebelumnya tetap aman."};
    const id=typeof body.requestId==="string"&&/^[a-zA-Z0-9_-]{8,100}$/.test(body.requestId)?body.requestId:crypto.randomUUID();
    const fingerprint=hashUpload(sohStockSignature(incomingSoh));
    const previous=findSohReceipt(currentAfterAutoEod.sohUploadReceipts,id);
    if(previous){
      if(previous.fingerprint!==fingerprint)return {ok:false,statusCode:409,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false,error:"ID upload sebelumnya dipakai untuk file berbeda."};
      return {ok:true,statusCode:200,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false};
    }
    if(typeof body.expectedSohBasis==="string" && body.expectedSohBasis!==sohQuantityBasis(currentAfterAutoEod.sohItems)){
      return {ok:false,statusCode:409,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false,error:"Stok berubah setelah preview file. Muat ulang SOH dan cek file kembali sebelum menyimpan."};
    }
    const receipt={id,fingerprint,skuCount:incomingSoh.length,totalQty:incomingSoh.reduce((sum,item)=>sum+item.onHandQty,0),committedAt:serverNowIso};
    const updated = commitStoreOpsStateInternal(
      {
        ...currentAfterAutoEod,
        sohItems: incomingSoh,
        sohUploadReceipts:[receipt,...(currentAfterAutoEod.sohUploadReceipts||[])].slice(0,20),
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
    if(!incomingPromos.length)return {ok:false,statusCode:400,state:currentAfterAutoEod,storageBackend,serverNowIso,mutated:false,error:"Upload promo kosong. Data lama tetap; gunakan Clear Promo khusus SPV untuk menghapus."};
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
  masterBundleVersion?:number;
  storageBackend: StorageBackend;
  serverNowIso: string;
  error?: string;
}> {
  if(sharedMasterEnabled()){
    const cfg=getEffectiveAppsScriptSyncConfig();
    try{
      if(!cfg?.secret)throw new Error("Penyimpanan Master bersama belum dikonfigurasi.");
      const snapshot=await readSharedMasterSnapshot(cfg);
      return {ok:true,statusCode:200,bundle:snapshot.bundle,masterBundleVersion:snapshot.version,storageBackend:"apps_script",serverNowIso:new Date().toISOString()};
    }catch(err){return {ok:false,statusCode:503,bundle:null,storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error:err instanceof Error?err.message:"Master bersama belum terverifikasi."};}
  }
  return {
    ok: true,
    statusCode: 200,
    bundle: loadMasterBundleServer(),
    storageBackend: getActiveStorageBackend(),
    serverNowIso: new Date().toISOString(),
  };
}

export async function saveMasterBundleServerAsync(
  bundle: Record<string, unknown> | null,
  expectedMasterBundleVersion?:number,
  options?:{allowQuarantineResolution?:boolean;uploadOnly?:boolean}
): Promise<StoreOpsActionResult & {masterBundleVersion?:number;syncPending?:boolean}> {
  if(sharedMasterEnabled()){
    const cfg=getEffectiveAppsScriptSyncConfig();
    const reject=(error:string,statusCode=503):StoreOpsActionResult=>({ok:false,statusCode,state:loadStoreOpsState(),storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error,syncError:error,mutated:false});
    if(!cfg?.secret)return reject("Penyimpanan Master bersama belum dikonfigurasi.");
    if(!Number.isSafeInteger(expectedMasterBundleVersion)||Number(expectedMasterBundleVersion)<0)return reject("Muat ulang Master bersama sebelum upload.",409);
    let normalized:ReturnType<typeof normalizeMasterBundle>;
    try{normalized=normalizeMasterBundle(bundle);const prior=await readSharedMasterSnapshot(cfg);if(prior.version!==expectedMasterBundleVersion)return reject("Master berubah; cek ulang upload.",409);assertQuarantineTransition(normalizeCatalogQuarantine(prior.bundle?.catalogQuarantine),normalized.catalogQuarantine,options?.allowQuarantineResolution===true);if(options?.uploadOnly){if(!prior.bundle||prior.version<1)return reject("Inisialisasi Master hanya untuk SPV.",403);const before=normalizeMasterBundle(prior.bundle);const uploadSections=new Set(["bankPromos","bnplProviders","tradeInDevices","ccBnplTable"]);for(const key of Object.keys(before) as (keyof typeof before)[]){if(!uploadSections.has(key)&&JSON.stringify(before[key])!==JSON.stringify(normalized[key]))return reject("Gunakan Pusat Upload Data untuk perubahan katalog; reset atau perubahan lainnya khusus SPV.",403);if(uploadSections.has(key)&&Array.isArray(before[key])&&(before[key] as unknown[]).length>0&&Array.isArray(normalized[key])&&(normalized[key] as unknown[]).length===0)return reject("Unggahan kosong tidak dapat menghapus data lama.",400);}}if(prior.bundle?.catalogQuarantine&&prior.quarantineGuardVersion!==1)throw Error("Backend karantina belum terverifikasi.");}catch(err){return reject(err instanceof Error?err.message:"Manifest karantina belum terverifikasi.",409);}
    if(!normalized.devices.length||!normalized.accessories.length)return reject("Master tidak lengkap; versi lama dipertahankan.",409);
    const raw=JSON.stringify({schemaVersion:MASTER_CACHE_SCHEMA_VERSION,...normalized});
    if(raw.length>6_000_000||Buffer.byteLength(JSON.stringify(encodeMasterWire(normalized)),"utf8")>MASTER_WIRE_LIMIT-100_000)return reject("Master melebihi kapasitas sinkronisasi; versi lama dipertahankan.",409);
    const sha=crypto.createHash("sha256").update(raw,"utf8").digest("hex");
    let written:AppsScriptOpsResponse|undefined;
    try{
      written=await postAppsScriptAction(cfg,{action:"publishMasterBundle",expectedMasterBundleVersion,masterBundleJson:raw,...(options?.allowQuarantineResolution===true?{allowQuarantineResolution:true}:{})},APPS_SCRIPT_WRITE_TIMEOUT_MS);
      if(written.ok===false&&written.code==="MASTER_VERSION_CONFLICT")return reject(written.error||"Master berubah; cek ulang upload.",409);
    }catch{/* A lost acknowledgement is not permission to replay the write. */}
    try{
      const confirmed=await readSharedMasterSnapshot(cfg);
      if(confirmed.sha!==sha||!confirmed.bundle||confirmed.version<Number(expectedMasterBundleVersion)||confirmed.version>Number(expectedMasterBundleVersion)+1)return reject(written?.error||"Master belum terkonfirmasi. Periksa versi pusat sebelum mengulangi.",503);
      // Publication succeeded even if its response or version notification was
      // lost. The pointer and verified SHA, not the notification, are authority.
      const result=await executeStoreOpsActionAsync({action:"NOTIFY_MASTER_UPDATE"});
      if(!result.ok||result.syncError)return {ok:true,statusCode:200,state:result.state,storageBackend:"apps_script",serverNowIso:new Date().toISOString(),mutated:true,masterBundleVersion:confirmed.version,syncPending:true};
      return {...result,masterBundleVersion:confirmed.version};
    }catch(err){return reject(err instanceof Error?err.message:"Master bersama belum terkonfirmasi.");}
  }
  if(options?.uploadOnly)return {ok:false,statusCode:503,state:loadStoreOpsState(),storageBackend:"sync_error",serverNowIso:new Date().toISOString(),error:"Master bersama belum terverifikasi.",mutated:false};
  // Never store large master-bundle.json (~1.5 MB) inside a Google Sheets cell.
  // Persist locally in memory/disk and bump masterRevision via Apps Script setOpsState.
  const stamped =
    bundle && typeof bundle === "object"
      ? { schemaVersion: MASTER_CACHE_SCHEMA_VERSION, ...bundle }
      : null;
  const result=await executeStoreOpsActionAsync({ action: "NOTIFY_MASTER_UPDATE" });
  if(result.ok&&!result.syncError){
    const versioned=stamped?{...stamped,posMasterRevision:Number(result.state.masterRevision||0)}:null;
    globalHolder.__digiChoiceMasterBundle=versioned;saveMasterBundleToDisk(versioned);
  }
  return result;
}

export interface StoreOpsHealthStatus {
  ok: boolean;
  degraded: boolean;
  statusCode: number;
  storageBackend: StorageBackend;
  storageFormat?: RemoteStorageFormat;
  legacyDualReadFallback?: boolean;
  appsScriptConfigured: boolean;
  appsScriptReachable: boolean;
  sharedMasterEnabled?:boolean;
  sharedMasterReady?:boolean;
  masterBundleVersion?:number;
  masterBundleError?:string;
  legacyPriceListOnly?: boolean;
  appsScriptAuthRequired?: boolean;
  sohCount: number;
  batchCount: number;
  promoCount: number;
  bodCompletedDate: string | null;
  bodActiveToday: boolean;
  version: number;
  masterRevision: number;
  updatedAt: string;
  serverNowIso: string;
  lastSyncError?: string;
  syncError?: string;
  syncConfigWarning?: string;
  error?: string;
}

export async function getStoreOpsHealthAsync(): Promise<StoreOpsHealthStatus> {
  const serverNowIso = new Date().toISOString();
  const todayKey = getOperationalDateParts().dateKey;
  logSyncEnvConfigWarningIfNeeded();
  const syncConfigWarning = getSyncEnvConfigWarning() || undefined;

  const hydration = await ensureStoreOpsHydratedDetailedAsync();
  const appsScriptConfigured = Boolean(resolveAppsScriptSyncConfig());
  const legacyPriceListOnly = isLegacyPriceListOnlyActive();
  const appsScriptAuthRequired = isAppsScriptAuthRequiredActive();
  const localFallbackMode = legacyPriceListOnly || appsScriptAuthRequired;
  const state = hydration.state;
  const lastErr =
    hydration.syncError || globalHolder.__digiChoiceLastSyncError || undefined;
  const appsScriptReachable =
    appsScriptConfigured && !localFallbackMode && hydration.ok && !lastErr;
  const centralEnabled=sharedMasterEnabled();
  let masterReady=false,masterVersion:number|undefined,masterError:string|undefined;
  if(centralEnabled){
    try{
      const cfg=getEffectiveAppsScriptSyncConfig();if(!cfg?.secret)throw new Error("Master bersama belum dikonfigurasi.");
      const snapshot=await readSharedMasterSnapshot(cfg);masterReady=Boolean(snapshot.bundle);masterVersion=snapshot.version;
      if(!masterReady)masterError="Master bersama belum diinisialisasi.";
    }catch(err){masterError=err instanceof Error?err.message:"Master belum terverifikasi.";}
  }
  const degraded =
    (appsScriptConfigured && !localFallbackMode && !appsScriptReachable)||(centralEnabled&&!masterReady);
  const storageBackend: StorageBackend = degraded
    ? "sync_error"
    : getActiveStorageBackend();
  const storageFormat = globalHolder.__digiChoiceRemoteStorageFormat;

  return {
    ok: !degraded,
    degraded,
    statusCode: degraded ? 503 : 200,
    storageBackend,
    ...(storageFormat ? { storageFormat } : {}),
    ...(globalHolder.__digiChoiceLegacyFallbackWarned
      ? { legacyDualReadFallback: true }
      : {}),
    appsScriptConfigured,
    appsScriptReachable,
    sharedMasterEnabled:centralEnabled,
    sharedMasterReady:masterReady,
    ...(masterVersion!==undefined?{masterBundleVersion:masterVersion}:{}),
    ...(masterError?{masterBundleError:masterError}:{}),
    ...(legacyPriceListOnly ? { legacyPriceListOnly: true } : {}),
    ...(appsScriptAuthRequired ? { appsScriptAuthRequired: true } : {}),
    ...(syncConfigWarning ? { syncConfigWarning } : {}),
    sohCount: Array.isArray(state.sohItems) ? state.sohItems.length : 0,
    batchCount: Array.isArray(state.batches) ? state.batches.length : 0,
    promoCount: Array.isArray(state.activePromos) ? state.activePromos.length : 0,
    bodCompletedDate: state.dailyOps.bodCompletedDate,
    bodActiveToday: state.dailyOps.bodCompletedDate === todayKey,
    version: state.version,
    masterRevision: Number(state.masterRevision || 0),
    updatedAt: state.updatedAt,
    serverNowIso,
    ...(lastErr ? { lastSyncError: lastErr, syncError: lastErr, error: lastErr } : {}),
  };
}
