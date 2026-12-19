"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  PauseCircle,
  Phone,
  Plus,
  ShoppingCart,
  UserCheck,
  X,
} from "lucide-react";
import type { BatchStatus, CartBatch } from "@/types/ascg";
import type { AddableCartItem } from "@/lib/batchCart";
import { STAFF_PRESETS, validateMemberMapPhone } from "@/lib/batchCart";

export type StaffModalMode = "new_batch" | "onboarding_add" | "finished_guard";

interface StaffBatchModalProps {
  isOpen: boolean;
  mode: StaffModalMode;
  nextBatchNumber: number;
  knownStaffNames: string[];
  staffPresets?: string[];
  isCartLocked?: boolean;
  activeBatch: CartBatch | null;
  pendingItems: AddableCartItem[];
  onClose: () => void;
  onCreateBatch: (input: {
    staffName: string;
    memberMapPhone: string;
    status: BatchStatus;
    includePending: boolean;
  }) => void;
  onReopenActiveBatchAndAdd?: () => void;
}

export default function StaffBatchModal({
  isOpen,
  mode,
  nextBatchNumber,
  knownStaffNames,
  staffPresets,
  isCartLocked = false,
  activeBatch,
  pendingItems,
  onClose,
  onCreateBatch,
  onReopenActiveBatchAndAdd,
}: StaffBatchModalProps) {
  const [staffName, setStaffName] = useState("");
  const [isCustomStaff, setIsCustomStaff] = useState(false);
  const [memberMapPhone, setMemberMapPhone] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setStaffName("");
    setIsCustomStaff(false);
    setMemberMapPhone("");
    setFormError(null);
  }, [isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const basePresets =
    Array.isArray(staffPresets) && staffPresets.length > 0 ? staffPresets : [...STAFF_PRESETS];
  const staffChoices = Array.from(new Set([...basePresets, ...knownStaffNames]));
  const phoneCheck = validateMemberMapPhone(memberMapPhone);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isCartLocked) {
      setFormError("Keranjang terkunci! Jalankan Begin of Day (BOD) terlebih dahulu.");
      return;
    }
    const cleanStaff = staffName.trim();
    if (!cleanStaff) {
      setFormError("Pilih atau isi nama staf yang menangani transaksi terlebih dahulu.");
      return;
    }
    if (!phoneCheck.valid) {
      setFormError(phoneCheck.message || "Format nomor telepon Member MAP tidak valid.");
      return;
    }
    onCreateBatch({
      staffName: cleanStaff,
      memberMapPhone: phoneCheck.normalized,
      status: "Hold",
      includePending: pendingItems.length > 0,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-batch-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="bg-slate-950 text-white px-4 py-3 sm:px-5 sm:py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="p-1.5 sm:p-2 rounded-xl bg-blue-500/20 text-blue-400 shrink-0">
              <UserCheck className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="staff-batch-modal-title" className="text-xs sm:text-sm font-extrabold truncate">
                {mode === "finished_guard"
                  ? `Batch #${activeBatch?.batchNumber ?? ""} Sudah Finish`
                  : `Identitas Staf & Batch #${nextBatchNumber}`}
              </h3>
              <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                {mode === "finished_guard"
                  ? "Pisahkan ke Batch baru atau buka kembali Hold."
                  : "Pilih staf penanggung jawab batch."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal identitas staf"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-3.5 sm:p-5 space-y-3 sm:space-y-4 overflow-y-auto">
          {pendingItems.length > 0 && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-blue-600 dark:text-blue-400">
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Item yang akan dimasukkan ({pendingItems.length}):</span>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5 max-h-24 overflow-y-auto">
                {pendingItems.map((it, idx) => (
                  <div key={`${it.sku}-${idx}`} className="truncate">
                    • {it.name} <span className="font-mono text-slate-400">({it.sku})</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mode === "finished_guard" && activeBatch && onReopenActiveBatchAndAdd && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
              <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
                Batch aktif saat ini: <strong>Batch #{activeBatch.batchNumber} ({activeBatch.staffName})</strong> berstatus{" "}
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-extrabold">
                  <CheckCircle2 className="w-3 h-3" /> Finish
                </span>
              </div>
              <button
                type="button"
                disabled={isCartLocked}
                onClick={onReopenActiveBatchAndAdd}
                className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
              >
                <PauseCircle className="w-4 h-4" />
                Ubah Batch #{activeBatch.batchNumber} ke Hold &amp; Tambahkan Item Ini
              </button>
              <div className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                atau buat <strong>Batch #{nextBatchNumber}</strong> baru di bawah untuk transaksi pelanggan/staf lain:
              </div>
            </div>
          )}

          {/* Dropdown Pemilihan Staf */}
          <div className="space-y-2">
            <label
              htmlFor="modal-staff-name"
              className="block text-xs font-extrabold text-slate-700 dark:text-slate-200"
            >
              Pilih Staf Penanggung Jawab ({staffChoices.length} staf) <span className="text-red-500">*</span>
            </label>

            <select
              id="modal-staff-name"
              autoFocus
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
              className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="">-- Pilih Nama Staf --</option>
              {staffChoices.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
              <option value="__CUSTOM__">+ Input Nama Staf Lainnya...</option>
            </select>

            {isCustomStaff && (
              <input
                type="text"
                aria-label="Nama Staf Manual"
                value={staffName}
                onChange={(e) => {
                  setStaffName(e.target.value);
                  setFormError(null);
                }}
                placeholder="Ketik nama staf penanggung jawab..."
                className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-xs sm:text-sm focus:border-blue-500 focus:outline-none"
              />
            )}
          </div>

          {/* Input Member MAP (No. Telepon) */}
          <div className="space-y-1.5">
            <label
              htmlFor="modal-member-map"
              className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-200"
            >
              <Phone className="w-3.5 h-3.5 text-emerald-500" />
              <span>Member MAP (Nomor Telepon Pelanggan)</span>
              <span className="text-[10px] font-normal text-slate-400">(Opsional / bisa diisi menyusul)</span>
            </label>
            <input
              id="modal-member-map"
              type="tel"
              inputMode="numeric"
              value={memberMapPhone}
              onChange={(e) => {
                setMemberMapPhone(e.target.value);
                setFormError(null);
              }}
              placeholder="Contoh: 081234567890"
              className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-xs sm:text-sm font-mono focus:border-blue-500 focus:outline-none"
            />
            {memberMapPhone.trim() !== "" && (
              <p
                className={`text-[11px] font-semibold ${
                  phoneCheck.valid
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {phoneCheck.valid
                  ? `✓ Nomor Member MAP: ${phoneCheck.normalized}`
                  : phoneCheck.message}
              </p>
            )}
          </div>

          {isCartLocked && (
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-800 dark:text-amber-300">
              Keranjang terkunci! Klik tombol &quot;Mulai Hari (BOD)&quot; terlebih dahulu sebelum membuat batch.
            </div>
          )}

          {formError && (
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs font-semibold text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isCartLocked}
              className="px-4 py-2 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              {pendingItems.length > 0
                ? `Mulai Batch #${nextBatchNumber} (Hold) & Tambah Item`
                : `Buat Batch #${nextBatchNumber} (Hold)`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
