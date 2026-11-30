// src/components/PaymentSimulatorView.tsx
'use client';

import React, { useMemo, useState } from 'react';
import {
  AccessoryArticle,
  DeviceArticle,
  LobCategory,
  PromoPaymentScheme,
  QoalaProtectionTier,
  TradeInReference,
} from '@/types/ascg';
import { getQoalaTierByPrice } from '@/utils/csvParser';

interface Props {
  devices: DeviceArticle[];
  accessories: AccessoryArticle[];
  qoalaTiers: QoalaProtectionTier[];
  promoPayments: PromoPaymentScheme[];
  tradeInList: TradeInReference[];
}

interface CartItem {
  sku: string;
  nama: string;
  kategori: string;
  harga: number;
  qty: number;
  isDevice: boolean;
}

export default function PaymentSimulatorView({
  devices,
  accessories,
  qoalaTiers,
  promoPayments,
  tradeInList,
}: Props) {
  // Cascade Selector States (Revisi 1: Kategori Produk -> Kategori Device/Acc -> Tipe -> Merk/Varian)
  const [productGroup, setProductGroup] = useState<'Device' | 'Accessories'>('Device');
  const [selectedSubCategory, setSelectedSubCategory] = useState<string>('iPhone');
  const [selectedType, setSelectedType] = useState<string>('');
  const [selectedSku, setSelectedSku] = useState<string>('');

  // Keranjang Mini-ETP
  const [cart, setCart] = useState<CartItem[]>([]);

  // Proteksi Qoala (Default wajib 24 bulan sesuai Revisi 1)
  const [qoalaTenor, setQoalaTenor] = useState<24 | 18 | 12 | 0>(24);

  // Trade-In & Cicilan
  const [selectedTradeInModel, setSelectedTradeInModel] = useState<string>('');
  const [selectedTenorCicilan, setSelectedTenorCicilan] = useState<number>(12);

  // Opsi Level 2: Kategori Device / Kategori Acc
  const subCategoryOptions = useMemo(() => {
    if (productGroup === 'Device') {
      return ['iPhone', 'iPad', 'MacBook', 'Apple Watch', 'AirPods'] as LobCategory[];
    }
    const set = new Set(accessories.map((a) => a.kategori).filter(Boolean));
    return Array.from(set).sort();
  }, [productGroup, accessories]);

  // Opsi Level 3: Tipe Device / Tipe Acc
  const typeOptions = useMemo(() => {
    if (productGroup === 'Device') {
      const list = devices.filter(
        (d) => d.lob === selectedSubCategory && d.statusSku !== 'EOL' && d.hargaAktif > 0
      );
      return Array.from(new Set(list.map((d) => d.modelSeries))).sort();
    } else {
      const list = accessories.filter(
        (a) => a.kategori === selectedSubCategory && a.statusSku !== 'EOL' && a.hargaAktif > 0
      );
      return Array.from(new Set(list.map((a) => a.kompatibilitas))).sort();
    }
  }, [productGroup, selectedSubCategory, devices, accessories]);

  const activeType =
    selectedType && typeOptions.includes(selectedType) ? selectedType : typeOptions[0] || '';

  // Opsi Level 4: Merk / Varian SKU Spesifik
  const variantOptions = useMemo(() => {
    if (productGroup === 'Device') {
      return devices.filter(
        (d) =>
          d.lob === selectedSubCategory &&
          d.modelSeries === activeType &&
          d.statusSku !== 'EOL' &&
          d.hargaAktif > 0
      );
    }
    return accessories.filter(
      (a) =>
        a.kategori === selectedSubCategory &&
        a.kompatibilitas === activeType &&
        a.statusSku !== 'EOL' &&
        a.hargaAktif > 0
    );
  }, [productGroup, selectedSubCategory, activeType, devices, accessories]);

  const activeVariant =
    variantOptions.find((v) => v.sku === selectedSku) || variantOptions[0] || null;

  const formatRupiah = (num: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);

  const handleAddToCart = () => {
    if (!activeVariant) return;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.sku === activeVariant.sku);
      if (idx > -1) {
        const updated = [...prev];
        updated[idx].qty += 1;
        return updated;
      }
      return [
        ...prev,
        {
          sku: activeVariant.sku,
          nama: activeVariant.namaProduk,
          kategori:
            productGroup === 'Device'
              ? (activeVariant as DeviceArticle).lob
              : `${(activeVariant as AccessoryArticle).brand} - ${(activeVariant as AccessoryArticle).kategori}`,
          harga: activeVariant.hargaAktif,
          qty: 1,
          isDevice: productGroup === 'Device',
        },
      ];
    });
  };

  // Hitung Device Utama untuk penentuan Tier Qoala
  const primaryDevicePrice = useMemo(() => {
    const deviceItems = cart.filter((c) => c.isDevice);
    if (deviceItems.length > 0) {
      return Math.max(...deviceItems.map((d) => d.harga));
    }
    if (productGroup === 'Device' && activeVariant) {
      return activeVariant.hargaAktif;
    }
    return 0;
  }, [cart, productGroup, activeVariant]);

  const activeQoalaTier = useMemo(() => {
    if (primaryDevicePrice <= 0) return null;
    return getQoalaTierByPrice(primaryDevicePrice, qoalaTiers);
  }, [primaryDevicePrice, qoalaTiers]);

  const qoalaCost = useMemo(() => {
    if (!activeQoalaTier || qoalaTenor === 0) return 0;
    if (qoalaTenor === 24) return activeQoalaTier.premi24Bulan;
    if (qoalaTenor === 18) return activeQoalaTier.premi18Bulan;
    return activeQoalaTier.premi12Bulan;
  }, [activeQoalaTier, qoalaTenor]);

  const tradeInDeduction = useMemo(() => {
    const found = tradeInList.find((t) => t.modelLama === selectedTradeInModel);
    return found ? found.estimasiGradeA + found.bonusTradeIn : 0;
  }, [tradeInList, selectedTradeInModel]);

  const subtotalCart = useMemo(
    () => cart.reduce((sum, item) => sum + item.harga * item.qty, 0),
    [cart]
  );

  const grandTotal = Math.max(0, subtotalCart + qoalaCost - tradeInDeduction);
  const cicilanPerBulan = selectedTenorCicilan > 0 ? Math.round(grandTotal / selectedTenorCicilan) : grandTotal;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* KIRI: Cascade Selector Produk (7 Kolom) */}
      <div className="lg:col-span-7 space-y-5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-base font-bold">
            1. Pilih Produk (Cascade Selector Master Database)
          </h3>

          {/* Step 1: Kategori Produk (Device / Accessories) */}
          <div className="grid grid-cols-2 gap-2">
            {(['Device', 'Accessories'] as const).map((grp) => (
              <button
                key={grp}
                onClick={() => {
                  setProductGroup(grp);
                  setSelectedSubCategory(grp === 'Device' ? 'iPhone' : 'Case');
                  setSelectedType('');
                  setSelectedSku('');
                }}
                className={`py-2.5 px-4 rounded-xl text-sm font-bold border transition ${
                  productGroup === grp
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {grp === 'Device' ? 'Apple Device' : 'Accessories & Proteksi'}
              </button>
            ))}
          </div>

          {/* Step 2, 3, 4: Kategori -> Tipe -> Merk / Varian SKU */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {productGroup === 'Device' ? 'Kategori Device (LOB)' : 'Kategori Accessories'}
              </label>
              <select
                value={selectedSubCategory}
                onChange={(e) => {
                  setSelectedSubCategory(e.target.value);
                  setSelectedType('');
                  setSelectedSku('');
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {subCategoryOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {productGroup === 'Device' ? 'Tipe Device' : 'Tipe / Kompatibilitas'}
              </label>
              <select
                value={activeType}
                onChange={(e) => {
                  setSelectedType(e.target.value);
                  setSelectedSku('');
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {typeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {productGroup === 'Device' ? 'Varian SKU' : 'Merk & Varian Article'}
              </label>
              <select
                value={activeVariant?.sku || ''}
                onChange={(e) => setSelectedSku(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
              >
                {variantOptions.map((v) => (
                  <option key={v.sku} value={v.sku}>
                    {productGroup === 'Accessories' ? `[${(v as AccessoryArticle).brand}] ` : ''}
                    {v.namaProduk} ({v.sku})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Preview Item Terpilih */}
          {activeVariant && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-slate-500">{activeVariant.sku}</p>
                <p className="text-sm font-bold">{activeVariant.namaProduk}</p>
                <p className="text-base font-extrabold text-blue-600 mt-0.5">
                  {formatRupiah(activeVariant.hargaAktif)}
                </p>
              </div>
              <button
                onClick={handleAddToCart}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm"
              >
                + Tambah ke Simulasi
              </button>
            </div>
          )}
        </div>

        {/* Section 2: Proteksi Qoala Full Protection (Default 24 Bulan) */}
        <div className="rounded-2xl border-2 border-indigo-500/30 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-indigo-700 dark:text-indigo-400">
              2. Proteksi Qoala Full Protection (Rekomendasi Utama: 24 Bulan)
            </h3>
            {activeQoalaTier && (
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                {activeQoalaTier.kodePlan}
              </span>
            )}
          </div>

          {activeQoalaTier ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  {
                    tenor: 24 as const,
                    label: '24 Bulan (Best Value)',
                    price: activeQoalaTier.premi24Bulan,
                  },
                  {
                    tenor: 18 as const,
                    label: '18 Bulan',
                    price: activeQoalaTier.premi18Bulan,
                  },
                  {
                    tenor: 12 as const,
                    label: '12 Bulan',
                    price: activeQoalaTier.premi12Bulan,
                  },
                  {
                    tenor: 0 as const,
                    label: 'Tanpa Proteksi',
                    price: 0,
                  },
                ].map((opt) => (
                  <button
                    key={opt.tenor}
                    onClick={() => setQoalaTenor(opt.tenor)}
                    className={`p-3 rounded-xl border text-left transition ${
                      qoalaTenor === opt.tenor
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 ring-1 ring-indigo-600'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p className="text-sm font-extrabold text-indigo-600 mt-1">
                      {opt.price === 0 ? 'Rp 0' : formatRupiah(opt.price)}
                    </p>
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">{activeQoalaTier.cakupanProteksi}</p>
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Pilih atau tambahkan Apple Device terlebih dahulu untuk menghitung tier premi Qoala secara otomatis.
            </p>
          )}
        </div>
      </div>

      {/* KANAN: Ringkasan Mini-ETP & Simulasi Cicilan (5 Kolom) */}
      <div className="lg:col-span-5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 sticky top-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-base font-bold">Ringkasan Mini-ETP & Cicilan</h3>
            {cart.length > 0 && (
              <button
                onClick={() => setCart([])}
                className="text-xs text-rose-600 hover:underline font-semibold"
              >
                Reset Keranjang
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              Keranjang simulasi masih kosong. Tambahkan Device atau Accessories dari panel kiri.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {cart.map((item) => (
                <div
                  key={item.sku}
                  className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"
                >
                  <div className="pr-2">
                    <p className="font-bold">{item.nama}</p>
                    <p className="text-slate-400 font-mono">
                      {item.sku} • {item.qty}x
                    </p>
                  </div>
                  <p className="font-extrabold whitespace-nowrap">
                    {formatRupiah(item.harga * item.qty)}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Opsi Trade-In Laku6 */}
          {tradeInList.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Potongan Trade-In Laku6 (Opsional)
              </label>
              <select
                value={selectedTradeInModel}
                onChange={(e) => setSelectedTradeInModel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="">Tidak Trade-In</option>
                {tradeInList.map((t, idx) => (
                  <option key={idx} value={t.modelLama}>
                    {t.modelLama} ({t.kapasitas}) — Estimasi {formatRupiah(t.estimasiGradeA + t.bonusTradeIn)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Rincian Biaya */}
          <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Subtotal Produk</span>
              <span className="font-semibold">{formatRupiah(subtotalCart)}</span>
            </div>
            <div className="flex justify-between text-indigo-600">
              <span>Proteksi Qoala ({qoalaTenor > 0 ? `${qoalaTenor} Bln` : 'Off'})</span>
              <span className="font-semibold">+ {formatRupiah(qoalaCost)}</span>
            </div>
            {tradeInDeduction > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>Estimasi Potongan Trade-In</span>
                <span className="font-semibold">- {formatRupiah(tradeInDeduction)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold pt-2 border-t border-slate-200 dark:border-slate-700">
              <span>Total Transaksi</span>
              <span className="text-blue-600">{formatRupiah(grandTotal)}</span>
            </div>
          </div>

          {/* Pilihan Tenor Cicilan 0% */}
          <div className="p-3.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Tenor Cicilan 0% CC / BNPL
              </span>
              <div className="flex gap-1">
                {[3, 6, 12, 24].map((t) => (
                  <button
                    key={t}
                    onClick={() => setSelectedTenorCicilan(t)}
                    className={`px-2 py-1 rounded text-xs font-bold ${
                      selectedTenorCicilan === t
                        ? 'bg-blue-600 text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600'
                    }`}
                  >
                    {t}x
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-baseline justify-between pt-1">
              <span className="text-xs text-slate-500">Estimasi per bulan:</span>
              <span className="text-lg font-extrabold text-blue-700 dark:text-blue-400">
                {formatRupiah(cicilanPerBulan)}/bln
              </span>
            </div>
            {promoPayments.length > 0 && (
              <p className="text-[11px] text-slate-500">
                Partner aktif: {promoPayments.map((p) => p.bankAtauPartner).slice(0, 5).join(', ')}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
