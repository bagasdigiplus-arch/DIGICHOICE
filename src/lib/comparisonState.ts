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
import { isExcludedCatalogStatus } from "./upgradeRecommendation";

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
  const selectedBaselineModel =
    typeof obj.selectedBaselineModel === "string"
      ? obj.selectedBaselineModel
      : "";
  const selectedBaselineVariantId =
    typeof obj.selectedBaselineVariantId === "string"
      ? obj.selectedBaselineVariantId
      : "";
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

  const activeEntries = activeRaw.map((d) => ({
    ...d,
    model: formatActiveBaselineModelLabel(d.model, lob),
  }));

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
