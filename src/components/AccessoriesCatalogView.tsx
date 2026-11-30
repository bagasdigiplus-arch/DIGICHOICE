"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  GitCompare,
  Layers,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from "lucide-react";

interface AccessoriesCatalogViewProps {
  accessories?: any[];
  essentialBundles?: any[];
  qoalaTiers?: any[];
  onAddAccToCart?: (acc: any) => void;
  onAddQoalaToCart?: (tier: any, duration: 12 | 24) => void;
  onAddToCart?: (item: {
    sku: string;
    name: string;
    category: string;
    price: number;
    qty: number;
  }) => void;
}

interface NormalizedAccessory {
  uid: string;
  sku: string;
  namaProduk: string;
  brand: string;
  kategori: string;
  kompatibilitas: string;
  hargaAktif: number;
  hargaNormal: number;
  nominalDiskon: number;
  tierHarga: string;
  isBestSeller: boolean;
  keunggulan: string;
  raw: any;
}

interface NormalizedBundle {
  uid: string;
  bundleCategory: string;
  bundleId: string;
  sapArticleAksesoris: string;
  namaPaket: string;
  targetDevice: string;
  itemAksesoris: string;
  hargaPaketPromo: number;
  benefitPelanggan: string;
  raw: any;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(val) || 0);

export default function AccessoriesCatalogView({
  accessories = [],
  essentialBundles = [],
  qoalaTiers = [],
  onAddAccToCart,
  onAddQoalaToCart,
  onAddToCart,
}: AccessoriesCatalogViewProps) {
  const [activeTab, setActiveTab] = useState<"all" | "bundles">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedCompatibility, setSelectedCompatibility] = useState<string>("ALL");
  const [onlyBestSeller, setOnlyBestSeller] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [visibleLimit, setVisibleLimit] = useState<number>(60);
  const [devicePriceHelper, setDevicePriceHelper] = useState<number>(16999000);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2400);
  };

  // 1. Normalisasi data accessories agar kompatibel dengan schema lama (Sheets) & baru (camelCase)
  const normalizedAccessories: NormalizedAccessory[] = useMemo(() => {
    const rawList = Array.isArray(accessories) ? accessories : [];
    return rawList
      .filter((a: any) => a && typeof a === "object")
      .map((a: any, idx: number) => {
        const sku = String(
          a.sku ?? a.SAP_Article ?? a.SKU ?? a.Acc_ID ?? `ACC-${idx + 1}`
        ).trim();
        const uid = String(
          a.Acc_ID ?? a.sku ?? a.SAP_Article ?? a.SKU ?? `acc-${idx}`
        ).trim();
        const namaProduk = String(
          a.namaProduk ?? a.Nama_Produk ?? a.Name ?? "Aksesoris"
        ).trim();
        const brand = String(
          a.brand ?? a.Merek ?? a.Brand ?? "Apple / Partner"
        ).trim();
        const kategori = String(
          a.kategori ??
            a.Kategori ??
            a.Category ??
            a.Segmen_Casing ??
            "Lainnya"
        ).trim();
        const kompatibilitas = String(
          a.kompatibilitas ??
            a.Kompatibilitas ??
            a.Compatibility ??
            a.Target_Device ??
            ""
        ).trim();

        const hargaNormal = Number(
          a.hargaNormal ??
            a.Harga_Normal ??
            a.Harga_SRP ??
            a.hargaAktif ??
            a.Harga_Promo ??
            0
        );
        const hargaAktif = Number(
          a.hargaAktif ??
            a.Harga_Aktif ??
            a.Harga_Promo ??
            a.Harga_SRP ??
            hargaNormal
        );
        const nominalDiskon = Number(
          a.nominalDiskon ??
            a.Nominal_Diskon ??
            Math.max(0, hargaNormal - hargaAktif)
        );
        const tierHarga = String(
          a.tierHarga ?? a.Tier_Harga ?? a.Segmen_Casing ?? ""
        ).trim();
        const isBestSeller =
          Boolean(a.isBestSeller) ||
          String(a.Label_Best_Seller ?? "").toUpperCase() === "BEST SELLER";
        const keunggulan = String(
          a.keunggulan ??
            a.Keunggulan ??
            a.Deskripsi ??
            "Aksesoris resmi dengan kualitas teruji untuk proteksi & kenyamanan harian."
        ).trim();

        return {
          uid,
          sku,
          namaProduk,
          brand,
          kategori,
          kompatibilitas,
          hargaAktif,
          hargaNormal,
          nominalDiskon,
          tierHarga,
          isBestSeller,
          keunggulan,
          raw: a,
        };
      });
  }, [accessories]);

  // 2. Normalisasi data Essential Bundles (aman meskipun prop belum dikirim dari page.tsx)
  const normalizedBundles: NormalizedBundle[] = useMemo(() => {
    const rawList = Array.isArray(essentialBundles) ? essentialBundles : [];
    return rawList
      .filter((b: any) => b && typeof b === "object")
      .map((b: any, idx: number) => ({
        uid: String(
          `${b.bundleCategory ?? b.Bundle_Category ?? "BND"}-${
            b.bundleId ?? b.Bundle_ID ?? idx
          }`
        ),
        bundleCategory: String(
          b.bundleCategory ?? b.Bundle_Category ?? b.Kategori ?? "Essential Bundle"
        ),
        bundleId: String(b.bundleId ?? b.Bundle_ID ?? `PKG-${idx + 1}`),
        sapArticleAksesoris: String(
          b.sapArticleAksesoris ??
            b.SAP_Article_Aksesoris ??
            b.SAP_Article ??
            b.SKU ??
            "-"
        ),
        namaPaket: String(
          b.namaPaket ?? b.Nama_Paket ?? b.Nama_Produk ?? "Paket Essential"
        ),
        targetDevice: String(
          b.targetDevice ?? b.Target_Device ?? "All Apple Devices"
        ),
        itemAksesoris: String(
          b.itemAksesoris ?? b.Item_Aksesoris ?? b.Deskripsi ?? "-"
        ),
        hargaPaketPromo: Number(
          b.hargaPaketPromo ?? b.Harga_Paket_Promo ?? b.Harga_Promo ?? 0
        ),
        benefitPelanggan: String(
          b.benefitPelanggan ??
            b.Benefit_Pelanggan ??
            b.Benefit ??
            "Hemat Bundling Resmi"
        ),
        raw: b,
      }));
  }, [essentialBundles]);

  const safeQoalaTiers = useMemo(() => {
    const rawList = Array.isArray(qoalaTiers) ? qoalaTiers : [];
    return rawList.filter((t: any) => t && typeof t === "object");
  }, [qoalaTiers]);

  // Ekstrak opsi filter dinamis
  const brands = useMemo(() => {
    const set = new Set(
      normalizedAccessories.map((a) => a.brand).filter(Boolean)
    );
    return ["ALL", ...Array.from(set).sort()];
  }, [normalizedAccessories]);

  const categories = useMemo(() => {
    const set = new Set(
      normalizedAccessories.map((a) => a.kategori).filter(Boolean)
    );
    return ["ALL", ...Array.from(set).sort()];
  }, [normalizedAccessories]);

  const compatibilities = useMemo(() => {
    const set = new Set(
      normalizedAccessories.map((a) => a.kompatibilitas).filter(Boolean)
    );
    return ["ALL", ...Array.from(set).sort()];
  }, [normalizedAccessories]);

  const filteredAccessories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return normalizedAccessories.filter((item) => {
      if (selectedBrand !== "ALL" && item.brand !== selectedBrand) return false;
      if (selectedCategory !== "ALL" && item.kategori !== selectedCategory)
        return false;
      if (
        selectedCompatibility !== "ALL" &&
        item.kompatibilitas !== selectedCompatibility
      )
        return false;
      if (onlyBestSeller && !item.isBestSeller) return false;

      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.namaProduk.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.kategori.toLowerCase().includes(q) ||
        item.kompatibilitas.toLowerCase().includes(q)
      );
    });
  }, [
    normalizedAccessories,
    searchQuery,
    selectedBrand,
    selectedCategory,
    selectedCompatibility,
    onlyBestSeller,
  ]);

  const comparedItems = useMemo(() => {
    return normalizedAccessories.filter((a) => compareIds.includes(a.uid));
  }, [normalizedAccessories, compareIds]);

  const toggleCompare = (uid: string) => {
    setCompareIds((prev) => {
      if (prev.includes(uid)) return prev.filter((x) => x !== uid);
      if (prev.length >= 3) return [...prev.slice(1), uid];
      return [...prev, uid];
    });
  };

  // Deteksi otomatis tier Qoala yang cocok berdasarkan input harga perangkat
  const recommendedTierId = useMemo(() => {
    const match = safeQoalaTiers.find((t: any) => {
      const min = Number(t.Min_Harga ?? t.Harga_Min ?? 0);
      const max = Number(t.Max_Harga ?? t.Harga_Max ?? 999999999);
      return devicePriceHelper >= min && devicePriceHelper <= max;
    });
    return match ? String(match.Tier_ID ?? match.Kode_Tier) : null;
  }, [safeQoalaTiers, devicePriceHelper]);

  // Handler Cart universal (mendukung fungsi lama maupun baru)
  const handleAddAcc = (item: NormalizedAccessory) => {
    if (typeof onAddAccToCart === "function") {
      onAddAccToCart(item.raw);
    } else if (typeof onAddToCart === "function") {
      onAddToCart({
        sku: item.sku,
        name: item.namaProduk,
        category: item.kategori,
        price: item.hargaAktif,
        qty: 1,
      });
    }
    triggerToast(`${item.namaProduk} ditambahkan ke Cart`);
  };

  const handleAddBundle = (bundle: NormalizedBundle) => {
    if (typeof onAddAccToCart === "function") {
      onAddAccToCart({
        ...bundle.raw,
        Acc_ID: bundle.uid,
        SAP_Article: bundle.sapArticleAksesoris,
        Nama_Produk: bundle.namaPaket,
        Kategori: bundle.bundleCategory,
        Harga_Promo: bundle.hargaPaketPromo,
        Harga_SRP: bundle.hargaPaketPromo,
      });
    } else if (typeof onAddToCart === "function") {
      onAddToCart({
        sku: bundle.sapArticleAksesoris,
        name: bundle.namaPaket,
        category: "Essential Bundle",
        price: bundle.hargaPaketPromo,
        qty: 1,
      });
    }
    triggerToast(`${bundle.namaPaket} ditambahkan ke Cart`);
  };

  const handleAddQoala = (tier: any, duration: 12 | 24) => {
    if (typeof onAddQoalaToCart === "function") {
      onAddQoalaToCart(tier, duration);
    } else if (typeof onAddToCart === "function") {
      const price =
        duration === 24
          ? Number(tier.Premi_24_Bln || 0)
          : Number(tier.Premi_12_Bln || 0);
      const sku =
        duration === 24
          ? String(tier.SKU_24_Bln || `${tier.Kode_Tier}-24M`)
          : String(tier.SKU_12_Bln || `${tier.Kode_Tier}-12M`);
      onAddToCart({
        sku,
        name: `Proteksi Qoala ${tier.Kode_Tier || ""} (${duration} Bulan)`.trim(),
        category: "Bundle / Qoala",
        price,
        qty: 1,
      });
    }
    triggerToast(
      `Qoala ${tier.Kode_Tier || ""} (${duration} Bln) masuk ke Cart`
    );
  };

  return (
    <div className="space-y-8">
      {/* Floating Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-lg">
          <CheckCircle2 className="w-4 h-4" />
          {toastMsg}
        </div>
      )}

      {/* SECTION 1: E-CATALOG AKSESORIS, ESSENTIAL BUNDLES & HEAD-TO-HEAD COMPARISON */}
      <section className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              E-Catalog Aksesoris, Essential Bundles &amp; Head-to-Head
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total {normalizedAccessories.length.toLocaleString("id-ID")}{" "}
              SKU/Article tersinkronisasi • Pilih hingga 3 item untuk perbandingan
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                activeTab === "all"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              Semua Article ({normalizedAccessories.length.toLocaleString("id-ID")})
            </button>

            {normalizedBundles.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab("bundles")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 ${
                  activeTab === "bundles"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                Essential Bundles ({normalizedBundles.length})
              </button>
            )}

            {activeTab === "all" && (
              <button
                type="button"
                onClick={() => {
                  setOnlyBestSeller((v) => !v);
                  setVisibleLimit(60);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition ${
                  onlyBestSeller
                    ? "bg-amber-500 text-slate-950 border-amber-500"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                BEST SELLER
              </button>
            )}
          </div>
        </div>

        {activeTab === "all" ? (
          <>
            {/* Multi-Filter & Search Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white dark:bg-slate-900/90 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setVisibleLimit(60);
                  }}
                  placeholder="Cari SKU, nama aksesoris, device..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={selectedBrand}
                onChange={(e) => {
                  setSelectedBrand(e.target.value);
                  setVisibleLimit(60);
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
              >
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b === "ALL" ? "Semua Brand / Merek" : b}
                  </option>
                ))}
              </select>

              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setVisibleLimit(60);
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c === "ALL" ? "Semua Kategori" : c}
                  </option>
                ))}
              </select>

              {compatibilities.length > 1 ? (
                <select
                  value={selectedCompatibility}
                  onChange={(e) => {
                    setSelectedCompatibility(e.target.value);
                    setVisibleLimit(60);
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
                >
                  {compatibilities.map((comp) => (
                    <option key={comp} value={comp}>
                      {comp === "ALL" ? "Semua Kompatibilitas Device" : comp}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-500">
                  <span>Hasil Filter:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {filteredAccessories.length.toLocaleString("id-ID")} SKU
                  </span>
                </div>
              )}
            </div>

            {/* Category Quick Pills */}
            {categories.length > 2 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat);
                      setVisibleLimit(60);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                      selectedCategory === cat
                        ? "bg-blue-600 text-white shadow-sm"
                        : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-500"
                    }`}
                  >
                    {cat === "ALL" ? "Semua Kategori" : cat}
                  </button>
                ))}
              </div>
            )}

            {/* Head-to-Head Comparison Drawer */}
            {comparedItems.length > 0 && (
              <div className="bg-gradient-to-br from-blue-50 to-indigo-50/70 dark:from-slate-900 dark:to-blue-950/30 border border-blue-200 dark:border-blue-800/70 rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <GitCompare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-sm font-bold">
                      Perbandingan Head-to-Head ({comparedItems.length}/3 Item)
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompareIds([])}
                    className="text-xs font-semibold text-slate-500 hover:text-red-500"
                  >
                    Reset Pilihan
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {comparedItems.map((item) => (
                    <div
                      key={item.uid}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between relative"
                    >
                      <button
                        type="button"
                        onClick={() => toggleCompare(item.uid)}
                        className="absolute top-3 right-3 text-slate-400 hover:text-red-500"
                        title="Hapus dari perbandingan"
                      >
                        <X className="w-4 h-4" />
                      </button>

                      <div className="space-y-2 pr-5">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                          {item.brand} • {item.tierHarga || item.kategori}
                        </span>
                        <h4 className="text-sm font-bold">{item.namaProduk}</h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {item.keunggulan}
                        </p>
                      </div>

                      <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                        <div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {item.sku}
                          </div>
                          <div className="text-sm font-extrabold text-blue-600 dark:text-blue-400">
                            {formatIDR(item.hargaAktif)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddAcc(item)}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700"
                        >
                          + Cart
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Accessory Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredAccessories.slice(0, visibleLimit).map((acc) => {
                const isCompared = compareIds.includes(acc.uid);

                return (
                  <div
                    key={acc.uid}
                    className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between hover:border-blue-500/60 transition shadow-sm"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          {acc.brand}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {acc.isBestSeller && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              <Sparkles className="w-2.5 h-2.5" />
                              BEST SELLER
                            </span>
                          )}
                          {acc.tierHarga && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {acc.tierHarga}
                            </span>
                          )}
                        </div>
                      </div>

                      <h3 className="text-sm font-bold leading-snug mb-1.5 text-slate-900 dark:text-white line-clamp-2">
                        {acc.namaProduk}
                      </h3>

                      <div className="flex flex-wrap gap-1.5 text-[10px] mb-2">
                        <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium">
                          {acc.kategori}
                        </span>
                        {acc.kompatibilitas && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-medium">
                            {acc.kompatibilitas}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mb-3">
                        {acc.keunggulan}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="flex items-end justify-between">
                        <div>
                          <div className="text-[10px] font-mono text-slate-400">
                            SAP: {acc.sku}
                          </div>
                          <div className="flex items-baseline gap-2">
                            <span className="text-base font-extrabold text-slate-900 dark:text-white">
                              {formatIDR(acc.hargaAktif)}
                            </span>
                            {(acc.nominalDiskon > 0 ||
                              acc.hargaNormal > acc.hargaAktif) && (
                              <span className="text-xs line-through text-slate-400">
                                {formatIDR(acc.hargaNormal)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCompare(acc.uid)}
                          className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                            isCompared
                              ? "bg-blue-600/15 border-blue-500 text-blue-600 dark:text-blue-400"
                              : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500"
                          }`}
                        >
                          {isCompared ? "✓ Dibandingkan" : "Bandingkan"}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleAddAcc(acc)}
                          className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center justify-center gap-1 transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Keranjang
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredAccessories.length > visibleLimit && (
              <div className="flex flex-col items-center gap-2 pt-2">
                <p className="text-xs text-slate-500">
                  Menampilkan {visibleLimit} dari{" "}
                  {filteredAccessories.length.toLocaleString("id-ID")} article.
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 60)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 transition"
                >
                  Tampilkan 60 Lagi
                </button>
              </div>
            )}
          </>
        ) : (
          /* Grid Essential Bundles (Tab 4) */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {normalizedBundles.map((b) => (
              <div
                key={b.uid}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between space-y-4 shadow-sm"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      {b.bundleCategory} • {b.bundleId}
                    </span>
                    <span className="text-xs font-mono text-slate-400">
                      {b.sapArticleAksesoris}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {b.namaPaket}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Target:{" "}
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {b.targetDevice}
                    </span>{" "}
                    • Item: {b.itemAksesoris}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex flex-wrap justify-between items-center gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Harga Paket Promo</p>
                    <p className="text-lg font-extrabold text-blue-600 dark:text-blue-400">
                      {formatIDR(b.hargaPaketPromo)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500">Benefit</p>
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {b.benefitPelanggan}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddBundle(b)}
                    className="w-full sm:w-auto px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center justify-center gap-1 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Paket ke Cart
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: PROTEKSI QOALA (100% COVERAGE MATRIX — 12 & 24 BULAN) */}
      {safeQoalaTiers.length > 0 && (
        <section className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-extrabold">
                    Tarif Resmi Proteksi Qoala (100% Attach Target)
                  </h2>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    12 &amp; 24 Bulan
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Perlindungan kerusakan tidak terduga (layar pecah, terkena cairan,
                  &amp; komponen internal).
                </p>
              </div>
            </div>

            {/* Quick Device Price Tier Finder */}
            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Cek Tier Harga Unit:
              </span>
              <input
                type="number"
                step={500000}
                value={devicePriceHelper}
                onChange={(e) => setDevicePriceHelper(Number(e.target.value))}
                className="w-36 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold text-right focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Kode Tier</th>
                  <th className="px-4 py-3">Rentang Harga Perangkat</th>
                  <th className="px-4 py-3 text-right">Premi 12 Bulan</th>
                  <th className="px-4 py-3 text-right">Premi 24 Bulan</th>
                  <th className="px-4 py-3 text-center">Tambah ke Cart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {safeQoalaTiers.map((tier: any, idx: number) => {
                  const tierKey = String(
                    tier.Tier_ID ?? tier.Kode_Tier ?? `tier-${idx}`
                  );
                  const isRecommended = recommendedTierId === tierKey;
                  const minHarga = Number(tier.Min_Harga ?? tier.Harga_Min ?? 0);
                  const maxHarga = Number(tier.Max_Harga ?? tier.Harga_Max ?? 0);

                  return (
                    <tr
                      key={tierKey}
                      className={
                        isRecommended
                          ? "bg-emerald-500/10 dark:bg-emerald-500/15"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      }
                    >
                      <td className="px-4 py-3.5 font-bold whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{tier.Kode_Tier || `Tier ${idx + 1}`}</span>
                          {isRecommended && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                              COCOK
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        {tier.Rentang_Harga ||
                          `${formatIDR(minHarga)} – ${
                            maxHarga >= 90000000 ? "Ke Atas" : formatIDR(maxHarga)
                          }`}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="font-bold">
                          {formatIDR(Number(tier.Premi_12_Bln || 0))}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {tier.SKU_12_Bln}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400">
                          {formatIDR(Number(tier.Premi_24_Bln || 0))}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {tier.SKU_24_Bln}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleAddQoala(tier, 12)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-slate-800 hover:bg-blue-600 hover:text-white transition"
                          >
                            + 12 Bln
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddQoala(tier, 24)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition"
                          >
                            + 24 Bln
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
