'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  Database,
  Plus,
  Search,
} from 'lucide-react';
import {
  CartItem,
  MasterAccessory,
  MasterDevice,
  QoalaTier,
} from '@/types/ascg';
import { formatRupiah } from '@/utils/csvParser';

interface MasterPricelistViewProps {
  devices: MasterDevice[];
  accessories: MasterAccessory[];
  qoalaTiers: QoalaTier[];
  onAddToCart: (item: Omit<CartItem, 'qty'>) => void;
  darkMode: boolean;
}

type PricelistTab = 'devices' | 'accessories' | 'qoala';

export default function MasterPricelistView({
  devices,
  accessories,
  qoalaTiers,
  onAddToCart,
  darkMode,
}: MasterPricelistViewProps) {
  const [activeTab, setActiveTab] = useState<PricelistTab>('devices');
  const [query, setQuery] = useState('');
  const [addedId, setAddedId] = useState<string | null>(null);

  const filteredDevices = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return devices;
    return devices.filter(
      (d) =>
        d.namaDevice.toLowerCase().includes(q) ||
        d.deviceId.toLowerCase().includes(q) ||
        d.barcodeEan.toLowerCase().includes(q) ||
        d.varianStorage.toLowerCase().includes(q) ||
        d.warna.toLowerCase().includes(q) ||
        d.kategori.toLowerCase().includes(q)
    );
  }, [devices, query]);

  const filteredAccessories = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return accessories;
    return accessories.filter(
      (a) =>
        a.namaProduk.toLowerCase().includes(q) ||
        a.accId.toLowerCase().includes(q) ||
        a.barcodeEan.toLowerCase().includes(q) ||
        a.brand.toLowerCase().includes(q) ||
        a.kategoriAcc.toLowerCase().includes(q)
    );
  }, [accessories, query]);

  const markAdded = (id: string) => {
    setAddedId(id);
    setTimeout(() => setAddedId(null), 1000);
  };

  const cardBg = darkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = darkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  return (
    <div className={`p-5 rounded-2xl border shadow-sm space-y-5 ${cardBg}`}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Database className="w-5 h-5 text-blue-500" />
            Master Pricelist & SKU/UPC Lookup
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Cari berdasarkan Nama Produk, Infinite/SAP Article, atau Barcode UPC/EAN
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'devices'
                ? 'bg-blue-600 text-white'
                : darkMode
                ? 'bg-slate-800 text-slate-300'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Apple Devices ({devices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accessories')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'accessories'
                ? 'bg-blue-600 text-white'
                : darkMode
                ? 'bg-slate-800 text-slate-300'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Accessories ({accessories.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('qoala')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'qoala'
                ? 'bg-blue-600 text-white'
                : darkMode
                ? 'bg-slate-800 text-slate-300'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Qoala VAS ({qoalaTiers.length})
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ketik nama device, SKU (contoh: DEV-IP17-256), atau scan/ketik kode UPC/EAN..."
          className={`w-full pl-10 pr-4 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${inputBg}`}
        />
      </div>

      {/* Devices Table */}
      {activeTab === 'devices' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className={`border-b ${
                  darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
                }`}
              >
                <th className="py-3 px-3">SKU / UPC</th>
                <th className="py-3 px-3">LOB</th>
                <th className="py-3 px-3">Nama Device</th>
                <th className="py-3 px-3">Varian & Warna</th>
                <th className="py-3 px-3 text-right">Harga SRP</th>
                <th className="py-3 px-3 text-right">Harga Net</th>
                <th className="py-3 px-3 text-center">Stok</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {filteredDevices.map((d) => {
                const isAdded = addedId === d.deviceId;
                return (
                  <tr key={d.deviceId} className="hover:bg-blue-500/5 transition">
                    <td className="py-3 px-3 font-mono">
                      <div className="font-bold">{d.deviceId}</div>
                      <div className="text-[11px] text-slate-400">{d.barcodeEan}</div>
                    </td>
                    <td className="py-3 px-3 font-semibold">{d.kategori}</td>
                    <td className="py-3 px-3 font-bold">{d.namaDevice}</td>
                    <td className="py-3 px-3">
                      {d.varianStorage} • {d.warna}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-400">
                      {formatRupiah(d.hargaSrp)}
                    </td>
                    <td className="py-3 px-3 text-right font-extrabold text-emerald-500">
                      {formatRupiah(d.hargaNet)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          d.statusStok.toLowerCase() === 'ready'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {d.statusStok}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart({
                            id: d.deviceId,
                            sku: d.deviceId,
                            barcodeEan: d.barcodeEan,
                            name: d.namaDevice,
                            variant: `${d.varianStorage} • ${d.warna}`,
                            category: 'Device',
                            priceSrp: d.hargaSrp,
                            priceNet: d.hargaNet,
                            meta: d.statusStok,
                          });
                          markAdded(d.deviceId);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 ${
                          isAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-blue-600 hover:bg-blue-700 text-white'
                        }`}
                      >
                        {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        <span>{isAdded ? 'Added' : 'Cart'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Accessories Table */}
      {activeTab === 'accessories' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className={`border-b ${
                  darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
                }`}
              >
                <th className="py-3 px-3">SKU / Barcode</th>
                <th className="py-3 px-3">Brand</th>
                <th className="py-3 px-3">Kategori</th>
                <th className="py-3 px-3">Nama Produk</th>
                <th className="py-3 px-3 text-right">Harga SRP</th>
                <th className="py-3 px-3 text-right">Harga Net</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {filteredAccessories.slice(0, 100).map((a) => {
                const isAdded = addedId === a.accId;
                return (
                  <tr key={a.accId} className="hover:bg-blue-500/5 transition">
                    <td className="py-3 px-3 font-mono">
                      <div className="font-bold">{a.accId}</div>
                      <div className="text-[11px] text-slate-400">{a.barcodeEan}</div>
                    </td>
                    <td className="py-3 px-3 font-bold text-blue-500">{a.brand}</td>
                    <td className="py-3 px-3">{a.kategoriAcc}</td>
                    <td className="py-3 px-3 font-semibold">{a.namaProduk}</td>
                    <td className="py-3 px-3 text-right text-slate-400">
                      {formatRupiah(a.hargaSrp)}
                    </td>
                    <td className="py-3 px-3 text-right font-extrabold text-emerald-500">
                      {formatRupiah(a.hargaNet)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart({
                            id: a.accId,
                            sku: a.accId,
                            barcodeEan: a.barcodeEan,
                            name: a.namaProduk,
                            variant: `${a.brand} • ${a.kategoriAcc}`,
                            category: 'Accessory',
                            priceSrp: a.hargaSrp,
                            priceNet: a.hargaNet,
                            meta: a.kompatibilitas,
                          });
                          markAdded(a.accId);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 ${
                          isAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-blue-600 hover:bg-blue-700 text-white'
                        }`}
                      >
                        {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        <span>{isAdded ? 'Added' : 'Cart'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Qoala Table */}
      {activeTab === 'qoala' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className={`border-b ${
                  darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
                }`}
              >
                <th className="py-3 px-3">ID</th>
                <th className="py-3 px-3">Kategori Tier Harga Device</th>
                <th className="py-3 px-3 text-right">Premi 24 Bulan (Prioritas)</th>
                <th className="py-3 px-3 text-right">Premi 12 Bulan</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {qoalaTiers.map((q) => {
                const id24 = `${q.qoalaId}-24M`;
                const isAdded = addedId === id24;
                return (
                  <tr key={q.qoalaId} className="hover:bg-blue-500/5 transition">
                    <td className="py-3 px-3 font-mono font-bold">{q.qoalaId}</td>
                    <td className="py-3 px-3 font-semibold">{q.kategoriDevice}</td>
                    <td className="py-3 px-3 text-right font-extrabold text-emerald-500">
                      {formatRupiah(q.premi24Bulan)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-400">
                      {formatRupiah(q.premi12Bulan)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart({
                            id: id24,
                            sku: id24,
                            name: 'Qoala Full Protection (24 Bulan)',
                            variant: q.kategoriDevice,
                            category: 'Qoala',
                            priceSrp: q.premi24Bulan,
                            priceNet: q.premi24Bulan,
                            meta: '24 Bulan',
                          });
                          markAdded(id24);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 ${
                          isAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-emerald-600/90 hover:bg-emerald-600 text-white'
                        }`}
                      >
                        {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        <span>{isAdded ? 'Added' : '+ 24 Bln'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
