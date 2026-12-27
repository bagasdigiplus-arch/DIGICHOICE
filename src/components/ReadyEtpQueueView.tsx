"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Folder,
  FolderOpen,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { ActivePromoRule, CartBatch } from "@/types/ascg";
import { resolveEtpItemCodes } from "@/lib/batchCart";
import {
  computeBnplMonthlyInstallment,
  resolveBnplSelection,
} from "@/lib/bnplCascade";
import { detectApplicableCartPromos } from "@/lib/promoEngine";
import { computeTradeInBuybackValue } from "@/lib/tradeInCascade";
import {
  getEtpChecklistKey,
  getEtpChecklistProgress,
  getReadyEtpBatches,
} from "@/lib/uiShell";
import { getOperationalDateParts } from "@/lib/wibTime";

interface ReadyEtpQueueViewProps {
  batches: CartBatch[];
  pending?:boolean; completing?:boolean; error?:string;
  devices?: any[];
  accessories?: any[];
  sohItems?: any[];
  bankPromos?: any[];
  bnplProviders?: any[];
  tradeInDevices?: any[];
  activePromos?: ActivePromoRule[];
  onToggleItemCheck: (batchId: string, itemKey: string) => void;
  onCompleteBatchEtp: (batchId: string) => void;
  onRevertBatchToHold: (batchId: string) => void;
  onToggleBatchPromoDisabled: (batchId: string, disabled: boolean) => void;
  onGoToSimulator: () => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(val || 0)));

function formatFinishTimeWib(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const parts = getOperationalDateParts(d);
  return (
    parts.timeLabel ||
    `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")} WIB`
  );
}

export default function ReadyEtpQueueView({
  batches, pending=false, completing=false, error="",
  devices = [],
  accessories = [],
  sohItems = [],
  bankPromos = [],
  bnplProviders = [],
  tradeInDevices = [],
  activePromos = [],
  onToggleItemCheck,
  onCompleteBatchEtp,
  onRevertBatchToHold,
  onToggleBatchPromoDisabled,
  onGoToSimulator,
}: ReadyEtpQueueViewProps) {
  // All batch folders default to COLLAPSED on initial load
  const [expandedBatchIds, setExpandedBatchIds] = useState<Record<string, boolean>>({});
  const [expandedCodesByBatch, setExpandedCodesByBatch] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const readyBatches = useMemo(() => getReadyEtpBatches(batches), [batches]);

  const toggleFolder = (batchId: string) => {
    setExpandedBatchIds((prev) => ({
      ...prev,
      [batchId]: !prev[batchId],
    }));
  };

  const handleCopyText = (value: string, key: string) => {
    const clean = String(value || "").trim();
    if (!clean) return;
    const mark = () => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    };
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(clean).then(mark).catch(() => {});
    } else {
      try {
        const ta = document.createElement("textarea");
        ta.value = clean;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        mark();
      } catch {
        // ignore clipboard fallback error
      }
    }
  };

  if (readyBatches.length === 0) {
    return (
      <section
        data-testid="ready-etp-empty"
        className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-8 sm:p-12 text-center space-y-4"
      >
        <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <ClipboardCheck className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            Belum ada antrean Siap Input ETP
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Transaksi yang selesai dikonfirmasi SA dari menu Simulasi &amp; Checkout akan masuk otomatis ke sini agar kasir bisa fokus input ke mesin ETP.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToSimulator}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          Buka Simulasi &amp; Checkout
        </button>
      </section>
    );
  }

  return (
    <div data-testid="ready-etp-queue" className="space-y-4">
      {/* Quiet Queue Summary Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Antrean Siap Input ETP
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {readyBatches.length} folder batch menunggu input kasir. Klik folder untuk membuka detail.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        {readyBatches.map((batch) => {
          const isOpen = Boolean(expandedBatchIds[batch.id]);
          const cfg = batch.paymentConfig;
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
              String(t.TradeIn_ID || t.Device_ID || t.ID) === String(cfg?.selectedTradeInId || "")
          );
          const tradeInEval = computeTradeInBuybackValue({
            item: selectedTradeIn || null,
            grade: cfg?.tradeInGrade || "A",
            manualPrice: Number(cfg?.tradeInManualPrice || 0),
          });
          const tradeInValue = tradeInEval.value;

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
          const financedAmount = Math.max(0, netPayable - Number(cfg?.splitDpCash || 0));
          const monthlyInstallment =
            cfg?.paymentMethod === "FULL" || !cfg?.paymentMethod || effectiveTenor <= 0
              ? financedAmount
              : cfg.paymentMethod === "CC_0"
              ? financedAmount / effectiveTenor
              : computeBnplMonthlyInstallment({
                  financedAmount,
                  tenor: effectiveTenor,
                  entry: selectedBnpl,
                });

          const paymentLabel =
            !cfg?.paymentMethod || cfg.paymentMethod === "FULL"
              ? "Full Payment"
              : cfg.paymentMethod === "BNPL"
              ? `BNPL ${bnplResolution.activeGroup?.partnerName || ""} ${effectiveTenor}x`.trim()
              : `Cicilan 0%${selectedBank?.Nama_Bank ? ` (${selectedBank.Nama_Bank})` : ""} ${effectiveTenor}x`;

          const progress = getEtpChecklistProgress(batch);
          const showCodes = Boolean(expandedCodesByBatch[batch.id]);
          const qoalaCount = batch.items.filter((i) => i.category === "Qoala").length;
          const activePromoMatch = promoEval.matches[0];
          const sentTime = formatFinishTimeWib(batch.finishedAt || batch.updatedAt);

          return (
            <article
              key={batch.id}
              data-testid={`ready-etp-card-${batch.batchNumber}`}
              className={`rounded-2xl border bg-white dark:bg-slate-900 overflow-hidden transition-colors ${
                isOpen
                  ? "border-amber-400/70 dark:border-amber-500/50 shadow-sm"
                  : "border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-500/40"
              }`}
            >
              {/* Collapsible Folder Header */}
              <button
                type="button"
                data-testid={`ready-etp-folder-toggle-${batch.batchNumber}`}
                aria-expanded={isOpen}
                onClick={() => toggleFolder(batch.id)}
                className="w-full px-4 py-3.5 sm:px-5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isOpen
                        ? "bg-amber-500 text-slate-950"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    {isOpen ? (
                      <FolderOpen className="w-5 h-5" />
                    ) : (
                      <Folder className="w-5 h-5" />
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
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25 whitespace-nowrap">
                        Siap Input ETP
                      </span>
                      {batch.etpNeedsResync && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 whitespace-nowrap">
                          <AlertTriangle className="w-3 h-3" />
                          Perlu kirim ulang
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                      <span>{totalItemQty} item</span>
                      <span aria-hidden="true">·</span>
                      <span>Terkirim {sentTime}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          progress.allChecked
                            ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                            : ""
                        }
                      >
                        {progress.label}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-[10px] text-slate-400 hidden sm:block">Total Net</div>
                    <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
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
                  data-testid={`ready-etp-folder-body-${batch.batchNumber}`}
                  className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5 border-t border-slate-100 dark:border-slate-800 space-y-4 bg-slate-50/40 dark:bg-slate-950/20"
                >
                  {/* Payment & Trade-In Summary */}
                  <div className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {paymentLabel}
                    </span>
                    {cfg?.paymentMethod && cfg.paymentMethod !== "FULL" && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-medium">
                          {formatIDR(monthlyInstallment)}/bln
                        </span>
                      </>
                    )}
                    {tradeInValue > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                          Trade-In -{formatIDR(tradeInValue)}
                        </span>
                      </>
                    )}
                    {voucherAmount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                          Nominal Promo -{formatIDR(voucherAmount)}
                        </span>
                      </>
                    )}
                    {qoalaCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Qoala {qoalaCount} item</span>
                      </>
                    )}
                  </div>

                  {/* Single Active Promo (Anti Double Promo) */}
                  {activePromoMatch ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                          {activePromoMatch.promo.title}
                        </div>
                        <div className="text-emerald-700/80 dark:text-emerald-400/80 tabular-nums">
                          Potongan -{formatIDR(promoEval.totalPromoDiscount)}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid={`ready-etp-remove-promo-${batch.batchNumber}`}
                        onClick={() => onToggleBatchPromoDisabled(batch.id, true)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Promo</span>
                      </button>
                    </div>
                  ) : cfg?.promoDisabled && rawPromoEval.matches.length > 0 ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 px-3 py-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        Promo dihapus untuk transaksi ini.
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleBatchPromoDisabled(batch.id, false)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Aktifkan Promo</span>
                      </button>
                    </div>
                  ) : null}

                  {pending&&<p role="status" className="text-xs text-blue-700 dark:text-blue-300">{completing?"Memastikan transaksi selesai…":"Menyimpan checklist… Bisa lanjut centang."}</p>}
                  {error&&<p role="alert" className="text-xs text-rose-700">{error}</p>}
                  {/* Interactive Checklist */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Checklist Input ETP
                      </span>
                      <span
                        data-testid={`ready-etp-progress-${batch.batchNumber}`}
                        className={`font-semibold tabular-nums ${
                          progress.allChecked
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {progress.label}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-transform duration-200 origin-left"
                        style={{ transform: `scaleX(${progress.percent / 100})` }}
                      />
                    </div>

                    <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {batch.items.map((item, idx) => {
                        const itemKey = getEtpChecklistKey(item, idx);
                        const checked = Array.isArray(batch.etpCheckedItemIds)
                          ? batch.etpCheckedItemIds.includes(itemKey)
                          : false;
                        const codes = resolveEtpItemCodes(item, {
                          devices,
                          accessories,
                          sohItems,
                        });

                        return (
                          <div key={itemKey} className="py-1.5">
                            <label className="min-h-[44px] flex items-center gap-3 cursor-pointer rounded-xl px-2 -mx-2 hover:bg-white dark:hover:bg-slate-800/50 transition-colors">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={completing}
                                onChange={() => onToggleItemCheck(batch.id, itemKey)}
                                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div
                                  className={`text-sm font-medium leading-snug ${
                                    checked
                                      ? "line-through text-slate-400 dark:text-slate-500"
                                      : "text-slate-900 dark:text-slate-100"
                                  }`}
                                >
                                  {item.name}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {item.category} · x{item.qty}
                                </div>
                              </div>
                              <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                                {formatIDR(Number(item.price || 0) * Number(item.qty || 1))}
                              </div>
                            </label>

                            {showCodes && (codes.sku || codes.upc) && (
                              <div className="pl-9 pr-2 pb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
                                {codes.upc && (
                                  <span className="inline-flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300">
                                    <span className="text-slate-400">UPC</span>
                                    <span className="select-all">{codes.upc}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyText(codes.upc!, `${batch.id}-${itemKey}-upc`)
                                      }
                                      className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                                    >
                                      {copiedKey === `${batch.id}-${itemKey}-upc` ? (
                                        <>
                                          <Check className="w-3 h-3" /> Tersalin
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" /> Salin
                                        </>
                                      )}
                                    </button>
                                  </span>
                                )}
                                {codes.sku && (
                                  <span className="inline-flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300">
                                    <span className="text-slate-400">SKU</span>
                                    <span className="select-all">{codes.sku}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyText(codes.sku!, `${batch.id}-${itemKey}-sku`)
                                      }
                                      className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                                    >
                                      {copiedKey === `${batch.id}-${itemKey}-sku` ? (
                                        <>
                                          <Check className="w-3 h-3" /> Tersalin
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" /> Salin
                                        </>
                                      )}
                                    </button>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Expandable SKU/UPC disclosure */}
                    <button
                      type="button"
                      aria-expanded={showCodes}
                      onClick={() =>
                        setExpandedCodesByBatch((prev) => ({
                          ...prev,
                          [batch.id]: !prev[batch.id],
                        }))
                      }
                      className="min-h-[38px] text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center gap-1 transition-colors"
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
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      data-testid={`ready-etp-complete-${batch.batchNumber}`}
                      disabled={pending||!progress.allChecked||batch.etpNeedsResync}
                      onClick={() => onCompleteBatchEtp(batch.id)}
                      className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Tandai Selesai Diinput ETP</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`ready-etp-revert-${batch.batchNumber}`}
                      disabled={pending}
                      onClick={() => onRevertBatchToHold(batch.id)}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" />
                      <span>Kembalikan ke Simulasi</span>
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
