export interface BnplPartnerEntryItem<T extends Record<string, any> = Record<string, any>> {
  id: string;
  entry: T;
  tenors: number[];
}

export interface BnplPartnerGroup<T extends Record<string, any> = Record<string, any>> {
  partnerKey: string;
  partnerName: string;
  representativeId: string;
  availableTenors: number[];
  items: BnplPartnerEntryItem<T>[];
}

export interface ResolvedBnplSelection<T extends Record<string, any> = Record<string, any>> {
  groups: BnplPartnerGroup<T>[];
  activeGroup: BnplPartnerGroup<T> | null;
  partnerPromoOptions: BnplPartnerEntryItem<T>[];
  filteredPromoOptions: BnplPartnerEntryItem<T>[];
  selectedEntry: T | undefined;
  selectedEntryId: string;
  availableTenors: number[];
  effectiveTenor: number;
}

export type BnplAdminType = "FREE" | "PERCENT" | "FIXED";

export interface BnplAdminMeta {
  adminType: BnplAdminType;
  adminPercent: number;
  adminFlat: number;
  numericValue: number;
}

function slugToken(raw: unknown, fallback = "item"): string {
  const cleaned = String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

/**
 * Menghasilkan ID unik deterministik per baris program BNPL
 * gabungan provider + namaProgram + tenor + admin + indexBaris.
 */
export function buildBnplProgramId(params: {
  provider?: unknown;
  programName?: unknown;
  tenors?: number[];
  adminFee?: number;
  adminPct?: number;
  rowIndex?: number;
}): string {
  const providerSlug = slugToken(params.provider, "bnpl");
  const promoSlug = slugToken(params.programName, "reguler");
  const tenorSlug =
    Array.isArray(params.tenors) && params.tenors.length > 0
      ? params.tenors.join("-")
      : "0";
  const adminToken =
    Number(params.adminPct || 0) > 0
      ? String(params.adminPct).replace(/\./g, "_")
      : String(Math.max(0, Math.round(Number(params.adminFee || 0))));
  const rowIdx = Number.isFinite(params.rowIndex) ? Math.max(0, Number(params.rowIndex)) : 0;
  return `bnpl-${providerSlug}-${promoSlug}-${tenorSlug}-${adminToken}-${rowIdx}`;
}

/**
 * Menormalkan metadata biaya admin BNPL agar konsisten di semua ukuran layar:
 * - Persentase jika mengandung `%`, bertipe `"PERCENT"`, atau angka kecil `> 0 && <= 100`
 * - Rupiah nominal hanya jika angka besar `> 100`
 * - `0` => `"FREE"` (Bebas Admin)
 */
export function resolveBnplAdminMeta(rawInput: unknown): BnplAdminMeta {
  if (rawInput === null || rawInput === undefined || rawInput === "") {
    return { adminType: "FREE", adminPercent: 0, adminFlat: 0, numericValue: 0 };
  }

  if (typeof rawInput === "object" && !Array.isArray(rawInput)) {
    const obj = rawInput as Record<string, any>;
    const explicitType = String(obj.Admin_Type ?? obj.adminType ?? "")
      .trim()
      .toUpperCase();
    const rawPctVal = obj.Biaya_Admin_Pct ?? obj.adminPercent;
    const rawFlatOrAny =
      obj.Biaya_Admin ?? obj.Admin_Fee ?? obj["Biaya Layanan Admin"] ?? obj.adminFlat;

    const rawStr = String(rawPctVal ?? rawFlatOrAny ?? "").trim();
    const pctNum =
      rawPctVal !== undefined && rawPctVal !== null && String(rawPctVal).trim() !== ""
        ? parseFloat(String(rawPctVal).replace(/[^0-9.]/g, ""))
        : NaN;

    if (Number.isFinite(pctNum) && pctNum > 0) {
      return {
        adminType: "PERCENT",
        adminPercent: pctNum,
        adminFlat: 0,
        numericValue: pctNum,
      };
    }

    if (rawFlatOrAny !== undefined && rawFlatOrAny !== null && String(rawFlatOrAny).trim() !== "") {
      return resolveBnplAdminMeta(
        explicitType === "PERCENT" ? `${rawFlatOrAny}%` : rawFlatOrAny
      );
    }

    if (rawStr.includes("%")) {
      const parsed = parseFloat(rawStr.replace(/[^0-9.]/g, ""));
      if (Number.isFinite(parsed) && parsed > 0) {
        return {
          adminType: "PERCENT",
          adminPercent: parsed,
          adminFlat: 0,
          numericValue: parsed,
        };
      }
    }

    return { adminType: "FREE", adminPercent: 0, adminFlat: 0, numericValue: 0 };
  }

  if (typeof rawInput === "number") {
    if (!Number.isFinite(rawInput) || rawInput <= 0) {
      return { adminType: "FREE", adminPercent: 0, adminFlat: 0, numericValue: 0 };
    }
    if (rawInput <= 100) {
      return {
        adminType: "PERCENT",
        adminPercent: rawInput,
        adminFlat: 0,
        numericValue: rawInput,
      };
    }
    const flat = Math.round(rawInput);
    return { adminType: "FIXED", adminPercent: 0, adminFlat: flat, numericValue: flat };
  }

  const str = String(rawInput).trim();
  if (!str || str === "-" || /^gratis|bebas/i.test(str)) {
    return { adminType: "FREE", adminPercent: 0, adminFlat: 0, numericValue: 0 };
  }

  const hasPercent = str.includes("%");
  const hasCurrencyHint = /rp|idr/i.test(str);
  const cleanedDecimal = str.replace(/[^0-9.,-]/g, "");

  let parsedNum = 0;
  if (hasPercent) {
    parsedNum = parseFloat(str.replace(/,/g, ".").replace(/[^0-9.]/g, "")) || 0;
    if (parsedNum <= 0) {
      return { adminType: "FREE", adminPercent: 0, adminFlat: 0, numericValue: 0 };
    }
    return {
      adminType: "PERCENT",
      adminPercent: parsedNum,
      adminFlat: 0,
      numericValue: parsedNum,
    };
  }

  // Handle thousand separators like Rp499,000 or Rp 50.000
  const normalizedCurrency = cleanedDecimal.replace(/[.,](?=\d{3}(\D|$))/g, "");
  parsedNum = parseFloat(normalizedCurrency.replace(",", ".")) || 0;

  if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
    return { adminType: "FREE", adminPercent: 0, adminFlat: 0, numericValue: 0 };
  }

  if (!hasCurrencyHint && parsedNum > 0 && parsedNum <= 100) {
    return {
      adminType: "PERCENT",
      adminPercent: parsedNum,
      adminFlat: 0,
      numericValue: parsedNum,
    };
  }

  const flat = Math.round(parsedNum);
  return { adminType: "FIXED", adminPercent: 0, adminFlat: flat, numericValue: flat };
}

function formatCleanPercent(pct: number): string {
  const rounded = Math.round(pct * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}%`;
}

/**
 * Helper tunggal format label biaya admin BNPL untuk mobile, tablet, & desktop.
 * Tidak akan pernah menampilkan "Admin Rp 1" atau "Admin Rp 7" untuk nilai persentase.
 */
export function formatBnplAdminLabel(
  rawAdmin: unknown,
  options?: { includePrefix?: boolean; zeroLabel?: string }
): string {
  const includePrefix = options?.includePrefix !== false;
  const zeroLabel = options?.zeroLabel || "Bebas Admin";
  const meta = resolveBnplAdminMeta(rawAdmin);

  if (meta.adminType === "FREE") {
    return zeroLabel;
  }

  if (meta.adminType === "PERCENT") {
    const pctStr = formatCleanPercent(meta.adminPercent);
    return includePrefix ? `Admin ${pctStr}` : pctStr;
  }

  const idrStr = `Rp ${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(meta.adminFlat)}`;
  return includePrefix ? `Admin ${idrStr}` : idrStr;
}

export function computeBnplMonthlyInstallment(params: {
  financedAmount: number;
  tenor: number;
  entry?: Record<string, any> | null;
}): number {
  const { financedAmount, tenor, entry } = params;
  if (tenor <= 0) return financedAmount;
  const rawRate = entry?.Bunga_Bulanan_Pct ?? entry?.Bunga_Persen;
  const ratePct =
    rawRate !== undefined && rawRate !== null && rawRate !== ""
      ? Number(rawRate)
      : 1.99;
  const rate = (Number.isFinite(ratePct) ? ratePct : 1.99) / 100;
  const adminMeta = resolveBnplAdminMeta(entry);
  const admin =
    adminMeta.adminType === "PERCENT"
      ? financedAmount * (adminMeta.adminPercent / 100)
      : adminMeta.adminType === "FIXED"
      ? adminMeta.adminFlat
      : 0;
  return (financedAmount * (1 + rate * tenor) + admin) / tenor;
}

export function stripBnplPartnerTenorSuffix(rawName: string): string {
  const cleaned = String(rawName || "")
    .replace(
      /\s*\(\s*\d+(?:\s*[,\/-]\s*\d+)*\s*(?:bln|bulan|mo|mos|month|months)\s*\)\s*$/i,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || String(rawName || "").trim();
}

function extractTenorList(entry: Record<string, any>, rawName: string): number[] {
  const rawList = Array.isArray(entry?.Tenor_Tersedia)
    ? entry.Tenor_Tersedia.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
    : [];
  if (rawList.length > 0) {
    return Array.from(new Set<number>(rawList)).sort((a, b) => a - b);
  }
  const suffixMatch = String(rawName || "").match(
    /\(\s*(\d+(?:\s*[,\/-]\s*\d+)*)\s*(?:bln|bulan|mo|mos|month|months)\s*\)\s*$/i
  );
  if (suffixMatch) {
    const nums = (suffixMatch[1].match(/\d+/g) || [])
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length > 0) {
      return Array.from(new Set<number>(nums)).sort((a, b) => a - b);
    }
  }
  return [3, 6, 12];
}

export function groupBnplProvidersByPartner<T extends Record<string, any>>(
  providers: T[]
): BnplPartnerGroup<T>[] {
  if (!Array.isArray(providers) || providers.length === 0) return [];

  const groups: BnplPartnerGroup<T>[] = [];
  const byKey = new Map<string, BnplPartnerGroup<T>>();
  const usedIds = new Set<string>();

  providers.forEach((p, idx) => {
    if (!p || typeof p !== "object") return;
    const rawName = String(p.Nama_Provider || p.Provider || p.BNPL_ID || `BNPL-${idx + 1}`).trim();
    const partnerName = stripBnplPartnerTenorSuffix(rawName) || rawName;
    const partnerKey = partnerName.toUpperCase();
    const tenors = extractTenorList(p, rawName);
    const adminMeta = resolveBnplAdminMeta(p);
    const promoLabel = String(p.Nama_Promo || p.Benefit || "Reguler").trim();

    const candidateRawId = String(p.BNPL_ID || "").trim();
    const isGenericOrColliding =
      !candidateRawId ||
      candidateRawId.toUpperCase() === partnerKey ||
      candidateRawId.toUpperCase() === promoLabel.toUpperCase() ||
      usedIds.has(candidateRawId);

    let entryId = isGenericOrColliding
      ? buildBnplProgramId({
          provider: partnerName,
          programName: promoLabel,
          tenors,
          adminFee: adminMeta.adminFlat,
          adminPct: adminMeta.adminPercent,
          rowIndex: idx,
        })
      : candidateRawId;

    if (usedIds.has(entryId)) {
      entryId = `${entryId}-${idx}`;
    }
    usedIds.add(entryId);

    let group = byKey.get(partnerKey);
    if (!group) {
      group = {
        partnerKey,
        partnerName,
        representativeId: entryId,
        availableTenors: [],
        items: [],
      };
      byKey.set(partnerKey, group);
      groups.push(group);
    }

    group.items.push({ id: entryId, entry: p, tenors });
    const mergedTenors = new Set([...group.availableTenors, ...tenors]);
    group.availableTenors = Array.from(mergedTenors).sort((a, b) => a - b);
  });

  return groups;
}

export function resolveBnplSelection<T extends Record<string, any>>(
  providers: T[],
  selectedBnplId: string | undefined,
  requestedTenor: number
): ResolvedBnplSelection<T> {
  const groups = groupBnplProvidersByPartner(providers);
  if (groups.length === 0) {
    return {
      groups: [],
      activeGroup: null,
      partnerPromoOptions: [],
      filteredPromoOptions: [],
      selectedEntry: undefined,
      selectedEntryId: "",
      availableTenors: [3, 6, 12],
      effectiveTenor: requestedTenor || 3,
    };
  }

  const target = String(selectedBnplId || "").trim();
  const targetUpper = target.toUpperCase();

  const activeGroup =
    groups.find(
      (g) =>
        g.partnerKey === targetUpper ||
        g.representativeId === target ||
        g.items.some((item) => item.id === target || item.id.toUpperCase() === targetUpper)
    ) || groups[0];

  const availableTenors =
    activeGroup.availableTenors.length > 0 ? activeGroup.availableTenors : [3, 6, 12];
  const explicitTargetItem = activeGroup.items.find(
    (item) => item.id === target || item.id.toUpperCase() === targetUpper
  );

  // If user selected a provider key (or switched provider whose tenors don't include requestedTenor),
  // default cleanly to explicit item's first tenor or provider's first available tenor
  const effectiveTenor = availableTenors.includes(requestedTenor)
    ? requestedTenor
    : explicitTargetItem?.tenors[0] || availableTenors[0] || requestedTenor;

  const matchingForTenor = activeGroup.items.filter((item) =>
    item.tenors.includes(effectiveTenor)
  );
  const filteredPromoOptions =
    matchingForTenor.length > 0 ? matchingForTenor : activeGroup.items;

  let selectedItem: BnplPartnerEntryItem<T> | undefined;
  if (matchingForTenor.length > 0) {
    selectedItem = [...matchingForTenor].sort((a, b) => {
      const aExact = a.id === target || a.id.toUpperCase() === targetUpper ? 0 : 1;
      const bExact = b.id === target || b.id.toUpperCase() === targetUpper ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      if (a.tenors.length !== b.tenors.length) return a.tenors.length - b.tenors.length;
      return 0;
    })[0];
  } else {
    selectedItem = explicitTargetItem || activeGroup.items[0];
  }

  return {
    groups,
    activeGroup,
    partnerPromoOptions: activeGroup.items,
    filteredPromoOptions,
    selectedEntry: selectedItem?.entry,
    selectedEntryId: selectedItem?.id || activeGroup.representativeId,
    availableTenors,
    effectiveTenor,
  };
}
