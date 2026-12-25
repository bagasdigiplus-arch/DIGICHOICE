"use client";

import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  Headphones,
  Landmark,
  Layers,
  List,
  RotateCcw,
  Smartphone,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import type { ActivePromoRule, PromoCcBnplTable } from "@/types/ascg";
import {
  resolvePromoUnitDetails,
  type PromoCatalogAccessory,
  type PromoCatalogDevice,
} from "@/lib/promoUnitResolver";
import {
  filterPromoRulesBySearch,
  groupPromoRulesByProgram,
  paginateList,
  type PromoProgramGroup,
  type PromoViewMode,
} from "@/lib/promoListPerformance";
import { formatRupiah } from "@/utils/formatters";
import CopyableSku from "./CopyableSku";

interface PromoBerjalanViewProps {
  activePromos: ActivePromoRule[];
  ccBnplTable?: PromoCcBnplTable;
  devices?: PromoCatalogDevice[];
  accessories?: PromoCatalogAccessory[];
  onTogglePromo: (id: string) => void;
  onOpenUploadPromo: (preset?: "PROMO" | "PROMO_VAS" | "BNPL") => void;
  onClearPromos: () => void;
  selectedScope?: PromoSubTab;
  onSelectedScopeChange?: (scope: PromoSubTab) => void;
  hideInternalTabs?: boolean;
  hideUploadButtons?: boolean;
}

type PromoSubTab = "Device" | "Accessory" | "VAS" | "CC_BNPL";
type PageSizeOption = 24 | 48 | 100;

const PAGE_SIZE_OPTIONS: readonly PageSizeOption[] = [24, 48, 100];
const GROUP_CHILDREN_STEP = 20;

const SCOPE_TABS: {
  id: PromoSubTab;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: "Device",
    label: "Promo Device / Unit",
    desc: "Cashback & potongan unit Apple aktif (iPhone, MacBook, iPad, Watch)",
    icon: Smartphone,
  },
  {
    id: "Accessory",
    label: "Promo Aksesoris & PWP",
    desc: "Terdeteksi otomatis di Essential Bundling & Simulator saat dibundling device",
    icon: Headphones,
  },
  {
    id: "VAS",
    label: "Promo VAS",
    desc: "Promo Value Added Services: Proteksi Qoala & Operator Telkomsel, Indosat, XL",
    icon: CreditCard,
  },
  {
    id: "CC_BNPL",
    label: "CC & BNPL",
    desc: "Program Kartu Kredit Bank & BNPL / PayLater dari tab 11 Promo CC BNPL",
    icon: Landmark,
  },
];

function extractTenorTokens(rawValue: string): string[] {
  const clean = String(rawValue || "").trim();
  if (!clean) return [];
  const nums = clean.match(/\d+/g);
  if (nums && nums.length > 0) {
    return Array.from(new Set(nums.map((n) => `${Number(n)} Bulan`)));
  }
  return [clean];
}

function formatBenefit(rule: ActivePromoRule): string {
  if (rule.discountType === "FREE_GIFT") {
    return rule.notes
      ? `Free Gift / Gratis (${rule.notes.slice(0, 60)})`
      : "Free Gift / Bonus Item Gratis";
  }
  if (rule.discountType === "PERCENT") {
    return `Diskon ${rule.discountValue}%`;
  }
  if (rule.discountType === "PROMO_PRICE") {
    return `Harga Khusus ${formatRupiah(rule.discountValue)}`;
  }
  return `Potongan ${formatRupiah(rule.discountValue)}`;
}

interface PromoRuleCardProps {
  rule: ActivePromoRule;
  devices: PromoCatalogDevice[];
  accessories: PromoCatalogAccessory[];
  onTogglePromo: (id: string) => void;
}

const PromoRuleCard = memo(function PromoRuleCard({
  rule,
  devices,
  accessories,
  onTogglePromo,
}: PromoRuleCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const isUnitScoped = rule.scope === "Device" || rule.scope === "Accessory";
  const hasUnitTargets =
    isUnitScoped &&
    ((Array.isArray(rule.targetSkus) && rule.targetSkus.some((s) => Boolean(String(s || "").trim()))) ||
      (Array.isArray(rule.targetKeywords) &&
        rule.targetKeywords.some((k) => Boolean(String(k || "").trim()))));

  // Lazy-resolve unit details ONLY when the user expands "Selengkapnya…" on this single card
  const resolvedUnits = useMemo(() => {
    if (!isExpanded || !isUnitScoped) return [];
    return resolvePromoUnitDetails(rule, { devices, accessories });
  }, [isExpanded, isUnitScoped, rule, devices, accessories]);

  const visibleSkus = useMemo(
    () => (Array.isArray(rule.targetSkus) ? rule.targetSkus.slice(0, 10) : []),
    [rule.targetSkus]
  );
  const extraSkus = Math.max(0, (rule.targetSkus?.length || 0) - visibleSkus.length);
  const visibleKeywords = useMemo(
    () => (Array.isArray(rule.targetKeywords) ? rule.targetKeywords.slice(0, 6) : []),
    [rule.targetKeywords]
  );
  const extraKeywords = Math.max(0, (rule.targetKeywords?.length || 0) - visibleKeywords.length);

  return (
    <div
      data-testid={`promo-card-${rule.id}`}
      className={`rounded-xl border p-3.5 sm:p-4 ${
        rule.isActive
          ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          : "border-slate-200 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-900/50"
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {rule.code}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                rule.promoType === "PWP"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-blue-100 text-blue-800"
              }`}
            >
              {rule.promoType}
            </span>
            {rule.requiredWithDevice && (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                {rule.requiredDeviceSkus && rule.requiredDeviceSkus.length > 0
                  ? `Pairing ${rule.requiredDeviceSkus.length} Unit Apple`
                  : "Bundling Unit Apple"}
              </span>
            )}
            {rule.periodLabel && (
              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                {rule.periodLabel}
              </span>
            )}
          </div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{rule.title}</h4>
        </div>

        <button
          type="button"
          onClick={() => onTogglePromo(rule.id)}
          className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
            rule.isActive
              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
              : "bg-slate-200 text-slate-600 hover:bg-slate-300"
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {rule.isActive ? "Aktif" : "Nonaktif"}
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 border border-slate-100 dark:bg-slate-800/60 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold text-blue-700 dark:text-blue-400">
            {formatBenefit(rule)}
          </span>
          {hasUnitTargets && (
            <button
              type="button"
              data-testid={`promo-detail-toggle-${rule.id}`}
              onClick={() => setIsExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-300 dark:hover:bg-blue-950/50"
            >
              <span>{isExpanded ? "Sembunyikan" : "Selengkapnya…"}</span>
              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
        </div>
        <span className="text-[11px] text-slate-500">
          {rule.minTransaction > 0
            ? `Min. Belanja ${formatRupiah(rule.minTransaction)}`
            : "Tanpa Minimal Transaksi"}
        </span>
      </div>

      {rule.notes && (
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {rule.notes}
        </p>
      )}

      {isUnitScoped && isExpanded && (
        <div
          data-testid={`promo-detail-table-${rule.id}`}
          className="mt-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          {resolvedUnits.length === 0 ? (
            <div className="p-3 text-xs text-slate-500">
              Tidak ada detail SKU spesifik pada aturan promo ini.
            </div>
          ) : (
            <>
              <div className="sm:hidden px-2.5 py-1 text-[10px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-end">
                <span>Geser tabel →</span>
              </div>
              <table className="w-full min-w-[380px] text-sm">
                <thead className="bg-slate-100 text-left text-xs uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  <tr>
                    <th className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-900 p-2.5 shadow-[1px_0_0_rgba(148,163,184,0.25)]">SKU</th>
                    <th className="p-2.5">Tipe &amp; Produk</th>
                  </tr>
                </thead>
                <tbody>
                  {resolvedUnits.map((unitRow) => (
                    <tr
                      key={unitRow.key}
                      className="border-t border-slate-200 hover:bg-slate-50 dark:border-slate-800"
                    >
                      <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 p-2.5 font-mono text-xs whitespace-nowrap shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                        {unitRow.sku && unitRow.sku !== "—" ? (
                          <CopyableSku sku={unitRow.sku} className="text-xs" />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    <td className="p-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            unitRow.itemType === "Device"
                              ? "bg-blue-50 text-blue-700"
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {unitRow.itemType}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {unitRow.productName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>
                          {unitRow.categoryLabel}
                          {unitRow.unitPrice > 0 ? ` • ${formatRupiah(unitRow.unitPrice)}` : ""}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </>
          )}
        </div>
      )}

      {!isUnitScoped && (rule.targetSkus.length > 0 || rule.targetKeywords.length > 0) && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {visibleSkus.map((sku) => (
            <CopyableSku
              key={sku}
              sku={sku}
              className="border border-slate-200 dark:border-slate-700 text-[10px]"
            />
          ))}
          {extraSkus > 0 && (
            <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
              +{extraSkus} SKU lainnya
            </span>
          )}
          {visibleKeywords.map((kw) => (
            <span
              key={kw}
              className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
            >
              {kw}
            </span>
          ))}
          {extraKeywords > 0 && (
            <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600">
              +{extraKeywords} item lainnya
            </span>
          )}
        </div>
      )}
    </div>
  );
});

interface PromoGroupCardProps {
  group: PromoProgramGroup;
  onTogglePromo: (id: string) => void;
}

const PromoGroupCard = memo(function PromoGroupCard({
  group,
  onTogglePromo,
}: PromoGroupCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(GROUP_CHILDREN_STEP);

  const visibleRules = useMemo(() => {
    if (!isOpen) return [];
    return group.rules.slice(0, visibleCount);
  }, [isOpen, group.rules, visibleCount]);

  const remainingRules = Math.max(0, group.rules.length - visibleRules.length);

  return (
    <div
      data-testid={`promo-group-card-${group.code}`}
      className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {group.code}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                group.promoType === "PWP"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-blue-100 text-blue-800"
              }`}
            >
              {group.promoType}
            </span>
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 tabular-nums">
              {group.activeCount}/{group.ruleCount} aktif
            </span>
            {group.periodLabel && (
              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                {group.periodLabel}
              </span>
            )}
          </div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{group.title}</h4>
          <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
            {group.ruleCount.toLocaleString("id-ID")} aturan
            {group.totalUniqueSkus > 0
              ? ` (${group.totalUniqueSkus.toLocaleString("id-ID")} SKU)`
              : ""}{" "}
            • {group.benefitSummary}
          </p>
        </div>

        <button
          type="button"
          data-testid={`promo-group-toggle-${group.code}`}
          onClick={() => {
            setIsOpen((prev) => {
              if (prev) setVisibleCount(GROUP_CHILDREN_STEP);
              return !prev;
            });
          }}
          className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
        >
          <span>{isOpen ? "Tutup Daftar" : `Lihat Daftar (${group.ruleCount})`}</span>
          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {isOpen && (
        <div
          data-testid={`promo-group-list-${group.code}`}
          className="mt-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 divide-y divide-slate-200 dark:divide-slate-800"
        >
          {visibleRules.map((rule) => (
            <div
              key={rule.id}
              className="p-2.5 sm:px-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {rule.targetSkus.slice(0, 3).map((sku) => (
                    <CopyableSku key={sku} sku={sku} className="text-[11px]" />
                  ))}
                  {rule.targetSkus.length > 3 && (
                    <span className="text-[10px] font-semibold text-slate-500">
                      +{rule.targetSkus.length - 3} SKU
                    </span>
                  )}
                  <span className="font-bold text-blue-700 dark:text-blue-400">
                    {formatBenefit(rule)}
                  </span>
                </div>
                {(rule.targetKeywords.length > 0 || rule.notes) && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    {rule.targetKeywords.slice(0, 3).join(", ") || rule.notes}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => onTogglePromo(rule.id)}
                className={`shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                  rule.isActive
                    ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                    : "bg-slate-200 text-slate-600 hover:bg-slate-300"
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {rule.isActive ? "Aktif" : "Nonaktif"}
              </button>
            </div>
          ))}

          {remainingRules > 0 && (
            <div className="p-2.5 text-center bg-white dark:bg-slate-900 rounded-b-xl">
              <button
                type="button"
                data-testid={`promo-group-load-more-${group.code}`}
                onClick={() => setVisibleCount((prev) => prev + GROUP_CHILDREN_STEP)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500"
              >
                Muat {Math.min(GROUP_CHILDREN_STEP, remainingRules)} Lagi (sisa {remainingRules})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export default function PromoBerjalanView({
  activePromos,
  ccBnplTable,
  devices = [],
  accessories = [],
  onTogglePromo,
  onOpenUploadPromo,
  onClearPromos,
  selectedScope: controlledSelectedScope,
  onSelectedScopeChange,
  hideInternalTabs = false,
  hideUploadButtons = false,
}: PromoBerjalanViewProps) {
  const [internalSelectedScope, setInternalSelectedScope] = useState<PromoSubTab>("Device");
  const selectedScope = controlledSelectedScope ?? internalSelectedScope;
  const setSelectedScope = (nextScope: PromoSubTab) => {
    if (controlledSelectedScope === undefined) setInternalSelectedScope(nextScope);
    onSelectedScopeChange?.(nextScope);
  };
  const [viewMode, setViewMode] = useState<PromoViewMode>("ALL_ROWS");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedBankBnpl, setSelectedBankBnpl] = useState("Semua");
  const [selectedTenor, setSelectedTenor] = useState("Semua");
  const [confirmClear, setConfirmClear] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(24);
  const [extraVisible, setExtraVisible] = useState(0);

  // Debounce pencarian 250ms agar mengetik tidak memicu filter ulang di setiap karakter
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Reset otomatis ke Halaman 1 setiap kali segmen, pencarian, mode tampilan, atau ukuran halaman berubah
  useEffect(() => {
    setCurrentPage(1);
    setExtraVisible(0);
  }, [selectedScope, debouncedSearch, selectedBankBnpl, selectedTenor, viewMode, pageSize]);

  const stableTogglePromo = useCallback(
    (id: string) => {
      onTogglePromo(id);
    },
    [onTogglePromo]
  );

  const ccHeaders = useMemo(
    () => (Array.isArray(ccBnplTable?.headers) ? ccBnplTable.headers : []),
    [ccBnplTable]
  );
  const ccRows = useMemo(
    () => (Array.isArray(ccBnplTable?.rows) ? ccBnplTable.rows : []),
    [ccBnplTable]
  );

  const ccPartnerColIdx = useMemo(() => {
    const idx = ccHeaders.findIndex((h) =>
      /provider\s*partner|nama\s*provider|nama\s*bank|\bbank\b|\bprovider\b/i.test(h)
    );
    return idx >= 0 ? idx : ccHeaders.length > 2 ? 2 : -1;
  }, [ccHeaders]);

  const ccTenorColIdx = useMemo(() => {
    const idx = ccHeaders.findIndex((h) => /tenor/i.test(h));
    return idx >= 0 ? idx : ccHeaders.length > 3 ? 3 : -1;
  }, [ccHeaders]);

  const bankBnplOptions = useMemo(() => {
    if (ccPartnerColIdx < 0) return [];
    const set = new Set<string>();
    for (const row of ccRows) {
      const val = String(row[ccPartnerColIdx] || "").trim();
      if (val && val !== "-") set.add(val);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [ccRows, ccPartnerColIdx]);

  const tenorOptions = useMemo(() => {
    if (ccTenorColIdx < 0) return [];
    const set = new Set<string>();
    for (const row of ccRows) {
      for (const token of extractTenorTokens(row[ccTenorColIdx] || "")) {
        set.add(token);
      }
    }
    return Array.from(set).sort((a, b) => {
      const na = parseInt(a, 10);
      const nb = parseInt(b, 10);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return a.localeCompare(b, "id");
    });
  }, [ccRows, ccTenorColIdx]);

  // Pengelompokan 4 segmen di-memoize dalam 1 pass
  const segmentedPromos = useMemo(() => {
    const deviceList: ActivePromoRule[] = [];
    const accessoryList: ActivePromoRule[] = [];
    const vasList: ActivePromoRule[] = [];
    for (const p of activePromos) {
      if (p.scope === "Device") deviceList.push(p);
      else if (p.scope === "Accessory") accessoryList.push(p);
      else if (p.scope === "VAS" || p.scope === "Provider") vasList.push(p);
    }
    return {
      Device: deviceList,
      Accessory: accessoryList,
      VAS: vasList,
    };
  }, [activePromos]);

  const counts = useMemo<Record<PromoSubTab, number>>(
    () => ({
      Device: segmentedPromos.Device.length,
      Accessory: segmentedPromos.Accessory.length,
      VAS: segmentedPromos.VAS.length,
      CC_BNPL: ccRows.length,
    }),
    [segmentedPromos, ccRows.length]
  );

  // Filter seluruh 100% aturan pada segmen aktif menggunakan debouncedSearch
  const scopedPromos = useMemo(() => {
    if (selectedScope === "CC_BNPL") return [];
    const bucket =
      selectedScope === "VAS"
        ? segmentedPromos.VAS
        : selectedScope === "Accessory"
        ? segmentedPromos.Accessory
        : segmentedPromos.Device;
    return filterPromoRulesBySearch(bucket, debouncedSearch);
  }, [segmentedPromos, selectedScope, debouncedSearch]);

  const groupedPrograms = useMemo(() => {
    if (selectedScope === "CC_BNPL" || viewMode !== "GROUPED") return [];
    return groupPromoRulesByProgram(scopedPromos);
  }, [scopedPromos, selectedScope, viewMode]);

  const filteredCcRows = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return ccRows.filter((row) => {
      if (selectedBankBnpl !== "Semua" && ccPartnerColIdx >= 0) {
        const val = String(row[ccPartnerColIdx] || "").trim();
        if (val !== selectedBankBnpl) return false;
      }
      if (selectedTenor !== "Semua" && ccTenorColIdx >= 0) {
        const tokens = extractTenorTokens(row[ccTenorColIdx] || "");
        if (!tokens.includes(selectedTenor)) return false;
      }
      if (!q) return true;
      return row.join(" ").toLowerCase().includes(q);
    });
  }, [ccRows, ccPartnerColIdx, ccTenorColIdx, selectedBankBnpl, selectedTenor, debouncedSearch]);

  const paginatedRules = useMemo(
    () => paginateList(scopedPromos, currentPage, pageSize, extraVisible),
    [scopedPromos, currentPage, pageSize, extraVisible]
  );

  const paginatedGroups = useMemo(
    () => paginateList(groupedPrograms, currentPage, pageSize, extraVisible),
    [groupedPrograms, currentPage, pageSize, extraVisible]
  );

  const paginatedCcRows = useMemo(
    () => paginateList(filteredCcRows, currentPage, pageSize, extraVisible),
    [filteredCcRows, currentPage, pageSize, extraVisible]
  );

  const activePagination =
    selectedScope === "CC_BNPL"
      ? paginatedCcRows
      : viewMode === "GROUPED"
      ? paginatedGroups
      : paginatedRules;

  const hasCcFilters =
    selectedBankBnpl !== "Semua" || selectedTenor !== "Semua" || searchQuery.trim() !== "";

  const handleSelectScope = (nextScope: PromoSubTab) => {
    setSelectedScope(nextScope);
    setSearchQuery("");
    setDebouncedSearch("");
    setSelectedBankBnpl("Semua");
    setSelectedTenor("Semua");
    setCurrentPage(1);
    setExtraVisible(0);
  };

  const renderPaginationFooter = () => {
    if (activePagination.totalItems === 0) return null;
    const remainingItems = Math.max(0, activePagination.totalItems - activePagination.endIndex);

    return (
      <div
        data-testid="promo-pagination-bar"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          {remainingItems > 0 && (
            <button
              type="button"
              data-testid="promo-load-more-24-btn"
              onClick={() => setExtraVisible((prev) => prev + 24)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm"
            >
              Tampilkan {Math.min(24, remainingItems)} Lagi
            </button>
          )}
          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span>Per halaman:</span>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <button
                key={size}
                type="button"
                data-testid={`promo-pagesize-${size}`}
                onClick={() => setPageSize(size)}
                className={`rounded-md px-2 py-1 text-xs font-bold border ${
                  pageSize === size
                    ? "border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {size}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          <button
            type="button"
            data-testid="promo-prev-page-btn"
            disabled={activePagination.page <= 1}
            onClick={() => {
              setExtraVisible(0);
              setCurrentPage((p) => Math.max(1, p - 1));
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Sebelumnya
          </button>

          <span
            data-testid="promo-page-indicator"
            className="text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums px-1 whitespace-nowrap"
          >
            Halaman {activePagination.page.toLocaleString("id-ID")} dari{" "}
            {activePagination.totalPages.toLocaleString("id-ID")}
          </span>

          <button
            type="button"
            data-testid="promo-next-page-btn"
            disabled={activePagination.page >= activePagination.totalPages}
            onClick={() => {
              setExtraVisible(0);
              setCurrentPage((p) => Math.min(activePagination.totalPages, p + 1));
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40"
          >
            Berikutnya
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header */}
      <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Tag className="w-4 h-4 text-blue-600" />
            Promo Berjalan Toko (Otomatis di Bundling &amp; Simulator)
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Daftar program promosi aktif terbagi ke 4 segmen (termasuk CC &amp; BNPL dari tab 11 Promo CC BNPL). Sistem otomatis mendeteksi promo PWP serta menghitung potongan di Simulasi Pembayaran.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hideUploadButtons && (
            <>
              <button
                type="button"
                onClick={() => onOpenUploadPromo("PROMO")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 sm:py-2 text-xs font-bold text-white shadow-sm"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Promo Device &amp; Acc
              </button>

              <button
                type="button"
                onClick={() => onOpenUploadPromo("PROMO_VAS")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 sm:py-2 text-xs font-bold text-white shadow-sm"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Promo VAS
              </button>
            </>
          )}

          {!confirmClear ? (
            <button
              type="button"
              disabled={activePromos.length === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 px-3 py-1.5 sm:py-2 text-xs font-bold text-rose-700 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Data Promo
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-xl px-2.5 py-1">
              <span className="text-[11px] font-bold text-rose-700">Hapus semua promo?</span>
              <button
                type="button"
                onClick={() => {
                  onClearPromos();
                  setConfirmClear(false);
                }}
                className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg bg-white border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 4 Scope Switcher Cards — border & ring biru sinkron 100% ke segmen aktif */}
      {!hideInternalTabs && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {SCOPE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = selectedScope === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`promo-scope-tab-${tab.id}`}
                aria-pressed={active}
                data-active={active ? "true" : "false"}
                onClick={() => handleSelectScope(tab.id)}
                className={`rounded-xl p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? "border-2 border-blue-600 ring-2 ring-blue-600/20 bg-blue-50/80 dark:border-blue-500 dark:bg-blue-950/40"
                    : "border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                    <Icon className={`w-4 h-4 ${active ? "text-blue-600 dark:text-blue-400" : "text-slate-500"}`} />
                    {tab.label}
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      active ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    {counts[tab.id].toLocaleString("id-ID")}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {tab.desc}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {selectedScope === "CC_BNPL" ? (
        <div className="space-y-3" data-testid="promo-cc-bnpl-section">
          {/* Filter Bar for CC & BNPL */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <div className="sm:col-span-2">
                <label
                  htmlFor="cc-bnpl-search"
                  className="block text-[10px] font-bold uppercase text-slate-500 mb-1"
                >
                  Cari Promo CC &amp; BNPL
                </label>
                <input
                  id="cc-bnpl-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari Promo ID, Bank, Provider, Voucher, atau Kuota..."
                  className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cc-bnpl-partner-filter"
                  className="block text-[10px] font-bold uppercase text-slate-500 mb-1"
                >
                  Bank / Penyedia BNPL
                </label>
                <select
                  id="cc-bnpl-partner-filter"
                  value={selectedBankBnpl}
                  onChange={(e) => setSelectedBankBnpl(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  <option value="Semua">Semua Bank / BNPL ({bankBnplOptions.length})</option>
                  {bankBnplOptions.map((partner) => (
                    <option key={partner} value={partner}>
                      {partner}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cc-bnpl-tenor-filter"
                  className="block text-[10px] font-bold uppercase text-slate-500 mb-1"
                >
                  Tenor Cicilan
                </label>
                <select
                  id="cc-bnpl-tenor-filter"
                  value={selectedTenor}
                  onChange={(e) => setSelectedTenor(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  <option value="Semua">Semua Tenor ({tenorOptions.length})</option>
                  {tenorOptions.map((tenor) => (
                    <option key={tenor} value={tenor}>
                      {tenor}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span data-testid="promo-result-indicator">
                {paginatedCcRows.totalItems === 0
                  ? "Menampilkan 0 skema"
                  : `Menampilkan ${paginatedCcRows.startIndex.toLocaleString("id-ID")}–${paginatedCcRows.endIndex.toLocaleString("id-ID")} dari ${paginatedCcRows.totalItems.toLocaleString("id-ID")} skema (tab 11 Promo CC BNPL)`}
              </span>
              {hasCcFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedSearch("");
                    setSelectedBankBnpl("Semua");
                    setSelectedTenor("Semua");
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Filter
                </button>
              )}
            </div>
          </div>

          {ccHeaders.length === 0 || paginatedCcRows.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {ccRows.length === 0
                  ? "Belum ada data pada tab 11 Promo CC BNPL."
                  : "Tidak ada skema CC & BNPL yang cocok dengan filter saat ini."}
              </p>
              <p className="text-xs text-slate-500">
                Klik tombol &ldquo;Sync Sheets&rdquo; di Master Pricelist untuk menarik data terbaru dari tab 11 Promo CC BNPL.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Cards View (< md) */}
              <div className="md:hidden space-y-2.5">
                {paginatedCcRows.items.map((row, rIdx) => (
                  <div
                    key={`cc-mob-${paginatedCcRows.startIndex + rIdx}-${row[0] || rIdx}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-mono text-slate-500">{row[0] || "-"}</div>
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                          {ccPartnerColIdx >= 0 ? row[ccPartnerColIdx] || "-" : row[1] || "-"}
                        </div>
                      </div>
                      {ccTenorColIdx >= 0 && row[ccTenorColIdx] && (
                        <span className="rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300 shrink-0">
                          {row[ccTenorColIdx]}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                      {ccHeaders.map((hdr, cIdx) => (
                        <div key={`${rIdx}-mob-c-${cIdx}`} className="min-w-0">
                          <div className="text-[9.5px] font-bold uppercase text-slate-400 truncate">
                            {hdr}
                          </div>
                          <div className="font-semibold text-slate-700 dark:text-slate-200 break-words">
                            {row[cIdx] || "-"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Exact Original Column Order Table (>= md) */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      {ccHeaders.map((header, idx) => (
                        <th
                          key={`cc-hdr-${idx}`}
                          className={`px-3 py-2.5 font-extrabold whitespace-nowrap ${
                            idx === 0
                              ? "sticky left-0 z-10 bg-slate-100 dark:bg-slate-900 shadow-[1px_0_0_rgba(148,163,184,0.25)]"
                              : ""
                          }`}
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {paginatedCcRows.items.map((row, rIdx) => (
                      <tr
                        key={`cc-row-${paginatedCcRows.startIndex + rIdx}`}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        {ccHeaders.map((_, cIdx) => {
                          const cell = row[cIdx] || "-";
                          const isIdCol = cIdx === 0;
                          return (
                            <td
                              key={`cc-cell-${rIdx}-${cIdx}`}
                              className={`px-3 py-2.5 align-top ${
                                isIdCol
                                  ? "sticky left-0 z-10 bg-white dark:bg-slate-900 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap shadow-[1px_0_0_rgba(148,163,184,0.2)]"
                                  : cIdx === ccPartnerColIdx
                                  ? "font-bold text-blue-700 dark:text-blue-400 whitespace-nowrap"
                                  : "text-slate-700 dark:text-slate-300"
                              }`}
                            >
                              {cell}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {renderPaginationFooter()}
            </>
          )}
        </div>
      ) : (
        <>
          {/* Quick Search + Mode Toggle + Paginated Count Indicator */}
          {activePromos.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <input
                  type="text"
                  data-testid="promo-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Cari kode, nama program, atau SKU (${selectedScope})...`}
                  className="w-full sm:max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />

                {/* View Mode Toggle: Semua Baris vs Grup per Program */}
                <div
                  role="group"
                  aria-label="Mode tampilan promo"
                  className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 shrink-0"
                >
                  <button
                    type="button"
                    data-testid="promo-view-all-rows"
                    onClick={() => setViewMode("ALL_ROWS")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                      viewMode === "ALL_ROWS"
                        ? "bg-white text-blue-700 shadow-sm dark:bg-slate-800 dark:text-blue-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    Semua Baris
                  </button>
                  <button
                    type="button"
                    data-testid="promo-view-grouped"
                    onClick={() => setViewMode("GROUPED")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                      viewMode === "GROUPED"
                        ? "bg-white text-blue-700 shadow-sm dark:bg-slate-800 dark:text-blue-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Grup per Program
                  </button>
                </div>
              </div>

              <span
                data-testid="promo-result-indicator"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0 tabular-nums"
              >
                {activePagination.totalItems === 0
                  ? "Menampilkan 0 aturan"
                  : viewMode === "GROUPED"
                  ? `Menampilkan ${activePagination.startIndex.toLocaleString("id-ID")}–${activePagination.endIndex.toLocaleString("id-ID")} dari ${activePagination.totalItems.toLocaleString("id-ID")} program (${scopedPromos.length.toLocaleString("id-ID")} aturan)`
                  : `Menampilkan ${activePagination.startIndex.toLocaleString("id-ID")}–${activePagination.endIndex.toLocaleString("id-ID")} dari ${activePagination.totalItems.toLocaleString("id-ID")} aturan`}
              </span>
            </div>
          )}

          {/* Promo Cards */}
          {scopedPromos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {debouncedSearch.trim()
                  ? `Tidak ditemukan promo yang cocok dengan "${debouncedSearch}" di kategori ${selectedScope === "VAS" ? "Promo VAS" : selectedScope}.`
                  : `Belum ada aturan promo aktif di kategori ${selectedScope === "VAS" ? "Promo VAS (Qoala & Operator)" : selectedScope}.`}
              </p>
              <p className="text-xs text-slate-500">
                {hideUploadButtons
                  ? "Gunakan menu Upload Data di sidebar untuk mengunggah daftar promo terbaru."
                  : `Klik ${selectedScope === "VAS" ? '"Upload Promo VAS"' : '"Upload Promo Device & Acc"'} untuk mengunggah daftar promo terbaru.`}
              </p>
            </div>
          ) : viewMode === "GROUPED" ? (
            <div className="space-y-3">
              <div
                data-testid="promo-grouped-list"
                className="grid grid-cols-1 md:grid-cols-2 items-start gap-3"
              >
                {paginatedGroups.items.map((group) => (
                  <PromoGroupCard
                    key={group.groupKey}
                    group={group}
                    onTogglePromo={stableTogglePromo}
                  />
                ))}
              </div>
              {renderPaginationFooter()}
            </div>
          ) : (
            <div className="space-y-3">
              <div
                data-testid="promo-cards-grid"
                className="grid grid-cols-1 md:grid-cols-2 items-start gap-3"
              >
                {paginatedRules.items.map((rule) => (
                  <PromoRuleCard
                    key={rule.id}
                    rule={rule}
                    devices={devices}
                    accessories={accessories}
                    onTogglePromo={stableTogglePromo}
                  />
                ))}
              </div>
              {renderPaginationFooter()}
            </div>
          )}
        </>
      )}
    </div>
  );
}
