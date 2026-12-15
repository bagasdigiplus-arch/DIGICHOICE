import type { AccessoryArticle } from "@/types/ascg";

export interface CompareAccessoryCandidate extends AccessoryArticle {
  upc?: string;
}

export type CompareSlotTuple = [string, string, string];

export const EMPTY_COMPARE_SLOTS: CompareSlotTuple = ["", "", ""];

export interface AccessoryCompareFilterState {
  category: string;
  brand: string;
  compatibility: string;
  searchQuery: string;
}

export const INITIAL_COMPARE_FILTER_STATE: AccessoryCompareFilterState = {
  category: "ALL",
  brand: "ALL",
  compatibility: "ALL",
  searchQuery: "",
};

function normalizeFilterValue(val: string | undefined | null): string {
  return String(val || "").trim();
}

function normalizeFilterKey(val: string | undefined | null): string {
  return normalizeFilterValue(val).toLowerCase();
}

function deduplicateSortedLabels(values: Array<string | undefined | null>): string[] {
  const map = new Map<string, string>();
  for (const raw of values) {
    const clean = normalizeFilterValue(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!map.has(key)) {
      map.set(key, clean);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "id"));
}

/**
 * Menghasilkan opsi Filter Bertingkat (3 Level):
 * - Level 1: Kategori unik dari seluruh Master Accessories
 * - Level 2: Brand unik dari item yang cocok dengan Level 1 (Kategori)
 * - Level 3: Kompatibilitas unik dari item yang cocok dengan Level 1 + Level 2
 */
export function buildCascadingAccessoryFilterOptions<T extends CompareAccessoryCandidate>(
  accessories: readonly T[],
  selection: Pick<AccessoryCompareFilterState, "category" | "brand">
): {
  categories: string[];
  brands: string[];
  compatibilities: string[];
} {
  const safeAll = Array.isArray(accessories) ? accessories : [];
  const catKey = normalizeFilterKey(selection.category);
  const brandKey = normalizeFilterKey(selection.brand);

  const categories = deduplicateSortedLabels(safeAll.map((a) => a.kategori));

  const level1Matched =
    !catKey || catKey === "all"
      ? safeAll
      : safeAll.filter((a) => normalizeFilterKey(a.kategori) === catKey);

  const brands = deduplicateSortedLabels(level1Matched.map((a) => a.brand));

  const level2Matched =
    !brandKey || brandKey === "all"
      ? level1Matched
      : level1Matched.filter((a) => normalizeFilterKey(a.brand) === brandKey);

  const compatibilities = deduplicateSortedLabels(
    level2Matched.map((a) => a.kompatibilitas)
  );

  return {
    categories,
    brands,
    compatibilities,
  };
}

/**
 * Pencarian manual multi-kolom (case-insensitive):
 * Nama Produk, Brand, Kategori, Kompatibilitas, SKU (SAP_Article), dan UPC / Serial Number.
 */
export function matchesAccessoryCompareSearch<T extends CompareAccessoryCandidate>(
  item: T,
  searchQuery: string
): boolean {
  const q = String(searchQuery || "").trim().toLowerCase();
  if (!q) return true;

  const haystack = [
    item.namaProduk,
    item.brand,
    item.kategori,
    item.kompatibilitas,
    item.sku,
    item.upc,
    item.serialNumber,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (haystack.includes(q)) return true;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return false;
  return tokens.every((token) => haystack.includes(token));
}

/**
 * Menyaring katalog aksesoris menggunakan kombinasi AND antara:
 * Filter Bertingkat (Level 1 Kategori + Level 2 Brand + Level 3 Kompatibilitas)
 * dan kata kunci Search Manual.
 */
export function filterCompareAccessories<T extends CompareAccessoryCandidate>(
  accessories: readonly T[],
  filter: AccessoryCompareFilterState
): T[] {
  const safeAll = Array.isArray(accessories) ? accessories : [];
  const catKey = normalizeFilterKey(filter.category);
  const brandKey = normalizeFilterKey(filter.brand);
  const compatKey = normalizeFilterKey(filter.compatibility);

  return safeAll.filter((item) => {
    if (catKey && catKey !== "all" && normalizeFilterKey(item.kategori) !== catKey) {
      return false;
    }
    if (brandKey && brandKey !== "all" && normalizeFilterKey(item.brand) !== brandKey) {
      return false;
    }
    if (
      compatKey &&
      compatKey !== "all" &&
      normalizeFilterKey(item.kompatibilitas) !== compatKey
    ) {
      return false;
    }
    return matchesAccessoryCompareSearch(item, filter.searchQuery);
  });
}

/**
 * Aturan reset bertingkat saat Level 1 (Kategori) atau Level 2 (Brand) berubah.
 */
export function updateCompareFilterLevel(
  prev: AccessoryCompareFilterState,
  level: "category" | "brand" | "compatibility" | "searchQuery",
  value: string
): AccessoryCompareFilterState {
  if (level === "category") {
    return {
      ...prev,
      category: value || "ALL",
      brand: "ALL",
      compatibility: "ALL",
    };
  }
  if (level === "brand") {
    return {
      ...prev,
      brand: value || "ALL",
      compatibility: "ALL",
    };
  }
  if (level === "compatibility") {
    return {
      ...prev,
      compatibility: value || "ALL",
    };
  }
  return {
    ...prev,
    searchQuery: value,
  };
}

/**
 * Menempatkan SKU ke slot spesifik (#1=0, #2=1, #3=2) tanpa menggeser slot lain
 * yang sudah terisi, dan mencegah duplikasi SKU di slot lain.
 */
export function assignCompareSlot(
  slots: CompareSlotTuple,
  slotIdx: 0 | 1 | 2,
  sku: string
): CompareSlotTuple {
  const cleanSku = String(sku || "").trim();
  const next: CompareSlotTuple = [...slots] as CompareSlotTuple;

  if (!cleanSku) {
    next[slotIdx] = "";
    return next;
  }

  for (let i = 0; i < 3; i++) {
    if (i !== slotIdx && next[i] === cleanSku) {
      next[i] = "";
    }
  }
  next[slotIdx] = cleanSku;
  return next;
}

/**
 * Mengisi slot kosong berikutnya (#1 -> #2 -> #3) untuk tombol "+ Bandingkan"
 * pada Quick Pick List. Jika SKU sudah ada di slot, state dipertahankan.
 * Jika ke-3 slot penuh, slot #3 diperbarui agar slot #1 & #2 tetap terjaga.
 */
export function assignNextEmptyCompareSlot(
  slots: CompareSlotTuple,
  sku: string
): CompareSlotTuple {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return slots;
  if (slots.includes(cleanSku)) return slots;

  const next: CompareSlotTuple = [...slots] as CompareSlotTuple;
  const emptyIdx = next.findIndex((s) => !s);
  if (emptyIdx !== -1) {
    next[emptyIdx] = cleanSku;
    return next;
  }
  next[2] = cleanSku;
  return next;
}

/**
 * Toggle SKU untuk tombol "Bandingkan" di kartu katalog utama atau tombol hapus di kartu perbandingan.
 */
export function toggleCompareSlotItem(
  slots: CompareSlotTuple,
  sku: string
): CompareSlotTuple {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return slots;

  const existingIdx = slots.indexOf(cleanSku);
  if (existingIdx !== -1) {
    const next: CompareSlotTuple = [...slots] as CompareSlotTuple;
    next[existingIdx] = "";
    return next;
  }

  const emptyIdx = slots.findIndex((s) => !s);
  if (emptyIdx !== -1) {
    const next: CompareSlotTuple = [...slots] as CompareSlotTuple;
    next[emptyIdx] = cleanSku;
    return next;
  }

  return [slots[1], slots[2], cleanSku];
}

/**
 * Menjaga produk terpilih pada slot dropdown tetap ada meski tidak lagi masuk hasil filter baru.
 */
export function getSlotSelectOptions<T extends CompareAccessoryCandidate>(
  filteredAccessories: readonly T[],
  allAccessories: readonly T[],
  selectedSku: string
): {
  pinnedSelected: T | null;
  filtered: T[];
} {
  const cleanSku = String(selectedSku || "").trim();
  const filteredList = [...filteredAccessories];
  if (!cleanSku) {
    return { pinnedSelected: null, filtered: filteredList };
  }
  const alreadyInFiltered = filteredList.some((a) => a.sku === cleanSku);
  if (alreadyInFiltered) {
    return { pinnedSelected: null, filtered: filteredList };
  }
  const foundInMaster = allAccessories.find((a) => a.sku === cleanSku) || null;
  return { pinnedSelected: foundInMaster, filtered: filteredList };
}

/**
 * Format label opsi dropdown slot #1-#3:
 * "[Nama Aksesoris] — [Brand] • Rp [Harga] (SOH: [jumlah])"
 */
export function formatCompareOptionLabel(
  acc: Pick<CompareAccessoryCandidate, "namaProduk" | "brand" | "hargaAktif">,
  sohQty: number,
  formatPrice: (n: number) => string
): string {
  const priceText = formatPrice(Number(acc.hargaAktif || 0)).replace(/\u00a0/g, " ");
  const safeSoh = Math.max(0, Number(sohQty || 0));
  return `${acc.namaProduk} — ${acc.brand} • ${priceText} (SOH: ${safeSoh})`;
}
