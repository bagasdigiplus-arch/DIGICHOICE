// src/components/AccessoriesCatalogView.tsx
'use client';

import React, { useMemo, useState } from 'react';
import { AccessoryArticle, EssentialBundleItem } from '@/types/ascg';

interface Props {
  accessories: AccessoryArticle[];
  essentialBundles: EssentialBundleItem[];
}

export default function AccessoriesCatalogView({ accessories, essentialBundles }: Props) {
  const [activeTab, setActiveTab] = useState<'all' | 'bundles'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBrand, setSelectedBrand] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedCompatibility, setSelectedCompatibility] = useState('ALL');

  const brands = useMemo(() => {
    const set = new Set(accessories.map((a) => a.brand).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [accessories]);

  const categories = useMemo(() => {
    const set = new Set(accessories.map((a) => a.kategori).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [accessories]);

  const compatibilities = useMemo(() => {
    const set = new Set(accessories.map((a) => a.kompatibilitas).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [accessories]);

  const filteredAccessories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return accessories.filter((item) => {
      if (selectedBrand !== 'ALL' && item.brand !== selectedBrand) return false;
      if (selectedCategory !== 'ALL' && item.kategori !== selectedCategory) return false;
      if (selectedCompatibility !== 'ALL' && item.kompatibilitas !== selectedCompatibility)
        return false;
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.namaProduk.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.kompatibilitas.toLowerCase().includes(q)
      );
    });
  }, [accessories, searchQuery, selectedBrand, selectedCategory, selectedCompatibility]);

  const formatRupiah = (num: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);

  return (
    <div className="space-y-6">
      {/* Header & Sub-tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Katalog Accessories & Essential Bundles
          </h2>
          <p className="text-xs text-slate-500">
            Total {accessories.length.toLocaleString('id-ID')} SKU/Article tersinkronisasi dari Master Database
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold ${
              activeTab === 'all'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            Semua Article Accessories ({accessories.length})
          </button>
          <button
            onClick={() => setActiveTab('bundles')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold ${
              activeTab === 'bundles'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            Essential Bundles ({essentialBundles.length})
          </button>
        </div>
      </div>

      {activeTab === 'all' ? (
        <>
          {/* Filter Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari SKU, nama aksesoris, tipe iPhone..."
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            >
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b === 'ALL' ? 'Semua Brand / Merek' : b}
                </option>
              ))}
            </select>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'ALL' ? 'Semua Kategori' : c}
                </option>
              ))}
            </select>
            <select
              value={selectedCompatibility}
              onChange={(e) => setSelectedCompatibility(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            >
              {compatibilities.map((comp) => (
                <option key={comp} value={comp}>
                  {comp === 'ALL' ? 'Semua Kompatibilitas Device' : comp}
                </option>
              ))}
            </select>
          </div>

          {/* Grid Kartu Produk Accessories */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredAccessories.slice(0, 120).map((acc) => (
              <div
                key={acc.sku}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between shadow-sm hover:border-blue-400 transition"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {acc.brand}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{acc.sku}</span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                    {acc.namaProduk}
                  </h3>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                      {acc.kategori}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                      {acc.kompatibilitas}
                    </span>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between">
                  <div>
                    <p className="text-base font-extrabold text-slate-900 dark:text-white">
                      {formatRupiah(acc.hargaAktif)}
                    </p>
                    {acc.nominalDiskon > 0 && (
                      <p className="text-xs text-slate-400 line-through">
                        {formatRupiah(acc.hargaNormal)}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {acc.tierHarga}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {filteredAccessories.length > 120 && (
            <p className="text-xs text-center text-slate-500">
              Menampilkan 120 dari {filteredAccessories.length} article. Gunakan filter atau pencarian SKU untuk hasil lebih spesifik.
            </p>
          )}
        </>
      ) : (
        /* Grid Essential Bundles (5 Kategori dari Tab 4) */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {essentialBundles.map((b) => (
            <div
              key={`${b.bundleCategory}-${b.bundleId}`}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {b.bundleCategory} • {b.bundleId}
                </span>
                <span className="text-xs font-mono text-slate-400">{b.sapArticleAksesoris}</span>
              </div>
              <h3 className="text-base font-bold">{b.namaPaket}</h3>
              <p className="text-xs text-slate-500">
                Target: <span className="font-semibold text-slate-700 dark:text-slate-300">{b.targetDevice}</span> • Item: {b.itemAksesoris}
              </p>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between items-center text-sm">
                <div>
                  <p className="text-xs text-slate-500">Harga Paket Promo</p>
                  <p className="text-lg font-extrabold text-blue-600">{formatRupiah(b.hargaPaketPromo)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Benefit</p>
                  <p className="text-xs font-semibold text-emerald-600">{b.benefitPelanggan}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
