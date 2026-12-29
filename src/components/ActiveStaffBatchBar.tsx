"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PauseCircle,
  Phone,
  Plus,
  ShoppingCart,
  UserCheck,
  Users,
} from "lucide-react";
import type { BatchStatus, CartBatch } from "@/types/ascg";
import { STAFF_PRESETS, validateMemberMapPhone } from "@/lib/batchCart";
import { formatBatchStatusLabel, isBatchCompletedEtp, isBatchInEtpQueue } from "@/lib/uiShell";

interface ActiveStaffBatchBarProps {
  batches: CartBatch[];
  activeBatch: CartBatch | null;
  nextBatchNumber: number;
  knownStaffNames: string[];
  staffPresets?: string[];
  isCartLocked?: boolean;
  isExecutingBod?: boolean;
  bodNeedsVerification?: boolean;
  onExecuteBod?: (staffName?: string) => void;
  onSelectBatch: (batchId: string) => void;
  onStartQuickBatch: (staffName: string, memberMapPhone: string) => void;
  onOpenNewBatchModal: () => void;
  onToggleStatus: (batchId: string, status: BatchStatus) => void;
  onUpdateMemberPhone: (batchId: string, phone: string) => void;
  onOpenSimulator: () => void;
  layout?: "bar" | "vertical";
}

export default function ActiveStaffBatchBar({
  batches,
  activeBatch,
  nextBatchNumber,
  knownStaffNames,
  staffPresets,
  isCartLocked = false,
  isExecutingBod = false,
  bodNeedsVerification = false,
  onExecuteBod,
  onSelectBatch,
  onStartQuickBatch,
  onOpenNewBatchModal,
  onToggleStatus,
  onUpdateMemberPhone,
  onOpenSimulator,
  layout = "bar",
}: ActiveStaffBatchBarProps) {
  const [quickStaff, setQuickStaff] = useState("");
  const [isCustomQuickStaff, setIsCustomQuickStaff] = useState(false);
  const [quickPhone, setQuickPhone] = useState("");
  const [bodStaffName, setBodStaffName] = useState("");
  const [quickError, setQuickError] = useState<string | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  // Separate local draft state for Member MAP phone so background polling/re-renders never wipe typed digits
  const [memberPhoneDraft, setMemberPhoneDraft] = useState<string>(
    activeBatch?.memberMapPhone ?? ""
  );
  const activeBatchId = activeBatch?.id ?? null;
  const activeBatchPhone = activeBatch?.memberMapPhone ?? "";
  const lastSyncedBatchIdRef = useRef<string | null>(activeBatchId);
  const isPhoneFocusedRef = useRef(false);
  const isPhoneDirtyRef = useRef(false);
  const lastLocalPhoneEditAtRef = useRef(0);
  const phoneSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraftRef = useRef(memberPhoneDraft);
  const latestBatchIdRef = useRef<string | null>(activeBatchId);
  const onUpdateMemberPhoneRef = useRef(onUpdateMemberPhone);

  useEffect(() => {
    onUpdateMemberPhoneRef.current = onUpdateMemberPhone;
  }, [onUpdateMemberPhone]);

  const flushMemberPhoneSave = useCallback(() => {
    if (phoneSaveTimerRef.current) {
      clearTimeout(phoneSaveTimerRef.current);
      phoneSaveTimerRef.current = null;
    }
    if (isPhoneDirtyRef.current && latestBatchIdRef.current) {
      onUpdateMemberPhoneRef.current(latestBatchIdRef.current, latestDraftRef.current);
      isPhoneDirtyRef.current = false;
      lastLocalPhoneEditAtRef.current = Date.now();
    }
  }, []);

  useEffect(() => {
    const prevBatchId = lastSyncedBatchIdRef.current;
    if (activeBatchId !== prevBatchId) {
      if (phoneSaveTimerRef.current) {
        clearTimeout(phoneSaveTimerRef.current);
        phoneSaveTimerRef.current = null;
      }
      if (isPhoneDirtyRef.current && prevBatchId) {
        onUpdateMemberPhoneRef.current(prevBatchId, latestDraftRef.current);
      }
      lastSyncedBatchIdRef.current = activeBatchId;
      latestBatchIdRef.current = activeBatchId;
      isPhoneDirtyRef.current = false;
      isPhoneFocusedRef.current = false;
      latestDraftRef.current = activeBatchPhone;
      setMemberPhoneDraft(activeBatchPhone);
      return;
    }

    latestBatchIdRef.current = activeBatchId;
    if (
      !isPhoneFocusedRef.current &&
      !isPhoneDirtyRef.current &&
      Date.now() - lastLocalPhoneEditAtRef.current > 2500 &&
      activeBatchPhone !== latestDraftRef.current
    ) {
      latestDraftRef.current = activeBatchPhone;
      setMemberPhoneDraft(activeBatchPhone);
    }
  }, [activeBatchId, activeBatchPhone]);

  useEffect(() => {
    return () => {
      if (phoneSaveTimerRef.current) {
        clearTimeout(phoneSaveTimerRef.current);
        phoneSaveTimerRef.current = null;
      }
      if (isPhoneDirtyRef.current && latestBatchIdRef.current) {
        onUpdateMemberPhoneRef.current(latestBatchIdRef.current, latestDraftRef.current);
        isPhoneDirtyRef.current = false;
      }
    };
  }, []);

  const handleMemberPhoneChange = (nextValue: string) => {
    setMemberPhoneDraft(nextValue);
    latestDraftRef.current = nextValue;
    isPhoneDirtyRef.current = true;
    lastLocalPhoneEditAtRef.current = Date.now();
    if (phoneSaveTimerRef.current) {
      clearTimeout(phoneSaveTimerRef.current);
    }
    const targetBatchId = latestBatchIdRef.current;
    if (!targetBatchId) return;
    phoneSaveTimerRef.current = setTimeout(() => {
      phoneSaveTimerRef.current = null;
      if (latestBatchIdRef.current === targetBatchId && isPhoneDirtyRef.current) {
        onUpdateMemberPhoneRef.current(targetBatchId, latestDraftRef.current);
        isPhoneDirtyRef.current = false;
        lastLocalPhoneEditAtRef.current = Date.now();
      }
    }, 450);
  };

  const handleMemberPhoneKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      flushMemberPhoneSave();
      e.currentTarget.blur();
    }
  };

  const basePresets =
    Array.isArray(staffPresets) && staffPresets.length > 0 ? staffPresets : [...STAFF_PRESETS];
  const staffOptions = Array.from(new Set([...basePresets, ...knownStaffNames]));

  const handleQuickStart = (e: React.FormEvent) => {
    e.preventDefault();
    if (isCartLocked) {
      setQuickError("Jalankan Begin of Day (BOD) terlebih dahulu sebelum membuat batch.");
      return;
    }
    const clean = quickStaff.trim();
    if (!clean) {
      setQuickError("Pilih atau isi nama staf terlebih dahulu.");
      return;
    }
    const phoneRes = validateMemberMapPhone(quickPhone);
    if (!phoneRes.valid) {
      setQuickError(phoneRes.message || "Nomor Member MAP tidak valid.");
      return;
    }
    onStartQuickBatch(clean, phoneRes.normalized);
    setQuickStaff("");
    setIsCustomQuickStaff(false);
    setQuickPhone("");
    setQuickError(null);
    setMobileExpanded(false);
  };

  if (isCartLocked) {
    return (
      <section
        aria-label="Status Begin of Day"
        className="border-b border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold min-w-0">
            <UserCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate sm:whitespace-normal">
              Keranjang terkunci sebelum BOD hari ini.
            </span>
          </div>
          {onExecuteBod && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto min-w-0">
              <select
                aria-label="Pilih Nama Staf BOD (Opsional)"
                disabled={isExecutingBod}
                value={bodStaffName}
                onChange={(e) => setBodStaffName(e.target.value)}
                className="flex-1 min-w-0 sm:flex-initial rounded-xl border border-amber-500/40 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-amber-600 focus:outline-none"
              >
                <option value="">-- Pilih Staf (Opsional) --</option>
                {staffOptions.map((staf) => (
                  <option key={staf} value={staf}>
                    {staf}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={isExecutingBod}
                onClick={() => onExecuteBod(bodStaffName.trim() || undefined)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm transition shrink-0 whitespace-nowrap"
              >
                {isExecutingBod ? (bodNeedsVerification?"Mengecek BOD...":"Memproses BOD...") : bodNeedsVerification?"Cek status BOD":"Mulai Hari (BOD)"}
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (batches.length === 0 || !activeBatch) {
    return (
      <section
        aria-label="Identitas Staf di Awal Input"
        className="border-b border-slate-200/80 dark:border-slate-800/80 bg-blue-50/70 dark:bg-slate-900/70"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-1.5">
          {/* Compact 1-row summary bar for Mobile (< lg) */}
          <div className="flex lg:hidden items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setMobileExpanded((prev) => !prev)}
              aria-expanded={mobileExpanded}
              className="flex items-center gap-1.5 text-xs font-extrabold text-blue-700 dark:text-blue-400 min-w-0 py-0.5"
            >
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Batch #{nextBatchNumber} • {quickStaff ? quickStaff : "Pilih Staf"}
              </span>
              {mobileExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileExpanded((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold shrink-0 whitespace-nowrap"
            >
              {mobileExpanded ? "Tutup" : `+ Batch #${nextBatchNumber}`}
            </button>
          </div>

          <form
            onSubmit={handleQuickStart}
            className={`${
              mobileExpanded ? "flex mt-2 pt-2 border-t border-blue-200/60 dark:border-slate-800" : "hidden lg:flex"
            } flex-col lg:flex-row lg:items-center justify-between gap-2`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="hidden lg:inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-700 dark:text-blue-400 shrink-0 whitespace-nowrap">
                <UserCheck className="w-4 h-4" />
                <span>Batch #{nextBatchNumber}:</span>
              </span>

              <select
                aria-label="Pilih Nama Staf Aktif"
                disabled={isCartLocked}
                value={isCustomQuickStaff ? "__CUSTOM__" : quickStaff}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__CUSTOM__") {
                    setIsCustomQuickStaff(true);
                    setQuickStaff("");
                  } else {
                    setIsCustomQuickStaff(false);
                    setQuickStaff(val);
                  }
                  setQuickError(null);
                }}
                className="w-full sm:w-52 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
              >
                <option value="">-- Pilih Staf ({staffOptions.length}) --</option>
                {staffOptions.map((staf) => (
                  <option key={staf} value={staf}>
                    {staf}
                  </option>
                ))}
                <option value="__CUSTOM__">+ Input Staf Lainnya...</option>
              </select>

              {isCustomQuickStaff && (
                <input
                  type="text"
                  aria-label="Nama Staf Manual"
                  disabled={isCartLocked}
                  value={quickStaff}
                  onChange={(e) => {
                    setQuickStaff(e.target.value);
                    setQuickError(null);
                  }}
                  placeholder="Ketik Nama Staf"
                  className="w-full sm:w-40 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs focus:border-blue-500 focus:outline-none disabled:opacity-60"
                />
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2 shrink-0">
              <input
                type="tel"
                inputMode="numeric"
                aria-label="Member MAP Nomor Telepon Awal"
                disabled={isCartLocked}
                value={quickPhone}
                onChange={(e) => {
                  setQuickPhone(e.target.value);
                  setQuickError(null);
                }}
                placeholder="Member MAP (No. HP)"
                className="w-full sm:w-40 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-mono focus:border-blue-500 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isCartLocked}
                className="col-span-2 sm:col-span-1 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 shadow-sm whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {isCartLocked ? "Terkunci (BOD)" : `Mulai Batch #${nextBatchNumber}`}
              </button>
            </div>
          </form>
          {quickError && (
            <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 mt-1">
              {quickError}
            </p>
          )}
        </div>
      </section>
    );
  }

  const activeItemCount = activeBatch.items.reduce((s, i) => s + i.qty, 0);
  const activePhoneCheck = validateMemberMapPhone(memberPhoneDraft);
  const hasInvalidActivePhone =
    memberPhoneDraft.trim() !== "" && !activePhoneCheck.valid;

  if (layout === "vertical") {
    return (
      <section
        aria-label="Daftar Manajemen Batch Vertikal"
        data-testid="active-staff-batch-vertical"
        className="p-4 sm:p-5 space-y-4 bg-slate-50/70 dark:bg-slate-950/40 max-h-[75vh] overflow-y-auto"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200">
            <Users className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Daftar Batch Aktif ({batches.length})</span>
          </div>
          <button
            type="button"
            onClick={onOpenNewBatchModal}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Batch Baru</span>
          </button>
        </div>

        {/* Member MAP input for active batch */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Member MAP untuk{" "}
            <span className="font-extrabold text-slate-900 dark:text-white">
              Batch #{activeBatch.batchNumber} ({activeBatch.staffName})
            </span>
          </div>
          <div
            className={`flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800 border px-3 py-2 sm:w-64 ${
              hasInvalidActivePhone
                ? "border-amber-500 text-amber-600 dark:text-amber-300"
                : "border-slate-300 dark:border-slate-700"
            }`}
          >
            <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <input
              type="tel"
              inputMode="numeric"
              aria-label={`Member MAP Batch #${activeBatch.batchNumber}`}
              value={memberPhoneDraft}
              onFocus={() => {
                isPhoneFocusedRef.current = true;
              }}
              onChange={(e) => handleMemberPhoneChange(e.target.value)}
              onBlur={() => {
                isPhoneFocusedRef.current = false;
                flushMemberPhoneSave();
              }}
              onKeyDown={handleMemberPhoneKeyDown}
              placeholder="No. HP Member MAP"
              className="w-full bg-transparent text-xs font-mono focus:outline-none text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Vertical 1-Column Stacked Batch List */}
        <div className="flex flex-col gap-2.5" data-testid="manajemen-batch-vertical-list">
          {batches.map((b) => {
            const isSelected = b.id === activeBatch.id;
            const qty = b.items.reduce((s, i) => s + Number(i.qty || 0), 0);
            const totalNominal = b.items.reduce(
              (s, i) => s + Number(i.price || 0) * Number(i.qty || 0),
              0
            );
            const isInEtp = isBatchInEtpQueue(b.status);
            const isCompleted = isBatchCompletedEtp(b.status);
            return (
              <div
                key={b.id}
                data-testid={`batch-vertical-item-${b.batchNumber}`}
                className={`w-full rounded-xl border p-3.5 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isSelected
                    ? "bg-blue-50/80 dark:bg-blue-950/35 border-blue-500 shadow-sm"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-400"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectBatch(b.id)}
                  className="flex-1 min-w-0 text-left space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                      Batch #{b.batchNumber}
                    </span>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {b.staffName}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                        isCompleted
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : isInEtp
                          ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                          : "bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {formatBatchStatusLabel(b.status)}
                    </span>
                    {isSelected && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white whitespace-nowrap">
                        Aktif
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{qty} item</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {new Intl.NumberFormat("id-ID", {
                        style: "currency",
                        currency: "IDR",
                        maximumFractionDigits: 0,
                      }).format(totalNominal)}
                    </span>
                    {b.memberMapPhone && <span className="font-mono">MAP {b.memberMapPhone}</span>}
                  </div>
                </button>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {!isCompleted && (
                    <div
                      className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5"
                      role="group"
                      aria-label={`Status Batch #${b.batchNumber}`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleStatus(b.id, "Hold")}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 transition ${
                          b.status === "Hold"
                            ? "bg-amber-500 text-slate-950 shadow-sm"
                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        }`}
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        Hold
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleStatus(b.id, "finished_etp")}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 transition ${
                          isInEtp
                            ? "bg-emerald-500 text-slate-950 shadow-sm"
                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Finish
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectBatch(b.id);
                      onOpenSimulator();
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Buka</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Bar Kontrol Staf & Batch Aktif"
      data-testid="active-staff-batch-bar"
      className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-100/85 dark:bg-slate-900/80"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-1.5">
        {/* Single Compact Row (Desktop & Mobile) */}
        <div className="flex items-center justify-between gap-2 min-h-[34px]">
          {/* Left: Compact Batch Selector */}
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
            <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            {batches.length === 1 ? (
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-900 dark:text-white min-w-0">
                <span className="truncate">
                  Batch #{activeBatch.batchNumber} • {activeBatch.staffName}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                  ({activeItemCount})
                </span>
              </span>
            ) : (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
                {batches.map((b) => {
                  const isSelected = b.id === activeBatch.id;
                  const qty = b.items.reduce((s, i) => s + i.qty, 0);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelectBatch(b.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border whitespace-nowrap transition ${
                        isSelected
                          ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                          : "bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500"
                      }`}
                    >
                      <span>
                        B#{b.batchNumber} • {b.staffName}
                      </span>
                      <span className="opacity-75">({qty})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: + Batch, Member MAP (md+), Hold/Finish, ETP Shortcut */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenNewBatchModal}
              className="px-2 py-1 rounded-lg text-[11px] font-extrabold bg-emerald-600/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/30 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition"
            >
              <Plus className="w-3 h-3" />
              <span>Batch</span>
            </button>
            <div
              title={hasInvalidActivePhone ? activePhoneCheck.message : "Nomor telepon Member MAP"}
              className={`hidden md:flex items-center gap-1 rounded-lg bg-white dark:bg-slate-800 border px-2 py-1 ${
                hasInvalidActivePhone
                  ? "border-amber-500 text-amber-600 dark:text-amber-300"
                  : "border-slate-300 dark:border-slate-700"
              }`}
            >
              <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
              <input
                type="tel"
                inputMode="numeric"
                aria-label={`Member MAP Batch #${activeBatch.batchNumber}`}
                value={memberPhoneDraft}
                onFocus={() => {
                  isPhoneFocusedRef.current = true;
                }}
                onChange={(e) => handleMemberPhoneChange(e.target.value)}
                onBlur={() => {
                  isPhoneFocusedRef.current = false;
                  flushMemberPhoneSave();
                }}
                onKeyDown={handleMemberPhoneKeyDown}
                placeholder="Member MAP"
                className="w-28 bg-transparent text-[11px] font-mono focus:outline-none"
              />
            </div>

            <div
              className="hidden sm:inline-flex rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 p-0.5"
              role="group"
              aria-label={`Status Batch #${activeBatch.batchNumber}`}
            >
              <button
                type="button"
                onClick={() => onToggleStatus(activeBatch.id, "Hold")}
                className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold inline-flex items-center gap-1 transition ${
                  activeBatch.status === "Hold"
                    ? "bg-amber-500 text-slate-950 shadow-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <PauseCircle className="w-3 h-3" />
                Hold
              </button>
              <button
                type="button"
                onClick={() => onToggleStatus(activeBatch.id, "finished_etp")}
                className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold inline-flex items-center gap-1 transition ${
                  isBatchInEtpQueue(activeBatch.status)
                    ? "bg-emerald-500 text-slate-950 shadow-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                Finish
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenSimulator}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition"
            >
              <ShoppingCart className="w-3 h-3" />
              <span>ETP ({activeItemCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileExpanded((prev) => !prev)}
              aria-expanded={mobileExpanded}
              aria-label="Detail Member MAP & Status Batch"
              className="md:hidden p-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {mobileExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Collapsible Mobile Drawer for Member MAP & Hold/Finish */}
        {mobileExpanded && (
          <div className="md:hidden mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div
              className={`flex-1 min-w-[160px] flex items-center gap-1 rounded-lg bg-white dark:bg-slate-800 border px-2 py-1 ${
                hasInvalidActivePhone
                  ? "border-amber-500 text-amber-600 dark:text-amber-300"
                  : "border-slate-300 dark:border-slate-700"
              }`}
            >
              <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
              <input
                type="tel"
                inputMode="numeric"
                aria-label={`Member MAP Mobile Batch #${activeBatch.batchNumber}`}
                value={memberPhoneDraft}
                onFocus={() => {
                  isPhoneFocusedRef.current = true;
                }}
                onChange={(e) => handleMemberPhoneChange(e.target.value)}
                onBlur={() => {
                  isPhoneFocusedRef.current = false;
                  flushMemberPhoneSave();
                }}
                onKeyDown={handleMemberPhoneKeyDown}
                placeholder="Member MAP (No. HP)"
                className="w-full bg-transparent text-[11px] font-mono focus:outline-none"
              />
            </div>

            <div className="sm:hidden inline-flex rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 p-0.5">
              <button
                type="button"
                onClick={() => onToggleStatus(activeBatch.id, "Hold")}
                className={`px-2 py-1 rounded-md text-[11px] font-extrabold inline-flex items-center gap-1 ${
                  activeBatch.status === "Hold"
                    ? "bg-amber-500 text-slate-950"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <PauseCircle className="w-3 h-3" /> Hold
              </button>
              <button
                type="button"
                onClick={() => onToggleStatus(activeBatch.id, "finished_etp")}
                className={`px-2 py-1 rounded-md text-[11px] font-extrabold inline-flex items-center gap-1 ${
                  isBatchInEtpQueue(activeBatch.status)
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <CheckCircle2 className="w-3 h-3" /> Finish
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
