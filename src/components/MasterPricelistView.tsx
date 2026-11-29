"use client";

import React, { useMemo, useState } from "react";
import {
  Barcode,
  Check,
  Copy,
  Filter,
  RotateCcw,
  Search,
  Shield,
  ShoppingCart,
  Tag,
} from "lucide-react";
import { LOB_APPLE_DEVICES } from "../data/lobDevices";
import {
  DEFAULT_QOALA_MASTER,
  NormalizedPricelistItem,
  formatCleanDropdownLabel,
  parseAccessoryRows,
  parseDeviceRows,
  parseQoalaRows,
} from "../utils/pricelistParser";

interface <MasterPricelistView
  customDevices={sheetData["PRICE LIST APPLE DEVICE"] || sheetData["1. Master Devices"]}
  customLegacyDevices={sheetData["8. Legacy Apple Devices"]}
  customAccessories={sheetData["PRICE LIST ACCESSORIES"] || sheetData["3. Master Accessories"]}
  customQoala={sheetData["PRICE LIST QOALA"] || sheetData["5. Proteksi Qoala"]}
  onAddToCart={handleAddToCart}
    sku: string;
    name: string;
    category: string;
    price: number;
    qty: number;
  }) => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val);

export default function MasterPricelistView({
  customDevices = [],
  customLegacyDevices = [],
  customAccessories = [],
  customQoala = [],
  onAddToCart,
}: MasterPricelistViewProps) {
  // Pencarian bebas (SKU, UPC/EAN, Nama Item)
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"ALL" | "Device" | "Acc" | "Qoala">("ALL");

  // State Cascading Dropdown (Pengganti Simulasi Cepat Scan Kotak Produk - Revisi 1)
  const [selectedGroup, setSelectedGroup] = useState<"ALL" | "Device" | "Acc">("ALL");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedType, setSelectedType] = useState<string>("ALL");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");

  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Gabungkan seluruh data dari Master Database (1.268+ Devices, 4.200+ Accessories, Legacy, & Qoala)
  const masterRows: NormalizedPricelistItem[] = useMemo(() => {
    const deviceRows: NormalizedPricelistItem[] =
      customDevices.length > 0
        ? parseDeviceRows(customDevices, false)
        : LOB_APPLE_DEVICES.filter((d) => d.isActive).map((d) => ({
            id: d.id,
            sku: d.sku,
            upcEan: (d as any).upcEan || undefined,
            productGroup: "Device" as const,
            category: d.lob,
            typeName: formatCleanDropdownLabel(d.model),
            fullName: `${d.model} (${d.variant})`,
            brand: "Apple",
            srp: d.price,
            promoPrice: d.promoPrice,
            badge: d.promoPrice ? "PROMO" : undefined,
          }));

    const legacyRows: NormalizedPricelistItem[] =
      customLegacyDevices.length > 0 ? parseDeviceRows(customLegacyDevices, true) : [];

    const accRows: NormalizedPricelistItem[] =
      customAccessories.length > 0 ? parseAccessoryRows(customAccessories) : [];

    const qoalaRows: NormalizedPricelistItem[] =
      customQoala.length > 0 ? parseQoalaRows(customQoala) : DEFAULT_QOALA_MASTER;

    return [...deviceRows, ...legacyRows, ...accRows, ...qoalaRows];
  }, [customDevices, customLegacyDevices, customAccessories, customQoala]);

  // Opsi Cascading Level 2: Kategori Device / Kategori Acc
  const categoryOptions = useMemo(() => {
    const subset = masterRows.filter(
      (r) =>
        (r.productGroup === "Device" || r.productGroup === "Acc") &&
        (selectedGroup === "ALL" || r.productGroup === selectedGroup)
    );
    return Array.from(new Set(subset.map((r) => r.category))).sort();
  }, [masterRows, selectedGroup]);

  // Opsi Cascading Level 3: Tipe Device / Tipe Acc (tanpa kapasitas & harga)
  const typeOptions = useMemo(() => {
    const subset = masterRows.filter(
      (r) =>
        (r.productGroup === "Device" || r.productGroup === "Acc") &&
        (selectedGroup === "ALL" || r.productGroup === selectedGroup) &&
        (selectedCategory === "ALL" || r.category === selectedCategory)
    );
    return Array.from(new Set(subset.map((r) => r.typeName))).sort();
  }, [masterRows, selectedGroup, selectedCategory]);

  // Opsi Cascading Level 4: Merk
  const brandOptions = useMemo(() => {
    const subset = masterRows.filter(
      (r) =>
        (r.productGroup === "Device" || r.productGroup === "Acc") &&
        (selectedGroup === "ALL" || r.productGroup === selectedGroup) &&
        (selectedCategory === "ALL" || r.category === selectedCategory) &&
        (selectedType === "ALL" || r.typeName === selectedType)
    );
    return Array.from(new Set(subset.map((r) => r.brand))).sort();
  }, [masterRows, selectedGroup, selectedCategory, selectedType]);

  // Filter final tabel Master Pricelist
  const filteredRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return masterRows.filter((row) => {
      if (activeTab !== "ALL" && row.productGroup !== activeTab) return false;
      if (selectedGroup !== "ALL" && row.productGroup !== selectedGroup) return false;
      if (selectedCategory !== "ALL" && row.category !== selectedCategory) return false;
      if (selectedType !== "ALL" && row.typeName !== selectedType) return false;
      if (selectedBrand !== "ALL" && row.brand !== selectedBrand) return false;

      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.sku.toLowerCase().includes(q) ||
        (row.upcEan && row.upcEan.toLowerCase().includes(q)) ||
        row.category.toLowerCase().includes(q) ||
        row.brand.toLowerCase().includes(q)
      );
    });
  }, [
    masterRows,
    activeTab,
    selectedGroup,
    selectedCategory,
    selectedType,
    selectedBrand,
    searchQuery,
  ]);

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  const resetCascadingFilter = () => {
    setSelectedGroup("ALL");
    setSelectedCategory("ALL");
    setSelectedType("ALL");
    setSelectedBrand("ALL");
    setSearchQuery("");
  };

  return (
    <div className="space-y-5">
      {/* 1. Pencarian Utama & Tab Grup */}
      <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row gap-4 justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama produk, kapasitas, tipe casing, Qoala, Kode SKU ETP, atau UPC/EAN..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: "ALL", label: "Semua Item" },
              { key: "Device", label: "Perangkat Apple" },
              { key: "Acc", label: "Aksesoris & Casing" },
              { key: "Qoala", label: "Proteksi Qoala (24Bln Prioritas)" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
                if (tab.key === "Device" || tab.key === "Acc") {
                  setSelectedGroup(tab.key);
                } else {
                  setSelectedGroup("ALL");
                }
                setSelectedCategory("ALL");
                setSelectedType("ALL");
                setSelectedBrand("ALL");
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                activeTab === tab.key
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Cascading Filter Selector (Pengganti Simulasi Cepat Scan Kotak Produk - Revisi 1) */}
      <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            <Filter className="w-3.5 h-3.5 text-blue-500" />
            <span>Filter Berjenjang Produk (Device / Aksesoris)</span>
          </div>
          <button
            onClick={resetCascadingFilter}
            className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-blue-600 transition"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Filter
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Level 1: Kategori Produk (Device / Acc) */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              1. Kategori Produk
            </label>
            <select
              value={selectedGroup}
              onChange={(e) => {
                const val = e.target.value as "ALL" | "Device" | "Acc";
                setSelectedGroup(val);
                setActiveTab(val);
                setSelectedCategory("ALL");
                setSelectedType("ALL");
                setSelectedBrand("ALL");
              }}
              className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
            >
              <option value="ALL">Semua (Device & Acc)</option>
              <option value="Device">Device</option>
              <option value="Acc">Acc (Aksesoris)</option>
            </select>
          </div>

          {/* Level 2: Kategori Device / Kategori Acc */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              2. Kategori {selectedGroup === "Acc" ? "Acc" : selectedGroup === "Device" ? "Device" : "Device / Acc"}
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setSelectedType("ALL");
                setSelectedBrand("ALL");
              }}
              className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
            >
              <option value="ALL">Semua Kategori</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Level 3: Tipe Device / Tipe Acc (Clean Label tanpa kapasitas & harga) */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              3. Tipe {selectedGroup === "Acc" ? "Acc" : selectedGroup === "Device" ? "Device" : "Device / Acc"}
            </label>
            <select
              value={selectedType}
              onChange={(e) => {
                setSelectedType(e.target.value);
                setSelectedBrand("ALL");
              }}
              className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
            >
              <option value="ALL">Semua Tipe</option>
              {typeOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* Level 4: Merk */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              4. Merk
            </label>
            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
            >
              <option value="ALL">Semua Merk</option>
              {brandOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 3. Tabel Master Pricelist SAP & UPC/EAN */}
      <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span>
            Menampilkan{" "}
            <strong className="text-zinc-900 dark:text-white">
              {filteredRows.length.toLocaleString("id-ID")}
            </strong>{" "}
            item terdaftar (termasuk seluruh varian kapasitas, warna & UPC/EAN)
          </span>
          <span>Klik Kode SKU ETP atau UPC/EAN untuk langsung menyalin ke Kasir</span>
        </div>

        <div className="overflow-x-auto max-h-[650px]">
          <table className="w-full text-sm text-left">
            <thead className="bg-zinc-50 dark:bg-zinc-800/90 text-xs uppercase text-zinc-500 sticky top-0 z-10">
              <tr>
                <th className="px-5 py-3.5">Kode SKU ETP</th>
                <th className="px-5 py-3.5">UPC / EAN</th>
                <th className="px-5 py-3.5">Kategori & Merk</th>
                <th className="px-5 py-3.5">Nama Item (Varian Lengkap)</th>
                <th className="px-5 py-3.5 text-right">Harga SRP</th>
                <th className="px-5 py-3.5 text-right">Harga Promo / Net</th>
                {onAddToCart && <th className="px-5 py-3.5 text-center">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {filteredRows.slice(0, 300).map((row) => {
                const effectivePrice = row.promoPrice || row.srp;
                const isSkuCopied = copiedCode === row.sku;
                const isUpcCopied = row.upcEan && copiedCode === row.upcEan;

                return (
                  <tr
                    key={row.id}
                    className={`hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors ${
                      row.isPriority24M ? "bg-emerald-500/[0.03]" : ""
                    }`}
                  >
                    {/* 1-Click Copy SKU */}
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <button
                        onClick={() => handleCopyCode(row.sku)}
                        title="Klik untuk salin SKU ETP"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-xs font-semibold border transition ${
                          isSkuCopied
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                            : "bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-blue-500"
                        }`}
                      >
                        {isSkuCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Tersalin!
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-zinc-400" />
                            {row.sku}
                          </>
                        )}
                      </button>
                    </td>

                    {/* UPC / EAN */}
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      {row.upcEan ? (
                        <button
                          onClick={() => handleCopyCode(row.upcEan!)}
                          title="Klik untuk salin UPC/EAN"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-xs border transition ${
                            isUpcCopied
                              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-600"
                              : "bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-blue-500"
                          }`}
                        >
                          <Barcode className="w-3.5 h-3.5 text-zinc-400" />
                          {isUpcCopied ? "Tersalin!" : row.upcEan}
                        </button>
                      ) : (
                        <span className="text-xs text-zinc-400">-</span>
                      )}
                    </td>

                    {/* Category & Brand */}
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 w-fit">
                          {row.productGroup === "Qoala" ? (
                            <Shield className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Tag className="w-3 h-3 text-blue-500" />
                          )}
                          {row.category}
                        </span>
                        <span className="text-[11px] text-zinc-400 pl-1">
                          {row.brand}
                        </span>
                      </div>
                    </td>

                    {/* Item Name */}
                    <td className="px-5 py-3.5 font-medium">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{row.fullName}</span>
                        {row.badge && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              row.isPriority24M
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {row.badge}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* SRP */}
                    <td className="px-5 py-3.5 text-right whitespace-nowrap text-zinc-500">
                      {row.promoPrice ? (
                        <span className="line-through text-xs">{formatIDR(row.srp)}</span>
                      ) : (
                        formatIDR(row.srp)
                      )}
                    </td>

                    {/* Net / Promo Price */}
                    <td className="px-5 py-3.5 text-right whitespace-nowrap font-bold text-zinc-900 dark:text-white">
                      {formatIDR(effectivePrice)}
                    </td>

                    {/* Add to Cart */}
                    {onAddToCart && (
                      <td className="px-5 py-3.5 text-center whitespace-nowrap">
                        <button
                          onClick={() =>
                            onAddToCart({
                              sku: row.sku,
                              name: row.fullName,
                              category: row.category,
                              price: effectivePrice,
                              qty: 1,
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600 hover:text-white transition"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Cart
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredRows.length > 300 && (
            <div className="px-6 py-3 text-center text-xs text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50 border-t border-zinc-200 dark:border-zinc-800">
              Menampilkan 300 baris pertama dari {filteredRows.length.toLocaleString("id-ID")} item. Gunakan pencarian atau filter berjenjang di atas untuk menyaring varian spesifik.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
