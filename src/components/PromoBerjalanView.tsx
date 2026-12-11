"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Headphones,
  Landmark,
  RotateCcw,
  Smartphone,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import type { ActivePromoRule, PromoCcBnplTable, PromoScope } from "@/types/ascg";
import {
  resolvePromoUnitDetails,
  type PromoCatalogAccessory,
  type PromoCatalogDevice,
} from "@/lib/promoUnitResolver";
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
}

type PromoSubTab = PromoScope | "CC_BNPL";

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

export default function PromoBerjalanView({
  activePromos,
  ccBnplTable,
  devices = [],
  accessories = [],
  onTogglePromo,
  onOpenUploadPromo,
  onClearPromos,
}: PromoBerjalanViewProps) {
  const [selectedScope, setSelectedScope] = useState<PromoSubTab>("Device");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBankBnpl, setSelectedBankBnpl] = useState("Semua");
  const [selectedTenor, setSelectedTenor] = useState("Semua");
  const [confirmClear, setConfirmClear] = useState(false);
  const [expandedPromoIds, setExpandedPromoIds] = useState<Record<string, boolean>>({});

  const toggleExpandedPromo = (id: string) => {
    setExpandedPromoIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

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

  const filteredCcRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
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
  }, [ccRows, ccPartnerColIdx, ccTenorColIdx, selectedBankBnpl, selectedTenor, searchQuery]);

  const counts = useMemo<Record<PromoSubTab, number>>(
    () => ({
      Device: activePromos.filter((p) => p.scope === "Device").length,
      Accessory: activePromos.filter((p) => p.scope === "Accessory").length,
      VAS: activePromos.filter((p) => p.scope === "VAS" || p.scope === "Provider").length,
      Provider: 0,
      CC_BNPL: ccRows.length,
    }),
    [activePromos, ccRows.length]
  );

  const scopedPromos = useMemo(() => {
    if (selectedScope === "CC_BNPL") return [];
    const base = activePromos.filter((p) =>
      selectedScope === "VAS"
        ? p.scope === "VAS" || p.scope === "Provider"
        : p.scope === selectedScope
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((p) =>
      [
        p.code,
        p.title,
        p.periodLabel,
        p.targetLob || "",
        p.providerName || "",
        ...p.targetSkus,
        ...p.targetKeywords,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [activePromos, selectedScope, searchQuery]);

  const formatBenefit = (rule: ActivePromoRule) => {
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
  };

  const hasCcFilters =
    selectedBankBnpl !== "Semua" || selectedTenor !== "Semua" || searchQuery.trim() !== "";

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header */}
      <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
          <button
            type="button"
            onClick={() => onOpenUploadPromo("PROMO")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 sm:py-2 text-xs font-bold text-white shadow-sm transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Promo Device &amp; Acc
          </button>

          <button
            type="button"
            onClick={() => onOpenUploadPromo("PROMO_VAS")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 sm:py-2 text-xs font-bold text-white shadow-sm transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Promo VAS
          </button>

          {!confirmClear ? (
            <button
              type="button"
              disabled={activePromos.length === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 px-3 py-1.5 sm:py-2 text-xs font-bold text-rose-700 transition"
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

      {/* 4 Scope Switcher Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {SCOPE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = selectedScope === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSelectedScope(tab.id);
                setSearchQuery("");
                setSelectedBankBnpl("Semua");
                setSelectedTenor("Semua");
              }}
              className={`rounded-xl border p-3 text-left transition ${
                active
                  ? "border-blue-600 bg-blue-50/70 shadow-sm dark:bg-blue-950/30"
                  : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                  <Icon className={`w-4 h-4 ${active ? "text-blue-600" : "text-slate-500"}`} />
                  {tab.label}
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                    active ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {counts[tab.id]}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {tab.desc}
              </p>
            </button>
          );
        })}
      </div>

      {selectedScope === "CC_BNPL" ? (
        <div className="space-y-3" data-testid="promo-cc-bnpl-section">
          {/* Filter Bar for CC & BNPL */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-2.5">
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
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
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
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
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
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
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
              <span>
                Menampilkan{" "}
                <strong className="text-slate-800 dark:text-slate-200">
                  {filteredCcRows.length}
                </strong>{" "}
                dari {ccRows.length} skema dari tab <strong>11 Promo CC BNPL</strong>
              </span>
              {hasCcFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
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

          {ccHeaders.length === 0 || filteredCcRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 dark:border-slate-700 dark:bg-slate-900/40">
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
                {filteredCcRows.map((row, rIdx) => (
                  <div
                    key={`cc-mob-${rIdx}-${row[0] || rIdx}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 space-y-2"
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
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      {ccHeaders.map((header, idx) => (
                        <th
                          key={`cc-hdr-${idx}`}
                          className="px-3 py-2.5 font-extrabold whitespace-nowrap"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {filteredCcRows.map((row, rIdx) => (
                      <tr
                        key={`cc-row-${rIdx}`}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        {ccHeaders.map((_, cIdx) => {
                          const cell = row[cIdx] || "-";
                          const isIdCol = cIdx === 0;
                          return (
                            <td
                              key={`cc-cell-${rIdx}-${cIdx}`}
                              className={`px-3 py-2.5 align-top ${
                                isIdCol
                                  ? "font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap"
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
            </>
          )}
        </div>
      ) : (
        <>
          {/* Quick Search */}
          {activePromos.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Cari kode promo, nama program, atau SKU di segmen ${selectedScope}...`}
                className="w-full sm:max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
              <span className="text-[11px] text-slate-500 shrink-0">
                Menampilkan {scopedPromos.length} aturan
              </span>
            </div>
          )}

          {/* Promo Cards */}
          {scopedPromos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 dark:border-slate-700 dark:bg-slate-900/40">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {searchQuery.trim()
                  ? `Tidak ditemukan promo yang cocok dengan "${searchQuery}" di kategori ${selectedScope === "VAS" ? "Promo VAS" : selectedScope}.`
                  : `Belum ada aturan promo aktif di kategori ${selectedScope === "VAS" ? "Promo VAS (Qoala & Operator)" : selectedScope}.`}
              </p>
              <p className="text-xs text-slate-500">
                Klik {selectedScope === "VAS" ? '"Upload Promo VAS"' : '"Upload Promo Device & Acc"'} untuk mengunggah daftar promo terbaru.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-3">
              {scopedPromos.map((rule) => {
                const isUnitScoped = rule.scope === "Device" || rule.scope === "Accessory";
                const resolvedUnits = isUnitScoped
                  ? resolvePromoUnitDetails(rule, { devices, accessories })
                  : [];
                const isExpanded = Boolean(expandedPromoIds[rule.id]);
                const visibleSkus = rule.targetSkus.slice(0, 10);
                const extraSkus = Math.max(0, rule.targetSkus.length - visibleSkus.length);
                const visibleKeywords = rule.targetKeywords.slice(0, 6);
                const extraKeywords = Math.max(0, rule.targetKeywords.length - visibleKeywords.length);

                return (
                  <div
                    key={rule.id}
                    data-testid={`promo-card-${rule.id}`}
                    className={`rounded-xl border p-3.5 sm:p-4 transition ${
                      rule.isActive
                        ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60"
                        : "border-slate-200 bg-slate-50 opacity-65 dark:border-slate-800 dark:bg-slate-900/30"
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
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {rule.title}
                        </h4>
                      </div>

                      <button
                        type="button"
                        onClick={() => onTogglePromo(rule.id)}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                          rule.isActive
                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                            : "bg-slate-200 text-slate-600 hover:bg-slate-300"
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {rule.isActive ? "Aktif" : "Nonaktif"}
                      </button>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 border border-slate-100 dark:bg-slate-800/50 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-blue-700 dark:text-blue-400">
                          {formatBenefit(rule)}
                        </span>
                        {isUnitScoped && resolvedUnits.length > 0 && (
                          <button
                            type="button"
                            data-testid={`promo-detail-toggle-${rule.id}`}
                            onClick={() => toggleExpandedPromo(rule.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-300 dark:hover:bg-blue-950/50 transition"
                          >
                            <span>{isExpanded ? "Sembunyikan" : "Selengkapnya…"}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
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

                    {/* Detail Unit Promo bergaya SOH saat "Selengkapnya…" dibuka (khusus Device & Accessory) */}
                    {isUnitScoped && isExpanded && resolvedUnits.length > 0 && (
                      <div
                        data-testid={`promo-detail-table-${rule.id}`}
                        className="mt-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60"
                      >
                        <table className="w-full text-sm">
                          <thead className="bg-slate-100 text-left text-xs uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                            <tr>
                              <th className="p-2.5">SKU</th>
                              <th className="p-2.5">Tipe &amp; Produk</th>
                            </tr>
                          </thead>
                          <tbody>
                            {resolvedUnits.map((unitRow) => (
                              <tr
                                key={unitRow.key}
                                className="border-t border-slate-200 hover:bg-slate-50/80 dark:border-slate-800"
                              >
                                <td className="p-2.5 font-mono text-xs whitespace-nowrap">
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
                                      {unitRow.unitPrice > 0
                                        ? ` • ${formatRupiah(unitRow.unitPrice)}`
                                        : ""}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Segmen VAS tetap menampilkan badge SKU/keyword */}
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
                            className="rounded border border-blue-200 bg-blue-50/70 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
                          >
                            {kw}
                          </span>
                        ))}
                        {extraKeywords > 0 && (
                          <span className="rounded border border-blue-200 bg-blue-50/50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600">
                            +{extraKeywords} item lainnya
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
