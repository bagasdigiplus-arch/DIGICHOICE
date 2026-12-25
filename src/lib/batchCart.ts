import type {
  AccessoryItem,
  BatchCartState,
  BatchPaymentConfig,
  BatchStatus,
  CartBatch,
  CartItem,
  MasterDevice,
  QoalaTier,
} from "@/types/ascg";
import { syncCartWithMasterData } from "./cartMasterSync";

export const STAFF_PRESETS = [
  "WIJAYA",
  "RUSLI SIREGAR",
  "NADIVA AULIA AZZAHRA",
  "ASRI ANNISA",
  "RIFO ARVIAN ARIO",
  "ANDHEA FITRI",
  "APRILIA NUR RACHMAWATI",
  "ASTRI RAMADHANY",
  "MUHAMMAD HAYKAL MUFLIH",
  "BAGAS TEGAR SAPUTRA",
  "MUHAMMAD FARABI RAHARJA HAKIM",
  "SEKAR AYU PRAMUDITHA",
] as const;

export const DEFAULT_BATCH_PAYMENT_CONFIG: BatchPaymentConfig = {
  selectedTradeInId: "",
  tradeInGrade: "A",
  tradeInBonus: 0,
  tradeInManualPrice: 0,
  selectedBankId: "",
  manualBankDiscount: 0,
  voucherAmount: 0,
  mapclubPoints: 0,
  paymentMethod: "CC_0",
  tenor: 12,
  selectedBnplId: "",
  selectedBnplProgramId: "",
  splitDpCash: 0,
  promoDisabled: false,
};

export const EMPTY_BATCH_CART_STATE: BatchCartState = {
  batches: [],
  activeBatchId: null,
  nextBatchNumber: 1,
};

export function normalizeMemberMapPhone(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return hasPlus ? "+" : "";
  return hasPlus ? `+${digits}` : digits;
}

export function validateMemberMapPhone(raw: string): {
  valid: boolean;
  normalized: string;
  message?: string;
} {
  const normalized = normalizeMemberMapPhone(raw);
  if (!normalized) {
    return { valid: true, normalized: "" };
  }
  const digits = normalized.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) {
    return {
      valid: false,
      normalized,
      message: "Nomor telepon Member MAP harus 9–15 digit (contoh: 081234567890).",
    };
  }
  if (!/^(0|62)/.test(digits)) {
    return {
      valid: false,
      normalized,
      message: "Gunakan awalan 08... atau +628... untuk nomor telepon Member MAP.",
    };
  }
  return { valid: true, normalized };
}

export function createInitialBatchPaymentConfig(): BatchPaymentConfig {
  return { ...DEFAULT_BATCH_PAYMENT_CONFIG };
}

export function createBatch(
  state: BatchCartState,
  input: {
    staffName: string;
    memberMapPhone?: string;
    status?: BatchStatus;
    items?: CartItem[];
    nowIso?: string;
  }
): { state: BatchCartState; batch: CartBatch } {
  const now = input.nowIso || new Date().toISOString();
  const cleanStaff = String(input.staffName || "").trim() || "Staf";
  const cleanPhone = normalizeMemberMapPhone(input.memberMapPhone || "");
  const batchNumber = Math.max(1, state.nextBatchNumber || 1);

  let candidateId = `BATCH-${batchNumber}`;
  let suffix = 1;
  while (state.batches.some((b) => b.id === candidateId)) {
    suffix += 1;
    candidateId = `BATCH-${batchNumber}-${suffix}`;
  }

  const batch: CartBatch = {
    id: candidateId,
    batchNumber,
    staffName: cleanStaff,
    memberMapPhone: cleanPhone,
    status: input.status || "Hold",
    items: Array.isArray(input.items) ? [...input.items] : [],
    createdAt: now,
    updatedAt: now,
    paymentConfig: createInitialBatchPaymentConfig(),
  };

  return {
    batch,
    state: {
      batches: [...state.batches, batch],
      activeBatchId: batch.id,
      nextBatchNumber: batchNumber + 1,
    },
  };
}

export type AddableCartItem = Omit<CartItem, "qty"> & { qty?: number };

export function addItemsToBatch(
  state: BatchCartState,
  batchId: string,
  incomingItems: AddableCartItem[],
  nowIso?: string
): BatchCartState {
  if (!batchId || !Array.isArray(incomingItems) || incomingItems.length === 0) {
    return state;
  }
  const now = nowIso || new Date().toISOString();

  return {
    ...state,
    batches: state.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      const nextItems = [...batch.items];

      incomingItems.forEach((raw) => {
        const qtyToAdd = Math.max(1, Number(raw.qty || 1));
        const normalizedSku = String(raw.sku || "").trim().toUpperCase();
        const idx = nextItems.findIndex(
          (existing) =>
            existing.id === raw.id ||
            (normalizedSku !== "" &&
              normalizedSku !== "MANUAL" &&
              existing.sku.toUpperCase() === normalizedSku &&
              existing.category === raw.category)
        );
        if (idx >= 0) {
          nextItems[idx] = {
            ...nextItems[idx],
            price: raw.price > 0 ? raw.price : nextItems[idx].price,
            qty: nextItems[idx].qty + qtyToAdd,
          };
        } else {
          nextItems.push({
            ...raw,
            qty: qtyToAdd,
          });
        }
      });

      return {
        ...batch,
        items: nextItems,
        ...(batch.status === "finished_etp" || batch.status === "Finish"
          ? { etpNeedsResync: true }
          : {}),
        updatedAt: now,
      };
    }),
  };
}

export function updateBatchItemQty(
  state: BatchCartState,
  batchId: string,
  itemId: string,
  delta: number,
  nowIso?: string
): BatchCartState {
  const now = nowIso || new Date().toISOString();
  return {
    ...state,
    batches: state.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      return {
        ...batch,
        items: batch.items
          .map((item) => (item.id === itemId ? { ...item, qty: item.qty + delta } : item))
          .filter((item) => item.qty > 0),
        ...(batch.status === "finished_etp" || batch.status === "Finish"
          ? { etpNeedsResync: true }
          : {}),
        updatedAt: now,
      };
    }),
  };
}

export function removeBatchItem(
  state: BatchCartState,
  batchId: string,
  itemId: string,
  nowIso?: string
): BatchCartState {
  const now = nowIso || new Date().toISOString();
  return {
    ...state,
    batches: state.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      return {
        ...batch,
        items: batch.items.filter((item) => item.id !== itemId),
        ...(batch.status === "finished_etp" || batch.status === "Finish"
          ? { etpNeedsResync: true }
          : {}),
        updatedAt: now,
      };
    }),
  };
}

export function clearBatchItems(
  state: BatchCartState,
  batchId: string,
  nowIso?: string
): BatchCartState {
  const now = nowIso || new Date().toISOString();
  return {
    ...state,
    batches: state.batches.map((batch) =>
      batch.id === batchId
        ? {
            ...batch,
            items: [],
            ...(batch.status === "finished_etp" || batch.status === "Finish"
              ? { etpNeedsResync: true }
              : {}),
            updatedAt: now,
            paymentConfig: batch.paymentConfig
              ? { ...batch.paymentConfig, promoDisabled: false }
              : batch.paymentConfig,
          }
        : batch
    ),
  };
}

export function setBatchStatus(
  state: BatchCartState,
  batchId: string,
  status: BatchStatus,
  nowIso?: string
): BatchCartState {
  const now = nowIso || new Date().toISOString();
  return {
    ...state,
    batches: state.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      const next: CartBatch = {
        ...batch,
        status,
        updatedAt: now,
      };
      if (status === "finished_etp" || status === "Finish") {
        next.finishedAt =
          batch.status === "finished_etp" || batch.status === "Finish"
            ? now
            : batch.finishedAt || now;
        delete next.etpNeedsResync;
        if (!Array.isArray(next.etpCheckedItemIds)) {
          next.etpCheckedItemIds = [];
        }
      } else if (status === "etp_completed") {
        next.finishedAt = batch.finishedAt || now;
        next.etpCompletedAt = now;
        delete next.etpNeedsResync;
      } else if (status === "Hold") {
        delete next.finishedAt;
        delete next.etpCompletedAt;
        delete next.etpNeedsResync;
        next.etpCheckedItemIds = [];
      }
      return next;
    }),
  };
}

export function updateBatchMetadata(
  state: BatchCartState,
  batchId: string,
  patch: {
    staffName?: string;
    memberMapPhone?: string;
    paymentConfig?: Partial<BatchPaymentConfig>;
  },
  nowIso?: string
): BatchCartState {
  const now = nowIso || new Date().toISOString();
  return {
    ...state,
    batches: state.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      return {
        ...batch,
        staffName:
          patch.staffName !== undefined ? patch.staffName : batch.staffName,
        memberMapPhone:
          patch.memberMapPhone !== undefined
            ? normalizeMemberMapPhone(patch.memberMapPhone)
            : batch.memberMapPhone,
        paymentConfig: patch.paymentConfig
          ? {
              ...(batch.paymentConfig || createInitialBatchPaymentConfig()),
              ...patch.paymentConfig,
            }
          : batch.paymentConfig,
        ...(batch.status === "finished_etp" || batch.status === "Finish"
          ? { etpNeedsResync: true }
          : {}),
        updatedAt: now,
      };
    }),
  };
}

export function deleteBatch(state: BatchCartState, batchId: string): BatchCartState {
  const remaining = state.batches.filter((b) => b.id !== batchId);
  let nextActive = state.activeBatchId;
  if (state.activeBatchId === batchId) {
    nextActive = remaining.length > 0 ? remaining[0].id : null;
  }
  return {
    batches: remaining,
    activeBatchId: nextActive,
    nextBatchNumber: remaining.length === 0 ? 1 : state.nextBatchNumber,
  };
}

export function getActiveBatch(state: BatchCartState): CartBatch | null {
  if (!state.batches.length) return null;
  if (state.activeBatchId) {
    const found = state.batches.find((b) => b.id === state.activeBatchId);
    if (found) return found;
  }
  return state.batches[0];
}

export function countTotalBatchItems(batches: CartBatch[]): number {
  return batches.reduce(
    (sum, b) => sum + b.items.reduce((itemSum, item) => itemSum + Number(item.qty || 0), 0),
    0
  );
}

export function collectKnownStaffNames(
  batches: CartBatch[],
  livePresets: string[] = []
): string[] {
  const base =
    Array.isArray(livePresets) && livePresets.length > 0
      ? livePresets
      : [...STAFF_PRESETS];
  const seen = new Set<string>(base);
  batches.forEach((b) => {
    const clean = String(b.staffName || "").trim();
    if (clean) seen.add(clean);
  });
  return Array.from(seen);
}

export function syncBatchesWithMasterData(
  batches: CartBatch[],
  data: {
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoalaTiers?: QoalaTier[];
  }
): CartBatch[] {
  if (!Array.isArray(batches) || batches.length === 0) return batches;
  return batches.map((batch) => ({
    ...batch,
    items: syncCartWithMasterData(batch.items, data),
  }));
}

export function normalizeStoredBatchState(raw: unknown): BatchCartState {
  if (!raw || typeof raw !== "object") return EMPTY_BATCH_CART_STATE;
  const obj = raw as Record<string, unknown>;
  const rawBatches = Array.isArray(obj.batches) ? obj.batches : [];
  const batches: CartBatch[] = [];
  let maxBatchNum = 0;

  rawBatches.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const b = entry as Record<string, unknown>;
    const batchNumber = Math.max(1, Number(b.batchNumber || idx + 1));
    maxBatchNum = Math.max(maxBatchNum, batchNumber);
    const id = String(b.id || `BATCH-${batchNumber}`);
    const status: BatchStatus =
      b.status === "etp_completed"
        ? "etp_completed"
        : b.status === "finished_etp"
        ? "finished_etp"
        : b.status === "Finish"
        ? "Finish"
        : "Hold";
    const items = Array.isArray(b.items)
      ? (b.items.filter(
          (it) => it && typeof it === "object" && typeof (it as CartItem).sku === "string"
        ) as CartItem[])
      : [];
    const rawPc =
      b.paymentConfig && typeof b.paymentConfig === "object"
        ? (b.paymentConfig as Partial<BatchPaymentConfig>)
        : {};
    const pc: BatchPaymentConfig = {
      ...DEFAULT_BATCH_PAYMENT_CONFIG,
      ...rawPc,
      tradeInBonus: 0,
      tradeInManualPrice: Math.max(0, Number(rawPc.tradeInManualPrice || 0)),
      promoDisabled: Boolean(rawPc.promoDisabled),
    };
    const etpCheckedItemIds = Array.isArray(b.etpCheckedItemIds)
      ? b.etpCheckedItemIds.filter((v): v is string => typeof v === "string")
      : undefined;

    batches.push({
      id,
      batchNumber,
      staffName: String(b.staffName || `Staf ${batchNumber}`).trim() || `Staf ${batchNumber}`,
      memberMapPhone: normalizeMemberMapPhone(String(b.memberMapPhone || "")),
      status,
      items,
      createdAt: String(b.createdAt || new Date().toISOString()),
      updatedAt: String(b.updatedAt || new Date().toISOString()),
      ...(typeof b.finishedAt === "string" && b.finishedAt ? { finishedAt: b.finishedAt } : {}),
      ...(typeof b.etpCompletedAt === "string" && b.etpCompletedAt
        ? { etpCompletedAt: b.etpCompletedAt }
        : {}),
      ...(etpCheckedItemIds ? { etpCheckedItemIds } : {}),
      ...(b.etpNeedsResync === true ? { etpNeedsResync: true } : {}),
      ...(Number.isInteger(Number(b.version)) && Number(b.version) > 0
        ? { version: Number(b.version) }
        : {}),
      paymentConfig: pc,
    });
  });

  const requestedActive = typeof obj.activeBatchId === "string" ? obj.activeBatchId : null;
  const activeBatchId =
    requestedActive &&
    batches.some((b) => b.id === requestedActive && b.status !== "etp_completed")
      ? requestedActive
      : batches.find((b) => b.status === "Hold")?.id ??
        batches.find((b) => b.status !== "etp_completed")?.id ??
        null;

  const nextBatchNumber = Math.max(
    maxBatchNum + 1,
    Number(obj.nextBatchNumber || 1)
  );

  return {
    batches,
    activeBatchId,
    nextBatchNumber,
  };
}

const formatIdrPlain = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(val || 0)));

export function buildEtpBatchSummary(
  batch: CartBatch | null,
  calc: {
    items: CartItem[];
    subtotal: number;
    promoDiscount?: number;
    promoLabels?: string[];
    tradeInValue: number;
    tradeInLabel?: string;
    tradeInGrade?: string;
    bankDiscount: number;
    bnplPromoLabel?: string;
    bnplCashback?: number;
    voucherAmount: number;
    mapclubPoints: number;
    netPayable: number;
    splitDpCash: number;
    paymentMethod: "FULL" | "CC_0" | "BNPL";
    tenor: number;
    monthlyInstallment: number;
  }
): string {
  const headerLines = batch
    ? [
        `=== RINGKASAN KASIR ETP — DIGI CHOICE ===`,
        `Batch: #${batch.batchNumber} | Staf: ${batch.staffName} | Status: ${batch.status.toUpperCase()}`,
        `Member MAP (No. HP): ${batch.memberMapPhone || "-"}`,
      ]
    : ["=== RINGKASAN KASIR ETP — DIGI CHOICE ==="];

  const promoNames =
    calc.promoLabels && calc.promoLabels.length > 0
      ? ` (${calc.promoLabels.join(", ")})`
      : "";

  const lines = [
    ...headerLines,
    ...calc.items.map(
      (i) => `• ${i.name} x${i.qty} = ${formatIdrPlain(i.price * i.qty)}`
    ),
    `Subtotal: ${formatIdrPlain(calc.subtotal)}`,
    calc.promoDiscount && calc.promoDiscount > 0
      ? `Promo Berjalan${promoNames}: -${formatIdrPlain(calc.promoDiscount)}`
      : "",
    calc.tradeInValue > 0
      ? `Trade-In (${calc.tradeInLabel || "Device Lama"} - ${
          calc.tradeInGrade === "Harga Manual"
            ? "Harga Manual"
            : `Grade ${calc.tradeInGrade || "A"}`
        }): -${formatIdrPlain(calc.tradeInValue)}`
      : "",
    calc.bankDiscount > 0 ? `Promo Bank: -${formatIdrPlain(calc.bankDiscount)}` : "",
    calc.bnplCashback && calc.bnplCashback > 0
      ? `Promo BNPL (${calc.bnplPromoLabel || "BNPL"}): -${formatIdrPlain(calc.bnplCashback)}`
      : "",
    calc.voucherAmount > 0 ? `Voucher: -${formatIdrPlain(calc.voucherAmount)}` : "",
    calc.mapclubPoints > 0 ? `MAPCLUB: -${formatIdrPlain(calc.mapclubPoints)}` : "",
    `TOTAL BAYAR NET: ${formatIdrPlain(calc.netPayable)}`,
    calc.splitDpCash > 0 ? `Split DP Cash: ${formatIdrPlain(calc.splitDpCash)}` : "",
    calc.paymentMethod === "BNPL"
      ? `Skema BNPL${calc.bnplPromoLabel ? ` (${calc.bnplPromoLabel})` : ""} ${calc.tenor}x: ${formatIdrPlain(calc.monthlyInstallment)}/bln`
      : calc.paymentMethod === "CC_0"
      ? `Cicilan ${calc.tenor}x: ${formatIdrPlain(calc.monthlyInstallment)}/bln`
      : "Skema: Full Payment",
  ].filter(Boolean);

  return lines.join("\n");
}

function normalizeStaffKey(name: string): string {
  return String(name || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
}

/**
 * Memisahkan daftar batch terbuka (status bukan Finish) untuk modal "Pilih Keranjang Tujuan":
 * - Batch milik staf yang sedang login muncul paling atas (Hold & aktif didahulukan)
 * - Batch milik staf lain dikelompokkan terpisah agar tidak salah masuk keranjang
 */
export function partitionTargetBatches(
  batches: CartBatch[],
  currentStaffName: string,
  activeBatchId: string | null = null
): {
  ownBatches: CartBatch[];
  otherStaffBatches: CartBatch[];
} {
  const staffKey = normalizeStaffKey(currentStaffName);
  const openBatches = (Array.isArray(batches) ? batches : []).filter(
    (b) => b && b.status === "Hold"
  );

  const sortBatches = (list: CartBatch[]) =>
    [...list].sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === "Hold" ? -1 : 1;
      }
      if (activeBatchId) {
        if (a.id === activeBatchId && b.id !== activeBatchId) return -1;
        if (b.id === activeBatchId && a.id !== activeBatchId) return 1;
      }
      const timeDiff =
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime();
      if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
      return a.batchNumber - b.batchNumber;
    });

  const ownBatches: CartBatch[] = [];
  const otherStaffBatches: CartBatch[] = [];

  for (const batch of openBatches) {
    if (staffKey && normalizeStaffKey(batch.staffName) === staffKey) {
      ownBatches.push(batch);
    } else {
      otherStaffBatches.push(batch);
    }
  }

  return {
    ownBatches: sortBatches(ownBatches),
    otherStaffBatches: sortBatches(otherStaffBatches),
  };
}

export function summarizeTargetItems(items: AddableCartItem[]): {
  totalQty: number;
  totalPrice: number;
} {
  return (Array.isArray(items) ? items : []).reduce(
    (acc, item) => {
      const qty = Math.max(1, Number(item.qty || 1));
      const price = Math.max(0, Number(item.price || 0));
      return {
        totalQty: acc.totalQty + qty,
        totalPrice: acc.totalPrice + price * qty,
      };
    },
    { totalQty: 0, totalPrice: 0 }
  );
}

export interface EtpItemCodeSources {
  devices?: readonly unknown[];
  accessories?: readonly unknown[];
  sohItems?: readonly unknown[];
}

export interface ResolvedEtpItemCodes {
  sku?: string;
  upc?: string;
}

function cleanProductCode(raw: unknown): string | undefined {
  const val = String(raw ?? "").trim();
  if (!val || val === "-" || val === "—") return undefined;
  return val;
}

function normalizeCodeLookupKey(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
}

export function resolveEtpItemCodes(
  item: Pick<CartItem, "id" | "sku" | "name"> | null | undefined,
  sources?: EtpItemCodeSources
): ResolvedEtpItemCodes {
  if (!item) return {};
  const sku = cleanProductCode(item.sku);
  const skuKey = normalizeCodeLookupKey(sku);
  const idKey = normalizeCodeLookupKey(item.id);
  const nameKey = String(item.name ?? "").trim().toUpperCase();

  let upc: string | undefined;

  const findInList = (
    list: readonly unknown[] | undefined,
    getKeys: (row: Record<string, unknown>) => unknown[],
    getNames: (row: Record<string, unknown>) => unknown[],
    getUpc: (row: Record<string, unknown>) => unknown[]
  ): string | undefined => {
    if (!Array.isArray(list) || list.length === 0) return undefined;
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as Record<string, unknown>;
      const keys = getKeys(row).map(normalizeCodeLookupKey).filter(Boolean);
      const matched =
        (skuKey && keys.includes(skuKey)) || (idKey && keys.includes(idKey));
      if (!matched) continue;
      for (const candidate of getUpc(row)) {
        const cleaned = cleanProductCode(candidate);
        if (cleaned) return cleaned;
      }
    }
    if (nameKey) {
      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        const row = entry as Record<string, unknown>;
        const matched = getNames(row).some(
          (n) => String(n ?? "").trim().toUpperCase() === nameKey
        );
        if (!matched) continue;
        for (const candidate of getUpc(row)) {
          const cleaned = cleanProductCode(candidate);
          if (cleaned) return cleaned;
        }
      }
    }
    return undefined;
  };

  if (sources) {
    upc =
      findInList(
        sources.devices,
        (r) => [r.SAP_Article, r.SKU, r.Device_ID],
        (r) => [r.Model_Varian, r.SAP_Description],
        (r) => [r.UPC, r.Barcode_EAN, r.upc, r.barcode]
      ) ||
      findInList(
        sources.accessories,
        (r) => [r.SAP_Article, r.SKU, r.Acc_ID],
        (r) => [r.Nama_Produk],
        (r) => [r.Barcode_EAN, r.Serial_Number, r.UPC, r.upc, r.barcode]
      ) ||
      findInList(
        sources.sohItems,
        (r) => [r.sku, r.SAP_Article],
        (r) => [r.productName],
        (r) => [r.upc, r.barcode, r.serialNumber]
      );
  }

  return {
    ...(sku ? { sku } : {}),
    ...(upc ? { upc } : {}),
  };
}
