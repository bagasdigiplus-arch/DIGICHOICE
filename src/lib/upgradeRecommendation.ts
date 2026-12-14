import {
  classifyDeviceEligibility,
  type ClassifiableDevice,
} from "./deviceCatalogRules";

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
      const skuKey = String(v.sku || "").trim().toUpperCase();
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
