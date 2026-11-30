'use client';

import React, { useMemo, useState } from 'react';
import {
  Award,
  Check,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  BundleGroupType,
  CartItem,
  EssentialBundleItem,
  MasterAccessory,
  QoalaTier,
} from '@/types/ascg';
import { formatRupiah } from '@/utils/csvParser';

interface AccessoriesCatalogViewProps {
  accessories: MasterAccessory[];
  essentialBundles: EssentialBundleItem[];
  qoalaTiers: QoalaTier[];
  onAddAccToCart: (item: Omit<CartItem, 'qty'>) => void;
  onAddQoalaToCart: (item: Omit<CartItem, 'qty'>) => void;
  darkMode: boolean;
}

const BUNDLE_GROUPS: BundleGroupType[] = [
  'Casing',
  'Adapter',
  'Screen Protector',
  'Camera Lens Protector',
  'Watch Band & Strap',
];

export default function AccessoriesCatalogView({
  accessories,
  essentialBundles,
  qoalaTiers,
  onAddAccToCart,
  onAddQoalaToCart,
  darkMode,
}: AccessoriesCatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [activeBundleGroup, setActiveBundleGroup] = useState<BundleGroupType | 'ALL'>('ALL');
  const [recentlyAddedId, setRecentlyAddedId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(['ALL']);
    accessories.forEach((a) => {
      if (a.kategoriAcc) set.add(a.kategoriAcc);
    });
    return Array.from(set);
  }, [accessories]);

  const brands = useMemo(() => {
    const set = new Set<string>(['ALL']);
    accessories.forEach((a) => {
      if (a.brand) set.add(a.brand);
    });
    return Array.from(set);
  }, [accessories]);

  const filteredBundles = useMemo(() => {
    if (activeBundleGroup === 'ALL') return essentialBundles;
    return essentialBundles.filter((b) => b.bundleGroup === activeBundleGroup);
  }, [essentialBundles, activeBundleGroup]);

  const filteredAccessories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return accessories.filter((item) => {
      const matchCat = selectedCategory === 'ALL' || item.kategoriAcc === selectedCategory;
      const matchBrand = selectedBrand === 'ALL' || item.brand === selectedBrand;
      const matchQuery =
        !q ||
        item.namaProduk.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.kompatibilitas.toLowerCase().includes(q) ||
        item.accId.toLowerCase().includes(q) ||
        item.barcodeEan.toLowerCase().includes(q);
      return matchCat && matchBrand && matchQuery;
    });
  }, [accessories, searchQuery, selectedCategory, selectedBrand]);

  const triggerAddedFeedback = (id: string) => {
    setRecentlyAddedId(id);
    setTimeout(() => setRecentlyAddedId(null), 1200);
  };

  const cardBg = darkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  return (
    <div className="space-y-8">
      {/* Section 1: Essential Bundle Matrix */}
      <section className={`p-5 rounded-2xl border shadow-sm space-y-4 ${cardBg}`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-blue-500 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Hero Kit & Tiered Attach Rate Matrix
            </span>
            <h2 className="text-lg font-bold mt-0.5">
              Paket Rekomendasi Wajib (Essential Bundles)
            </h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setActiveBundleGroup('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeBundleGroup === 'ALL'
                  ? 'bg-blue-600 text-white'
                  : darkMode
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              Semua Kategori
            </button>
            {BUNDLE_GROUPS.map((grp) => (
              <button
                key={grp}
                onClick={() => setActiveBundleGroup(grp)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeBundleGroup === grp
                    ? 'bg-blue-600 text-white'
                    : darkMode
                    ? 'bg-slate-800 text-slate-300'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {grp}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredBundles.map((bundle) => {
            const added = recentlyAddedId === bundle.bundleId;
            return (
              <div
                key={bundle.bundleId}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/15 text-blue-500">
                      {bundle.bundleGroup}
                    </span>
                    {bundle.isBestSeller && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-500 flex items-center gap-1">
                        <Award className="w-3 h-3" /> [Best Seller]
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold leading-snug">{bundle.namaItem}</h3>
                  <p className="text-xs text-slate-400">
                    Segmen: <span className="font-medium">{bundle.segmenTarget}</span>
                  </p>
                  <p className="text-xs text-emerald-500 font-medium">
                    {bundle.highlightValue}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-700/20 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-extrabold">{formatRupiah(bundle.hargaBundle)}</p>
                    {bundle.hargaNormal > bundle.hargaBundle && (
                      <p className="text-[11px] line-through text-slate-400">
                        {formatRupiah(bundle.hargaNormal)}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onAddAccToCart({
                        id: bundle.skuAcc || bundle.bundleId,
                        sku: bundle.skuAcc || bundle.bundleId,
                        name: bundle.namaItem,
                        variant: `${bundle.brand} • ${bundle.bundleGroup}`,
                        category: 'Accessory',
                        priceSrp: bundle.hargaNormal,
                        priceNet: bundle.hargaBundle,
                        meta: bundle.namaPaket,
                      });
                      triggerAddedFeedback(bundle.bundleId);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                      added
                        ? 'bg-emerald-600 text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{added ? 'Ditambahkan' : 'Tambah'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Quick Qoala 24-Month Protection Upsell Cards */}
      <section className={`p-5 rounded-2xl border shadow-sm space-y-4 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-500" />
              Proteksi Qoala Full Protection (Prioritas Tenor 24 Bulan)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Tawarkan perlindungan 24 bulan terlebih dahulu untuk proteksi maksimal & high-value attachment
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {qoalaTiers.map((q) => {
            const itemId = `${q.qoalaId}-24M`;
            const added = recentlyAddedId === itemId;
            return (
              <div
                key={q.qoalaId}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-1">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500">
                    24 Bulan (Rekomendasi Utama)
                  </span>
                  <h4 className="text-sm font-bold pt-1">{q.kategoriDevice}</h4>
                  <p className="text-xs text-slate-400">{q.cakupanProteksi}</p>
                </div>

                <div className="pt-3 border-t border-slate-700/20 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-extrabold text-emerald-500">
                      {formatRupiah(q.premi24Bulan)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Opsi 12 Bln: {formatRupiah(q.premi12Bulan)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddQoalaToCart({
                        id: itemId,
                        sku: itemId,
                        name: `Qoala Full Protection (24 Bulan)`,
                        variant: q.kategoriDevice,
                        category: 'Qoala',
                        priceSrp: q.premi24Bulan,
                        priceNet: q.premi24Bulan,
                        meta: '24 Bulan',
                      });
                      triggerAddedFeedback(itemId);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                      added
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-600/90 hover:bg-emerald-600 text-white'
                    }`}
                  >
                    {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{added ? 'Masuk Cart' : 'Pilih 24 Bln'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 3: Full Master Accessories Catalog */}
      <section className={`p-5 rounded-2xl border shadow-sm space-y-4 ${cardBg}`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Package className="w-5 h-5 text-blue-500" />
              Katalog Lengkap Aksesoris ({filteredAccessories.length} SKU)
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full md:w-auto">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari casing, charger, SKU, EAN..."
                className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 ${inputBg}`}
              />
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className={`px-3 py-2 rounded-xl border text-xs font-medium ${inputBg}`}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'ALL' ? 'Semua Kategori' : c}
                </option>
              ))}
            </select>

            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className={`px-3 py-2 rounded-xl border text-xs font-medium ${inputBg}`}
            >
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b === 'ALL' ? 'Semua Brand' : b}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAccessories.slice(0, 60).map((acc) => {
            const added = recentlyAddedId === acc.accId;
            return (
              <div
                key={acc.accId}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-blue-500">{acc.brand}</span>
                    <span className="text-slate-400 font-mono">{acc.accId}</span>
                  </div>
                  <h4 className="text-sm font-bold leading-snug">{acc.namaProduk}</h4>
                  <p className="text-xs text-slate-400">Kompatibel: {acc.kompatibilitas}</p>
                  <p className="text-xs text-slate-400">{acc.highlightFitur}</p>
                </div>

                <div className="pt-3 border-t border-slate-700/20 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-extrabold">{formatRupiah(acc.hargaNet)}</p>
                    {acc.diskon > 0 && (
                      <p className="text-[11px] line-through text-slate-400">
                        {formatRupiah(acc.hargaSrp)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddAccToCart({
                        id: acc.accId,
                        sku: acc.accId,
                        barcodeEan: acc.barcodeEan,
                        name: acc.namaProduk,
                        variant: `${acc.brand} • ${acc.kategoriAcc}`,
                        category: 'Accessory',
                        priceSrp: acc.hargaSrp,
                        priceNet: acc.hargaNet,
                        meta: acc.kompatibilitas,
                      });
                      triggerAddedFeedback(acc.accId);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                      added
                        ? 'bg-emerald-600 text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{added ? 'Masuk Cart' : '+ Cart'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
