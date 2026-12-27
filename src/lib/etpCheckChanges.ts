import type { CartBatch } from "@/types/ascg";
import { getEtpChecklistKey, isBatchInEtpQueue } from "./uiShell";
export type EtpCheckChange = { itemKey: string; checked: boolean };

/** Validate the whole request before changing anything, then set desired bits idempotently. */
export function applyEtpCheckChanges(batch: CartBatch, changes: unknown): {batch: CartBatch; changed: boolean} | null {
  if (!isBatchInEtpQueue(batch.status) || !Array.isArray(changes) || changes.length < 1 || changes.length > Math.min(500,batch.items.length)) return null;
  const valid = new Set(batch.items.map(getEtpChecklistKey));
  const seen = new Set<string>();
  const checked = new Set(batch.etpCheckedItemIds ?? []);
  let changed = false;
  for (const change of changes) {
    if (!change || typeof change.itemKey !== "string" || typeof change.checked !== "boolean" || !valid.has(change.itemKey) || seen.has(change.itemKey)) return null;
    seen.add(change.itemKey);
    if (checked.has(change.itemKey) !== change.checked) changed = true;
    if (change.checked) checked.add(change.itemKey); else checked.delete(change.itemKey);
  }
  return {batch:changed?{...batch,etpCheckedItemIds:[...checked]}:batch,changed};
}
