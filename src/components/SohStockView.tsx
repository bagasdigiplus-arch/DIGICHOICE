"use client";

import React, { useMemo, useState } from "react";
import {
  Boxes,
  GitCompare,
  Headphones,
  History,
  Lock,
  PackageCheck,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type { CartBatch, SohDeductionLog, SohItem } from "@/types/ascg";
import type { FocusedDeviceContext } from "@/lib/deviceCatalogRules";
import {
  computeEffectiveSohList,
  lookupSkuNumber,
  normalizeSkuKey,
} from "@/lib/storeOperations";
import {
  buildSohAccessoryCascadeIndex,
  buildSohDeviceCascadeIndex,
  filterSohItemsWithCascade,
  getSohAccessoryBrandOptions,
  getSohAccessoryProductOptions,
  getSohDeviceTypeOptions,
  getSohDeviceVariantOptions,
} from "@/lib/sohCascade";
import { formatRupiah } from "@/utils/formatters";
import CopyableSku from "./CopyableSku";

interface SohStockViewProps {
  sohItems: SohItem[];
  batches: CartBatch[];
  sohDeductionLogs: SohDeductionLog[];
  onOpenUploadSoh: () => void;
  onClearSoh: () => void;
  onSeedDefaultSoh?: () => void;
  onAddToCart?: (item: {
    sku: string;
    name: string;
    price: number;
    category: "Device" | "Accessory";
  }) => void;
  masterPriceBySku?: Map<string, number>;
  isCartLocked?: boolean;
  onNavigateToComparison?: (ctx: FocusedDeviceContext) => void;
  onNavigateToCompatibleAccessories?: (ctx: FocusedDeviceContext) => void;
  subTab?: "STOCK" | "LOG";
  onSubTabChange?: (tab: "STOCK" | "LOG") => void;
  hideInternalTabs?: boolean;
  hideUploadButtons?: boolean;
}

const PAGE_LIMIT = 150;

export default function SohStockView({
  sohItems,
  batches,
  sohDeductionLogs,
  onOpenUploadSoh,
  onClearSoh,
  onSeedDefaultSoh,
  onAddToCart,
  masterPriceBySku,
  isCartLocked = false,
  onNavigateToComparison,
  onNavigateToCompatibleAccessories,
  subTab: controlledSubTab,
  onSubTabChange,
  hideInternalTabs = false,
  hideUploadButtons = false,
}: SohStockViewProps) {
  const [internalSubTab, setInternalSubTab] = useState<"STOCK" | "LOG">("STOCK");
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (next: "STOCK" | "LOG") => {
    if (controlledSubTab === undefined) setInternalSubTab(next);
    onSubTabChange?.(next);
  };
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "Device" | "Accessory">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "AVAILABLE" | "HOLD" | "EMPTY">("ALL");
  const [devLob, setDevLob] = useState("");
  const [devType, setDevType] = useState("");
  const [devSku, setDevSku] = useState("");
  const [accCategory, setAccCategory] = useState("");
  const [accBrand, setAccBrand] = useState("");
  const [accSku, setAccSku] = useState("");
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [confirmClear, setConfirmClear] = useState(false);

  const effectiveList = useMemo(
    () => computeEffectiveSohList(sohItems, batches),
    [sohItems, batches]
  );

  const deviceCount = useMemo(
    () => effectiveList.filter((i) => i.itemType === "Device").length,
    [effectiveList]
  );
  const accessoryCount = useMemo(
    () => effectiveList.filter((i) => i.itemType === "Accessory").length,
    [effectiveList]
  );

  const availBySku = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of effectiveList) {
      map.set(normalizeSkuKey(item.sku), item.availableQty);
    }
    return map;
  }, [effectiveList]);

  const deviceCascadeIndex = useMemo(
    () => buildSohDeviceCascadeIndex(effectiveList, masterPriceBySku),
    [effectiveList, masterPriceBySku]
  );

  const accessoryCascadeIndex = useMemo(
    () => buildSohAccessoryCascadeIndex(effectiveList, masterPriceBySku),
    [effectiveList, masterPriceBySku]
  );

  const devTypeOptions = useMemo(
    () => (devLob ? getSohDeviceTypeOptions(deviceCascadeIndex, devLob) : []),
    [deviceCascadeIndex, devLob]
  );
  const devVariantOptions = useMemo(
    () =>
      devLob && devType
        ? getSohDeviceVariantOptions(deviceCascadeIndex, devLob, devType)
        : [],
    [deviceCascadeIndex, devLob, devType]
  );

  const accBrandOptions = useMemo(
    () =>
      accCategory
        ? getSohAccessoryBrandOptions(accessoryCascadeIndex, accCategory)
        : [],
    [accessoryCascadeIndex, accCategory]
  );
  const accProductOptions = useMemo(
    () =>
      accCategory
        ? getSohAccessoryProductOptions(accessoryCascadeIndex, accCategory, accBrand)
        : [],
    [accessoryCascadeIndex, accCategory, accBrand]
  );

  const summary = useMemo(() => {
    let totalOnHand = 0;
    let totalHeld = 0;
    let totalAvailable = 0;
    let availableSkuCount = 0;

    for (const item of effectiveList) {
      totalOnHand += item.onHandQty;
      totalHeld += item.heldQty;
      totalAvailable += item.availableQty;
      if (item.availableQty > 0) availableSkuCount += 1;
    }

    return {
      totalSku: effectiveList.length,
      availableSkuCount,
      totalOnHand,
      totalHeld,
      totalAvailable,
    };
  }, [effectiveList]);

  const filtered = useMemo(
    () =>
      filterSohItemsWithCascade({
        items: effectiveList,
        search,
        typeFilter,
        statusFilter,
        devLob,
        devType,
        devSku,
        accCategory,
        accBrand,
        accSku,
        deviceIndex: deviceCascadeIndex,
        accessoryIndex: accessoryCascadeIndex,
      }),
    [
      effectiveList,
      search,
      typeFilter,
      statusFilter,
      devLob,
      devType,
      devSku,
      accCategory,
      accBrand,
      accSku,
      deviceCascadeIndex,
      accessoryCascadeIndex,
    ]
  );

  const handleSelectTypeFilter = (tp: "ALL" | "Device" | "Accessory") => {
    setTypeFilter(tp);
    setDevLob("");
    setDevType("");
    setDevSku("");
    setAccCategory("");
    setAccBrand("");
    setAccSku("");
    setLimit(PAGE_LIMIT);
  };

  const hasActiveDeviceCascade = Boolean(devLob || devType || devSku);
  const hasActiveAccCascade = Boolean(accCategory || accBrand || accSku);

  const shown = filtered.slice(0, limit);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header Control Card */}
      <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Boxes className="w-4 h-4 text-emerald-600" />
            Stock On Hand (SOH) Ready Toko
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Otomatis memfilter menu Aksesoris, Essential Bundling, Scan Barcode &amp; Keranjang Simulasi (hanya stok available &gt; 0), serta menampilkan badge SOH pada seluruh unit aktif di Rekomendasi Upgrade.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hideUploadButtons && (
            <button
              type="button"
              onClick={onOpenUploadSoh}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 sm:py-2 text-xs font-bold text-white shadow-sm transition"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Excel / CSV SOH
            </button>
          )}

          {!confirmClear ? (
            <button
              type="button"
              disabled={sohItems.length === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 px-3 py-1.5 sm:py-2 text-xs font-bold text-rose-700 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Data SOH
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-xl px-2.5 py-1">
              <span className="text-[11px] font-bold text-rose-700">Kosongkan SOH?</span>
              <button
                type="button"
                onClick={() => {
                  onClearSoh();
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

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Total SKU SOH
          </div>
          <div className="mt-1 text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
            {summary.totalSku.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] text-slate-500">
            {summary.availableSkuCount.toLocaleString("id-ID")} SKU ready jual
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            On Hand Fisik
          </div>
          <div className="mt-1 text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
            {summary.totalOnHand.toLocaleString("id-ID")} <span className="text-xs font-semibold">unit</span>
          </div>
          <div className="text-[11px] text-slate-500">Terpotong saat Batch Finish</div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/40 dark:bg-amber-950/20">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Reserved (Hold)
          </div>
          <div className="mt-1 text-lg sm:text-xl font-black text-amber-700 dark:text-amber-300">
            {summary.totalHeld.toLocaleString("id-ID")} <span className="text-xs font-semibold">unit</span>
          </div>
          <div className="text-[11px] text-amber-600/90 dark:text-amber-400/80">
            Ditahan transaksi berstatus Hold
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/40 dark:bg-emerald-950/20">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Available Ready
          </div>
          <div className="mt-1 text-lg sm:text-xl font-black text-emerald-700 dark:text-emerald-300">
            {summary.totalAvailable.toLocaleString("id-ID")} <span className="text-xs font-semibold">unit</span>
          </div>
          <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
            Siap ditawarkan ke pelanggan
          </div>
        </div>
      </div>

      {/* Sub-Tabs: Daftar Stok vs Log Finish */}
      {(!hideInternalTabs || (sohItems.length === 0 && onSeedDefaultSoh)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!hideInternalTabs ? (
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setSubTab("STOCK")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  subTab === "STOCK"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                }`}
              >
                <PackageCheck className="w-3.5 h-3.5" />
                Daftar Stok ({effectiveList.length.toLocaleString("id-ID")})
              </button>
              <button
                type="button"
                onClick={() => setSubTab("LOG")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  subTab === "LOG"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Riwayat Potong Stok Finish ({sohDeductionLogs.length})
              </button>
            </div>
          ) : (
            <div />
          )}

          {sohItems.length === 0 && onSeedDefaultSoh && (
            <button
              type="button"
              onClick={onSeedDefaultSoh}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Muat SOH Default Dari Master Katalog
            </button>
          )}
        </div>
      )}

      {subTab === "STOCK" ? (
        <>
          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(PAGE_LIMIT);
                }}
                placeholder="Cari SKU, UPC, SN, atau nama produk di SOH..."
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-1.5 sm:py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(["ALL", "Device", "Accessory"] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => handleSelectTypeFilter(tp)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                    typeFilter === tp
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  }`}
                >
                  {tp === "ALL"
                    ? `Semua Tipe (${effectiveList.length})`
                    : tp === "Device"
                    ? `Device (${deviceCount})`
                    : `Accessory (${accessoryCount})`}
                </button>
              ))}

              <select
                aria-label="Filter status ketersediaan SOH"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as any);
                  setLimit(PAGE_LIMIT);
                }}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="ALL">Semua Status</option>
                <option value="AVAILABLE">Tersedia (&gt; 0)</option>
                <option value="HOLD">Sedang Hold</option>
                <option value="EMPTY">Habis (0)</option>
              </select>
            </div>
          </div>

          {/* Filter Bertingkat SOH (Device vs Accessories) */}
          {typeFilter === "ALL" && effectiveList.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Filter Bertingkat SOH tersedia per tipe item:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectTypeFilter("Device")}
                  className="rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 transition"
                >
                  Filter Bertingkat Device (LOB → Tipe → Warna &amp; Storage)
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTypeFilter("Accessory")}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 transition"
                >
                  Filter Bertingkat Accessories (Kategori → Merk → Produk)
                </button>
              </div>
            </div>
          )}

          {typeFilter === "Device" && (
            <div
              aria-label="Filter Bertingkat SOH Device"
              className="rounded-xl border border-blue-200/80 bg-blue-50/50 dark:border-blue-900/60 dark:bg-blue-950/20 p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-blue-700 dark:text-blue-300 uppercase tracking-wide">
                  Filter Bertingkat Device (Kategori LOB → Tipe Device → Warna &amp; Penyimpanan)
                </span>
                {hasActiveDeviceCascade && (
                  <button
                    type="button"
                    onClick={() => {
                      setDevLob("");
                      setDevType("");
                      setDevSku("");
                      setLimit(PAGE_LIMIT);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset Filter
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="soh-dev-lob"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    1. Kategori LOB
                  </label>
                  <select
                    id="soh-dev-lob"
                    aria-label="Filter SOH Tahap 1 Kategori LOB"
                    value={devLob}
                    onChange={(e) => {
                      setDevLob(e.target.value);
                      setDevType("");
                      setDevSku("");
                      setLimit(PAGE_LIMIT);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="">Semua LOB ({deviceCascadeIndex.lobs.length})</option>
                    {deviceCascadeIndex.lobs.map((lob) => (
                      <option key={lob} value={lob}>
                        {lob}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="soh-dev-type"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    2. Tipe Device
                  </label>
                  <select
                    id="soh-dev-type"
                    aria-label="Filter SOH Tahap 2 Tipe Device"
                    disabled={!devLob || devTypeOptions.length === 0}
                    value={devType}
                    onChange={(e) => {
                      setDevType(e.target.value);
                      setDevSku("");
                      setLimit(PAGE_LIMIT);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="">
                      {!devLob
                        ? "-- Pilih Kategori LOB dahulu --"
                        : `Semua Tipe Device (${devTypeOptions.length})`}
                    </option>
                    {devTypeOptions.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="soh-dev-variant"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    3. Warna &amp; Penyimpanan
                  </label>
                  <select
                    id="soh-dev-variant"
                    aria-label="Filter SOH Tahap 3 Warna dan Penyimpanan"
                    disabled={!devLob || !devType || devVariantOptions.length === 0}
                    value={devSku}
                    onChange={(e) => {
                      setDevSku(e.target.value);
                      setLimit(PAGE_LIMIT);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="">
                      {!devType
                        ? "-- Pilih Tipe Device dahulu --"
                        : `Semua Warna & Memori (${devVariantOptions.length})`}
                    </option>
                    {devVariantOptions.map((v) => {
                      const avail = availBySku.get(normalizeSkuKey(v.sku)) ?? 0;
                      return (
                        <option key={v.sku} value={v.sku}>
                          {v.variantLabel} • {v.sku} (Avail: {avail})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>
          )}

          {typeFilter === "Accessory" && (
            <div
              aria-label="Filter Bertingkat SOH Accessories"
              className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 dark:border-indigo-900/60 dark:bg-indigo-950/20 p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300 uppercase tracking-wide">
                  Filter Bertingkat Accessories (Kategori Accessories → Merk → Produk Akhir)
                </span>
                {hasActiveAccCascade && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccCategory("");
                      setAccBrand("");
                      setAccSku("");
                      setLimit(PAGE_LIMIT);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-indigo-600"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset Filter
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="soh-acc-category"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    1. Kategori Accessories
                  </label>
                  <select
                    id="soh-acc-category"
                    aria-label="Filter SOH Tahap 1 Kategori Accessories"
                    value={accCategory}
                    onChange={(e) => {
                      setAccCategory(e.target.value);
                      setAccBrand("");
                      setAccSku("");
                      setLimit(PAGE_LIMIT);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="">
                      Semua Kategori ({accessoryCascadeIndex.categories.length})
                    </option>
                    {accessoryCascadeIndex.categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="soh-acc-brand"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    2. Merk
                  </label>
                  <select
                    id="soh-acc-brand"
                    aria-label="Filter SOH Tahap 2 Merk Accessories"
                    disabled={!accCategory || accBrandOptions.length === 0}
                    value={accBrand}
                    onChange={(e) => {
                      setAccBrand(e.target.value);
                      setAccSku("");
                      setLimit(PAGE_LIMIT);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="">
                      {!accCategory
                        ? "-- Pilih Kategori dahulu --"
                        : `Semua Merk (${accBrandOptions.length})`}
                    </option>
                    {accBrandOptions.map((brand) => (
                      <option key={brand} value={brand}>
                        {brand}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="soh-acc-product"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    3. Produk Akhir
                  </label>
                  <select
                    id="soh-acc-product"
                    aria-label="Filter SOH Tahap 3 Produk Akhir"
                    disabled={!accCategory || accProductOptions.length === 0}
                    value={accSku}
                    onChange={(e) => {
                      setAccSku(e.target.value);
                      setLimit(PAGE_LIMIT);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="">
                      {!accCategory
                        ? "-- Pilih Kategori & Merk dahulu --"
                        : `Semua Produk (${accProductOptions.length})`}
                    </option>
                    {accProductOptions.map((prod) => {
                      const avail = availBySku.get(normalizeSkuKey(prod.sku)) ?? 0;
                      return (
                        <option key={prod.sku} value={prod.sku}>
                          {prod.brand} - {prod.name} (Avail: {avail})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 dark:border-slate-700 dark:bg-slate-900/40">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {sohItems.length === 0
                  ? "Data Stock On Hand (SOH) sedang kosong."
                  : "Tidak ada item SOH yang sesuai filter pencarian."}
              </p>
              <p className="text-xs text-slate-500">
                {sohItems.length === 0
                  ? "Upload file SOH terbaru atau muat SOH default untuk mengaktifkan item siap jual di seluruh aplikasi."
                  : "Ubah kata kunci pencarian atau filter status stok."}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Compact Cards */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
                {shown.map((item) => {
                  const unitPrice =
                    lookupSkuNumber(
                      masterPriceBySku,
                      item.sku,
                      item.barcode,
                      item.upc,
                      item.serialNumber
                    ) ||
                    item.unitPrice ||
                    0;
                  return (
                    <div key={`mob-soh-${item.sku}`} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-500">
                            <span
                              className={`rounded px-1.5 py-0.5 font-sans font-bold ${
                                item.itemType === "Device"
                                  ? "bg-blue-50 text-blue-700"
                                  : "bg-indigo-50 text-indigo-700"
                              }`}
                            >
                              {item.itemType}
                            </span>
                            <CopyableSku sku={item.sku} className="text-[10px]" />
                            {item.upc && item.itemType === "Device" && (
                              <span className="text-blue-600 dark:text-blue-400">
                                • UPC: {item.upc}
                              </span>
                            )}
                            {item.serialNumber && item.itemType === "Accessory" && (
                              <span className="text-amber-600 dark:text-amber-400">
                                • SN: {item.serialNumber}
                              </span>
                            )}
                            {item.locations && item.locations.length > 0 && (
                              <span className="rounded bg-slate-100 px-1 py-0.5 font-sans text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {item.locations.join(", ")}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                            {item.productName}
                          </div>
                          {unitPrice > 0 ? (
                            <div className="text-[11px] font-semibold text-blue-600">
                              {formatRupiah(unitPrice)}
                            </div>
                          ) : (
                            <div className="text-[10px] font-medium text-amber-600">
                              Harga blm diset
                            </div>
                          )}
                        </div>

                        <div className="shrink-0 text-right">
                          <span
                            className={`inline-block rounded-lg px-2 py-0.5 text-[11px] font-black ${
                              item.availableQty > 0
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            Avail: {item.availableQty}
                          </span>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            OH: {item.onHandQty} • Hold: {item.heldQty}
                          </div>
                        </div>
                      </div>

                      {item.heldByBatches.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.heldByBatches.map((hb) => (
                            <span
                              key={hb.batchId}
                              className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                            >
                              Hold B#{hb.batchNumber} • {hb.staffName} ({hb.qty})
                            </span>
                          ))}
                        </div>
                      )}

                      {(item.itemType === "Device" && (onNavigateToComparison || onNavigateToCompatibleAccessories)) ||
                      (onAddToCart && unitPrice > 0 && item.availableQty > 0) ? (
                        <div className="flex flex-wrap gap-1.5">
                          {item.itemType === "Device" && onNavigateToComparison && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToComparison({
                                  lob: item.category || "iPhone",
                                  model: item.productName,
                                  sku: item.sku,
                                  price: unitPrice > 0 ? unitPrice : undefined,
                                })
                              }
                              className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 py-1.5 px-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition"
                            >
                              <GitCompare className="w-3 h-3" /> Komparasi
                            </button>
                          )}
                          {item.itemType === "Device" && onNavigateToCompatibleAccessories && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToCompatibleAccessories({
                                  lob: item.category || "iPhone",
                                  model: item.productName,
                                  sku: item.sku,
                                  price: unitPrice > 0 ? unitPrice : undefined,
                                })
                              }
                              className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 py-1.5 px-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition"
                            >
                              <Headphones className="w-3 h-3" /> Aksesoris
                            </button>
                          )}
                          {onAddToCart && unitPrice > 0 && item.availableQty > 0 && (
                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={() =>
                                onAddToCart({
                                  sku: item.sku,
                                  name: item.productName,
                                  price: unitPrice,
                                  category: item.itemType,
                                })
                              }
                              className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 py-1.5 text-[11px] font-bold text-white transition"
                            >
                              {isCartLocked ? (
                                <>
                                  <Lock className="w-3 h-3" /> Keranjang Terkunci (BOD)
                                </>
                              ) : (
                                "+ Tambah ke Batch"
                              )}
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
                <table className="w-full text-sm">
                  <thead className="bg-slate-100 text-left text-xs uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5">SKU</th>
                      <th className="p-2.5">Tipe &amp; Produk</th>
                      <th className="p-2.5">Detail Hold Batch</th>
                      <th className="p-2.5 text-right">On Hand</th>
                      <th className="p-2.5 text-right">Hold</th>
                      <th className="p-2.5 text-right">Available</th>
                      {onAddToCart && <th className="p-2.5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((item) => {
                      const unitPrice =
                        lookupSkuNumber(
                          masterPriceBySku,
                          item.sku,
                          item.barcode,
                          item.upc,
                          item.serialNumber
                        ) ||
                        item.unitPrice ||
                        0;
                      return (
                        <tr
                          key={item.sku}
                          className="border-t border-slate-200 hover:bg-slate-50/80 dark:border-slate-800"
                        >
                          <td className="p-2.5 font-mono text-xs whitespace-nowrap">
                            <div className="flex flex-col items-start gap-0.5">
                              <CopyableSku sku={item.sku} className="text-xs" />
                              {item.upc && item.itemType === "Device" && (
                                <span className="text-[10px] text-blue-600 dark:text-blue-400">
                                  UPC: {item.upc}
                                </span>
                              )}
                              {item.serialNumber && item.itemType === "Accessory" && (
                                <span className="text-[10px] text-amber-600 dark:text-amber-400">
                                  SN: {item.serialNumber}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2.5">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  item.itemType === "Device"
                                    ? "bg-blue-50 text-blue-700"
                                    : "bg-indigo-50 text-indigo-700"
                                }`}
                              >
                                {item.itemType}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.productName}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span>
                                {item.category}
                                {unitPrice > 0 ? ` • ${formatRupiah(unitPrice)}` : ""}
                              </span>
                              {item.locations && item.locations.length > 0 && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {item.locations.join(", ")}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2.5">
                            {item.heldByBatches.length === 0 ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {item.heldByBatches.map((hb) => (
                                  <span
                                    key={hb.batchId}
                                    className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                                  >
                                    B#{hb.batchNumber} • {hb.staffName} ({hb.qty})
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold">
                            {item.onHandQty}
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold text-amber-600">
                            {item.heldQty}
                          </td>
                          <td className="p-2.5 text-right">
                            <span
                              className={`inline-block rounded-lg px-2 py-0.5 font-mono text-xs font-extrabold ${
                                item.availableQty > 0
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-rose-100 text-rose-700"
                              }`}
                            >
                              {item.availableQty}
                            </span>
                          </td>
                          {onAddToCart && (
                            <td className="p-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                {item.itemType === "Device" && onNavigateToComparison && (
                                  <button
                                    type="button"
                                    title="Bandingkan Device"
                                    onClick={() =>
                                      onNavigateToComparison({
                                        lob: item.category || "iPhone",
                                        model: item.productName,
                                        sku: item.sku,
                                        price: unitPrice > 0 ? unitPrice : undefined,
                                      })
                                    }
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                                  >
                                    <GitCompare className="w-3 h-3" />
                                    <span className="hidden lg:inline">Komparasi</span>
                                  </button>
                                )}
                                {item.itemType === "Device" && onNavigateToCompatibleAccessories && (
                                  <button
                                    type="button"
                                    title="Lihat Aksesoris Kompatibel"
                                    onClick={() =>
                                      onNavigateToCompatibleAccessories({
                                        lob: item.category || "iPhone",
                                        model: item.productName,
                                        sku: item.sku,
                                        price: unitPrice > 0 ? unitPrice : undefined,
                                      })
                                    }
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                                  >
                                    <Headphones className="w-3 h-3" />
                                    <span className="hidden lg:inline">Aksesoris</span>
                                  </button>
                                )}
                                {unitPrice > 0 && item.availableQty > 0 ? (
                                  <button
                                    type="button"
                                    disabled={isCartLocked}
                                    onClick={() =>
                                      onAddToCart({
                                        sku: item.sku,
                                        name: item.productName,
                                        price: unitPrice,
                                        category: item.itemType,
                                      })
                                    }
                                    className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 px-2.5 py-1 text-xs font-semibold text-white"
                                  >
                                    {isCartLocked ? "Terkunci" : "+ Keranjang"}
                                  </button>
                                ) : item.availableQty > 0 ? (
                                  <span className="text-[11px] text-amber-600">Harga blm diset</span>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Habis</span>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filtered.length > shown.length && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setLimit((l) => l + PAGE_LIMIT)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Tampilkan {Math.min(PAGE_LIMIT, filtered.length - shown.length)} lagi (
                    {filtered.length - shown.length} tersisa)
                  </button>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        /* Log Finish Deduction Table */
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60 overflow-hidden">
          {sohDeductionLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada pengurangan stok otomatis. Stok SOH akan berkurang otomatis saat Batch berstatus <strong>Finish</strong>.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {sohDeductionLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                          log.action === "DEDUCT"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {log.action === "DEDUCT" ? `POTONG -${log.qty}` : `KEMBALI +${log.qty}`}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">{log.sku}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                        {log.productName}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Batch #{log.batchNumber} • Staf: {log.staffName}
                      {log.memberMapPhone ? ` • Member MAP: ${log.memberMapPhone}` : ""}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {new Date(log.timestamp).toLocaleString("id-ID")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
