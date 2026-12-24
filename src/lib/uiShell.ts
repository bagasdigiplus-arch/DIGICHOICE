import type {
  ActivityHistoryEntry,
  BatchCartState,
  BatchStatus,
  CartBatch,
} from "@/types/ascg";
import { getOperationalDateParts } from "./wibTime";

export type UiMode = "new" | "legacy";

export type AppNavTab =
  | "CHECK_PRICE"
  | "COMPARISON"
  | "ACCESSORIES"
  | "PROMO"
  | "PRICELIST"
  | "SIMULATOR"
  | "READY_ETP"
  | "COMPLETED_ETP"
  | "HISTORY"
  | "SETTINGS";

export type AccessoriesSubTab = "all" | "compare" | "bundles";
export type PricelistSubMenu = "SOH" | "PROMO" | "MASTER";
export type SohSubTab = "STOCK" | "LOG";
export type MasterPricelistTab =
  | "DEVICES"
  | "LEGACY"
  | "ACCESSORIES"
  | "MASTER_VAS"
  | "QOALA"
  | "TRADEIN";
export type PromoSubTab = "Device" | "Accessory" | "VAS" | "CC_BNPL";

export const UI_MODE_STORAGE_KEY = "digichoice_ui_mode";
export const SIDEBAR_COLLAPSED_STORAGE_KEY = "digichoice_sidebar_collapsed";

export function resolveInitialUiMode(rawValue: string | null | undefined): UiMode {
  return rawValue === "legacy" ? "legacy" : "new";
}

export function isBatchInEtpQueue(status: BatchStatus | string | null | undefined): boolean {
  return status === "Finish" || status === "finished_etp";
}

export function isBatchCompletedEtp(status: BatchStatus | string | null | undefined): boolean {
  return status === "etp_completed";
}

export function isBatchSoldOrFinished(status: BatchStatus | string | null | undefined): boolean {
  return status === "Finish" || status === "finished_etp" || status === "etp_completed";
}

export function isBatchOpenHold(status: BatchStatus | string | null | undefined): boolean {
  return !isBatchSoldOrFinished(status);
}

export function formatBatchStatusLabel(status: BatchStatus): string {
  switch (status) {
    case "finished_etp":
    case "Finish":
      return "Siap Input ETP";
    case "etp_completed":
      return "Selesai ETP";
    default:
      return "Hold";
  }
}

export function getNavTabTitle(tab: AppNavTab, customerMode = false): string {
  if (customerMode && tab === "SIMULATOR") return "Simulasi & Pilihan";
  switch (tab) {
    case "CHECK_PRICE":
      return "Scan Barcode";
    case "COMPARISON":
      return "Komparasi Device";
    case "ACCESSORIES":
      return "Aksesoris & Bundling";
    case "PROMO":
      return "Promo Berjalan";
    case "PRICELIST":
      return "Katalog & Pricelist";
    case "SIMULATOR":
      return "Simulasi & Checkout";
    case "READY_ETP":
      return "Siap Input ETP";
    case "COMPLETED_ETP":
      return "Sudah Diinput ETP";
    case "HISTORY":
      return "Riwayat Aktivitas";
    case "SETTINGS":
      return "Pengaturan";
  }
}

export function getReadyEtpBatches(batches: readonly CartBatch[]): CartBatch[] {
  return (Array.isArray(batches) ? batches : [])
    .filter((b) => b && isBatchInEtpQueue(b.status))
    .sort((a, b) => {
      const ta = Date.parse(a.finishedAt || a.updatedAt || a.createdAt || "");
      const tb = Date.parse(b.finishedAt || b.updatedAt || b.createdAt || "");
      const safeA = Number.isFinite(ta) ? ta : 0;
      const safeB = Number.isFinite(tb) ? tb : 0;
      if (safeB !== safeA) return safeB - safeA;
      return b.batchNumber - a.batchNumber;
    });
}

export function getCompletedEtpBatches(batches: readonly CartBatch[]): CartBatch[] {
  return (Array.isArray(batches) ? batches : [])
    .filter((b) => b && isBatchCompletedEtp(b.status))
    .sort((a, b) => {
      const ta = Date.parse(a.etpCompletedAt || a.updatedAt || a.createdAt || "");
      const tb = Date.parse(b.etpCompletedAt || b.updatedAt || b.createdAt || "");
      const safeA = Number.isFinite(ta) ? ta : 0;
      const safeB = Number.isFinite(tb) ? tb : 0;
      if (safeB !== safeA) return safeB - safeA;
      return b.batchNumber - a.batchNumber;
    });
}

export function getEtpChecklistKey(item: { id: string; sku: string }, index: number): string {
  const base = String(item.id || item.sku || `idx-${index}`).trim();
  return base || `idx-${index}`;
}

export function getEtpChecklistProgress(batch: Pick<CartBatch, "items" | "etpCheckedItemIds">): {
  checked: number;
  total: number;
  allChecked: boolean;
  label: string;
  percent: number;
} {
  const items = Array.isArray(batch.items) ? batch.items : [];
  const total = items.length;
  if (total === 0) {
    return {
      checked: 0,
      total: 0,
      allChecked: true,
      label: "0/0 item terinput",
      percent: 100,
    };
  }
  const checkedSet = new Set(Array.isArray(batch.etpCheckedItemIds) ? batch.etpCheckedItemIds : []);
  let checked = 0;
  items.forEach((item, idx) => {
    if (checkedSet.has(getEtpChecklistKey(item, idx))) checked += 1;
  });
  return {
    checked,
    total,
    allChecked: checked === total,
    label: `${checked}/${total} item terinput`,
    percent: Math.round((checked / total) * 100),
  };
}

export function toggleEtpChecklistItem(
  state: BatchCartState,
  batchId: string,
  itemKey: string,
  nowIso?: string
): BatchCartState {
  const now = nowIso || new Date().toISOString();
  return {
    ...state,
    batches: state.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      const current = new Set(
        Array.isArray(batch.etpCheckedItemIds) ? batch.etpCheckedItemIds : []
      );
      if (current.has(itemKey)) current.delete(itemKey);
      else current.add(itemKey);
      return {
        ...batch,
        etpCheckedItemIds: Array.from(current),
        updatedAt: now,
      };
    }),
  };
}

export function markBatchCompletedEtp(
  state: BatchCartState,
  batchId: string,
  nowIso?: string
): { state: BatchCartState; completedBatch: CartBatch | null } {
  const now = nowIso || new Date().toISOString();
  let completedBatch: CartBatch | null = null;
  const nextBatches = state.batches.map((batch) => {
    if (batch.id !== batchId) return batch;
    const allKeys = batch.items.map((item, idx) => getEtpChecklistKey(item, idx));
    const updated: CartBatch = {
      ...batch,
      status: "etp_completed",
      etpCompletedAt: now,
      etpCheckedItemIds: allKeys,
      updatedAt: now,
    };
    completedBatch = updated;
    return updated;
  });

  let nextActiveId = state.activeBatchId;
  if (nextActiveId === batchId) {
    const nextHold = nextBatches.find((b) => b.status === "Hold");
    nextActiveId = nextHold?.id ?? null;
  }

  return {
    completedBatch,
    state: {
      ...state,
      batches: nextBatches,
      activeBatchId: nextActiveId,
    },
  };
}

export function recordEtpCompletionInHistory(
  activityHistory: readonly ActivityHistoryEntry[],
  batch: CartBatch,
  now: Date = new Date()
): ActivityHistoryEntry[] {
  const parts = getOperationalDateParts(now);
  const entryId = `ETP-${parts.dateKey}`;
  const itemCount = batch.items.reduce((s, i) => s + Math.max(0, Number(i.qty || 0)), 0);
  const subtotal = batch.items.reduce(
    (s, i) => s + Math.max(0, Number(i.price || 0)) * Math.max(0, Number(i.qty || 0)),
    0
  );
  const snapshot = {
    batchNumber: batch.batchNumber,
    staffName: batch.staffName,
    status: "etp_completed" as const,
    itemCount,
    subtotal,
    memberMapPhone: batch.memberMapPhone || "",
    etpCompletedAt: batch.etpCompletedAt || now.toISOString(),
  };

  const list = Array.isArray(activityHistory) ? [...activityHistory] : [];
  const existingIdx = list.findIndex((h) => h.id === entryId);

  if (existingIdx >= 0) {
    const existing = list[existingIdx];
    const prevSnapshots = Array.isArray(existing.batchSnapshots) ? existing.batchSnapshots : [];
    const withoutDup = prevSnapshots.filter(
      (s: ActivityHistoryEntry["batchSnapshots"][number]) =>
        !(
          s.batchNumber === snapshot.batchNumber &&
          s.etpCompletedAt &&
          s.etpCompletedAt === snapshot.etpCompletedAt
        )
    );
    const nextSnapshots = [snapshot, ...withoutDup];
    const updated: ActivityHistoryEntry = {
      ...existing,
      recordedAt: now.toISOString(),
      recordedTime: parts.timeLabel,
      totalBatches: nextSnapshots.length,
      finishCount: nextSnapshots.length,
      totalItemQty: nextSnapshots.reduce((sum, s) => sum + Number(s.itemCount || 0), 0),
      totalRevenue: nextSnapshots.reduce((sum, s) => sum + Number(s.subtotal || 0), 0),
      batchSnapshots: nextSnapshots,
    };
    list[existingIdx] = updated;
    return list;
  }

  const created: ActivityHistoryEntry = {
    id: entryId,
    entryType: "ETP_COMPLETED",
    dateKey: parts.dateKey,
    dayName: parts.dayName,
    dateLabel: parts.dateLabel,
    recordedAt: now.toISOString(),
    recordedTime: parts.timeLabel,
    totalBatches: 1,
    holdCount: 0,
    finishCount: 1,
    totalItemQty: itemCount,
    totalRevenue: subtotal,
    batchSnapshots: [snapshot],
  };

  return [created, ...list].slice(0, 90);
}
