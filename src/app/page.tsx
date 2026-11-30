'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  Calculator,
  Check,
  Copy,
  Database,
  Layers,
  Moon,
  Package,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import ComparisonMatrixView from '@/components/ComparisonMatrixView';
import AccessoriesCatalogView from '@/components/AccessoriesCatalogView';
import PaymentSimulatorView from '@/components/PaymentSimulatorView';
import MasterPricelistView from '@/components/MasterPricelistView';
import { CartItem, MasterDatabasePayload } from '@/types/ascg';
import {
  formatRupiah,
  getFallbackMasterData,
  loadAllMasterData,
  mergeUploadedCsv,
} from '@/utils/csvParser';

type MainTab = 'compare' | 'accessories' | 'simulator' | 'pricelist';

export default function DigiChoiceHomePage() {
  const [data, setData] = useState<MasterDatabasePayload>(() => getFallbackMasterData());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<MainTab>('compare');

  // Mini-ETP Cart State
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  // Modal Upload CSV Manual
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(false);
  const [uploadTarget, setUploadTarget] = useState<
    'devices' | 'accessories' | 'legacy' | 'bundles' | 'qoala' | 'promos' | 'tradeIn'
  >('devices');

  // Modal Pilih Produk Cepat (Cascading Picker + Barcode Input)
  const [isQuickPickerOpen, setIsQuickPickerOpen] = useState<boolean>(false);
  const [barcodeInput, setBarcodeInput] = useState<string>('');
  const [pickerProductGroup, setPickerProductGroup] = useState<'Device' | 'Accessories'>('Device');
  const [pickerSubCategory, setPickerSubCategory] = useState<string>('');
  const [pickerItemType, setPickerItemType] = useState<string>('');
  const [pickerBrandOrVariant, setPickerBrandOrVariant] = useState<string>('');

  const handleSyncSheets = async () => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const payload = await loadAllMasterData();
      setData(payload);
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Gagal sinkronisasi Google Sheets. Menampilkan data lokal/cadangan.'
      );
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    handleSyncSheets();
  }, []);

  // Cart Handlers
  const handleAddToCart = (incoming: Omit<CartItem, 'qty'>) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.id === incoming.id);
      if (existing) {
        return prev.map((i) => (i.id === incoming.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { ...incoming, qty: 1 }];
    });
  };

  const handleUpdateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.id === id ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  const handleClearCart = () => setCart([]);

  const cartCount = useMemo(() => cart.reduce((acc, i) => acc + i.qty, 0), [cart]);
  const cartTotalNet = useMemo(
    () => cart.reduce((acc, i) => acc + i.priceNet * i.qty, 0),
    [cart]
  );
  const cartTotalSrp = useMemo(
    () => cart.reduce((acc, i) => acc + i.priceSrp * i.qty, 0),
    [cart]
  );

  // Cascading Picker Options (Sesuai Draft Revisi: Kategori Produk > Kategori Device/Acc > Tipe > Merk/Varian)
  const subCategories = useMemo(() => {
    if (pickerProductGroup === 'Device') {
      return Array.from(new Set(data.devices.map((d) => String(d.kategori))));
    }
    return Array.from(new Set(data.accessories.map((a) => a.kategoriAcc)));
  }, [pickerProductGroup, data.devices, data.accessories]);

  useEffect(() => {
    setPickerSubCategory(subCategories[0] || '');
  }, [pickerProductGroup, subCategories]);

  const itemTypes = useMemo(() => {
    if (pickerProductGroup === 'Device') {
      return Array.from(
        new Set(
          data.devices
            .filter((d) => String(d.kategori) === pickerSubCategory)
            .map((d) => d.namaDevice)
        )
      );
    }
    return Array.from(
      new Set(
        data.accessories
          .filter((a) => a.kategoriAcc === pickerSubCategory)
          .map((a) => a.namaProduk)
      )
    );
  }, [pickerProductGroup, pickerSubCategory, data.devices, data.accessories]);

  useEffect(() => {
    setPickerItemType(itemTypes[0] || '');
  }, [pickerSubCategory, itemTypes]);

  const brandOrVariantOptions = useMemo(() => {
    if (pickerProductGroup === 'Device') {
      return data.devices.filter(
        (d) => String(d.kategori) === pickerSubCategory && d.namaDevice === pickerItemType
      );
    }
    return data.accessories.filter(
      (a) => a.kategoriAcc === pickerSubCategory && a.namaProduk === pickerItemType
    );
  }, [pickerProductGroup, pickerSubCategory, pickerItemType, data.devices, data.accessories]);

  useEffect(() => {
    const first = brandOrVariantOptions[0];
    if (!first) {
      setPickerBrandOrVariant('');
      return;
    }
    setPickerBrandOrVariant('deviceId' in first ? first.deviceId : first.accId);
  }, [brandOrVariantOptions]);

  const handleBarcodeLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return;

    const matchedDev = data.devices.find(
      (d) =>
        d.barcodeEan.toLowerCase() === code || d.deviceId.toLowerCase() === code
    );
    if (matchedDev) {
      handleAddToCart({
        id: matchedDev.deviceId,
        sku: matchedDev.deviceId,
        barcodeEan: matchedDev.barcodeEan,
        name: matchedDev.namaDevice,
        variant: `${matchedDev.varianStorage} • ${matchedDev.warna}`,
        category: 'Device',
        priceSrp: matchedDev.hargaSrp,
        priceNet: matchedDev.hargaNet,
        meta: matchedDev.statusStok,
      });
      setBarcodeInput('');
      setIsQuickPickerOpen(false);
      setIsCartOpen(true);
      return;
    }

    const matchedAcc = data.accessories.find(
      (a) => a.barcodeEan.toLowerCase() === code || a.accId.toLowerCase() === code
    );
    if (matchedAcc) {
      handleAddToCart({
        id: matchedAcc.accId,
        sku: matchedAcc.accId,
        barcodeEan: matchedAcc.barcodeEan,
        name: matchedAcc.namaProduk,
        variant: `${matchedAcc.brand} • ${matchedAcc.kategoriAcc}`,
        category: 'Accessory',
        priceSrp: matchedAcc.hargaSrp,
        priceNet: matchedAcc.hargaNet,
        meta: matchedAcc.kompatibilitas,
      });
      setBarcodeInput('');
      setIsQuickPickerOpen(false);
      setIsCartOpen(true);
    }
  };

  const handleAddCascadingItem = () => {
    if (pickerProductGroup === 'Device') {
      const dev = data.devices.find((d) => d.deviceId === pickerBrandOrVariant);
      if (!dev) return;
      handleAddToCart({
        id: dev.deviceId,
        sku: dev.deviceId,
        barcodeEan: dev.barcodeEan,
        name: dev.namaDevice,
        variant: `${dev.varianStorage} • ${dev.warna}`,
        category: 'Device',
        priceSrp: dev.hargaSrp,
        priceNet: dev.hargaNet,
        meta: dev.statusStok,
      });
    } else {
      const acc = data.accessories.find((a) => a.accId === pickerBrandOrVariant);
      if (!acc) return;
      handleAddToCart({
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
    }
    setIsQuickPickerOpen(false);
    setIsCartOpen(true);
  };

  const handleCopyWhatsAppSummary = () => {
    const lines = [
      '*RINGKASAN PENAWARAN DIGICHOICE (ASCG)*',
      '----------------------------------',
      ...cart.map(
        (item, idx) =>
          `${idx + 1}. ${item.name}${item.variant ? ` (${item.variant})` : ''} x${
            item.qty
          }
   SKU: ${item.sku} | ${formatRupiah(item.priceNet * item.qty)}`
      ),
      '----------------------------------',
      `*Total Estimasi: ${formatRupiah(cartTotalNet)}*`,
    ];
    navigator.clipboard.writeText(lines.join('
'));
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      if (text) {
        setData((prev) => mergeUploadedCsv(prev, uploadTarget, text));
        setIsUploadOpen(false);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      className={`min-h-screen transition-colors ${
        darkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Top Navbar */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          darkMode
            ? 'bg-slate-950/90 border-slate-800'
            : 'bg-white/90 border-slate-200'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          {/* Brand Title */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white font-black text-lg shadow-md">
              DC
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                DigiChoice <span className="text-blue-500">ASCG</span>
              </h1>
              <p className="text-[11px] text-slate-400">
                Compare Smart • Bundle Right • Checkout Fast ({data.source} • {data.syncedAt})
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsQuickPickerOpen(true)}
              className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Barcode className="w-4 h-4" />
              <span className="hidden sm:inline">Pilih Cepat / Scan</span>
            </button>

            <button
              type="button"
              onClick={handleSyncSheets}
              disabled={isSyncing}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                darkMode
                  ? 'bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-200'
                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-500' : ''}`} />
              <span className="hidden md:inline">Sync Sheets</span>
            </button>

            <button
              type="button"
              onClick={() => setIsUploadOpen(true)}
              className={`p-2 rounded-xl border transition ${
                darkMode
                  ? 'bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-300'
                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-700'
              }`}
              title="Upload CSV Manual"
            >
              <Upload className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              className={`p-2 rounded-xl border transition ${
                darkMode
                  ? 'bg-slate-900 border-slate-700 hover:bg-slate-800 text-amber-400'
                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-700'
              }`}
              title="Toggle Dark / Light Mode"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className="relative px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 shadow-md shadow-blue-600/20 transition"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Mini-ETP</span>
              {cartCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white text-blue-600 text-[10px] font-extrabold">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Main 4-View Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-3 flex gap-2 overflow-x-auto">
          {[
            { id: 'compare', label: '1. Komparasi & Upgrade LOB', icon: <Layers className="w-4 h-4" /> },
            { id: 'accessories', label: '2. Essential Bundle & Aksesoris', icon: <Package className="w-4 h-4" /> },
            { id: 'simulator', label: '3. Simulasi Cicilan & Trade-In', icon: <Calculator className="w-4 h-4" /> },
            { id: 'pricelist', label: '4. Master Pricelist & SKU', icon: <Database className="w-4 h-4" /> },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as MainTab)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : darkMode
                    ? 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                    : 'bg-slate-200/70 text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {syncError && (
          <div className="mb-4 p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500 text-xs font-medium">
            {syncError}
          </div>
        )}

        {activeTab === 'compare' && (
          <ComparisonMatrixView
            devices={data.devices}
            legacyDevices={data.legacyDevices}
            essentialBundles={data.essentialBundles}
            qoalaTiers={data.qoalaTiers}
            onAddToCart={handleAddToCart}
            darkMode={darkMode}
          />
        )}

        {activeTab === 'accessories' && (
          <AccessoriesCatalogView
            accessories={data.accessories}
            essentialBundles={data.essentialBundles}
            qoalaTiers={data.qoalaTiers}
            onAddAccToCart={handleAddToCart}
            onAddQoalaToCart={handleAddToCart}
            darkMode={darkMode}
          />
        )}

        {activeTab === 'simulator' && (
          <PaymentSimulatorView
            devices={data.devices}
            accessories={data.accessories}
            qoalaTiers={data.qoalaTiers}
            promoPayments={data.promoPayments}
            tradeInList={data.tradeInList}
            cart={cart}
            onAddToCart={handleAddToCart}
            darkMode={darkMode}
          />
        )}

        {activeTab === 'pricelist' && (
          <MasterPricelistView
            devices={data.devices}
            accessories={data.accessories}
            qoalaTiers={data.qoalaTiers}
            onAddToCart={handleAddToCart}
            darkMode={darkMode}
          />
        )}
      </main>

      {/* Modal: Pilih Produk Cepat (Cascading Picker + Barcode Input) */}
      {isQuickPickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`w-full max-w-lg rounded-2xl border p-6 space-y-5 shadow-2xl ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Barcode className="w-5 h-5 text-amber-500" />
                Pilih Produk Cepat / Scan Barcode UPC
              </h3>
              <button
                type="button"
                onClick={() => setIsQuickPickerOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-500/20"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cascading Dropdowns sesuai Draft Revisi */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  1. Kategori Produk
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Device', 'Accessories'] as const).map((grp) => (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => setPickerProductGroup(grp)}
                      className={`py-2 rounded-xl text-xs font-bold border ${
                        pickerProductGroup === grp
                          ? 'bg-blue-600 text-white border-blue-600'
                          : darkMode
                          ? 'bg-slate-800 border-slate-700'
                          : 'bg-slate-100 border-slate-300'
                      }`}
                    >
                      {grp}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  2. Kategori {pickerProductGroup}
                </label>
                <select
                  value={pickerSubCategory}
                  onChange={(e) => setPickerSubCategory(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-medium ${
                    darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  {subCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  3. Tipe {pickerProductGroup}
                </label>
                <select
                  value={pickerItemType}
                  onChange={(e) => setPickerItemType(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-medium ${
                    darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  {itemTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  4. {pickerProductGroup === 'Device' ? 'Varian Storage & Warna' : 'Merk & SKU'}
                </label>
                <select
                  value={pickerBrandOrVariant}
                  onChange={(e) => setPickerBrandOrVariant(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-medium ${
                    darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  {brandOrVariantOptions.map((item) =>
                    'deviceId' in item ? (
                      <option key={item.deviceId} value={item.deviceId}>
                        {item.varianStorage} • {item.warna} — {formatRupiah(item.hargaNet)}
                      </option>
                    ) : (
                      <option key={item.accId} value={item.accId}>
                        {item.brand} ({item.accId}) — {formatRupiah(item.hargaNet)}
                      </option>
                    )
                  )}
                </select>
              </div>

              <button
                type="button"
                onClick={handleAddCascadingItem}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Tambahkan ke Keranjang ETP</span>
              </button>
            </div>

            {/* Direct Barcode Scanner Input */}
            <form
              onSubmit={handleBarcodeLookup}
              className="pt-4 border-t border-slate-700/30 space-y-2"
            >
              <label className="block text-xs font-bold text-slate-400">
                Atau Scan / Ketik Langsung Kode Barcode UPC / EAN:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Contoh: 195950643862"
                  className={`flex-1 px-3 py-2 rounded-xl border text-xs font-mono ${
                    darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  Cari & Add
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Upload CSV Manual */}
      {isUploadOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Upload className="w-5 h-5 text-blue-500" />
                Upload CSV Database Lokal
              </h3>
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-500/20"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-bold text-slate-400">
                Pilih Target Tabel Database:
              </label>
              <select
                value={uploadTarget}
                onChange={(e) =>
                  setUploadTarget(e.target.value as typeof uploadTarget)
                }
                className={`w-full px-3 py-2 rounded-xl border text-xs font-medium ${
                  darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              >
                <option value="devices">1. Master Devices</option>
                <option value="accessories">3. Master Accessories</option>
                <option value="bundles">4. Essential Bundles</option>
                <option value="qoala">5. Proteksi Qoala</option>
                <option value="promos">5. Promo CC & BNPL</option>
                <option value="tradeIn">6. Trade-In Laku6</option>
                <option value="legacy">8. Legacy Apple Devices</option>
              </select>

              <input
                type="file"
                accept=".csv"
                onChange={handleCsvFileUpload}
                className="block w-full text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-600 file:text-white hover:file:bg-blue-700"
              />
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Mini-ETP Cart Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end">
          <div
            className={`w-full max-w-md h-full border-l p-5 flex flex-col justify-between shadow-2xl ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/30">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5 text-blue-500" />
                  Mini-ETP Checkout Cart
                </h3>
                <p className="text-[11px] text-slate-400">
                  Siap input SKU/UPC ke POS Kasir & kirim penawaran WA
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/20"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {cart.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm">
                  Keranjang transaksi masih kosong.
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      darkMode
                        ? 'bg-slate-800/70 border-slate-700'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-500">
                          {item.category}
                        </span>
                        <h4 className="text-xs font-bold mt-1">{item.name}</h4>
                        {item.variant && (
                          <p className="text-[11px] text-slate-400">{item.variant}</p>
                        )}
                        <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                          SKU: {item.sku} {item.barcodeEan ? `| EAN: ${item.barcodeEan}` : ''}
                        </p>
                      </div>
                      <p className="text-xs font-extrabold text-emerald-500 whitespace-nowrap">
                        {formatRupiah(item.priceNet * item.qty)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdateQty(item.id, -1)}
                          className="w-6 h-6 rounded-lg bg-slate-700/40 font-bold text-xs"
                        >
                          -
                        </button>
                        <span className="text-xs font-bold">{item.qty}</span>
                        <button
                          type="button"
                          onClick={() => handleUpdateQty(item.id, 1)}
                          className="w-6 h-6 rounded-lg bg-slate-700/40 font-bold text-xs"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleUpdateQty(item.id, -item.qty)}
                        className="text-rose-400 hover:text-rose-500 text-xs flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {cart.length > 0 && (
              <div className="pt-4 border-t border-slate-700/30 space-y-3">
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Total Harga SRP</span>
                    <span>{formatRupiah(cartTotalSrp)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-500 font-semibold">
                    <span>Total Hemat / Diskon</span>
                    <span>- {formatRupiah(Math.max(0, cartTotalSrp - cartTotalNet))}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold pt-1">
                    <span>Total Net ETP</span>
                    <span className="text-blue-500">{formatRupiah(cartTotalNet)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopyWhatsAppSummary}
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    {copiedSummary ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copiedSummary ? 'Tersalin!' : 'Copy Ringkasan WA'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsCartOpen(false);
                      setActiveTab('simulator');
                    }}
                    className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Calculator className="w-4 h-4" />
                    <span>Hitung Cicilan</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleClearCart}
                  className="w-full py-1.5 text-xs text-rose-400 hover:text-rose-500 font-semibold"
                >
                  Kosongkan Keranjang
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
