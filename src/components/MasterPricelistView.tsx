'use client';

import React, { useMemo, useState } from 'react';
import {
  AccessoryArticle,
  DeviceArticle,
  QoalaProtectionTier,
} from '@/types/ascg';

interface Props {
  devices: DeviceArticle[];
  accessories: AccessoryArticle[];
  qoalaTiers: QoalaProtectionTier[];
}

export default function MasterPricelistView({
  devices,
  accessories,
  qoalaTiers,
}: Props) {
  const [tab, setTab] = useState<'devices' | 'accessories' | 'qoala'>('devices');
  const [query, setQuery] = useState('');
  const [lobFilter, setLobFilter] = useState('ALL');
  const [hideEol, setHideEol] = useState(false);

  const formatRupiah = (num: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);

  const filteredDevices = useMemo(() => {
    const q = query.toLowerCase().trim();
    return devices.filter((d) => {
      if (hideEol && d.statusSku === 'EOL') return false;
      if (lobFilter !== 'ALL' && d.lob !== lobFilter) return false;
      if (!q) return true;
      return (
        d.sku.toLowerCase().includes(q) ||
        d.cleanSku.toLowerCase().includes(q) ||
        d.namaProduk.toLowerCase().includes(q) ||
        d.modelSeries.toLowerCase().includes(q)
      );
    });
  }, [devices, query, lobFilter, hideEol]);

  const filteredAccessories = useMemo(() => {
    const q = query.toLowerCase().trim();
    return accessories.filter((a) => {
      if (hideEol && a.statusSku === 'EOL') return false;
      if (!q) return true;
      return (
        a.sku.toLowerCase().includes(q) ||
        a.namaProduk.toLowerCase().includes(q) ||
        a.brand.toLowerCase().includes(q) ||
        a.kategori.toLowerCase().includes(q)
      );
    });
  }, [accessories, query, hideEol]);

  return (
    <div className="space-y-5">
      {/* Header Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTab('devices')}
            className={`px-4 py-2 rounded-xl text-sm font-bold ${
              tab === 'devices'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            Apple Devices ({devices.length})
          </button>
          <button
            onClick={() => setTab('accessories')}
            className={`px-4 py-2 rounded-xl text-sm font-bold ${
              tab === 'accessories'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            Accessories & AppleCare+ ({accessories.length})
          </button>
          <button
            onClick={() => setTab('qoala')}
            className={`px-4 py-2 rounded-xl text-sm font-bold ${
              tab === 'qoala'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            Proteksi Qoala ({qoalaTiers.length} Tier)
          </button>
        </div>

        {tab !== 'qoala' && (
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={hideEol}
              onChange={(e) => setHideEol(e.target.checked)}
              className="rounded"
            />
            Sembunyikan SKU EOL
          </label>
        )}
      </div>

      {/* Search & Filter */}
      {tab !== 'qoala' && (
        <div className="flex flex-wrap gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari SAP Article / SKU, nama produk, kapasitas, warna..."
            className="flex-1 min-w-[240px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm"
          />
          {tab === 'devices' && (
            <select
              value={lobFilter}
              onChange={(e) => setLobFilter(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
            >
              <option value="ALL">Semua LOB</option>
              <option value="iPhone">iPhone</option>
              <option value="iPad">iPad</option>
              <option value="MacBook">MacBook</option>
              <option value="Apple Watch">Apple Watch</option>
              <option value="AirPods">AirPods</option>
            </select>
          )}
        </div>
      )}

      {/* TAB 1: TABLE APPLE DEVICES */}
      {tab === 'devices' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 uppercase">
              <tr>
                <th className="p-3">SAP Article / SKU</th>
                <th className="p-3">LOB</th>
                <th className="p-3">Deskripsi Produk</th>
                <th className="p-3 text-right">Harga Normal</th>
                <th className="p-3 text-right">Harga Promo / Aktif</th>
                <th className="p-3">Keterangan / Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredDevices.slice(0, 150).map((d) => (
                <tr key={d.sku} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="p-3 font-mono font-bold text-blue-600">{d.sku}</td>
                  <td className="p-3 font-semibold">{d.lob}</td>
                  <td className="p-3 font-medium">{d.namaProduk}</td>
                  <td className="p-3 text-right text-slate-400">
                    {formatRupiah(d.hargaNormal)}
                  </td>
                  <td className="p-3 text-right font-extrabold">
                    {formatRupiah(d.hargaAktif)}
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        d.statusSku === 'EOL'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {d.statusSku}
                    </span>
                    {d.periodePromo && (
                      <span className="ml-2 text-slate-500">{d.periodePromo}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: TABLE ACCESSORIES */}
      {tab === 'accessories' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 uppercase">
              <tr>
                <th className="p-3">SAP Article</th>
                <th className="p-3">Brand</th>
                <th className="p-3">Kategori</th>
                <th className="p-3">Nama Produk</th>
                <th className="p-3 text-right">SRP Normal</th>
                <th className="p-3 text-right">Harga Aktif</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAccessories.slice(0, 150).map((a) => (
                <tr key={a.sku} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="p-3 font-mono font-bold text-blue-600">{a.sku}</td>
                  <td className="p-3 font-bold">{a.brand}</td>
                  <td className="p-3">{a.kategori}</td>
                  <td className="p-3 font-medium">{a.namaProduk}</td>
                  <td className="p-3 text-right text-slate-400">
                    {formatRupiah(a.hargaNormal)}
                  </td>
                  <td className="p-3 text-right font-extrabold">
                    {formatRupiah(a.hargaAktif)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: TABLE HARGA PROTEKSI QOALA (8 TIER) */}
      {tab === 'qoala' && (
        <div className="overflow-x-auto rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 uppercase">
              <tr>
                <th className="p-3.5">Kode Plan</th>
                <th className="p-3.5">Tier Harga Perangkat</th>
                <th className="p-3.5 text-right bg-indigo-100/70 dark:bg-indigo-900/50">
                  Premi 24 Bulan (Prioritas)
                </th>
                <th className="p-3.5 text-right">Premi 18 Bulan</th>
                <th className="p-3.5 text-right">Premi 12 Bulan</th>
                <th className="p-3.5">Cakupan Perlindungan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {qoalaTiers.map((q) => (
                <tr key={q.kodePlan} className="hover:bg-indigo-50/30 dark:hover:bg-indigo-950/20">
                  <td className="p-3.5 font-mono font-bold text-indigo-600">{q.kodePlan}</td>
                  <td className="p-3.5 font-semibold">
                    {formatRupiah(q.minHarga)} – {formatRupiah(q.maxHarga)}
                  </td>
                  <td className="p-3.5 text-right font-extrabold text-indigo-700 dark:text-indigo-300 bg-indigo-50/50 dark:bg-indigo-950/30">
                    {formatRupiah(q.premi24Bulan)}
                  </td>
                  <td className="p-3.5 text-right font-semibold">
                    {formatRupiah(q.premi18Bulan)}
                  </td>
                  <td className="p-3.5 text-right font-semibold">
                    {formatRupiah(q.premi12Bulan)}
                  </td>
                  <td className="p-3.5 text-slate-600 dark:text-slate-400">
                    {q.cakupanProteksi}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
