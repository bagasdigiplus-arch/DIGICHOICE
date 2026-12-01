"use client";

import React, { useMemo, useState } from "react";
import {
  Banknote,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Minus,
  PauseCircle,
  Phone,
  Plus,
  RefreshCw,
  ScanBarcode,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import type {
  BatchPaymentConfig,
  BatchStatus,
  CartBatch,
} from "@/types/ascg";
import {
  DEFAULT_BATCH_PAYMENT_CONFIG,
  STAFF_PRESETS,
  buildEtpBatchSummary,
  validateMemberMapPhone,
} from "@/lib/batchCart";

interface PaymentSimulatorViewProps {
  batches: CartBatch[];
  activeBatch: CartBatch | null;
  devices?: any[];
  accessories?: any[];
  qoalaTiers?: any[];
  bankPromos?: any[];
  bnplProviders?: any[];
  tradeInDevices?: any[];
  onSelectBatch: (batchId: string) => void;
  onOpenNewBatchModal: () => void;
  onDeleteBatch: (batchId: string) => void;
  onSetBatchStatus: (batchId: string, status: BatchStatus) => void;
  onUpdateBatchMeta: (
    batchId: string,
    patch: {
      staffName?: string;
      memberMapPhone?: string;
      paymentConfig?: Partial<BatchPaymentConfig>;
    }
  ) => void;
  onUpdateQty: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onClearCart: () => void;
  onAddDeviceToCart: (device: any) => void;
  onAddAccToCart: (acc: any) => void;
  onAddQoalaToCart: (tier: any, duration: 12 | 24) => void;
  onAddManualItem: (name: string, sku: string, price: number) => void;
  onOpenBarcodeModal: () => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(val || 0)));

export default function PaymentSimulatorView({
  batches = [],
  activeBatch = null,
  devices = [],
  accessories = [],
  qoalaTiers = [],
  bankPromos = [],
  bnplProviders = [],
  tradeInDevices = [],
  onSelectBatch,
  onOpenNewBatchModal,
  onDeleteBatch,
  onSetBatchStatus,
  onUpdateBatchMeta,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onAddDeviceToCart,
  onAddAccToCart,
  onAddQoalaToCart,
  onAddManualItem,
  onOpenBarcodeModal,
}: PaymentSimulatorViewProps) {
  const [statusFilter, setStatusFilter] = useState<"ALL" | BatchStatus>("ALL");
  const [localConfig, setLocalConfig] = useState<BatchPaymentConfig>(
    DEFAULT_BATCH_PAYMENT_CONFIG
  );

  const [quickAddType, setQuickAddType] = useState<"DEVICE" | "ACC" | "QOALA">("DEVICE");
  const [quickAddId, setQuickAddId] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualSku, setManualSku] = useState("");
  const [manualPrice, setManualPrice] = useState(0);

  const [copiedSku, setCopiedSku] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const cart = activeBatch?.items ?? [];
  const cfg: BatchPaymentConfig = activeBatch?.paymentConfig || localConfig;

  const updatePaymentCfg = (patch: Partial<BatchPaymentConfig>) => {
    if (activeBatch) {
      onUpdateBatchMeta(activeBatch.id, { paymentConfig: patch });
    } else {
      setLocalConfig((prev) => ({ ...prev, ...patch }));
    }
  };

  const holdCount = batches.filter((b) => b.status === "Hold").length;
  const finishCount = batches.filter((b) => b.status === "Finish").length;
  const filteredBatches = useMemo(() => {
    if (statusFilter === "ALL") return batches;
    return batches.filter((b) => b.status === statusFilter);
  }, [batches, statusFilter]);

  const subtotal = useMemo(
    () => cart.reduce((s, i) => s + Number(i.price || 0) * Number(i.qty || 1), 0),
    [cart]
  );

  const hasDevice = cart.some((i) => i.category === "Device");
  const hasAcc = cart.some((i) => i.category === "Accessory");
  const hasQoala = cart.some((i) => i.category === "Qoala");

  const selectedTradeIn = useMemo(
    () =>
      tradeInDevices.find(
        (t: any, idx: number) =>
          String(t.TradeIn_ID || t.Tipe_Device_Lama || t.Model_Lama || idx) ===
          cfg.selectedTradeInId
      ),
    [tradeInDevices, cfg.selectedTradeInId]
  );

  const handleSelectTradeIn = (id: string) => {
    const found = tradeInDevices.find(
      (t: any, idx: number) =>
        String(t.TradeIn_ID || t.Tipe_Device_Lama || t.Model_Lama || idx) === id
    );
    updatePaymentCfg({
      selectedTradeInId: id,
      tradeInBonus: found ? Number(found.Bonus_TopUp ?? found.TopUp_Bonus ?? 0) : 0,
    });
  };

  const tradeInValue = useMemo(() => {
    if (!selectedTradeIn) return 0;
    const baseA = Number(
      selectedTradeIn.Harga_Grade_A ?? selectedTradeIn.Estimasi_Buyback ?? 0
    );
    const mult =
      cfg.tradeInGrade === "A" ? 1 : cfg.tradeInGrade === "B" ? 0.85 : 0.7;
    return Math.round(baseA * mult) + Number(cfg.tradeInBonus || 0);
  }, [selectedTradeIn, cfg.tradeInGrade, cfg.tradeInBonus]);

  const selectedBank = useMemo(
    () =>
      bankPromos.find(
        (b: any, idx: number) =>
          String(b.Bank_ID || b.Promo_ID || b.Nama_Bank || idx) ===
          cfg.selectedBankId
      ),
    [bankPromos, cfg.selectedBankId]
  );

  const handleSelectBank = (id: string) => {
    const found = bankPromos.find(
      (b: any, idx: number) =>
        String(b.Bank_ID || b.Promo_ID || b.Nama_Bank || idx) === id
    );
    if (!found) {
      updatePaymentCfg({ selectedBankId: id, manualBankDiscount: 0 });
      return;
    }
    const explicit = Number(found.Nominal_Diskon || found.Cashback || 0);
    if (explicit > 0) {
      updatePaymentCfg({ selectedBankId: id, manualBankDiscount: explicit });
      return;
    }
    const match = String(found.Catatan_Promo || "").match(/(\d{1,3}(?:\.\d{3})+)/);
    updatePaymentCfg({
      selectedBankId: id,
      manualBankDiscount: match ? Number(match[1].replace(/\./g, "")) : 0,
    });
  };

  const bankDiscount =
    selectedBank && subtotal >= Number(selectedBank.Min_Transaksi || 0)
      ? Number(cfg.manualBankDiscount || 0)
      : 0;

  const netPayable = Math.max(
    0,
    subtotal -
      (tradeInValue +
        bankDiscount +
        Number(cfg.voucherAmount || 0) +
        Number(cfg.mapclubPoints || 0))
  );
  const financedAmount = Math.max(0, netPayable - Number(cfg.splitDpCash || 0));

  const selectedBnpl = useMemo(
    () =>
      bnplProviders.find(
        (p: any, idx: number) =>
          String(p.BNPL_ID || p.Nama_Provider || idx) === cfg.selectedBnplId
      ) || bnplProviders[0],
    [bnplProviders, cfg.selectedBnplId]
  );

  const monthlyInstallment = useMemo(() => {
    if (cfg.paymentMethod === "FULL" || cfg.tenor <= 0) return financedAmount;
    if (cfg.paymentMethod === "CC_0") return financedAmount / cfg.tenor;
    const rate =
      Number(selectedBnpl?.Bunga_Bulanan_Pct ?? selectedBnpl?.Bunga_Persen ?? 1.99) /
      100;
    const admin = Number(selectedBnpl?.Biaya_Admin ?? 0);
    return (financedAmount * (1 + rate * cfg.tenor) + admin) / cfg.tenor;
  }, [cfg.paymentMethod, cfg.tenor, financedAmount, selectedBnpl]);

  const handleQuickAdd = () => {
    if (quickAddType === "DEVICE") {
      const target =
        devices.find((d: any) => String(d.Device_ID) === quickAddId) || devices[0];
      if (target) onAddDeviceToCart(target);
    } else if (quickAddType === "ACC") {
      const target =
        accessories.find((a: any) => String(a.Acc_ID) === quickAddId) ||
        accessories[0];
      if (target) onAddAccToCart(target);
    } else {
      const target =
        qoalaTiers.find((q: any) => String(q.Tier_ID) === quickAddId) ||
        qoalaTiers[0];
      if (target) onAddQoalaToCart(target, 12);
    }
  };

  const handleCopySku = (sku: string) => {
    navigator.clipboard?.writeText(sku);
    setCopiedSku(sku);
    setTimeout(() => setCopiedSku(null), 1500);
  };

  const handleCopyEtpSummary = () => {
    const devName =
      selectedTradeIn?.Tipe_Device_Lama ||
      selectedTradeIn?.Model_Lama ||
      "Device Lama";
    const summaryText = buildEtpBatchSummary(activeBatch, {
      items: cart,
      subtotal,
      tradeInValue,
      tradeInLabel: devName,
      tradeInGrade: cfg.tradeInGrade,
      bankDiscount,
      voucherAmount: cfg.voucherAmount,
      mapclubPoints: cfg.mapclubPoints,
      netPayable,
      splitDpCash: cfg.splitDpCash,
      paymentMethod: cfg.paymentMethod,
      tenor: cfg.tenor,
      monthlyInstallment,
    });
    navigator.clipboard?.writeText(summaryText);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const phoneValidation = validateMemberMapPhone(activeBatch?.memberMapPhone || "");

  return (
    <div className="space-y-5">
      {/* PANEL ANTREAN BATCH MULTI-STAF */}
      <section
        aria-label="Antrean Batch Keranjang Multi-Staf"
        className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold">
                Manajemen Keranjang Batch Multi-Staf
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pisahkan transaksi per staf &amp; nomor batch agar antrean kasir tidak tercampur.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === "ALL"
                  ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-transparent"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              Semua ({batches.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("Hold")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === "Hold"
                  ? "bg-amber-500 text-slate-950 border-amber-500"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400"
              }`}
            >
              Hold ({holdCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("Finish")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === "Finish"
                  ? "bg-emerald-500 text-slate-950 border-emerald-500"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              Finish ({finishCount})
            </button>

            <button
              type="button"
              onClick={onOpenNewBatchModal}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Batch Baru
            </button>
          </div>
        </div>

        {batches.length === 0 ? (
          <div className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/40 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <strong className="block text-sm text-slate-900 dark:text-white mb-0.5">
                Belum ada Batch Transaksi aktif
              </strong>
              Pilih atau isi identitas staf terlebih dahulu sebelum memasukkan unit, aksesoris, atau Qoala ke keranjang.
            </div>
            <button
              type="button"
              onClick={onOpenNewBatchModal}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
            >
              <UserCheck className="w-4 h-4" />
              Pilih Staf &amp; Mulai Batch #1
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {filteredBatches.map((b) => {
              const isSelected = activeBatch?.id === b.id;
              const batchQty = b.items.reduce((s, i) => s + i.qty, 0);
              const batchSubtotal = b.items.reduce(
                (s, i) => s + Number(i.price || 0) * Number(i.qty || 1),
                0
              );

              return (
                <div
                  key={b.id}
                  className={`p-3 rounded-xl border transition space-y-2 ${
                    isSelected
                      ? "bg-blue-500/10 border-blue-500 shadow-sm"
                      : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectBatch(b.id)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                          Batch #{b.batchNumber}
                        </span>
                        <span className="text-xs font-bold text-blue-600 dark:text-blue-400 truncate">
                          • {b.staffName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">
                        Member MAP: {b.memberMapPhone || "Belum diisi"}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold inline-flex items-center gap-1 ${
                          b.status === "Finish"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                        }`}
                      >
                        {b.status === "Finish" ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <PauseCircle className="w-3 h-3" />
                        )}
                        {b.status}
                      </span>

                      <button
                        type="button"
                        onClick={() => onDeleteBatch(b.id)}
                        aria-label={`Hapus Batch #${b.batchNumber}`}
                        className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => onSelectBatch(b.id)}
                      className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-blue-500"
                    >
                      {batchQty} item • {formatIDR(batchSubtotal)}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSetBatchStatus(b.id, b.status === "Hold" ? "Finish" : "Hold")
                      }
                      aria-label={`Ubah status Batch #${b.batchNumber} ke ${
                        b.status === "Hold" ? "Finish" : "Hold"
                      }`}
                      className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition ${
                        b.status === "Hold"
                          ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                          : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {b.status === "Hold" ? "Tandai Finish" : "Set Hold"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* ZONA 1: KERANJANG KONSULTASI */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingCart className="w-5 h-5 text-blue-600 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-base font-extrabold truncate">
                  {activeBatch
                    ? `1. Batch #${activeBatch.batchNumber} (${activeBatch.staffName})`
                    : "1. Keranjang Konsultasi"}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenBarcodeModal}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600/10 text-blue-600 dark:text-blue-400"
              >
                <ScanBarcode className="w-3.5 h-3.5" /> Scan
              </button>
              {cart.length > 0 && activeBatch && (
                <button
                  type="button"
                  onClick={onClearCart}
                  className="text-xs text-slate-400 hover:text-red-500"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          {/* Detail Staf, Status Hold/Finish & Member MAP untuk Batch Aktif */}
          {activeBatch && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="sim-staff-name"
                    className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                  >
                    Staf Menangani
                  </label>
                  <input
                    id="sim-staff-name"
                    type="text"
                    list="digi-staff-presets"
                    value={activeBatch.staffName}
                    onChange={(e) =>
                      onUpdateBatchMeta(activeBatch.id, { staffName: e.target.value })
                    }
                    placeholder="Nama Staf"
                    className="w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold focus:border-blue-500 focus:outline-none"
                  />
                  <datalist id="digi-staff-presets">
                    {STAFF_PRESETS.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="sim-member-map"
                    className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400 mb-1"
                  >
                    <Phone className="w-3 h-3 text-emerald-500" />
                    <span>Member MAP (No. Telepon)</span>
                  </label>
                  <input
                    id="sim-member-map"
                    type="tel"
                    inputMode="numeric"
                    value={activeBatch.memberMapPhone}
                    onChange={(e) =>
                      onUpdateBatchMeta(activeBatch.id, {
                        memberMapPhone: e.target.value,
                      })
                    }
                    placeholder="081234567890"
                    className="w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {activeBatch.memberMapPhone.trim() !== "" && !phoneValidation.valid && (
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {phoneValidation.message}
                </p>
              )}

              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-400">
                  Status Transaksi Batch #{activeBatch.batchNumber}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onSetBatchStatus(activeBatch.id, "Hold")}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition ${
                      activeBatch.status === "Hold"
                        ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <PauseCircle className="w-4 h-4" />
                    Hold (Ditunda)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetBatchStatus(activeBatch.id, "Finish")}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition ${
                      activeBatch.status === "Finish"
                        ? "bg-emerald-500 text-slate-950 border-emerald-500 shadow-sm"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Finish (Siap ETP)
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeBatch.status === "Hold"
                    ? "Hold: Transaksi masih ditunda karena staf akan menambah item atau menunggu pembayaran."
                    : "Finish: Pesanan lengkap dan siap diteruskan / diinput ke sistem kasir ETP."}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
            <span
              className={`px-2.5 py-1 rounded-full ${
                hasDevice
                  ? "bg-blue-500/15 text-blue-500"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-400"
              }`}
            >
              {hasDevice ? "✓ Unit" : "○ Unit"}
            </span>
            <span
              className={`px-2.5 py-1 rounded-full ${
                hasAcc
                  ? "bg-amber-500/15 text-amber-500"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-400"
              }`}
            >
              {hasAcc ? "✓ Casing/Acc" : "○ Casing/Acc"}
            </span>
            <span
              className={`px-2.5 py-1 rounded-full ${
                hasQoala
                  ? "bg-emerald-500/15 text-emerald-500"
                  : "bg-red-500/10 text-red-500"
              }`}
            >
              {hasQoala ? "✓ 100% Qoala" : "! Wajib Qoala"}
            </span>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {cart.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-500">
                {activeBatch
                  ? `Batch #${activeBatch.batchNumber} masih kosong. Tambahkan item dari katalog atau Tambah Cepat di bawah.`
                  : "Buat atau pilih Batch staf terlebih dahulu untuk mulai mengisi keranjang."}
              </div>
            ) : (
              cart.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-mono text-slate-400">
                      {item.category} • {item.sku}
                    </div>
                    <div className="text-xs font-bold truncate">{item.name}</div>
                    <div className="text-xs font-extrabold text-blue-500">
                      {formatIDR(item.price * item.qty)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Kurangi jumlah ${item.name}`}
                      onClick={() => onUpdateQty(item.id, -1)}
                      className="p-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-bold">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      aria-label={`Tambah jumlah ${item.name}`}
                      onClick={() => onUpdateQty(item.id, 1)}
                      className="p-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Hapus ${item.name}`}
                      onClick={() => onRemoveItem(item.id)}
                      className="p-1 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Tambah Cepat */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex gap-1.5">
              {(["DEVICE", "ACC", "QOALA"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setQuickAddType(t);
                    setQuickAddId("");
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                    quickAddType === t
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                  }`}
                >
                  {t === "DEVICE" ? "Unit" : t === "ACC" ? "Aksesoris" : "Qoala 12B"}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <select
                value={quickAddId}
                onChange={(e) => setQuickAddId(e.target.value)}
                aria-label="Pilih item tambah cepat"
                className="flex-1 min-w-0 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs"
              >
                {quickAddType === "DEVICE" &&
                  devices.map((d: any) => (
                    <option key={d.Device_ID} value={d.Device_ID}>
                      {d.Model_Varian} ({d.Storage})
                    </option>
                  ))}
                {quickAddType === "ACC" &&
                  accessories.map((a: any) => (
                    <option key={a.Acc_ID} value={a.Acc_ID}>
                      {a.Merek} - {a.Nama_Produk}
                    </option>
                  ))}
                {quickAddType === "QOALA" &&
                  qoalaTiers.map((q: any) => (
                    <option key={q.Tier_ID} value={q.Tier_ID}>
                      Qoala {q.Kode_Tier} ({formatIDR(q.Premi_12_Bln)})
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={handleQuickAdd}
                className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
              >
                + Tambah
              </button>
            </div>
          </div>

          {/* Manual Item */}
          <details className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <summary className="text-xs font-semibold text-slate-500 cursor-pointer">
              + Input Item Manual
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Nama Item"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                className="col-span-2 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="SKU"
                value={manualSku}
                onChange={(e) => setManualSku(e.target.value)}
                className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                placeholder="Harga"
                value={manualPrice || ""}
                onChange={(e) => setManualPrice(Number(e.target.value))}
                className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (manualName && manualPrice > 0) {
                    onAddManualItem(
                      manualName,
                      manualSku || "MANUAL",
                      manualPrice
                    );
                    setManualName("");
                    setManualSku("");
                    setManualPrice(0);
                  }
                }}
                className="col-span-2 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
              >
                Simpan Item
              </button>
            </div>
          </details>
        </div>

        {/* ZONA 2: TRADE-IN LAKU6, PROMO & SKEMA CICILAN */}
        <div className="xl:col-span-4 space-y-4">
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-emerald-500" />
              <h3 className="text-sm font-extrabold">2A. Trade-In Laku6</h3>
            </div>
            <select
              value={cfg.selectedTradeInId}
              onChange={(e) => handleSelectTradeIn(e.target.value)}
              aria-label="Pilih perangkat Trade-In"
              className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium"
            >
              <option value="">-- Tanpa Trade-In --</option>
              {tradeInDevices.map((t: any, idx: number) => {
                const key = String(
                  t.TradeIn_ID || t.Tipe_Device_Lama || t.Model_Lama || idx
                );
                const label =
                  t.Tipe_Device_Lama ||
                  t.Model_Lama ||
                  t.Model ||
                  `Device Lama #${idx + 1}`;
                const estA = Number(t.Harga_Grade_A ?? t.Estimasi_Buyback ?? 0);
                return (
                  <option key={key} value={key}>
                    {label} {estA > 0 ? `(Est. ${formatIDR(estA)})` : ""}
                  </option>
                );
              })}
            </select>

            {selectedTradeIn && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1.5">
                  {(["A", "B", "C"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => updatePaymentCfg({ tradeInGrade: g })}
                      className={`py-1.5 rounded-lg text-xs font-bold border ${
                        cfg.tradeInGrade === g
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      Grade {g}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Top-Up Bonus:</span>
                  <input
                    type="number"
                    step={100000}
                    value={cfg.tradeInBonus || ""}
                    onChange={(e) =>
                      updatePaymentCfg({ tradeInBonus: Number(e.target.value) })
                    }
                    className="w-32 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-right font-semibold"
                  />
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-500/10 flex justify-between text-xs font-bold text-emerald-500">
                  <span>Potongan Buyback:</span>
                  <span>-{formatIDR(tradeInValue)}</span>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Banknote className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-extrabold">
                2B. Promo Bank, Voucher &amp; MAPCLUB
              </h3>
            </div>
            <select
              value={cfg.selectedBankId}
              onChange={(e) => handleSelectBank(e.target.value)}
              aria-label="Pilih Promo Bank"
              className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs"
            >
              <option value="">-- Pilih Promo Bank --</option>
              {bankPromos.map((b: any, idx: number) => (
                <option
                  key={String(b.Bank_ID || idx)}
                  value={String(b.Bank_ID || idx)}
                >
                  {b.Nama_Bank} {b.Catatan_Promo ? `— ${b.Catatan_Promo}` : ""}
                </option>
              ))}
            </select>
            {selectedBank && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">Nominal Diskon Bank:</span>
                <input
                  type="number"
                  step={50000}
                  value={cfg.manualBankDiscount || ""}
                  onChange={(e) =>
                    updatePaymentCfg({
                      manualBankDiscount: Number(e.target.value),
                    })
                  }
                  className="w-32 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-right font-semibold"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                placeholder="Voucher (Rp)"
                value={cfg.voucherAmount || ""}
                onChange={(e) =>
                  updatePaymentCfg({ voucherAmount: Number(e.target.value) })
                }
                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                placeholder="MAPCLUB (Rp)"
                value={cfg.mapclubPoints || ""}
                onChange={(e) =>
                  updatePaymentCfg({ mapclubPoints: Number(e.target.value) })
                }
                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-indigo-500" />
              <h3 className="text-sm font-extrabold">
                2C. Skema Cicilan &amp; Split DP
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(["FULL", "CC_0", "BNPL"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => updatePaymentCfg({ paymentMethod: m })}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    cfg.paymentMethod === m
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {m === "FULL" ? "Full Pay" : m === "CC_0" ? "Cicilan 0%" : "BNPL"}
                </button>
              ))}
            </div>
            {cfg.paymentMethod === "BNPL" && bnplProviders.length > 0 && (
              <select
                value={cfg.selectedBnplId}
                onChange={(e) =>
                  updatePaymentCfg({ selectedBnplId: e.target.value })
                }
                aria-label="Pilih Provider BNPL"
                className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                {bnplProviders.map((p: any, idx: number) => (
                  <option
                    key={String(p.BNPL_ID || idx)}
                    value={String(p.BNPL_ID || idx)}
                  >
                    {p.Nama_Provider || p.Provider}
                  </option>
                ))}
              </select>
            )}
            {cfg.paymentMethod !== "FULL" && (
              <div className="grid grid-cols-4 gap-1.5">
                {[3, 6, 12, 24].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updatePaymentCfg({ tenor: t })}
                    className={`py-1.5 rounded-lg text-xs font-bold border ${
                      cfg.tenor === t
                        ? "bg-blue-600 text-white border-blue-600"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {t} Bln
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Split DP Cash/Debit:</span>
              <input
                type="number"
                step={500000}
                value={cfg.splitDpCash || ""}
                placeholder="0"
                onChange={(e) =>
                  updatePaymentCfg({ splitDpCash: Number(e.target.value) })
                }
                className="w-32 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-right font-semibold"
              />
            </div>
          </div>
        </div>

        {/* ZONA 3: LAYAR KASIR MINI-ETP */}
        <div className="xl:col-span-3 bg-slate-900 text-white border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-5 h-5 text-blue-400" />
              <h3 className="text-sm font-extrabold uppercase">
                3. Layar Kasir ETP
              </h3>
            </div>
            {activeBatch && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  activeBatch.status === "Finish"
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-amber-500 text-slate-950"
                }`}
              >
                {activeBatch.status === "Finish" ? "FINISH • SIAP ETP" : "HOLD"}
              </span>
            )}
          </div>

          {activeBatch && (
            <div className="p-2.5 rounded-xl bg-white/5 border border-slate-800 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Batch / Staf:</span>
                <span className="font-bold text-blue-300">
                  Batch #{activeBatch.batchNumber} • {activeBatch.staffName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Member MAP:</span>
                <span className="font-mono font-bold text-emerald-300">
                  {activeBatch.memberMapPhone || "-"}
                </span>
              </div>
            </div>
          )}

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span>{formatIDR(subtotal)}</span>
            </div>
            {tradeInValue > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Trade-In ({cfg.tradeInGrade})</span>
                <span>-{formatIDR(tradeInValue)}</span>
              </div>
            )}
            {bankDiscount > 0 && (
              <div className="flex justify-between text-blue-400">
                <span>Promo Bank</span>
                <span>-{formatIDR(bankDiscount)}</span>
              </div>
            )}
            {cfg.voucherAmount > 0 && (
              <div className="flex justify-between text-amber-400">
                <span>Voucher</span>
                <span>-{formatIDR(cfg.voucherAmount)}</span>
              </div>
            )}
            {cfg.mapclubPoints > 0 && (
              <div className="flex justify-between text-purple-400">
                <span>MAPCLUB</span>
                <span>-{formatIDR(cfg.mapclubPoints)}</span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-800 flex justify-between items-baseline">
              <span className="font-bold">Total Net</span>
              <span className="text-lg font-extrabold text-emerald-400">
                {formatIDR(netPayable)}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-600/20 border border-blue-500/40">
            <div className="text-[11px] text-blue-300">
              {cfg.paymentMethod === "FULL"
                ? "Full Payment"
                : `Cicilan ${cfg.tenor} Bulan`}
            </div>
            <div className="text-xl font-black">
              {formatIDR(monthlyInstallment)}
              {cfg.paymentMethod !== "FULL" ? "/bln" : ""}
            </div>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            <div className="text-[11px] font-bold uppercase text-slate-400 flex items-center justify-between">
              <span>SKU Kasir ({cart.length})</span>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            {cart.map((item) => (
              <div
                key={item.id}
                className="p-2 rounded-lg bg-white/5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-bold text-amber-300 truncate">
                    {item.sku}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {item.name} (x{item.qty})
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Salin SKU ${item.sku}`}
                  onClick={() => handleCopySku(item.sku)}
                  className="p-1.5 rounded bg-white/10 hover:bg-blue-600 shrink-0"
                >
                  {copiedSku === item.sku ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {activeBatch && (
              <button
                type="button"
                onClick={() =>
                  onSetBatchStatus(
                    activeBatch.id,
                    activeBatch.status === "Hold" ? "Finish" : "Hold"
                  )
                }
                className={`w-full py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                  activeBatch.status === "Hold"
                    ? "bg-blue-600 hover:bg-blue-500 text-white"
                    : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30"
                }`}
              >
                {activeBatch.status === "Hold" ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Tandai Finish (Siap ETP)
                  </>
                ) : (
                  <>
                    <PauseCircle className="w-4 h-4" /> Kembalikan ke Hold
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyEtpSummary}
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2"
            >
              {copiedSummary ? (
                <>
                  <Check className="w-4 h-4" /> Tersalin!
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" /> Salin Ringkasan ETP
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
