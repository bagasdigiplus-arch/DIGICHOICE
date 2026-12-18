"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  PauseCircle,
  Phone,
  Plus,
  ShoppingCart,
  Users,
  X,
} from "lucide-react";
import type { CartBatch } from "@/types/ascg";
import {
  STAFF_PRESETS,
  partitionTargetBatches,
  summarizeTargetItems,
  validateMemberMapPhone,
  type AddableCartItem,
} from "@/lib/batchCart";

interface TargetCartModalProps {
  isOpen: boolean;
  onClose: () => void;
  pendingItems: AddableCartItem[];
  batches: CartBatch[];
  activeBatchId: string | null;
  currentStaffName: string;
  staffPresets?: string[];
  knownStaffNames?: string[];
  isCartLocked?: boolean;
  onSelectExistingBatch: (batchId: string) => void;
  onCreateNewBatch: (input: { staffName: string; memberMapPhone: string }) => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(val || 0)));

export default function TargetCartModal({
  isOpen,
  onClose,
  pendingItems,
  batches,
  activeBatchId,
  currentStaffName,
  staffPresets,
  knownStaffNames = [],
  isCartLocked = false,
  onSelectExistingBatch,
  onCreateNewBatch,
}: TargetCartModalProps) {
  const [staffName, setStaffName] = useState(currentStaffName || "");
  const [isCustomStaff, setIsCustomStaff] = useState(false);
  const [memberMapPhone, setMemberMapPhone] = useState("");
  const [showOtherStaffBatches, setShowOtherStaffBatches] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const staffOptions = useMemo(() => {
    const base =
      Array.isArray(staffPresets) && staffPresets.length > 0
        ? staffPresets
        : [...STAFF_PRESETS];
    return Array.from(
      new Set([
        ...(currentStaffName ? [currentStaffName.trim()] : []),
        ...base,
        ...knownStaffNames,
      ].filter(Boolean))
    );
  }, [staffPresets, knownStaffNames, currentStaffName]);

  useEffect(() => {
    if (!isOpen) return;
    const defaultStaff = (currentStaffName || "").trim();
    setStaffName(defaultStaff);
    setIsCustomStaff(
      Boolean(defaultStaff) &&
        !staffOptions.some(
          (s) => s.trim().toLowerCase() === defaultStaff.toLowerCase()
        )
    );
    setMemberMapPhone("");
    setShowOtherStaffBatches(false);
    setFormError(null);
  }, [isOpen, currentStaffName, staffOptions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const { ownBatches, otherStaffBatches } = useMemo(
    () => partitionTargetBatches(batches, currentStaffName, activeBatchId),
    [batches, currentStaffName, activeBatchId]
  );

  const summary = useMemo(
    () => summarizeTargetItems(pendingItems),
    [pendingItems]
  );

  if (!isOpen) return null;

  const phoneCheck = validateMemberMapPhone(memberMapPhone);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isCartLocked) {
      setFormError("Keranjang terkunci sebelum BOD.");
      return;
    }
    const cleanStaff = staffName.trim();
    if (!cleanStaff) {
      setFormError("Pilih atau ketik nama staf penanggung jawab.");
      return;
    }
    if (!phoneCheck.valid) {
      setFormError(phoneCheck.message || "Nomor Member MAP tidak valid.");
      return;
    }
    onCreateNewBatch({
      staffName: cleanStaff,
      memberMapPhone: phoneCheck.normalized,
    });
  };

  const renderBatchRow = (batch: CartBatch) => {
    const qty = batch.items.reduce((s, i) => s + Number(i.qty || 1), 0);
    const subtotal = batch.items.reduce(
      (s, i) => s + Number(i.price || 0) * Number(i.qty || 1),
      0
    );
    return (
      <div
        key={batch.id}
        data-testid="target-cart-batch-row"
        data-batch-id={batch.id}
        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold uppercase">
              <PauseCircle className="w-3 h-3" />
              {batch.status}
            </span>
            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
              Batch #{batch.batchNumber}
            </span>
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 truncate">
              • {batch.staffName}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-mono">
              MAP: {batch.memberMapPhone || "-"}
            </span>
            <span>•</span>
            <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
              {qty} item ({formatIDR(subtotal)})
            </span>
          </div>
        </div>

        <button
          type="button"
          data-testid="target-cart-select-batch-btn"
          disabled={isCartLocked}
          onClick={() => onSelectExistingBatch(batch.id)}
          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-extrabold whitespace-nowrap shrink-0 transition"
        >
          Masukkan ke Batch Ini
        </button>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="target-cart-modal-title"
        data-testid="target-cart-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
      >
        {/* Header */}
        <div className="bg-slate-950 text-white px-4 py-3 sm:px-5 sm:py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-500/20 text-blue-400 shrink-0">
              <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="target-cart-modal-title"
                className="text-sm sm:text-base font-extrabold truncate"
              >
                Pilih Keranjang Tujuan
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {summary.totalQty} item • {formatIDR(summary.totalPrice)}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Tutup Pilih Keranjang Tujuan"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Ringkasan Item yang akan dimasukkan */}
          <div className="rounded-xl border border-blue-500/25 bg-blue-50/70 dark:bg-blue-950/25 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-blue-700 dark:text-blue-300">
              <span>Produk Dipilih ({pendingItems.length})</span>
              <span className="tabular-nums">{formatIDR(summary.totalPrice)}</span>
            </div>
            <div className="space-y-1 max-h-24 overflow-y-auto text-[11px] text-slate-700 dark:text-slate-200">
              {pendingItems.map((it, idx) => (
                <div
                  key={`${it.sku}-${idx}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">
                    • {it.name}
                    {Number(it.qty || 1) > 1 ? ` x${it.qty}` : ""}
                  </span>
                  <span className="font-mono font-semibold shrink-0">
                    {formatIDR(Number(it.price || 0) * Math.max(1, Number(it.qty || 1)))}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Bagian 1: Keranjang Hold Milik Staf */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Keranjang Hold Aktif ({ownBatches.length})</span>
              </span>
              {otherStaffBatches.length > 0 && (
                <button
                  type="button"
                  data-testid="target-cart-toggle-other-staff"
                  onClick={() => setShowOtherStaffBatches((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                >
                  <span>Semua Staf ({otherStaffBatches.length})</span>
                  {showOtherStaffBatches ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>

            {ownBatches.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                Belum ada keranjang Hold milik {currentStaffName || "staf aktif"}.
              </div>
            ) : (
              <div className="space-y-2">{ownBatches.map(renderBatchRow)}</div>
            )}

            {showOtherStaffBatches && otherStaffBatches.length > 0 && (
              <div className="pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  Batch Hold Staf Lain
                </div>
                {otherStaffBatches.map(renderBatchRow)}
              </div>
            )}
          </div>

          {/* Bagian 2: Buat Keranjang Baru */}
          <form
            onSubmit={handleCreateSubmit}
            className="rounded-xl border border-emerald-500/35 bg-emerald-50/50 dark:bg-emerald-950/15 p-3.5 space-y-3"
          >
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
              <Plus className="w-4 h-4" />
              <span>+ Buat Keranjang Baru</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="target-cart-staff-select"
                  className="block text-[11px] font-bold text-slate-600 dark:text-slate-300"
                >
                  Staf Penanggung Jawab
                </label>
                <select
                  id="target-cart-staff-select"
                  data-testid="target-cart-staff-select"
                  value={isCustomStaff ? "__CUSTOM__" : staffName}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__CUSTOM__") {
                      setIsCustomStaff(true);
                      setStaffName("");
                    } else {
                      setIsCustomStaff(false);
                      setStaffName(val);
                    }
                    setFormError(null);
                  }}
                  className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">-- Pilih Staf --</option>
                  {staffOptions.map((staf) => (
                    <option key={staf} value={staf}>
                      {staf}
                    </option>
                  ))}
                  <option value="__CUSTOM__">+ Staf Lainnya...</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="target-cart-member-phone"
                  className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300"
                >
                  <Phone className="w-3 h-3 text-emerald-600" />
                  <span>No. HP Member MAP (Opsional)</span>
                </label>
                <input
                  id="target-cart-member-phone"
                  data-testid="target-cart-member-phone"
                  type="tel"
                  inputMode="numeric"
                  value={memberMapPhone}
                  onChange={(e) => {
                    setMemberMapPhone(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="081234567890"
                  className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {isCustomStaff && (
              <input
                type="text"
                aria-label="Nama Staf Manual"
                value={staffName}
                onChange={(e) => {
                  setStaffName(e.target.value);
                  setFormError(null);
                }}
                placeholder="Ketik nama staf..."
                className="w-full min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold focus:border-blue-500 focus:outline-none"
              />
            )}

            {formError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
              >
                Batal
              </button>
              <button
                type="submit"
                data-testid="target-cart-create-new-btn"
                disabled={isCartLocked}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-400 text-white inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                <span>+ Buat Keranjang Baru &amp; Masukkan</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
