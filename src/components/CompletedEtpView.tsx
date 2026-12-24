"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderCheck,
  FolderOpen,
  Search,
} from "lucide-react";
import type { ActivePromoRule, CartBatch } from "@/types/ascg";
import { resolveEtpItemCodes } from "@/lib/batchCart";
import { resolveBnplSelection } from "@/lib/bnplCascade";
import { detectApplicableCartPromos } from "@/lib/promoEngine";
import { computeTradeInBuybackValue } from "@/lib/tradeInCascade";
import { getCompletedEtpBatches, getEtpChecklistKey } from "@/lib/uiShell";
import { getOperationalDateParts } from "@/lib/wibTime";

interface CompletedEtpViewProps {
  batches: CartBatch[];
  devices?: any[];
  accessories?: any[];
  sohItems?: any[];
  bankPromos?: any[];
  bnplProviders?: any[];
  tradeInDevices?: any[];
  activePromos?: ActivePromoRule[];
  onOpenReadyEtp?: () => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(val || 0)));

function getBatchDateMeta(iso?: string): { dateKey: string; dateLabel: string; timeLabel: string } {
  if (!iso) return { dateKey: "", dateLabel: "-", timeLabel: "-" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { dateKey: "", dateLabel: "-", timeLabel: "-" };
  const parts = getOperationalDateParts(d);
  return {
    dateKey: parts.dateKey,
    dateLabel: parts.dateLabel,
    timeLabel:
      parts.timeLabel ||
      `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")} WIB`,
  };
}

export default function CompletedEtpView({
  batches,
  devices = [],
  accessories = [],
  sohItems = [],
  bankPromos = [],
  bnplProviders = [],
  tradeInDevices = [],
  activePromos = [],
  onOpenReadyEtp,
}: CompletedEtpViewProps) {
  const [expandedBatchIds, setExpandedBatchIds] = useState<Record<string, boolean>>({});
  const [expandedCodesByBatch, setExpandedCodesByBatch] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDateKey, setSelectedDateKey] = useState("ALL");

  const completedBatches = useMemo(() => getCompletedEtpBatches(batches), [batches]);

  const dateOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const batch of completedBatches) {
      const meta = getBatchDateMeta(batch.etpCompletedAt || batch.updatedAt);
      if (meta.dateKey && !map.has(meta.dateKey)) {
        map.set(meta.dateKey, meta.dateLabel);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [completedBatches]);

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return completedBatches.filter((batch) => {
      if (selectedDateKey !== "ALL") {
        const meta = getBatchDateMeta(batch.etpCompletedAt || batch.updatedAt);
        if (meta.dateKey !== selectedDateKey) return false;
      }
      if (!q) return true;
      const hay = [
        `#${batch.batchNumber}`,
        `batch ${batch.batchNumber}`,
        batch.staffName,
        batch.memberMapPhone,
        ...batch.items.map((it) => `${it.name} ${it.sku}`),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [completedBatches, searchQuery, selectedDateKey]);

  const toggleFolder = (batchId: string) => {
    setExpandedBatchIds((prev) => ({
      ...prev,
      [batchId]: !prev[batchId],
    }));
  };

  if (completedBatches.length === 0) {
    return (
      <section
        data-testid="completed-etp-empty"
        className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-8 sm:p-12 text-center space-y-4"
      >
        <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <FolderCheck className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            Belum ada batch yang selesai diinput ETP
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Saat kasir menekan &ldquo;Tandai Selesai Diinput ETP&rdquo; pada folder di Siap Input ETP, transaksi akan tersimpan rapi di sini agar mudah dicek ulang.
          </p>
        </div>
        {onOpenReadyEtp && (
          <button
            type="button"
            onClick={onOpenReadyEtp}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            Buka Siap Input ETP
          </button>
        )}
      </section>
    );
  }

  return (
    <div data-testid="completed-etp-view" className="space-y-4">
      {/* Header + Search + Simple Date Filter */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Sudah Diinput ETP
            </h2>
            <span
              data-testid="completed-etp-total-badge"
              className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold tabular-nums"
            >
              {completedBatches.length} batch
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Arsip transaksi yang sudah selesai diinput kasir ke ETP. Klik folder untuk melihat detail.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-testid="completed-etp-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari batch, SA, HP, atau item..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <select
            data-testid="completed-etp-date-filter"
            aria-label="Filter tanggal selesai ETP"
            value={selectedDateKey}
            onChange={(e) => setSelectedDateKey(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">Semua Tanggal ({completedBatches.length})</option>
            {dateOptions.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredBatches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Tidak ada batch selesai ETP yang cocok dengan filter saat ini.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredBatches.map((batch) => {
            const isOpen = Boolean(expandedBatchIds[batch.id]);
            const showCodes = Boolean(expandedCodesByBatch[batch.id]);
            const cfg = batch.paymentConfig;
            const dateMeta = getBatchDateMeta(batch.etpCompletedAt || batch.updatedAt);
            const totalItemQty = batch.items.reduce(
              (sum, it) => sum + Math.max(1, Number(it.qty || 1)),
              0
            );
            const subtotal = batch.items.reduce(
              (sum, it) => sum + Number(it.price || 0) * Number(it.qty || 1),
              0
            );

            const selectedTradeIn = (tradeInDevices || []).find(
              (t: any) =>
                String(t.TradeIn_ID || t.Device_ID || t.ID) ===
                String(cfg?.selectedTradeInId || "")
            );
            const tradeInValue = computeTradeInBuybackValue({
              item: selectedTradeIn || null,
              grade: cfg?.tradeInGrade || "A",
              manualPrice: Number(cfg?.tradeInManualPrice || 0),
            }).value;

            const selectedBank = (bankPromos || []).find(
              (b: any) =>
                String(b.Bank_ID || b.Promo_ID) === String(cfg?.selectedBankId || "")
            );
            const bankDiscount =
              selectedBank && subtotal >= Number(selectedBank.Min_Transaksi || 0)
                ? Number(cfg?.manualBankDiscount || 0)
                : 0;

            const bnplResolution = resolveBnplSelection(
              bnplProviders || [],
              cfg?.selectedBnplProgramId || cfg?.selectedBnplId || "",
              cfg?.tenor || 12
            );
            const selectedBnpl =
              cfg?.paymentMethod === "BNPL" ? bnplResolution.selectedEntry ?? null : null;
            const bnplCashback =
              selectedBnpl && subtotal >= Number(selectedBnpl.Min_Transaksi || 0)
                ? Number(selectedBnpl.Nominal_Diskon || 0)
                : 0;

            const rawPromoEval = detectApplicableCartPromos({
              items: batch.items,
              activePromos,
              paymentMethod: cfg?.paymentMethod || "FULL",
              selectedBank: cfg?.paymentMethod === "CC_0" ? selectedBank : null,
              selectedBnpl: cfg?.paymentMethod === "BNPL" ? selectedBnpl : null,
              maxPromos: 1,
            });
            const promoEval = cfg?.promoDisabled
              ? { ...rawPromoEval, matches: [], totalPromoDiscount: 0 }
              : rawPromoEval;

            const voucherAmount = Number(cfg?.voucherAmount || 0);
            const mapclubPoints = Number(cfg?.mapclubPoints || 0);
            const netPayable = Math.max(
              0,
              subtotal -
                promoEval.totalPromoDiscount -
                tradeInValue -
                bankDiscount -
                bnplCashback -
                voucherAmount -
                mapclubPoints
            );

            const effectiveTenor =
              cfg?.paymentMethod === "BNPL"
                ? bnplResolution.effectiveTenor || cfg?.tenor || 12
                : cfg?.tenor || 12;
            const paymentLabel =
              !cfg?.paymentMethod || cfg.paymentMethod === "FULL"
                ? "Full Payment"
                : cfg.paymentMethod === "BNPL"
                ? `BNPL ${bnplResolution.activeGroup?.partnerName || ""} ${effectiveTenor}x`.trim()
                : `Cicilan 0%${selectedBank?.Nama_Bank ? ` (${selectedBank.Nama_Bank})` : ""} ${effectiveTenor}x`;
            const activePromoMatch = promoEval.matches[0];

            return (
              <article
                key={batch.id}
                data-testid={`completed-etp-card-${batch.batchNumber}`}
                className={`rounded-2xl border bg-white dark:bg-slate-900 overflow-hidden transition-colors ${
                  isOpen
                    ? "border-emerald-400/70 dark:border-emerald-500/50 shadow-sm"
                    : "border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-500/40"
                }`}
              >
                {/* Collapsed Folder Header */}
                <button
                  type="button"
                  data-testid={`completed-etp-folder-toggle-${batch.batchNumber}`}
                  aria-expanded={isOpen}
                  onClick={() => toggleFolder(batch.id)}
                  className="w-full px-4 py-3.5 sm:px-5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isOpen
                          ? "bg-emerald-600 text-white"
                          : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      }`}
                    >
                      {isOpen ? (
                        <FolderOpen className="w-5 h-5" />
                      ) : (
                        <FolderCheck className="w-5 h-5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tabular-nums">
                          Batch #{batch.batchNumber}
                        </span>
                        <span className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 truncate">
                          {batch.staffName}
                        </span>
                        {batch.memberMapPhone && (
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            MAP {batch.memberMapPhone}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                          <CheckCircle2 className="w-3 h-3" />
                          Sudah Diinput ETP
                        </span>
                      </div>

                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                        <span>{totalItemQty} item</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Selesai {dateMeta.dateLabel} · {dateMeta.timeLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{paymentLabel}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-[10px] text-slate-400 hidden sm:block">Total Net</div>
                      <div className="text-sm sm:text-base font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                        {formatIDR(netPayable)}
                      </div>
                    </div>
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </div>
                  </div>
                </button>

                {/* Expanded Folder Detail */}
                {isOpen && (
                  <div
                    data-testid={`completed-etp-folder-body-${batch.batchNumber}`}
                    className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5 border-t border-slate-100 dark:border-slate-800 space-y-3.5 bg-slate-50/40 dark:bg-slate-950/20"
                  >
                    <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {batch.items.map((item, idx) => {
                        const itemKey = getEtpChecklistKey(item, idx);
                        const codes = resolveEtpItemCodes(item, {
                          devices,
                          accessories,
                          sohItems,
                        });
                        return (
                          <div key={itemKey} className="py-2">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                  {item.name}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {item.category} · x{item.qty}
                                </div>
                              </div>
                              <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                                {formatIDR(Number(item.price || 0) * Number(item.qty || 1))}
                              </div>
                            </div>
                            {showCodes && (codes.sku || codes.upc) && (
                              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {codes.upc && <span>UPC: {codes.upc}</span>}
                                {codes.sku && <span>SKU: {codes.sku}</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      aria-expanded={showCodes}
                      onClick={() =>
                        setExpandedCodesByBatch((prev) => ({
                          ...prev,
                          [batch.id]: !prev[batch.id],
                        }))
                      }
                      className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-1"
                    >
                      {showCodes ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" /> Sembunyikan Detail SKU / UPC
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" /> Lihat Detail SKU / UPC
                        </>
                      )}
                    </button>

                    {/* Summary breakdown */}
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">{formatIDR(subtotal)}</span>
                      </div>
                      {activePromoMatch && promoEval.totalPromoDiscount > 0 && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span className="truncate pr-2">
                            Promo ({activePromoMatch.promo.title})
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            -{formatIDR(promoEval.totalPromoDiscount)}
                          </span>
                        </div>
                      )}
                      {tradeInValue > 0 && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span>Trade-In</span>
                          <span className="font-mono tabular-nums">-{formatIDR(tradeInValue)}</span>
                        </div>
                      )}
                      {bankDiscount > 0 && (
                        <div className="flex justify-between text-blue-700 dark:text-blue-400">
                          <span>Promo Bank</span>
                          <span className="font-mono tabular-nums">-{formatIDR(bankDiscount)}</span>
                        </div>
                      )}
                      {bnplCashback > 0 && (
                        <div className="flex justify-between text-indigo-700 dark:text-indigo-400">
                          <span>Promo BNPL</span>
                          <span className="font-mono tabular-nums">-{formatIDR(bnplCashback)}</span>
                        </div>
                      )}
                      {voucherAmount > 0 && (
                        <div className="flex justify-between text-amber-700 dark:text-amber-400">
                          <span>Nominal Promo</span>
                          <span className="font-mono tabular-nums">-{formatIDR(voucherAmount)}</span>
                        </div>
                      )}
                      {mapclubPoints > 0 && (
                        <div className="flex justify-between text-purple-700 dark:text-purple-400">
                          <span>MAPCLUB</span>
                          <span className="font-mono tabular-nums">-{formatIDR(mapclubPoints)}</span>
                        </div>
                      )}
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between items-baseline">
                        <span className="font-bold text-slate-900 dark:text-white">
                          Total Net ({paymentLabel})
                        </span>
                        <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatIDR(netPayable)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
