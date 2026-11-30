// src/components/ComparisonMatrixView.tsx
'use client';

import React, { useMemo, useState } from 'react';
import {
  DeviceArticle,
  EssentialBundleItem,
  LegacyDeviceItem,
  LobCategory,
  QoalaProtectionTier,
} from '@/types/ascg';
import { extractCleanModelName, getQoalaTierByPrice } from '@/utils/csvParser';

interface Props {
  devices: DeviceArticle[];
  legacyDevices: LegacyDeviceItem[];
  essentialBundles: EssentialBundleItem[];
  qoalaTiers: QoalaProtectionTier[];
}

const LOB_TABS: LobCategory[] = ['iPhone', 'iPad', 'MacBook', 'Apple Watch', 'AirPods'];

export default function ComparisonMatrixView({
  devices,
  legacyDevices,
  essentialBundles,
  qoalaTiers,
}: Props) {
  const [selectedLob, setSelectedLob] = useState<LobCategory>('iPhone');
  const [selectedLegacyId, setSelectedLegacyId] = useState<string>('');
  const [selectedUpgradeModel, setSelectedUpgradeModel] = useState<string>('');
  const [selectedVariantSku, setSelectedVariantSku] = useState<string>('');

  // 1. Seluruh Legacy Devices untuk LOB terpilih (dari tab 8. Legacy Apple Devices)
  const lobLegacyList = useMemo(
    () => legacyDevices.filter((item) => item.lob === selectedLob),
    [legacyDevices, selectedLob]
  );

  // 2. Daftar Unik Model B (Rekomendasi Upgrade) tanpa storage & harga di label dropdown
  const upgradeModelGroups = useMemo(() => {
    const lobDevices = devices.filter(
      (d) => d.lob === selectedLob && d.statusSku !== 'EOL' && d.hargaAktif > 0
    );
    const grouped = new Map<string, DeviceArticle[]>();

    for (const dev of lobDevices) {
      const cleanName = extractCleanModelName(dev.namaProduk) || dev.modelSeries;
      if (!grouped.has(cleanName)) grouped.set(cleanName, []);
      grouped.get(cleanName)!.push(dev);
    }
    return grouped;
  }, [devices, selectedLob]);

  const upgradeModelNames = useMemo(
    () => Array.from(upgradeModelGroups.keys()),
    [upgradeModelGroups]
  );

  const activeLegacy = useMemo(
    () => lobLegacyList.find((l) => l.lobId === selectedLegacyId) || lobLegacyList[0] || null,
    [lobLegacyList, selectedLegacyId]
  );

  const activeModelVariants = useMemo(() => {
    const modelKey =
      selectedUpgradeModel && upgradeModelGroups.has(selectedUpgradeModel)
        ? selectedUpgradeModel
        : upgradeModelNames[0] || '';
    return upgradeModelGroups.get(modelKey) || [];
  }, [selectedUpgradeModel, upgradeModelGroups, upgradeModelNames]);

  const activeUpgradeDevice = useMemo(() => {
    if (activeModelVariants.length === 0) return null;
    return (
      activeModelVariants.find((v) => v.sku === selectedVariantSku) ||
      activeModelVariants[0]
    );
  }, [activeModelVariants, selectedVariantSku]);

  // 3. Proteksi Qoala otomatis (Prioritas 24 Bulan)
  const qoalaPlan = useMemo(() => {
    if (!activeUpgradeDevice) return null;
    return getQoalaTierByPrice(activeUpgradeDevice.hargaAktif, qoalaTiers);
  }, [activeUpgradeDevice, qoalaTiers]);

  // 4. Essential Bundles yang relevan dengan perangkat upgrade
  const matchingBundles = useMemo(() => {
    if (!activeUpgradeDevice) return [];
    const targetName = activeUpgradeDevice.namaProduk.toLowerCase();
    return essentialBundles
      .filter((b) =>
        targetName.includes(b.targetDevice.toLowerCase().split(' ')[0])
      )
      .slice(0, 3);
  }, [activeUpgradeDevice, essentialBundles]);

  const formatRupiah = (num: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(num);

  return (
    <div className="space-y-6">
      {/* Filter LOB */}
      <div className="flex flex-wrap gap-2">
        {LOB_TABS.map((lob) => (
          <button
            key={lob}
            onClick={() => {
              setSelectedLob(lob);
              setSelectedLegacyId('');
              setSelectedUpgradeModel('');
              setSelectedVariantSku('');
            }}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
              selectedLob === lob
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {lob}
          </button>
        ))}
      </div>

      {/* Grid Perbandingan: Perangkat Customer Saat Ini vs Rekomendasi Upgrade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* KOLOM A: Perangkat Customer Saat Ini (8. Legacy Apple Devices) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-600 bg-amber-50 dark:bg-amber-950/50 px-3 py-1 rounded-full">
              Perangkat Customer Saat Ini ({lobLegacyList.length} Model Legacy)
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              Pilih Tipe Perangkat Lama Customer ({selectedLob})
            </label>
            <select
              value={activeLegacy?.lobId || ''}
              onChange={(e) => setSelectedLegacyId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
            >
              {lobLegacyList.map((item) => (
                <option key={item.lobId} value={item.lobId}>
                  {item.modelVarian} ({item.tahunRilis})
                </option>
              ))}
            </select>
          </div>

          {activeLegacy && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Seri Generasi</span>
                <span className="font-semibold">{activeLegacy.seriGenerasi}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Chipset & RAM</span>
                <span className="font-semibold text-right">{activeLegacy.chipset}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Layar</span>
                <span className="font-semibold text-right">{activeLegacy.layar}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Apple Intelligence</span>
                <span className="font-semibold text-rose-500">
                  {activeLegacy.appleIntelligence}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40">
                <p className="text-xs font-bold text-amber-800 dark:text-amber-300 mb-1">
                  Keterbatasan vs Seri Baru Toko:
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeLegacy.gapVsSeriBaru}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* KOLOM B: Rekomendasi Upgrade / Model B (Tanpa Storage & Harga di Dropdown) */}
        <div className="rounded-2xl border-2 border-blue-500/40 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-600 bg-blue-50 dark:bg-blue-950/50 px-3 py-1 rounded-full">
              Rekomendasi Upgrade / Model B ({upgradeModelNames.length} Tipe)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Pilih Tipe Device Upgrade
              </label>
              <select
                value={
                  selectedUpgradeModel && upgradeModelGroups.has(selectedUpgradeModel)
                    ? selectedUpgradeModel
                    : upgradeModelNames[0] || ''
                }
                onChange={(e) => {
                  setSelectedUpgradeModel(e.target.value);
                  setSelectedVariantSku('');
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
              >
                {upgradeModelNames.map((modelName) => (
                  <option key={modelName} value={modelName}>
                    {modelName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Pilih Varian Warna / Kapasitas
              </label>
              <select
                value={activeUpgradeDevice?.sku || ''}
                onChange={(e) => setSelectedVariantSku(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
              >
                {activeModelVariants.map((v) => (
                  <option key={v.sku} value={v.sku}>
                    {v.kapasitas !== '-' ? `${v.kapasitas} - ` : ''}
                    {v.warna} ({v.sku})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Kartu Harga & Spesifikasi di Bawah Dropdown */}
          {activeUpgradeDevice && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">Harga Jual Aktif ({activeUpgradeDevice.sku})</p>
                  <p className="text-xl font-extrabold text-blue-700 dark:text-blue-400">
                    {formatRupiah(activeUpgradeDevice.hargaAktif)}
                  </p>
                  {activeUpgradeDevice.nominalDiskon > 0 && (
                    <p className="text-xs text-slate-500 line-through">
                      Normal: {formatRupiah(activeUpgradeDevice.hargaNormal)}
                    </p>
                  )}
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                  {activeUpgradeDevice.statusSku}
                </span>
              </div>

              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Chipset & AI</span>
                  <span className="font-semibold text-right">
                    {activeUpgradeDevice.chipset || 'Apple Silicon Terbaru'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Layar & Refresh Rate</span>
                  <span className="font-semibold text-right">
                    {activeUpgradeDevice.layar || '-'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Kamera</span>
                  <span className="font-semibold text-right">
                    {activeUpgradeDevice.kamera || '-'}
                  </span>
                </div>
              </div>

              {/* Penawaran Proteksi Qoala Prioritas 24 Bulan */}
              {qoalaPlan && (
                <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                      Rekomendasi Utama: {qoalaPlan.namaTier} — 24 Bulan
                    </span>
                    <span className="text-sm font-extrabold text-indigo-700 dark:text-indigo-300">
                      {formatRupiah(qoalaPlan.premi24Bulan)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                    Opsi 12 Bulan: {formatRupiah(qoalaPlan.premi12Bulan)} • {qoalaPlan.cakupanProteksi}
                  </p>
                </div>
              )}

              {/* Rekomendasi Essential Bundle */}
              {matchingBundles.length > 0 && (
                <div className="pt-2">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                    Essential Bundle Tersedia:
                  </p>
                  <div className="space-y-1.5">
                    {matchingBundles.map((b) => (
                      <div
                        key={b.bundleId}
                        className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70"
                      >
                        <span className="font-medium">{b.namaPaket} ({b.itemAksesoris})</span>
                        <span className="font-bold text-emerald-600">
                          {formatRupiah(b.hargaAksesoris)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
