import { formatIdrDigits, parseIdrDigitsInput } from "./tradeInCascade";

export interface BatchSyncGuardState {
  mutationSeq: number;
  inFlightCount: number;
  hasPendingDebounce: boolean;
  lastLocalEditAtMs: number;
}

export const INITIAL_BATCH_SYNC_GUARD_STATE: BatchSyncGuardState = {
  mutationSeq: 0,
  inFlightCount: 0,
  hasPendingDebounce: false,
  lastLocalEditAtMs: 0,
};

export function recordLocalBatchMutation(
  state: BatchSyncGuardState,
  nowMs: number,
  options?: { debounced?: boolean }
): BatchSyncGuardState {
  return {
    mutationSeq: state.mutationSeq + 1,
    inFlightCount: state.inFlightCount,
    hasPendingDebounce: Boolean(options?.debounced),
    lastLocalEditAtMs: nowMs,
  };
}

export function beginBatchSyncRequest(state: BatchSyncGuardState): {
  nextState: BatchSyncGuardState;
  requestSeq: number;
} {
  return {
    requestSeq: state.mutationSeq,
    nextState: {
      ...state,
      hasPendingDebounce: false,
      inFlightCount: state.inFlightCount + 1,
    },
  };
}

export function finishBatchSyncRequest(
  state: BatchSyncGuardState,
  requestSeq: number
): {
  nextState: BatchSyncGuardState;
  shouldApplyResponse: boolean;
} {
  const nextState: BatchSyncGuardState = {
    ...state,
    inFlightCount: Math.max(0, state.inFlightCount - 1),
  };
  const shouldApplyResponse =
    requestSeq === state.mutationSeq && !state.hasPendingDebounce;

  return {
    nextState,
    shouldApplyResponse,
  };
}

export function shouldApplyRemoteBatchState(
  state: BatchSyncGuardState,
  nowMs: number,
  graceMs = 3500
): boolean {
  if (state.hasPendingDebounce || state.inFlightCount > 0) {
    return false;
  }
  if (state.lastLocalEditAtMs > 0 && nowMs - state.lastLocalEditAtMs < graceMs) {
    return false;
  }
  return true;
}

export interface StoreOpsVersionCursor {
  version: number;
  updatedAt: string;
  revisionEpoch?: string;
}

export function shouldApplyRemoteStoreOpsVersion(
  current: StoreOpsVersionCursor | null,
  incoming: StoreOpsVersionCursor
): boolean {
  if (!current || current.version <= 0) return true;
  if (incoming.version < current.version) return false;
  if (
    incoming.revisionEpoch &&
    current.revisionEpoch &&
    incoming.revisionEpoch !== current.revisionEpoch
  ) {
    return true;
  }
  if (incoming.version === current.version) {
    if (
      current.updatedAt &&
      incoming.updatedAt &&
      incoming.updatedAt < current.updatedAt
    ) {
      return false;
    }
  }
  return true;
}

export function countDigitsBeforeIndex(value: string, cursorIndex: number | null): number {
  if (cursorIndex === null || cursorIndex === undefined || cursorIndex < 0) {
    return String(value || "").replace(/[^0-9]/g, "").length;
  }
  const sliced = String(value || "").slice(0, cursorIndex);
  return sliced.replace(/[^0-9]/g, "").length;
}

export function resolveCaretAfterDigits(formattedValue: string, digitsBeforeCaret: number): number {
  if (digitsBeforeCaret <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formattedValue.length; i += 1) {
    if (/[0-9]/.test(formattedValue[i])) {
      seen += 1;
      if (seen >= digitsBeforeCaret) {
        return i + 1;
      }
    }
  }
  return formattedValue.length;
}

export function applyFormattedIdrInputChange(
  rawInputValue: string,
  selectionStart: number | null
): {
  amount: number;
  formatted: string;
  nextCaretPos: number;
} {
  const digitsBefore = countDigitsBeforeIndex(rawInputValue, selectionStart);
  const amount = parseIdrDigitsInput(rawInputValue);
  const formatted = formatIdrDigits(amount);
  const nextCaretPos = resolveCaretAfterDigits(formatted, digitsBefore);
  return {
    amount,
    formatted,
    nextCaretPos,
  };
}
