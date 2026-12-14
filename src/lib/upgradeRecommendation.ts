import {
  classifyDeviceEligibility,
  cleanUpgradeModelGroupName,
  normalizeAppleLob,
  type ClassifiableDevice,
} from "./deviceCatalogRules";
import { normalizeSkuKey } from "./storeOperations";

export interface UpgradeSohBadgeInfo {
  qty: number;
  inStock: boolean;
  label: string;
}

export interface GroupedUpgradeModel<
  T extends ClassifiableDevice & {
    sku?: string;
    price?: number;
    promoPrice?: number;
    segment?: "Pro/Flagship" | "Base/Entry";
    statusSku?: string;
  }
> {
  model: string;
  key: string;
  segment: "Pro/Flagship" | "Base/Entry";
  minPrice: number;
  totalSoh: number;
  badge: UpgradeSohBadgeInfo;
  variants: T[];
  representative: T;
}

/**
 * Menentukan apakah Status_SKU/Status menandakan perangkat sudah Legacy/EOL/non-aktif
 * sehingga tidak boleh muncul di katalog Rekomendasi Upgrade (Unit Aktif).
 */
export function isExcludedCatalogStatus(rawStatus: unknown): boolean {
  const s = String(rawStatus ?? "").trim();
  if (!s) return false;
  return /\b(EOL|LEGACY|DISCONTINUED|NON[-\s]?AKTIF|INACTIVE)\b/i.test(s);
}

/**
 * Menyaring semua unit aktif untuk menu Rekomendasi Upgrade sesuai LOB terpilih.
 * Sengaja TIDAK memfilter berdasarkan SOH > 0 agar seluruh unit aktif (termasuk SOH: 0
 * atau yang belum muncul di report SOH) tetap tampil, bisa dibandingkan, dan bisa disimulasikan.
 */
export function filterActiveUpgradeDevices<
  T extends ClassifiableDevice & { statusSku?: string }
>(allDevices: readonly T[], selectedLob: string): T[] {
  if (!Array.isArray(allDevices) || !selectedLob) return [];
  return allDevices.filter((d) => {
    if (!d || d.lob !== selectedLob) return false;
    if (isExcludedCatalogStatus(d.statusSku)) return false;
    return classifyDeviceEligibility(d) === "upgrade";
  });
}

/**
 * Menghasilkan metadata badge SOH standar pada Rekomendasi Upgrade:
 * - SOH > 0  -> label "SOH: [jumlah] unit" (inStock: true)
 * - SOH == 0 / tidak ada di report SOH -> label "SOH: 0" (inStock: false)
 */
export function formatUpgradeSohBadge(qty?: number | null): UpgradeSohBadgeInfo {
  const numericQty =
    typeof qty === "number" && Number.isFinite(qty) && qty > 0
      ? Math.floor(qty)
      : 0;
  if (numericQty > 0) {
    return {
      qty: numericQty,
      inStock: true,
      label: `SOH: ${numericQty} unit`,
    };
  }
  return {
    qty: 0,
    inStock: false,
    label: "SOH: 0",
  };
}

/**
 * Memilih varian default saat model baru dipilih:
 * prioritaskan varian dengan SOH > 0 (dengan harga aktif terendah),
 * namun bila semua SOH = 0, pilih varian berharga positif terendah atau varian pertama
 * agar model SOH 0 tetap bisa dipilih & dibandingkan.
 */
export function pickDefaultUpgradeVariant<
  T extends { price?: number; promoPrice?: number }
>(variants: readonly T[], getQty: (item: T) => number | undefined): T | undefined {
  if (!Array.isArray(variants) || variants.length === 0) return undefined;

  const effectivePrice = (item: T) => {
    const p = Number(item.promoPrice || item.price || 0);
    return Number.isFinite(p) && p > 0 ? p : Number.MAX_SAFE_INTEGER;
  };

  const readyVariants = variants.filter((v) => {
    const q = getQty(v);
    return typeof q === "number" && Number.isFinite(q) && q > 0;
  });

  if (readyVariants.length > 0) {
    return [...readyVariants].sort(
      (a, b) => effectivePrice(a) - effectivePrice(b)
    )[0];
  }

  return [...variants].sort(
    (a, b) => effectivePrice(a) - effectivePrice(b)
  )[0];
}

/**
 * Mengelompokkan seluruh SKU varian Unit Aktif menjadi 1 entri unik per tipe model:
 * - Menjumlahkan SOH (`onHandQty`) dari seluruh SKU unik di bawah model tersebut.
 * - Mengambil harga terendah ("Mulai Rp ...") dari seluruh varian bermuatan harga > 0.
 * - Tetap menyertakan model dengan total SOH === 0 maupun yang tidak ada di report SOH.
 */
export function groupActiveUpgradeModels<
  T extends ClassifiableDevice & {
    sku?: string;
    price?: number;
    promoPrice?: number;
    segment?: "Pro/Flagship" | "Base/Entry";
    statusSku?: string;
  }
>(params: {
  allDevices: readonly T[];
  selectedLob: string;
  getSohQty: (item: T) => number | undefined;
  compareModels?: (a: string, b: string) => number;
}): GroupedUpgradeModel<T>[] {
  const { allDevices, selectedLob, getSohQty, compareModels } = params;
  const eligible = filterActiveUpgradeDevices(allDevices, selectedLob);

  const buckets = new Map<string, { model: string; variants: T[] }>();
  for (const item of eligible) {
    const cleanModel = String(item.model || "").trim();
    if (!cleanModel) continue;
    const key = cleanModel.toLowerCase().replace(/\s+/g, " ").trim();
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, { model: cleanModel, variants: [item] });
    } else {
      existing.variants.push(item);
    }
  }

  const grouped: GroupedUpgradeModel<T>[] = [];
  Array.from(buckets.entries()).forEach(([key, bucket]) => {
    const seenSkus = new Set<string>();
    let totalSoh = 0;
    let minPrice = 0;

    for (const v of bucket.variants) {
      const skuKey = normalizeSkuKey(v.sku) || String(v.sku || "").trim().toUpperCase();
      if (!skuKey || !seenSkus.has(skuKey)) {
        if (skuKey) seenSkus.add(skuKey);
        const rawQty = getSohQty(v);
        if (typeof rawQty === "number" && Number.isFinite(rawQty) && rawQty > 0) {
          totalSoh += Math.floor(rawQty);
        }
      }

      const activePrice = Number(v.promoPrice || v.price || 0);
      if (Number.isFinite(activePrice) && activePrice > 0) {
        minPrice = minPrice === 0 ? activePrice : Math.min(minPrice, activePrice);
      }
    }

    const representative =
      pickDefaultUpgradeVariant(bucket.variants, getSohQty) ?? bucket.variants[0];
    const segment: "Pro/Flagship" | "Base/Entry" = bucket.variants.some(
      (v) => v.segment === "Pro/Flagship"
    )
      ? "Pro/Flagship"
      : "Base/Entry";

    grouped.push({
      model: bucket.model,
      key,
      segment,
      minPrice,
      totalSoh,
      badge: formatUpgradeSohBadge(totalSoh),
      variants: bucket.variants,
      representative,
    });
  });

  const cleaned = grouped.filter(
    (g) =>
      !(
        /\b\d{2}["']?\s*&\s*\d{2}["']?/.test(g.model) &&
        g.minPrice === 0 &&
        g.totalSoh === 0
      )
  );

  if (compareModels) {
    cleaned.sort((a, b) => compareModels(a.model, b.model));
  } else {
    cleaned.sort((a, b) => a.model.localeCompare(b.model, "id"));
  }

  return cleaned;
}

export interface SohReadyVariantOption<T> {
  variant: T;
  sku: string;
  upc?: string;
  modelName: string;
  color: string;
  storage: string;
  variantLabel: string;
  onHandQty: number;
  activePrice: number;
}

function normalizeModelMatchKey(rawModel: string, lobHint?: string): string {
  const lob = normalizeAppleLob(String(lobHint || ""), rawModel);
  const cleaned =
    lob !== "Other"
      ? cleanUpgradeModelGroupName(rawModel, lob)
      : String(rawModel || "");
  return cleaned
    .toLowerCase()
    .replace(/\b(base|standard|regular)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStorageText(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^(\d+)\s*(GB|TB)$/i, (_, n, unit) => `${n} ${unit.toUpperCase()}`);
}

function parseColorAndStorageFields(v: {
  variant?: string;
  color?: string;
  storage?: string;
}): { color: string; storage: string; variantLabel: string } {
  const explicitColor = String(v.color || "").trim();
  const explicitStorage = normalizeStorageText(String(v.storage || ""));
  const rawVariantLabel = String(v.variant || "Standar").trim() || "Standar";

  if (explicitColor && explicitStorage) {
    return {
      color: explicitColor,
      storage: explicitStorage,
      variantLabel: rawVariantLabel,
    };
  }

  const parts = rawVariantLabel
    .split(/\s+—\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  let derivedColor = explicitColor;
  let derivedStorage = explicitStorage;

  if (parts.length >= 2) {
    const firstLooksLikeCapacity =
      /^(?:\d+\s*(?:GB|TB|MM)(?:\/\d+\s*(?:GB|TB))?|Cellular|Wi-Fi|Standard|Standar)$/i.test(
        parts[0]
      );
    if (firstLooksLikeCapacity) {
      if (!derivedColor) derivedColor = "Standar";
      if (!derivedStorage) derivedStorage = parts.map(normalizeStorageText).join(" • ");
    } else {
      if (!derivedColor) derivedColor = parts[0];
      if (!derivedStorage) {
        derivedStorage = parts.slice(1).map(normalizeStorageText).join(" • ") || "Standar";
      }
    }
  } else if (parts.length === 1) {
    const single = parts[0];
    const singleLooksLikeCapacity =
      /^(?:\d+\s*(?:GB|TB|MM)(?:\/\d+\s*(?:GB|TB))?|Cellular|Wi-Fi|Standard|Standar|Standard USB-C|ANC Wireless|Over-Ear USB-C|USB-C \+ MagSafe)$/i.test(
        single
      ) || /\b\d+\s*(?:GB|TB|MM)\b/i.test(single);
    if (singleLooksLikeCapacity) {
      if (!derivedColor) derivedColor = "Standar";
      if (!derivedStorage) derivedStorage = normalizeStorageText(single);
    } else {
      if (!derivedColor) derivedColor = single;
      if (!derivedStorage) derivedStorage = "Standar";
    }
  }

  return {
    color: derivedColor || "Standar",
    storage: derivedStorage || "Standar",
    variantLabel: rawVariantLabel,
  };
}

function getStorageSortWeight(storage: string): number {
  const s = String(storage || "").toUpperCase();
  const ramSsd = s.match(/(\d+)\s*GB?\s*\/\s*(\d+)\s*(TB|GB)/);
  if (ramSsd) {
    const ram = Number(ramSsd[1]) || 0;
    const cap = Number(ramSsd[2]) * (ramSsd[3] === "TB" ? 1024 : 1);
    return cap * 100 + ram;
  }
  const tb = s.match(/\b(\d+)\s*TB\b/);
  if (tb) return Number(tb[1]) * 1024 * 100;
  const gb = s.match(/\b(\d+)\s*GB\b/);
  if (gb) return Number(gb[1]) * 100;
  const mm = s.match(/\b(\d+)\s*MM\b/);
  if (mm) return Number(mm[1]);
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Menyaring seluruh SKU varian dari suatu model aktif agar HANYA varian
 * dengan stok SOH tersedia (onHandQty > 0) yang muncul pada modal pemilihan warna & storage.
 * Mendukung pengambilan langsung dari seluruh baris mentah Master Devices (`allDevices`)
 * agar seluruh kombinasi warna dan storage dari model tersebut ikut terjaring.
 */
export function getSohReadyVariantsForModel<
  T extends {
    sku?: string;
    barcode?: string;
    upc?: string;
    lob?: string;
    model?: string;
    variant?: string;
    color?: string;
    storage?: string;
    price?: number;
    promoPrice?: number;
    statusSku?: string;
  }
>(params: {
  variants?: readonly T[];
  allDevices?: readonly T[];
  targetModel?: string;
  selectedLob?: string;
  getSohQty: (item: T) => number | undefined;
}): SohReadyVariantOption<T>[] {
  const { variants = [], allDevices, targetModel, selectedLob, getSohQty } = params;

  const candidatePool: T[] = [];
  if (Array.isArray(allDevices) && targetModel) {
    const targetKey = normalizeModelMatchKey(targetModel, selectedLob);
    for (const d of allDevices) {
      if (!d) continue;
      if (selectedLob && d.lob && d.lob !== selectedLob) continue;
      if (isExcludedCatalogStatus(d.statusSku)) continue;
      const dModel = String(d.model || "").trim();
      if (!dModel) continue;
      const dKey = normalizeModelMatchKey(dModel, selectedLob || d.lob);
      if (dKey === targetKey) {
        candidatePool.push(d);
      }
    }
  }

  for (const v of variants) {
    if (v) candidatePool.push(v);
  }

  if (candidatePool.length === 0) return [];

  const seenSkus = new Set<string>();
  const ready: SohReadyVariantOption<T>[] = [];

  for (const v of candidatePool) {
    if (!v) continue;
    const sku = String(v.sku || "").trim();
    const skuKey = normalizeSkuKey(sku) || sku.toUpperCase();
    if (skuKey && seenSkus.has(skuKey)) continue;

    const rawQty = getSohQty(v);
    const onHandQty =
      typeof rawQty === "number" && Number.isFinite(rawQty) && rawQty > 0
        ? Math.floor(rawQty)
        : 0;
    if (onHandQty <= 0) continue;

    if (skuKey) seenSkus.add(skuKey);
    const activePrice = Number(v.promoPrice || v.price || 0);
    const parsed = parseColorAndStorageFields(v);
    const resolvedModelName =
      String(targetModel || "").trim() ||
      (v.model
        ? normalizeAppleLob(String(v.lob || selectedLob || ""), v.model) !== "Other"
          ? cleanUpgradeModelGroupName(
              v.model,
              normalizeAppleLob(String(v.lob || selectedLob || ""), v.model) as Exclude<
                ReturnType<typeof normalizeAppleLob>,
                "Other"
              >
            )
          : v.model
        : "Perangkat Apple");

    ready.push({
      variant: v,
      sku,
      upc: v.upc ? String(v.upc).trim() : v.barcode ? String(v.barcode).trim() : undefined,
      modelName: resolvedModelName,
      color: parsed.color,
      storage: parsed.storage,
      variantLabel: parsed.variantLabel,
      onHandQty,
      activePrice: Number.isFinite(activePrice) && activePrice > 0 ? activePrice : 0,
    });
  }

  ready.sort((a, b) => {
    const pA = a.activePrice > 0 ? a.activePrice : Number.MAX_SAFE_INTEGER;
    const pB = b.activePrice > 0 ? b.activePrice : Number.MAX_SAFE_INTEGER;
    if (pA !== pB) return pA - pB;
    return a.variantLabel.localeCompare(b.variantLabel, "id");
  });

  return ready;
}

/**
 * Mengambil daftar warna unik yang memiliki minimal 1 varian berstok SOH > 0.
 */
export function getAvailableColorsForReadyVariants<T>(
  options: readonly SohReadyVariantOption<T>[]
): string[] {
  if (!Array.isArray(options) || options.length === 0) return [];
  const seen = new Set<string>();
  const colors: string[] = [];
  for (const opt of options) {
    const c = String(opt.color || "Standar").trim() || "Standar";
    const key = c.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    colors.push(c);
  }
  return colors;
}

/**
 * Mengambil daftar kapasitas Storage yang berstok SOH > 0 khusus untuk Warna terpilih,
 * diurutkan dari kapasitas terkecil hingga terbesar (lalu harga terendah).
 */
export function getAvailableStoragesForColor<T>(
  options: readonly SohReadyVariantOption<T>[],
  selectedColor: string
): string[] {
  if (!Array.isArray(options) || options.length === 0) return [];
  const targetColorKey = String(selectedColor || "").trim().toLowerCase();
  const matching = options.filter(
    (opt) => (String(opt.color || "Standar").trim().toLowerCase() === targetColorKey)
  );

  const byStorage = new Map<string, { label: string; minPrice: number }>();
  for (const opt of matching) {
    const s = String(opt.storage || "Standar").trim() || "Standar";
    const key = s.toLowerCase();
    const p = opt.activePrice > 0 ? opt.activePrice : Number.MAX_SAFE_INTEGER;
    const existing = byStorage.get(key);
    if (!existing) {
      byStorage.set(key, { label: s, minPrice: p });
    } else if (p < existing.minPrice) {
      existing.minPrice = p;
    }
  }

  return Array.from(byStorage.values())
    .sort((a, b) => {
      const wA = getStorageSortWeight(a.label);
      const wB = getStorageSortWeight(b.label);
      if (wA !== wB) return wA - wB;
      if (a.minPrice !== b.minPrice) return a.minPrice - b.minPrice;
      return a.label.localeCompare(b.label, "id");
    })
    .map((entry) => entry.label);
}

/**
 * Menyinkronkan pilihan Warna + Storage agar kombinasi terpilih SELALU valid dan berstok SOH > 0:
 * - Bila `requestedColor` tidak valid/kosong, fallback ke warna ready pertama.
 * - Bila `requestedStorage` tidak tersedia di `selectedColor`, auto-sync ke Storage ready pertama pada warna tersebut.
 */
export function resolveActiveColorAndStorageSelection<T>(
  options: readonly SohReadyVariantOption<T>[],
  requestedColor?: string,
  requestedStorage?: string
): {
  selectedColor: string;
  selectedStorage: string;
  availableColors: string[];
  availableStorages: string[];
  selectedOption: SohReadyVariantOption<T> | null;
} {
  if (!Array.isArray(options) || options.length === 0) {
    return {
      selectedColor: "",
      selectedStorage: "",
      availableColors: [],
      availableStorages: [],
      selectedOption: null,
    };
  }

  const availableColors = getAvailableColorsForReadyVariants(options);
  const reqColorKey = String(requestedColor || "").trim().toLowerCase();
  const selectedColor =
    availableColors.find((c) => c.toLowerCase() === reqColorKey) ||
    availableColors[0] ||
    "";

  const availableStorages = getAvailableStoragesForColor(options, selectedColor);
  const reqStorageKey = String(requestedStorage || "").trim().toLowerCase();
  const selectedStorage =
    availableStorages.find((s) => s.toLowerCase() === reqStorageKey) ||
    availableStorages[0] ||
    "";

  const selectedOption =
    options.find(
      (opt) =>
        opt.color.toLowerCase() === selectedColor.toLowerCase() &&
        opt.storage.toLowerCase() === selectedStorage.toLowerCase()
    ) ||
    options.find((opt) => opt.color.toLowerCase() === selectedColor.toLowerCase()) ||
    options[0] ||
    null;

  return {
    selectedColor,
    selectedStorage,
    availableColors,
    availableStorages,
    selectedOption,
  };
}

