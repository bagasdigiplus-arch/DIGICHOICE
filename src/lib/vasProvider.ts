import type { MasterVasItem } from "@/types/ascg";

const QOALA_PROTECTION_RE =
  /\b(qoala|proteksi|asuransi|insurance|kla\s*(bronze|silver|gold|emerald|diamond|platinum|titanium|vvip)|device\s*protection|extended\s*warranty)\b/i;

const INACTIVE_STATUS_RE = /\b(non[-\s]?aktif|inactive|discontinued|habis|draft|off|closed)\b/i;

export interface NormalizedVasDuration {
  key: string;
  label: string;
  shortLabel: string;
  months: number;
  isPrimaryRecommendation: boolean;
}

export interface VasCascadeOptions {
  providers: string[];
  categories: string[];
  durations: NormalizedVasDuration[];
  filteredItems: MasterVasItem[];
}

export function isProviderVasItem(item: MasterVasItem | null | undefined): boolean {
  if (!item) return false;
  const hay = [
    item.provider,
    item.kategoriVas,
    item.namaLayananVas,
    item.sku,
  ]
    .filter(Boolean)
    .join(" ");
  if (!hay.trim()) return false;
  return !QOALA_PROTECTION_RE.test(hay);
}

export function isActiveProviderVasItem(item: MasterVasItem | null | undefined): boolean {
  if (!isProviderVasItem(item)) return false;
  const status = String(item?.statusLayanan || "").trim();
  if (status && INACTIVE_STATUS_RE.test(status)) return false;
  return true;
}

export function getProviderVasItems(
  items: readonly MasterVasItem[] | null | undefined,
  options?: { activeOnly?: boolean }
): MasterVasItem[] {
  const list = Array.isArray(items) ? items : [];
  const activeOnly = options?.activeOnly ?? false;
  return list.filter((item) =>
    activeOnly ? isActiveProviderVasItem(item) : isProviderVasItem(item)
  );
}

export function normalizeVasDuration(raw: string | null | undefined): NormalizedVasDuration {
  const cleaned = String(raw || "").trim();
  if (!cleaned || cleaned === "-") {
    return {
      key: "OTHER-STD",
      label: "Durasi Standar",
      shortLabel: "Standar",
      months: 999,
      isPrimaryRecommendation: false,
    };
  }

  const lower = cleaned.toLowerCase();
  const yearMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:tahun|thn|yr|year)/);
  const monthMatch = lower.match(/(\d+)\s*(?:bulan|bln|mo|month)/);

  let months = 0;
  if (yearMatch) {
    const val = Number(yearMatch[1].replace(",", "."));
    if (Number.isFinite(val) && val > 0) {
      months = Math.round(val * 12);
    }
  } else if (monthMatch) {
    const val = Number(monthMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      months = val;
    }
  } else {
    const bareNumber = lower.match(/\b(3|6|12|18|24|36)\b/);
    if (bareNumber) {
      months = Number(bareNumber[1]);
    }
  }

  if (months === 12) {
    return {
      key: "12M",
      label: "1 Tahun (12 Bulan)",
      shortLabel: "1 Tahun",
      months: 12,
      isPrimaryRecommendation: true,
    };
  }
  if (months === 24) {
    return {
      key: "24M",
      label: "2 Tahun (24 Bulan)",
      shortLabel: "2 Tahun",
      months: 24,
      isPrimaryRecommendation: false,
    };
  }
  if (months === 36) {
    return {
      key: "36M",
      label: "3 Tahun (36 Bulan)",
      shortLabel: "3 Tahun",
      months: 36,
      isPrimaryRecommendation: false,
    };
  }
  if (months > 0) {
    return {
      key: `${months}M`,
      label: `${months} Bulan`,
      shortLabel: `${months} Bln`,
      months,
      isPrimaryRecommendation: false,
    };
  }

  const slug = cleaned
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return {
    key: `CUSTOM-${slug || "STD"}`,
    label: cleaned,
    shortLabel: cleaned,
    months: 900,
    isPrimaryRecommendation: false,
  };
}

export function getAvailableVasDurations(
  items: readonly MasterVasItem[] | null | undefined
): NormalizedVasDuration[] {
  const list = Array.isArray(items) ? items : [];
  const map = new Map<string, NormalizedVasDuration>();
  for (const item of list) {
    const norm = normalizeVasDuration(item?.durasiTenor);
    if (!map.has(norm.key)) {
      map.set(norm.key, norm);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.months !== b.months) return a.months - b.months;
    return a.label.localeCompare(b.label, "id");
  });
}

export function getDefaultVasDurationKey(
  durations: readonly NormalizedVasDuration[]
): string {
  if (!Array.isArray(durations) || durations.length === 0) return "";
  const primary = durations.find((d) => d.key === "12M");
  if (primary) return primary.key;
  return durations[0].key;
}

export function getVasCascadeOptions(
  items: readonly MasterVasItem[] | null | undefined,
  filters: {
    provider?: string;
    kategori?: string;
    durationKey?: string;
  }
): VasCascadeOptions {
  const providerPool = getProviderVasItems(items);
  const selectedProvider = String(filters.provider || "").trim();
  const selectedKategori = String(filters.kategori || "").trim();
  const selectedDurationKey = String(filters.durationKey || "").trim();

  const providers = Array.from(
    new Set(
      providerPool
        .map((v) => String(v.provider || "").trim())
        .filter((s) => s && s !== "-")
    )
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byProvider = selectedProvider
    ? providerPool.filter(
        (v) => String(v.provider || "").trim() === selectedProvider
      )
    : providerPool;

  const categories = Array.from(
    new Set(
      byProvider
        .map((v) => String(v.kategoriVas || "").trim())
        .filter((s) => s && s !== "-")
    )
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byCategory = selectedKategori
    ? byProvider.filter(
        (v) => String(v.kategoriVas || "").trim() === selectedKategori
      )
    : byProvider;

  const durations = getAvailableVasDurations(byCategory);

  const filteredItems = selectedDurationKey
    ? byCategory.filter(
        (v) => normalizeVasDuration(v.durasiTenor).key === selectedDurationKey
      )
    : byCategory;

  return {
    providers,
    categories,
    durations,
    filteredItems: filteredItems.slice().sort((a, b) => {
      const pCmp = String(a.provider || "").localeCompare(String(b.provider || ""), "id");
      if (pCmp !== 0) return pCmp;
      const dCmp =
        normalizeVasDuration(a.durasiTenor).months -
        normalizeVasDuration(b.durasiTenor).months;
      if (dCmp !== 0) return dCmp;
      return Number(a.hargaJualAktif || a.hargaNormal || 0) -
        Number(b.hargaJualAktif || b.hargaNormal || 0);
    }),
  };
}

export function doesVasMatchQuery(item: MasterVasItem, rawQuery: string): boolean {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return true;
  const hay = [
    item.sku,
    item.articleMapemall,
    item.provider,
    item.kategoriVas,
    item.namaLayananVas,
    item.tipeLayananKuota,
    item.durasiTenor,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const compactQ = q.replace(/\s+/g, "");
  const compactHay = hay.replace(/\s+/g, "");
  return hay.includes(q) || compactHay.includes(compactQ);
}

export function isUniversalDeviceCompat(rawCompat: string): boolean {
  const clean = String(rawCompat || "").trim().toLowerCase();
  if (!clean || clean === "-") return true;
  return /\b(semua|all|universal|reguler|regular|bebas|any)\b/i.test(clean);
}

export function scoreVasCompatibility(
  item: MasterVasItem,
  context?: { lob?: string; model?: string } | null
): number {
  if (!context || (!context.lob && !context.model)) return 1;
  const compat = String(item.kompatibilitasDevice || "").toLowerCase();
  const bundling = String(item.rekomendasiBundling || "").toLowerCase();
  const combined = `${compat} ${bundling}`.trim();
  if (!combined) return 1;

  const model = String(context.model || "").trim().toLowerCase();
  const lob = String(context.lob || "").trim().toLowerCase();

  if (model && combined.includes(model)) return 3;
  if (model) {
    const modelTokens = model
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !["apple", "with"].includes(t));
    if (modelTokens.length > 0 && modelTokens.every((t) => combined.includes(t))) {
      return 3;
    }
  }
  if (lob && combined.includes(lob)) return 2;
  if (isUniversalDeviceCompat(compat)) return 1;
  return 0;
}

export function filterProviderVasByDeviceContext(
  items: readonly MasterVasItem[] | null | undefined,
  context?: { lob?: string; model?: string } | null
): MasterVasItem[] {
  const activeProviders = getProviderVasItems(items, { activeOnly: true });
  if (activeProviders.length === 0) return [];
  if (!context || (!context.lob && !context.model)) {
    return activeProviders;
  }

  const scored = activeProviders.map((item) => ({
    item,
    score: scoreVasCompatibility(item, context),
  }));

  const matched = scored.filter((entry) => entry.score >= 2);
  const pool =
    matched.length > 0
      ? scored.filter((entry) => entry.score >= 1)
      : scored;

  return pool
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const pCmp = String(a.item.provider || "").localeCompare(
        String(b.item.provider || ""),
        "id"
      );
      if (pCmp !== 0) return pCmp;
      return (
        Number(a.item.hargaJualAktif || a.item.hargaNormal || 0) -
        Number(b.item.hargaJualAktif || b.item.hargaNormal || 0)
      );
    })
    .map((entry) => entry.item);
}

export function getVasEffectivePricing(item: MasterVasItem): {
  normalPrice: number;
  activePrice: number;
  discountAmount: number;
} {
  const rawNormal = Math.max(0, Number(item.hargaNormal || 0));
  const rawActive = Math.max(0, Number(item.hargaJualAktif || 0));
  const rawDiscount = Math.max(0, Number(item.nominalDiskon || 0));

  const normalPrice = Math.max(rawNormal, rawActive);
  const activePrice =
    rawActive > 0
      ? rawActive
      : rawDiscount > 0 && rawNormal > rawDiscount
      ? rawNormal - rawDiscount
      : rawNormal;
  const discountAmount = Math.max(rawDiscount, Math.max(0, normalPrice - activePrice));

  return {
    normalPrice,
    activePrice,
    discountAmount,
  };
}
