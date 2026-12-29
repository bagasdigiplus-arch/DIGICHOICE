"use client";

import React, { useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Lock,
  PauseCircle,
  Unlock,
} from "lucide-react";
import type { ActivityHistoryEntry, CartBatch, DailyOpsState } from "@/types/ascg";
import { getOperationalDateParts } from "@/lib/storeOperations";
import { STAFF_PRESETS } from "@/lib/batchCart";
import {
  formatBatchStatusLabel,
  isBatchInEtpQueue,
  isBatchSoldOrFinished,
} from "@/lib/uiShell";
import { formatRupiah } from "@/utils/formatters";

interface ActivityHistoryViewProps {
  activityHistory: ActivityHistoryEntry[];
  dailyOps: DailyOpsState;
  activeBatches: CartBatch[];
  staffPresets?: string[];
  isCartLocked: boolean;
  isExecutingBod?: boolean;
  bodNeedsVerification?: boolean;
  onExecuteBod: (staffName?: string) => void;
  onRunManualEod?: () => void;
}

export default function ActivityHistoryView({
  activityHistory,
  dailyOps,
  activeBatches,
  staffPresets,
  isCartLocked,
  isExecutingBod = false,
  bodNeedsVerification = false,
  onExecuteBod,
  onRunManualEod,
}: ActivityHistoryViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    activityHistory[0]?.id ?? null
  );
  const [confirmManualEod, setConfirmManualEod] = useState(false);
  const [bodStaffName, setBodStaffName] = useState("");
  const [showRuleDetail, setShowRuleDetail] = useState(false);
  const staffOptions =
    Array.isArray(staffPresets) && staffPresets.length > 0 ? staffPresets : [...STAFF_PRESETS];

  const liveHoldCount = activeBatches.filter((b) => b.status === "Hold").length;
  const liveFinishCount = activeBatches.filter((b) => isBatchInEtpQueue(b.status)).length;
  const todayLabel = getOperationalDateParts();

  return (
    <div className="space-y-4">
      {/* Operational Status & Auto-EOD 23:59 Summary Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900/60 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <History className="w-5 h-5 text-blue-600" />
                Riwayat Aktivitas &amp; BOD / EOD
              </h2>
              <button
                type="button"
                onClick={() => setShowRuleDetail((prev) => !prev)}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 underline underline-offset-2"
              >
                {showRuleDetail ? "Tutup Detail" : "Detail"}
              </button>
            </div>
            {showRuleDetail && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Setiap hari pukul <strong>23:59 WIB</strong>, Auto-EOD merekap batch Hold &amp; Finish dan mereset batch aktif kembali ke 0.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCartLocked ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Pilih Nama Staf BOD (Opsional)"
                  disabled={isExecutingBod}
                  value={bodStaffName}
                  onChange={(e) => setBodStaffName(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">-- Pilih Staf (Opsional) --</option>
                  {staffOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isExecutingBod}
                  onClick={() => onExecuteBod(bodStaffName.trim() || undefined)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition"
                >
                  <Unlock className="w-4 h-4" />
                  {isExecutingBod ? (bodNeedsVerification?"Mengecek BOD...":"Memproses BOD...") : bodNeedsVerification?"Cek status BOD":"Jalankan Begin of Day (BOD)"}
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {dailyOps.bodStartedBy ? `BOD Aktif (${dailyOps.bodStartedBy})` : "BOD Aktif"}
              </span>
            )}

            {onRunManualEod && !isCartLocked && !confirmManualEod && (
              <button
                type="button"
                onClick={() => setConfirmManualEod(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Tutup Hari (EOD Sekarang)
              </button>
            )}

            {confirmManualEod && onRunManualEod && (
              <div className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1">
                <span className="text-[11px] font-bold text-amber-800">
                  Arsipkan &amp; Reset batch hari ini?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onRunManualEod();
                    setConfirmManualEod(false);
                  }}
                  className="rounded-lg bg-amber-600 px-2 py-1 text-[11px] font-bold text-white"
                >
                  Ya, EOD
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmManualEod(false)}
                  className="rounded-lg bg-white border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Today's Running Snapshot */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200/80 dark:bg-slate-900 dark:border-slate-800">
            <div className="text-[10px] font-bold uppercase text-slate-500">Operasional Hari Ini</div>
            <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-1">
              {todayLabel.dayName}, {todayLabel.dateLabel}
            </div>
            <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
              {isCartLocked ? (
                <>
                  <Lock className="w-3 h-3 text-rose-500" /> Keranjang Terkunci
                </>
              ) : (
                <>
                  <Clock className="w-3 h-3 text-emerald-600" /> Auto-EOD 23:59 WIB
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200/80 dark:bg-slate-900 dark:border-slate-800">
            <div className="text-[10px] font-bold uppercase text-slate-500">Total Batch Aktif</div>
            <div className="text-lg font-black text-slate-900 dark:text-slate-100 mt-1">
              {activeBatches.length}
            </div>
            <div className="text-[11px] text-slate-500">Diperbarui real-time</div>
          </div>

          <div className="rounded-xl bg-amber-50/70 p-3 border border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/40">
            <div className="text-[10px] font-bold uppercase text-amber-700">Status Hold</div>
            <div className="text-lg font-black text-amber-700 mt-1">{liveHoldCount}</div>
            <div className="text-[11px] text-amber-600">Menunggu pembayaran</div>
          </div>

          <div className="rounded-xl bg-emerald-50/70 p-3 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/40">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Status Finish</div>
            <div className="text-lg font-black text-emerald-700 mt-1">{liveFinishCount}</div>
            <div className="text-[11px] text-emerald-600">Siap kasir ETP</div>
          </div>
        </div>
      </div>

      {/* Historical Archived Days */}
      {activityHistory.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 dark:border-slate-700 dark:bg-slate-900/40">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            Belum ada arsip Riwayat Aktivitas EOD.
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Rekapan harian (Hari, Tanggal/Bulan/Tahun, Jam, Jumlah Batch Hold &amp; Finish) akan tercatat otomatis di halaman ini setiap pukul 23:59 WIB atau saat Tutup Hari dijalankan.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {activityHistory.map((entry) => {
            const isExpanded = expandedId === entry.id;
            return (
              <div
                key={entry.id}
                className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                  className="w-full p-3.5 sm:p-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                        {entry.dayName}, {entry.dateLabel}
                      </span>
                      <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                        Pukul {entry.recordedTime}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Total {entry.totalItemQty} item • Estimasi Nilai Transaksi:{" "}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {formatRupiah(entry.totalRevenue)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-xl bg-slate-900 px-2.5 py-1 text-xs font-extrabold text-white">
                      Total Batch: {entry.totalBatches}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
                      <PauseCircle className="w-3.5 h-3.5" /> Hold: {entry.holdCount}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Finish: {entry.finishCount}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/30 p-3 sm:p-4">
                    {entry.batchSnapshots.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-2">
                        Tidak ada batch tercatat pada tanggal operasional ini (0 transaksi).
                      </p>
                    ) : (
                      <>
                        {/* Mobile Compact Batch Snapshot Cards (< md) */}
                        <div className="md:hidden space-y-2">
                          {entry.batchSnapshots.map((snap, idx) => (
                            <div
                              key={`${entry.id}-mob-${idx}`}
                              className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-2.5 space-y-1.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                    #{snap.batchNumber}
                                  </span>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                    {snap.staffName}
                                  </span>
                                </div>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold shrink-0 ${
                                    isBatchSoldOrFinished(snap.status)
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-amber-100 text-amber-800"
                                  }`}
                                >
                                  {formatBatchStatusLabel(snap.status)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono truncate">
                                  MAP: {snap.memberMapPhone || "—"}
                                </span>
                                <span className="shrink-0">
                                  Qty: <strong className="text-slate-700 dark:text-slate-200">{snap.itemCount}</strong>
                                </span>
                              </div>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[11px] text-slate-500">Subtotal</span>
                                <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                  {formatRupiah(snap.subtotal)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop Table (>= md) */}
                        <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-100 text-left text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              <tr>
                                <th className="p-2.5">Batch</th>
                                <th className="p-2.5">Staf Penangan</th>
                                <th className="p-2.5">Member MAP</th>
                                <th className="p-2.5">Status</th>
                                <th className="p-2.5 text-right">Qty Item</th>
                                <th className="p-2.5 text-right">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody>
                              {entry.batchSnapshots.map((snap, idx) => (
                                <tr key={`${entry.id}-${idx}`} className="border-t border-slate-100 dark:border-slate-800">
                                  <td className="p-2.5 font-mono font-bold">#{snap.batchNumber}</td>
                                  <td className="p-2.5 font-semibold">{snap.staffName}</td>
                                  <td className="p-2.5 font-mono text-slate-500">
                                    {snap.memberMapPhone || "—"}
                                  </td>
                                  <td className="p-2.5">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                        isBatchSoldOrFinished(snap.status)
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {formatBatchStatusLabel(snap.status)}
                                    </span>
                                  </td>
                                  <td className="p-2.5 text-right font-mono">{snap.itemCount}</td>
                                  <td className="p-2.5 text-right font-bold text-slate-900 dark:text-slate-100">
                                    {formatRupiah(snap.subtotal)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
