import type { AppleLobCategory } from "@/types/ascg";
import {
  cleanUpgradeModelGroupName,
  classifyDeviceEligibility,
} from "./deviceCatalogRules";
import {
  compareDeviceModelsDescending,
  deduplicateAndSortBaselineDevices,
  normalizeBaselineDedupKey,
  type ComparisonSpecDevice,
} from "./comparisonBaseline";
import { stripDeviceNoiseTokens } from "./deviceSorting";
import {
  getAvailableStoragesForColor,
  isExcludedCatalogStatus,
  type SohReadyVariantOption,
} from "./upgradeRecommendation";

export type ComparisonLobCategory =
  | "iPhone"
  | "iPad"
  | "MacBook"
  | "Apple Watch"
  | "AirPods";

export type ComparisonBaselineMode = "legacy" | "active";

export interface PersistedComparisonState {
  selectedLob: ComparisonLobCategory;
  baselineMode: ComparisonBaselineMode;
  selectedBaselineModel: string;
  selectedBaselineVariantId: string;
  selectedTargetModel: string;
  selectedTargetVariantId: string;
  activeBundleGroupKey: string;
  selectedBundleOptions: Record<string, boolean>;
  selectedQoalaDuration: 12 | 18 | 24;
}

export const COMPARISON_SESSION_STORAGE_KEY = "digichoice_comparison_state_v1";

export const VALID_COMPARISON_LOBS: readonly ComparisonLobCategory[] = [
  "iPhone",
  "iPad",
  "MacBook",
  "Apple Watch",
  "AirPods",
] as const;

export const INITIAL_COMPARISON_STATE: PersistedComparisonState = {
  selectedLob: "iPhone",
  baselineMode: "legacy",
  selectedBaselineModel: "",
  selectedBaselineVariantId: "",
  selectedTargetModel: "",
  selectedTargetVariantId: "",
  activeBundleGroupKey: "ALL",
  selectedBundleOptions: {},
  selectedQoalaDuration: 24,
};

export function createInitialComparisonState(): PersistedComparisonState {
  return {
    ...INITIAL_COMPARISON_STATE,
    selectedBundleOptions: {},
  };
}

export function isValidComparisonLob(val: unknown): val is ComparisonLobCategory {
  return (
    typeof val === "string" &&
    (VALID_COMPARISON_LOBS as readonly string[]).includes(val)
  );
}

export function sanitizePersistedComparisonState(
  raw: unknown
): PersistedComparisonState {
  if (!raw || typeof raw !== "object") {
    return createInitialComparisonState();
  }
  const obj = raw as Record<string, unknown>;
  const selectedLob: ComparisonLobCategory = isValidComparisonLob(obj.selectedLob)
    ? obj.selectedLob
    : "iPhone";
  const baselineMode: ComparisonBaselineMode =
    obj.baselineMode === "active" || obj.baselineMode === "legacy"
      ? obj.baselineMode
      : "legacy";
  let selectedBaselineModel =
    typeof obj.selectedBaselineModel === "string"
      ? obj.selectedBaselineModel
      : "";
  let selectedBaselineVariantId =
    typeof obj.selectedBaselineVariantId === "string"
      ? obj.selectedBaselineVariantId
      : "";
  if (
    baselineMode === "active" &&
    selectedBaselineModel &&
    isExcludedActiveBaselineModel(selectedBaselineModel, selectedLob)
  ) {
    selectedBaselineModel = "";
    selectedBaselineVariantId = "";
  }
  const selectedTargetModel =
    typeof obj.selectedTargetModel === "string" ? obj.selectedTargetModel : "";
  const selectedTargetVariantId =
    typeof obj.selectedTargetVariantId === "string"
      ? obj.selectedTargetVariantId
      : "";
  const activeBundleGroupKey =
    typeof obj.activeBundleGroupKey === "string" && obj.activeBundleGroupKey
      ? obj.activeBundleGroupKey
      : "ALL";
  const selectedBundleOptions: Record<string, boolean> = {};
  if (
    obj.selectedBundleOptions &&
    typeof obj.selectedBundleOptions === "object" &&
    !Array.isArray(obj.selectedBundleOptions)
  ) {
    Object.entries(obj.selectedBundleOptions as Record<string, unknown>).forEach(
      ([k, v]) => {
        if (typeof v === "boolean") {
          selectedBundleOptions[k] = v;
        }
      }
    );
  }
  const rawDur = Number(obj.selectedQoalaDuration);
  const selectedQoalaDuration: 12 | 18 | 24 =
    rawDur === 12 || rawDur === 18 || rawDur === 24 ? rawDur : 24;

  return {
    selectedLob,
    baselineMode,
    selectedBaselineModel,
    selectedBaselineVariantId,
    selectedTargetModel,
    selectedTargetVariantId,
    activeBundleGroupKey,
    selectedBundleOptions,
    selectedQoalaDuration,
  };
}

export function readComparisonStateFromStorage(
  storage?: Pick<Storage, "getItem"> | null
): PersistedComparisonState {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.sessionStorage
      : null;
  if (!targetStorage) return createInitialComparisonState();
  try {
    const raw = targetStorage.getItem(COMPARISON_SESSION_STORAGE_KEY);
    if (!raw) return createInitialComparisonState();
    return sanitizePersistedComparisonState(JSON.parse(raw));
  } catch {
    return createInitialComparisonState();
  }
}

export function writeComparisonStateToStorage(
  state: PersistedComparisonState,
  storage?: Pick<Storage, "setItem"> | null
): void {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.sessionStorage
      : null;
  if (!targetStorage) return;
  try {
    targetStorage.setItem(
      COMPARISON_SESSION_STORAGE_KEY,
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota/security errors
  }
}

/**
 * Mengganti mode baseline ("legacy" <-> "active").
 * Wajib mereset HANYA pilihan perangkat baseline ke kosong (""),
 * sambil mempertahankan pilihan target/rekomendasi upgrade.
 */
export function switchComparisonBaselineMode(
  prev: PersistedComparisonState,
  nextMode: ComparisonBaselineMode
): PersistedComparisonState {
  if (prev.baselineMode === nextMode) {
    return prev;
  }
  return {
    ...prev,
    baselineMode: nextMode,
    selectedBaselineModel: "",
    selectedBaselineVariantId: "",
  };
}

/**
 * Mengganti kategori LOB aktif dan mengosongkan pilihan baseline & target sebelumnya.
 */
export function changeComparisonLob(
  prev: PersistedComparisonState,
  nextLob: ComparisonLobCategory
): PersistedComparisonState {
  if (prev.selectedLob === nextLob) {
    return prev;
  }
  return {
    ...prev,
    selectedLob: nextLob,
    selectedBaselineModel: "",
    selectedBaselineVariantId: "",
    selectedTargetModel: "",
    selectedTargetVariantId: "",
    activeBundleGroupKey: "ALL",
    selectedBundleOptions: {},
    selectedQoalaDuration: 24,
  };
}

/**
 * Mengubah pilihan model baseline (dan mereset varian baseline bila bukan override).
 */
export function selectComparisonBaselineModel(
  prev: PersistedComparisonState,
  modelName: string
): PersistedComparisonState {
  return {
    ...prev,
    selectedBaselineModel: modelName,
    selectedBaselineVariantId: "",
  };
}

/**
 * Mengubah pilihan model target/rekomendasi upgrade (dan mereset bundle options/varian target).
 */
export function selectComparisonTargetModel(
  prev: PersistedComparisonState,
  modelName: string
): PersistedComparisonState {
  return {
    ...prev,
    selectedTargetModel: modelName,
    selectedTargetVariantId: "",
    activeBundleGroupKey: "ALL",
    selectedBundleOptions: {},
    selectedQoalaDuration: 24,
  };
}

export function resetComparisonState(): PersistedComparisonState {
  return createInitialComparisonState();
}

/**
 * Membersihkan nama model seri aktif untuk dropdown baseline agar HANYA menampilkan
 * nama tipe model (tanpa warna, kapasitas GB/TB, tahun rilis, atau duplikasi).
 */
export function formatActiveBaselineModelLabel(
  rawModel: string,
  lob: AppleLobCategory
): string {
  const noNoise = stripDeviceNoiseTokens(String(rawModel || ""))
    .replace(/\(\s*(?:20\d{2}|Base|Standard|Regular)\s*\)/gi, "")
    .replace(/\b20\d{2}\b/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const cleaned = cleanUpgradeModelGroupName(noNoise || rawModel, lob)
    .replace(/\(\s*20\d{2}\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || String(rawModel || "").trim();
}

/**
 * Mengecualikan 5 kelompok seri aktif tertentu KHUSUS dari dropdown
 * Perangkat Customer (Baseline) -> Mode "Bandingkan dari Seri Aktif":
 * 1. iPhone 18 Pro & iPhone 18 Pro Max
 * 2. MacBook M5 Max
 * 3. iPad Pro M5
 * 4. Apple Watch Series 12 & Apple Watch Ultra 4
 * 5. AirPods 5
 */
export function isExcludedActiveBaselineModel(
  rawModel: string,
  lob?: AppleLobCategory
): boolean {
  const s = String(rawModel || "").trim();
  if (!s) return false;
  const upper = s.toUpperCase();

  // 1. iPhone 18 Pro & iPhone 18 Pro Max (iPhone 18 non-Pro, 17, 16 tetap tampil)
  if (
    /\bIPHONE\s*18\s*PRO(?:\s*MAX)?\b/i.test(upper) ||
    (lob === "iPhone" && /\b18\s*PRO(?:\s*MAX)?\b/i.test(upper))
  ) {
    return true;
  }

  // 2. MacBook M5 Max (M5 standar, M5 Pro, M4, M3, Air tetap tampil)
  if (
    (lob === "MacBook" || /\b(?:MACBOOK|MBP|MBA)\b/i.test(upper)) &&
    /\bM5\s*MAX\b/i.test(upper)
  ) {
    return true;
  }

  // 3. iPad Pro M5 (iPad Air, iPad mini, iPad standar, iPad Pro M4 tetap tampil)
  if (/\bIPAD\s*PRO\b/i.test(upper) && /\bM5\b/i.test(upper)) {
    return true;
  }

  // 4. Apple Watch Series 12 & Apple Watch Ultra 4 (SE 3, Series 11, Ultra 3 tetap tampil)
  if (
    /\b(?:APPLE\s+)?WATCH\s*(?:SERIES\s*)?12\b/i.test(upper) ||
    /\b(?:APPLE\s+)?WATCH\s*ULTRA\s*4\b/i.test(upper) ||
    (lob === "Apple Watch" &&
      (/\b(?:SERIES\s*12|S12)\b/i.test(upper) ||
        /\b(?:ULTRA\s*4|AWU4)\b/i.test(upper)))
  ) {
    return true;
  }

  // 5. AirPods 5 (termasuk ANC / Wireless Charging; AirPods 4, Pro, Max tetap tampil)
  if (/\bAIRPODS\s*5\b/i.test(upper)) {
    return true;
  }

  return false;
}

/**
 * Menyusun daftar perangkat dan model unik untuk kolom Perangkat Customer (Baseline)
 * sesuai mode:
 * - "legacy": dari Tab 8. Legacy Apple Device (+ fallback legacy bersih)
 * - "active": dari seluruh katalog Seri Aktif untuk LOB terpilih (tanpa warna/storage/tahun/duplikasi)
 */
export function buildBaselineSelectionPool<T extends ComparisonSpecDevice>(
  allDevices: T[],
  lob: ComparisonLobCategory,
  baselineMode: ComparisonBaselineMode
): {
  modelOptions: string[];
  legacyEntries: T[];
  activeEntries: T[];
} {
  const safeAll = Array.isArray(allDevices) ? allDevices : [];

  if (baselineMode === "legacy") {
    const eligibleLegacy = safeAll.filter((d) => {
      if (!d || d.lob !== lob) return false;
      return classifyDeviceEligibility(d) === "baseline";
    });
    // Prioritaskan data resmi dari Tab 8. Legacy Apple Device sebelum deduplikasi
    eligibleLegacy.sort(
      (a, b) => Number(Boolean(b.fromLegacyTab)) - Number(Boolean(a.fromLegacyTab))
    );
    const legacyEntries = deduplicateAndSortBaselineDevices(eligibleLegacy, lob);
    const modelOptions = legacyEntries
      .map((d) => String(d.model || "").trim())
      .filter(Boolean);
    return {
      modelOptions,
      legacyEntries,
      activeEntries: [],
    };
  }

  // Mode "active": seluruh perangkat Seri Aktif untuk LOB terpilih (tidak terkunci SOH)
  const activeRaw = safeAll.filter((d) => {
    if (!d || d.lob !== lob) return false;
    if (isExcludedCatalogStatus(d.statusSku)) return false;
    return classifyDeviceEligibility(d) === "upgrade";
  });

  const activeEntries = activeRaw
    .map((d) => ({
      rawModel: String(d.model || ""),
      item: {
        ...d,
        model: formatActiveBaselineModelLabel(d.model, lob),
      },
    }))
    .filter(
      ({ rawModel, item }) =>
        !isExcludedActiveBaselineModel(rawModel, lob) &&
        !isExcludedActiveBaselineModel(item.model, lob)
    )
    .map(({ item }) => item);

  const seenKeys = new Set<string>();
  const uniqueActiveModels: string[] = [];
  for (const item of activeEntries) {
    const label = String(item.model || "").trim();
    if (!label) continue;
    const dedupKey = normalizeBaselineDedupKey(label) || label.toLowerCase();
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    uniqueActiveModels.push(label);
  }

  uniqueActiveModels.sort((a, b) => compareDeviceModelsDescending(a, b, lob));

  return {
    modelOptions: uniqueActiveModels,
    legacyEntries: [],
    activeEntries,
  };
}

export interface ModalStoragePriceOption {
  storage: string;
  activePrice: number;
  sku: string;
  onHandQty: number;
}

export interface VariantBundleSummary {
  unitPrice: number;
  qoalaPrice: number;
  accessoriesTotal: number;
  bundlingTotal: number;
  grandTotal: number;
}

/**
 * Mengambil daftar Storage ready (SOH > 0) untuk Warna terpilih beserta harga aktif terendah
 * per kapasitas sehingga tombol Pilih Storage dapat menampilkan kapasitas + harga sekaligus.
 */
export function getModalStorageOptionsWithPrice<T>(
  options: readonly SohReadyVariantOption<T>[],
  selectedColor: string
): ModalStoragePriceOption[] {
  if (!Array.isArray(options) || options.length === 0) return [];
  const storages = getAvailableStoragesForColor(options, selectedColor);
  const colorKey = String(selectedColor || "Standar").trim().toLowerCase();

  return storages.map((storage) => {
    const storageKey = storage.trim().toLowerCase();
    const matches = options.filter(
      (opt) =>
        String(opt.color || "Standar").trim().toLowerCase() === colorKey &&
        String(opt.storage || "Standar").trim().toLowerCase() === storageKey
    );
    const sorted = [...matches].sort((a, b) => {
      const pA = a.activePrice > 0 ? a.activePrice : Number.MAX_SAFE_INTEGER;
      const pB = b.activePrice > 0 ? b.activePrice : Number.MAX_SAFE_INTEGER;
      if (pA !== pB) return pA - pB;
      return b.onHandQty - a.onHandQty;
    });
    const best = sorted[0];
    return {
      storage,
      activePrice: best?.activePrice || 0,
      sku: best?.sku || "",
      onHandQty: best?.onHandQty || 0,
    };
  });
}

export function formatStoragePriceCompact(price: number): string {
  const numeric = Number(price || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return "Hubungi Staff";
  return `Rp ${Math.round(numeric).toLocaleString("id-ID")}`;
}

export function calculateVariantBundleSummary(params: {
  unitPrice: number;
  qoalaPrice?: number;
  accessoriesTotal?: number;
  includeBundle: boolean;
}): VariantBundleSummary {
  const unitPrice = Math.max(0, Number(params.unitPrice) || 0);
  const qoalaPrice = params.includeBundle
    ? Math.max(0, Number(params.qoalaPrice) || 0)
    : 0;
  const accessoriesTotal = params.includeBundle
    ? Math.max(0, Number(params.accessoriesTotal) || 0)
    : 0;
  const bundlingTotal = qoalaPrice + accessoriesTotal;
  return {
    unitPrice,
    qoalaPrice,
    accessoriesTotal,
    bundlingTotal,
    grandTotal: unitPrice + bundlingTotal,
  };
}

