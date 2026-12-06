"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Headphones,
  Smartphone,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import type { ActivePromoRule, PromoScope } from "@/types/ascg";
import { formatRupiah } from "@/utils/formatters";
import CopyableSku from "./CopyableSku";

interface PromoBerjalanViewProps {
  activePromos: ActivePromoRule[];
  onTogglePromo: (id: string) => void;
  onOpenUploadPromo: (preset?: "PROMO" | "PROMO_VAS") => void;
  onClearPromos: () => void;
}

const SCOPE_TABS: {
  id: PromoScope;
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
];

export default function PromoBerjalanView({
  activePromos,
  onTogglePromo,
  onOpenUploadPromo,
  onClearPromos,
}: PromoBerjalanViewProps) {
  const [selectedScope, setSelectedScope] = useState<PromoScope>("Device");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  const counts = useMemo<Record<string, number>>(
    () => ({
      Device: activePromos.filter((p) => p.scope === "Device").length,
      Accessory: activePromos.filter((p) => p.scope === "Accessory").length,
      VAS: activePromos.filter((p) => p.scope === "VAS" || p.scope === "Provider").length,
    }),
    [activePromos]
  );

  const scopedPromos = useMemo(() => {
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
            Daftar program promosi aktif terbagi ke 3 segmen. Sistem otomatis mendeteksi promo PWP pada Essential Bundling serta menghitung potongan di Simulasi Pembayaran.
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

      {/* 3 Scope Switcher Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {SCOPE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = selectedScope === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedScope(tab.id)}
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {scopedPromos.map((rule) => {
            const visibleSkus = rule.targetSkus.slice(0, 10);
            const extraSkus = Math.max(0, rule.targetSkus.length - visibleSkus.length);
            const visibleKeywords = rule.targetKeywords.slice(0, 6);
            const extraKeywords = Math.max(0, rule.targetKeywords.length - visibleKeywords.length);

            return (
              <div
                key={rule.id}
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
                  <span className="text-xs font-extrabold text-blue-700 dark:text-blue-400">
                    {formatBenefit(rule)}
                  </span>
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

                {(rule.targetSkus.length > 0 || rule.targetKeywords.length > 0) && (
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
    </div>
  );
}
