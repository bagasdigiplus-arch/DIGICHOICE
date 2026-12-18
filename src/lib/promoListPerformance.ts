import type { ActivePromoRule } from "@/types/ascg";
import { formatRupiah } from "@/utils/formatters";

export type PromoViewMode = "ALL_ROWS" | "GROUPED";

export interface PromoProgramGroup {
  groupKey: string;
  code: string;
  title: string;
  promoType: ActivePromoRule["promoType"];
  periodLabel: string;
  scope: ActivePromoRule["scope"];
  rules: ActivePromoRule[];
  ruleCount: number;
  activeCount: number;
  minDiscount: number;
  maxDiscount: number;
  benefitSummary: string;
  totalUniqueSkus: number;
}

export interface PaginationSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Mencari seluruh aturan promo (100% dataset) tanpa memotong aturan aktif yang dipakai engine.
 */
export function filterPromoRulesBySearch(
  rules: readonly ActivePromoRule[],
  rawQuery: string
): ActivePromoRule[] {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return [...rules];

  return rules.filter((p) => {
    if (String(p.code || "").toLowerCase().includes(q)) return true;
    if (String(p.title || "").toLowerCase().includes(q)) return true;
    if (String(p.periodLabel || "").toLowerCase().includes(q)) return true;
    if (String(p.targetLob || "").toLowerCase().includes(q)) return true;
    if (String(p.providerName || "").toLowerCase().includes(q)) return true;
    if (String(p.notes || "").toLowerCase().includes(q)) return true;
    if (Array.isArray(p.targetSkus)) {
      for (const sku of p.targetSkus) {
        if (String(sku || "").toLowerCase().includes(q)) return true;
      }
    }
    if (Array.isArray(p.targetKeywords)) {
      for (const kw of p.targetKeywords) {
        if (String(kw || "").toLowerCase().includes(q)) return true;
      }
    }
    return false;
  });
}

function buildGroupBenefitSummary(rules: readonly ActivePromoRule[]): {
  minDiscount: number;
  maxDiscount: number;
  summary: string;
} {
  let minCash = Number.POSITIVE_INFINITY;
  let maxCash = 0;
  let minPct = Number.POSITIVE_INFINITY;
  let maxPct = 0;
  let minPromoPrice = Number.POSITIVE_INFINITY;
  let maxPromoPrice = 0;
  let freeGiftCount = 0;

  for (const r of rules) {
    const val = Number(r.discountValue || 0);
    if (r.discountType === "FREE_GIFT") {
      freeGiftCount += 1;
    } else if (r.discountType === "PERCENT") {
      if (val > 0) {
        if (val < minPct) minPct = val;
        if (val > maxPct) maxPct = val;
      }
    } else if (r.discountType === "PROMO_PRICE") {
      if (val > 0) {
        if (val < minPromoPrice) minPromoPrice = val;
        if (val > maxPromoPrice) maxPromoPrice = val;
      }
    } else if (val > 0) {
      if (val < minCash) minCash = val;
      if (val > maxCash) maxCash = val;
    }
  }

  const parts: string[] = [];
  if (maxCash > 0 && Number.isFinite(minCash)) {
    parts.push(
      minCash === maxCash
        ? `Potongan ${formatRupiah(maxCash)}`
        : `Potongan ${formatRupiah(minCash)} – ${formatRupiah(maxCash)}`
    );
  }
  if (maxPromoPrice > 0 && Number.isFinite(minPromoPrice)) {
    parts.push(
      minPromoPrice === maxPromoPrice
        ? `Harga Khusus ${formatRupiah(maxPromoPrice)}`
        : `Harga Khusus ${formatRupiah(minPromoPrice)} – ${formatRupiah(maxPromoPrice)}`
    );
  }
  if (maxPct > 0 && Number.isFinite(minPct)) {
    parts.push(minPct === maxPct ? `Diskon ${maxPct}%` : `Diskon ${minPct}% – ${maxPct}%`);
  }
  if (freeGiftCount > 0) {
    parts.push(`Free Gift (${freeGiftCount})`);
  }

  if (parts.length === 0) {
    return { minDiscount: 0, maxDiscount: 0, summary: "Promo Berjalan" };
  }

  const resolvedMin = Number.isFinite(minCash)
    ? minCash
    : Number.isFinite(minPromoPrice)
    ? minPromoPrice
    : 0;
  const resolvedMax = maxCash > 0 ? maxCash : maxPromoPrice;

  return {
    minDiscount: resolvedMin,
    maxDiscount: resolvedMax,
    summary: parts.join(" • "),
  };
}

/**
 * Mengelompokkan baris promo dengan Kode Promo + Nama Program sama menjadi kartu ringkas
 * tanpa mengurangi atau memodifikasi array aturan aslinya.
 */
export function groupPromoRulesByProgram(
  rules: readonly ActivePromoRule[]
): PromoProgramGroup[] {
  if (!Array.isArray(rules) || rules.length === 0) return [];

  const groupMap = new Map<string, ActivePromoRule[]>();
  for (const rule of rules) {
    const code = String(rule.code || "").trim();
    const title = String(rule.title || "").trim();
    const key = `${code.toUpperCase()}::${title.toUpperCase()}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.push(rule);
    } else {
      groupMap.set(key, [rule]);
    }
  }

  const groups: PromoProgramGroup[] = [];
  groupMap.forEach((groupRules, key) => {
    const first = groupRules[0];
    const skuSet = new Set<string>();
    let activeCount = 0;

    for (const r of groupRules) {
      if (r.isActive) activeCount += 1;
      if (Array.isArray(r.targetSkus)) {
        for (const sku of r.targetSkus) {
          const clean = String(sku || "").trim().toUpperCase();
          if (clean) skuSet.add(clean);
        }
      }
    }

    const benefit = buildGroupBenefitSummary(groupRules);
    groups.push({
      groupKey: key,
      code: String(first.code || "").trim() || "-",
      title: String(first.title || "").trim() || "Program Promo",
      promoType: first.promoType,
      periodLabel: first.periodLabel || "",
      scope: first.scope,
      rules: groupRules,
      ruleCount: groupRules.length,
      activeCount,
      minDiscount: benefit.minDiscount,
      maxDiscount: benefit.maxDiscount,
      benefitSummary: benefit.summary,
      totalUniqueSkus: skuSet.size,
    });
  });

  return groups;
}

/**
 * Mengambil potongan tampilan halaman (default 24 per halaman) serta supporting extra inline expansion.
 */
export function paginateList<T>(
  allItems: readonly T[],
  page: number,
  pageSize: number,
  extraVisible = 0
): PaginationSlice<T> {
  const totalItems = Array.isArray(allItems) ? allItems.length : 0;
  const safePageSize = Math.max(1, Math.floor(pageSize || 24));
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(page || 1)));

  if (totalItems === 0) {
    return {
      items: [],
      page: 1,
      pageSize: safePageSize,
      totalItems: 0,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
    };
  }

  const startOffset = (safePage - 1) * safePageSize;
  const safeExtra = Math.max(0, Math.floor(extraVisible || 0));
  const endOffset = Math.min(totalItems, startOffset + safePageSize + safeExtra);

  return {
    items: allItems.slice(startOffset, endOffset),
    page: safePage,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex: startOffset + 1,
    endIndex: endOffset,
  };
}
