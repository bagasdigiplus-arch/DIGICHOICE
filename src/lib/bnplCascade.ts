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
  selectedEntry: T | undefined;
  selectedEntryId: string;
  availableTenors: number[];
  effectiveTenor: number;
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

  providers.forEach((p, idx) => {
    if (!p || typeof p !== "object") return;
    const rawName = String(p.Nama_Provider || p.Provider || p.BNPL_ID || `BNPL-${idx + 1}`).trim();
    const partnerName = stripBnplPartnerTenorSuffix(rawName) || rawName;
    const partnerKey = partnerName.toUpperCase();
    const entryId = String(p.BNPL_ID || p.Nama_Provider || idx);
    const tenors = extractTenorList(p, rawName);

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
  const effectiveTenor = availableTenors.includes(requestedTenor)
    ? requestedTenor
    : explicitTargetItem?.tenors[0] || availableTenors[0] || requestedTenor;

  const matchingForTenor = activeGroup.items.filter((item) =>
    item.tenors.includes(effectiveTenor)
  );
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
    selectedEntry: selectedItem?.entry,
    selectedEntryId: selectedItem?.id || activeGroup.representativeId,
    availableTenors,
    effectiveTenor,
  };
}
