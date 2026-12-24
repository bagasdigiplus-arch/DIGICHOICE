// src/components/AccessoriesCatalogView.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  GitCompare,
  Layers,
  Package,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  AccessoryArticle,
  AccessoryItem,
  EssentialBundleItem,
  MasterVasItem,
} from '@/types/ascg';
import {
  filterProviderVasByDeviceContext,
  getAvailableVasDurations,
  getDefaultVasDurationKey,
  getVasEffectivePricing,
  normalizeVasDuration,
} from '@/lib/vasProvider';
import { type FocusedDeviceContext } from '@/lib/deviceCatalogRules';
import {
  buildEssentialBundlingPlan,
  filterEssentialBundlesForContext,
  resolveCompatibleAccessoriesForContext,
  type EssentialBundleCardCandidate,
} from '@/lib/essentialBundling';
import {
  assignCompareSlot,
  assignNextEmptyCompareSlot,
  buildCascadingAccessoryFilterOptions,
  EMPTY_COMPARE_SLOTS,
  filterCompareAccessories,
  formatCompareOptionLabel,
  getSlotSelectOptions,
  INITIAL_COMPARE_FILTER_STATE,
  toggleCompareSlotItem,
  updateCompareFilterLevel,
  type AccessoryCompareFilterState,
  type CompareAccessoryCandidate,
  type CompareSlotTuple,
} from '@/lib/accessoriesCompareFilter';
import { lookupSohQty, normalizeSkuKey } from '@/lib/storeOperations';
import CopyableSku from './CopyableSku';

interface AccessoriesCatalogViewProps {
  accessories: Array<AccessoryArticle | AccessoryItem>;
  essentialBundles?: EssentialBundleItem[];
  qoalaTiers?: any[];
  masterVas?: MasterVasItem[];
  onAddAccToCart?: (acc: any) => void;
  onAddQoalaToCart?: (tier: any, duration: 12 | 18 | 24) => void;
  onAddVasToCart?: (vas: MasterVasItem) => void;
  isCartLocked?: boolean;
  sohQtyBySku?: Map<string, number>;
  customerMode?: boolean;
  focusedDeviceContext?: FocusedDeviceContext | null;
  onClearFocusedDeviceContext?: () => void;
  activeTab?: 'all' | 'compare' | 'bundles';
  onActiveTabChange?: (tab: 'all' | 'compare' | 'bundles') => void;
  hideInternalTabs?: boolean;
}

type QuickAccChip =
  | 'ALL'
  | 'BEST_SELLER'
  | 'APPLE'
  | 'CASING'
  | 'CHARGER'
  | 'SCREEN_PROTECTOR';

const ITEMS_PER_PAGE = 90;

const formatRupiah = (num: number): string =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);

function isItemBestSeller(item: AccessoryArticle): boolean {
  const raw = item as unknown as Record<string, unknown>;
  if (typeof raw.isBestSeller === 'boolean') return raw.isBestSeller;
  const label = String(raw.Label_Best_Seller ?? raw.labelBestSeller ?? '').toUpperCase();
  return label.includes('BEST');
}

export default function AccessoriesCatalogView({
  accessories: rawAccessories = [],
  essentialBundles: rawEssentialBundles,
  qoalaTiers = [],
  masterVas = [],
  onAddAccToCart,
  onAddQoalaToCart,
  onAddVasToCart,
  isCartLocked = false,
  sohQtyBySku,
  customerMode = false,
  focusedDeviceContext = null,
  onClearFocusedDeviceContext,
  activeTab: controlledActiveTab,
  onActiveTabChange,
  hideInternalTabs = false,
}: AccessoriesCatalogViewProps) {
  const [selectedVasDurationKey, setSelectedVasDurationKey] = useState<string>('');

  const providerVasForContext = useMemo(
    () => filterProviderVasByDeviceContext(masterVas, focusedDeviceContext),
    [masterVas, focusedDeviceContext]
  );

  const availableVasDurations = useMemo(
    () => getAvailableVasDurations(providerVasForContext),
    [providerVasForContext]
  );

  const effectiveVasDurationKey = useMemo(() => {
    if (
      selectedVasDurationKey &&
      availableVasDurations.some((d) => d.key === selectedVasDurationKey)
    ) {
      return selectedVasDurationKey;
    }
    return getDefaultVasDurationKey(availableVasDurations);
  }, [selectedVasDurationKey, availableVasDurations]);

  const filteredProviderVasCards = useMemo(() => {
    if (!effectiveVasDurationKey) return [];
    return providerVasForContext.filter(
      (v) => normalizeVasDuration(v.durasiTenor).key === effectiveVasDurationKey
    );
  }, [providerVasForContext, effectiveVasDurationKey]);

  const activeVasDurationMeta = useMemo(
    () => availableVasDurations.find((d) => d.key === effectiveVasDurationKey) || null,
    [availableVasDurations, effectiveVasDurationKey]
  );

  const accessories = useMemo<CompareAccessoryCandidate[]>(() => {
    return rawAccessories.map((raw) => {
      const a = raw as any;
      const sku = String(a.sku ?? a.SAP_Article ?? a.Acc_ID ?? '-');
      const brand = String(a.brand ?? a.Merek ?? 'APPLE');
      const namaProduk = String(a.namaProduk ?? a.Nama_Produk ?? sku);
      const kategori = String(a.kategori ?? a.Kategori_Aksesoris ?? 'Aksesoris');
      const kompatibilitas = String(a.kompatibilitas ?? a.Kompatibilitas_Segmen ?? 'Universal Apple');
      const hargaNormal = Number(a.hargaNormal ?? a.Harga_Normal ?? a.Harga_Promo ?? a.hargaAktif ?? 0) || 0;
      const hargaAktif = Number(a.hargaAktif ?? a.Harga_Promo ?? hargaNormal) || hargaNormal;
      const nominalDiskon = Number(a.nominalDiskon ?? a.Nominal_Diskon ?? Math.max(0, hargaNormal - hargaAktif)) || 0;
      const tierHarga = String(a.tierHarga ?? a.Tier_Casing ?? '');
      const labelBest = String(a.Label_Best_Seller ?? a.labelBestSeller ?? '');
      const serialNumber =
        String(a.serialNumber ?? a.Serial_Number ?? a.SN ?? '').trim() || undefined;
      const upc =
        String(
          a.upc ?? a.UPC ?? a.Barcode_EAN ?? a.barcode ?? a.EAN ?? serialNumber ?? ''
        ).trim() || undefined;
      const varian = String(a.varian ?? a.Varian ?? '').trim() || undefined;
      const materialProteksi =
        String(a.materialProteksi ?? a.Material_Proteksi ?? '').trim() || undefined;
      const keteranganPromo =
        String(a.keteranganPromo ?? a.Keterangan_Promo ?? '').trim() || undefined;
      const tagValue = Array.isArray(a.Tag_Value_Utama)
        ? a.Tag_Value_Utama.filter(Boolean).join(', ')
        : String(a.tagValue ?? a.Tag_Value_Utama ?? '').trim() || undefined;
      return {
        sku,
        upc,
        serialNumber,
        brand,
        namaProduk,
        kategori,
        kompatibilitas,
        varian,
        materialProteksi,
        keteranganPromo,
        tagValue,
        hargaNormal,
        hargaAktif,
        nominalDiskon,
        tierHarga,
        isBestSeller: typeof a.isBestSeller === 'boolean' ? a.isBestSeller : labelBest.toUpperCase().includes('BEST'),
        Label_Best_Seller: labelBest,
        labelBestSeller: labelBest,
      };
    });
  }, [rawAccessories]);

  const essentialBundles = useMemo<EssentialBundleCardCandidate[]>(() => {
    const source = Array.isArray(rawEssentialBundles) ? rawEssentialBundles : [];
    return source.map((raw: any) => ({
      bundleId: String(raw.bundleId ?? raw.Bundle_ID ?? ''),
      bundleCategory: String(raw.bundleCategory ?? raw.Kategori_Blok ?? 'Bundle'),
      namaPaket: String(raw.namaPaket ?? raw.Nama_Item ?? ''),
      itemAksesoris: String(raw.itemAksesoris ?? raw.Nama_Item ?? ''),
      targetDevice: String(raw.targetDevice ?? `${raw.LOB_Target ?? ''} ${raw.Segmen_Target ?? ''}`.trim()),
      lobTarget: String(raw.lobTarget ?? raw.LOB_Target ?? '').trim(),
      segmentTarget: String(raw.segmentTarget ?? raw.Segmen_Target ?? '').trim(),
      sapArticleAksesoris: String(raw.sapArticleAksesoris ?? raw.SAP_Article ?? ''),
      hargaPaketPromo: Number(raw.hargaPaketPromo ?? raw.Harga_Cash ?? 0) || 0,
      benefitPelanggan: String(raw.benefitPelanggan ?? raw.Alasan_Rekomendasi ?? ''),
      brand: String(raw.brand ?? raw.Merek ?? '').trim(),
      isBestSeller: Boolean(
        raw.isBestSeller ?? String(raw.Label_Best_Seller ?? raw.labelBestSeller ?? '').toUpperCase().includes('BEST')
      ),
    }));
  }, [rawEssentialBundles]);

  // Navigation & Search/Filter States
  const [internalActiveTab, setInternalActiveTab] = useState<'all' | 'compare' | 'bundles'>('all');
  const activeTab = controlledActiveTab ?? internalActiveTab;
  const setActiveTab = (next: 'all' | 'compare' | 'bundles') => {
    if (controlledActiveTab === undefined) setInternalActiveTab(next);
    onActiveTabChange?.(next);
  };
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedCompatibility, setSelectedCompatibility] = useState<string>('ALL');
  const [selectedTierHarga, setSelectedTierHarga] = useState<string>('ALL');
  const [onlyBestSeller, setOnlyBestSeller] = useState<boolean>(false);
  const [quickChip, setQuickChip] = useState<QuickAccChip>('ALL');
  const [visibleCount, setVisibleCount] = useState<number>(ITEMS_PER_PAGE);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [contextFilterDismissed, setContextFilterDismissed] = useState<boolean>(false);

  // Essential Bundles Filter State
  const [selectedBundleCategory, setSelectedBundleCategory] = useState<string>('ALL');

  const contextMatchedResult = useMemo(() => {
    if (!focusedDeviceContext || contextFilterDismissed) {
      return {
        filtered: accessories,
        matchedBy: 'none' as const,
        matchedCategories: [] as string[],
      };
    }
    return resolveCompatibleAccessoriesForContext(
      accessories,
      focusedDeviceContext,
      sohQtyBySku
    );
  }, [accessories, focusedDeviceContext, contextFilterDismissed, sohQtyBySku]);

  const activeContextBanner = Boolean(
    focusedDeviceContext &&
      focusedDeviceContext.model &&
      !contextFilterDismissed
  );

  // Head-to-Head Comparison & Qoala Helper States (dari versi lama)
  const [compareSlots, setCompareSlots] = useState<CompareSlotTuple>(EMPTY_COMPARE_SLOTS);
  const compareSkus = useMemo(() => compareSlots.filter(Boolean), [compareSlots]);
  const [compareFilter, setCompareFilter] = useState<AccessoryCompareFilterState>(
    INITIAL_COMPARE_FILTER_STATE
  );
  const [devicePriceHelper, setDevicePriceHelper] = useState<number>(17499000);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showBundlingRuleDetail, setShowBundlingRuleDetail] = useState<boolean>(false);

  useEffect(() => {
    setContextFilterDismissed(false);
    setVisibleCount(ITEMS_PER_PAGE);
    setSelectedBundleCategory('ALL');
    if (focusedDeviceContext?.model) {
      setCompareFilter(INITIAL_COMPARE_FILTER_STATE);
    }
  }, [focusedDeviceContext?.model, focusedDeviceContext?.lob]);

  const handleResetContext = () => {
    setContextFilterDismissed(true);
    onClearFocusedDeviceContext?.();
    setVisibleCount(ITEMS_PER_PAGE);
    setSelectedBundleCategory('ALL');
  };

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2400);
  };

  // Opsi Filter Dinamis dari Master Accessories + Price List Accessories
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

  const priceTiers = useMemo(() => {
    const set = new Set(accessories.map((a) => a.tierHarga).filter((v): v is string => Boolean(v)));
    return ['ALL', ...Array.from(set).sort()];
  }, [accessories]);

  // Hasil Filter Seluruh Article Accessories (menghormati context carry-over bila aktif)
  const filteredAccessories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const basePool = activeContextBanner ? contextMatchedResult.filtered : accessories;
    return basePool.filter((item) => {
      if (selectedBrand !== 'ALL' && item.brand !== selectedBrand) return false;
      if (selectedCategory !== 'ALL' && item.kategori !== selectedCategory) return false;
      if (selectedCompatibility !== 'ALL' && item.kompatibilitas !== selectedCompatibility) {
        return false;
      }
      if (selectedTierHarga !== 'ALL' && item.tierHarga !== selectedTierHarga) return false;
      if (onlyBestSeller && !isItemBestSeller(item)) return false;

      if (quickChip === 'BEST_SELLER' && !isItemBestSeller(item)) return false;
      if (quickChip === 'APPLE' && !item.brand.toUpperCase().includes('APPLE')) return false;
      if (
        quickChip === 'CASING' &&
        !/case|casing|cover|folio/i.test(`${item.kategori} ${item.namaProduk}`)
      ) {
        return false;
      }
      if (
        quickChip === 'CHARGER' &&
        !/charg|adapt|cable|kabel|magsafe|power|dock/i.test(
          `${item.kategori} ${item.namaProduk}`
        )
      ) {
        return false;
      }
      if (
        quickChip === 'SCREEN_PROTECTOR' &&
        !/screen|tempered|glass|pelindung|tg\b/i.test(`${item.kategori} ${item.namaProduk}`)
      ) {
        return false;
      }

      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        (item.serialNumber && item.serialNumber.toLowerCase().includes(q)) ||
        item.namaProduk.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.kategori.toLowerCase().includes(q) ||
        item.kompatibilitas.toLowerCase().includes(q) ||
        (item.varian && item.varian.toLowerCase().includes(q)) ||
        (item.materialProteksi && item.materialProteksi.toLowerCase().includes(q)) ||
        (item.tierHarga && item.tierHarga.toLowerCase().includes(q))
      );
    });
  }, [
    accessories,
    activeContextBanner,
    contextMatchedResult.filtered,
    searchQuery,
    selectedBrand,
    selectedCategory,
    selectedCompatibility,
    selectedTierHarga,
    onlyBestSeller,
    quickChip,
  ]);

  const activeDropdownFilterCount =
    (selectedBrand !== 'ALL' ? 1 : 0) +
    (selectedCategory !== 'ALL' ? 1 : 0) +
    (selectedCompatibility !== 'ALL' ? 1 : 0) +
    (selectedTierHarga !== 'ALL' ? 1 : 0);

  const hasActiveFilter =
    searchQuery.trim() !== '' ||
    activeDropdownFilterCount > 0 ||
    onlyBestSeller ||
    quickChip !== 'ALL' ||
    activeContextBanner;

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedBrand('ALL');
    setSelectedCategory('ALL');
    setSelectedCompatibility('ALL');
    setSelectedTierHarga('ALL');
    setOnlyBestSeller(false);
    setQuickChip('ALL');
    handleResetContext();
  };

  // Basis katalog Bandingkan Aksesoris: menghormati Rekomendasi Konteks Komparasi bila aktif
  const compareBaseAccessories = useMemo(
    () => (activeContextBanner ? contextMatchedResult.filtered : accessories),
    [activeContextBanner, contextMatchedResult.filtered, accessories]
  );

  // Filter Bertingkat + Search Manual khusus sub-tab Bandingkan Aksesoris
  const cascadingCompareOptions = useMemo(
    () => buildCascadingAccessoryFilterOptions(compareBaseAccessories, compareFilter),
    [compareBaseAccessories, compareFilter]
  );

  const filteredCompareAccessories = useMemo(
    () => filterCompareAccessories(compareBaseAccessories, compareFilter),
    [compareBaseAccessories, compareFilter]
  );

  const hasCompareFilterOrSearch =
    compareFilter.searchQuery.trim() !== '' ||
    compareFilter.category !== 'ALL' ||
    compareFilter.brand !== 'ALL' ||
    compareFilter.compatibility !== 'ALL';

  const quickPickCompareAccessories = useMemo(
    () => filteredCompareAccessories.slice(0, 8),
    [filteredCompareAccessories]
  );

  const resetCompareFilters = () => {
    setCompareFilter(INITIAL_COMPARE_FILTER_STATE);
  };

  // Head-to-Head Comparison Items (maksimal 3 produk)
  const comparedItems = useMemo(
    () =>
      compareSkus
        .map((sku) => accessories.find((a) => a.sku === sku))
        .filter((a): a is CompareAccessoryCandidate => Boolean(a)),
    [accessories, compareSkus]
  );

  const toggleCompare = (sku: string) => {
    setCompareSlots((prev) => toggleCompareSlotItem(prev, sku));
  };

  const setCompareSlot = (slotIdx: number, sku: string) => {
    setCompareSlots((prev) =>
      assignCompareSlot(prev, (slotIdx === 0 || slotIdx === 1 || slotIdx === 2 ? slotIdx : 0), sku)
    );
  };

  const assignCompareQuickNext = (sku: string) => {
    setCompareSlots((prev) => assignNextEmptyCompareSlot(prev, sku));
  };

  // Paket & Komponen Essential Bundles (menghormati Rekomendasi Konteks Komparasi bila aktif)
  const contextMatchedBundles = useMemo(() => {
    if (activeContextBanner && focusedDeviceContext) {
      return filterEssentialBundlesForContext(essentialBundles, focusedDeviceContext);
    }
    return essentialBundles;
  }, [activeContextBanner, focusedDeviceContext, essentialBundles]);

  const contextBundlingPlan = useMemo(() => {
    if (!activeContextBanner || !focusedDeviceContext) return null;
    return buildEssentialBundlingPlan({
      lob: focusedDeviceContext.lob,
      deviceName: focusedDeviceContext.model,
      devicePrice: focusedDeviceContext.price || devicePriceHelper,
      accessories: rawAccessories,
      qoalaTiers,
      sohQtyBySku,
    });
  }, [
    activeContextBanner,
    focusedDeviceContext,
    devicePriceHelper,
    rawAccessories,
    qoalaTiers,
    sohQtyBySku,
  ]);

  const bundleCategories = useMemo(() => {
    const set = new Set(contextMatchedBundles.map((b) => b.bundleCategory).filter(Boolean));
    return ['ALL', ...Array.from(set)];
  }, [contextMatchedBundles]);

  const filteredBundles = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return contextMatchedBundles.filter((b) => {
      if (selectedBundleCategory !== 'ALL' && b.bundleCategory !== selectedBundleCategory) {
        return false;
      }
      if (!q) return true;
      return (
        b.bundleId.toLowerCase().includes(q) ||
        b.namaPaket.toLowerCase().includes(q) ||
        b.itemAksesoris.toLowerCase().includes(q) ||
        b.targetDevice.toLowerCase().includes(q) ||
        b.sapArticleAksesoris.toLowerCase().includes(q)
      );
    });
  }, [contextMatchedBundles, selectedBundleCategory, searchQuery]);

  // Deteksi Otomatis Tier Qoala (jika prop qoalaTiers dikirim oleh parent)
  const recommendedTierId = useMemo(() => {
    if (!qoalaTiers.length) return null;
    const match = qoalaTiers.find((t) => {
      const min = Number(t.minHargaDevice ?? t.Min_Harga ?? t.Harga_Min ?? 0);
      const max = Number(t.maxHargaDevice ?? t.Max_Harga ?? t.Harga_Max ?? 999999999);
      return devicePriceHelper >= min && devicePriceHelper <= max;
    });
    return match
      ? String(match.qoalaId ?? match.Tier_ID ?? match.Kode_Tier ?? '')
      : null;
  }, [qoalaTiers, devicePriceHelper]);

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* Floating Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-16 sm:bottom-5 right-3 sm:right-5 z-50 flex items-center gap-2 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-lg max-w-[90vw]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="truncate">{toastMsg}</span>
        </div>
      )}

      {/* Header & Sub-tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 bg-white dark:bg-slate-900 p-3 sm:p-5 rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h2 className="text-sm sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {customerMode
              ? 'Pilihan Aksesoris & Paket Hemat'
              : 'Katalog Accessories & Essential Bundling'}
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {customerMode ? (
              <>
                <span className="font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {accessories.length.toLocaleString('id-ID')}
                </span>{' '}
                pilihan aksesoris resmi tersedia
              </>
            ) : (
              <>
                <span className="font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {accessories.length.toLocaleString('id-ID')}
                </span>{' '}
                SKU tersinkron{' '}
                <span className="hidden sm:inline">(termasuk AirPods Audio) dari Master Database</span>
              </>
            )}
          </p>
        </div>

        {!hideInternalTabs && (
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0 w-full sm:w-auto">
            <button
              type="button"
              data-testid="acc-tab-all"
              onClick={() => setActiveTab('all')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition ${
                activeTab === 'all'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Package className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Semua ({accessories.length.toLocaleString('id-ID')})</span>
            </button>

            <button
              type="button"
              data-testid="acc-tab-compare"
              onClick={() => setActiveTab('compare')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition ${
                activeTab === 'compare'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Bandingkan ({compareSkus.length}/3)</span>
            </button>

            <button
              type="button"
              data-testid="acc-tab-bundles"
              onClick={() => setActiveTab('bundles')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition ${
                activeTab === 'bundles'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Bundling ({contextMatchedBundles.length})</span>
            </button>
          </div>
        )}
      </div>

      {/* Context Carry-Over Banner Ringkas 1 Baris di Semua Sub-Tab (Semua, Bandingkan, Bundling) */}
      {activeContextBanner && focusedDeviceContext && (
        <div
          data-testid="acc-focused-context-banner"
          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/90 dark:bg-blue-950/35 px-3 py-2 sm:px-4"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-extrabold text-blue-950 dark:text-blue-100 truncate">
                Konteks Aktif: {focusedDeviceContext.model}
              </span>
              <span
                data-testid="acc-context-banner-subtext"
                className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums whitespace-nowrap"
              >
                {activeTab === 'all'
                  ? `• ${contextMatchedResult.filtered.length.toLocaleString('id-ID')} aksesoris cocok`
                  : activeTab === 'compare'
                  ? `• ${contextMatchedResult.filtered.length.toLocaleString('id-ID')} aksesoris siap dibandingkan`
                  : `• ${contextMatchedBundles.length.toLocaleString('id-ID')} paket bundling cocok`}
              </span>
            </div>
          </div>
          <button
            type="button"
            data-testid="acc-reset-context-btn"
            onClick={handleResetContext}
            className="inline-flex items-center justify-center gap-1 px-3 py-1 rounded-full bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white transition shrink-0 whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span>Tampilkan Semua</span>
          </button>
        </div>
      )}

      {activeTab === 'all' ? (
        <>

          {/* Filter Bar Lengkap (Search + Collapsible Mobile Dropdowns + Best Seller) */}
          <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 sm:space-y-3 shadow-sm">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-2 sm:gap-3">
              {/* Pencarian SKU / Nama + Mobile Filter Button */}
              <div className="flex gap-2 lg:col-span-1">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleCount(ITEMS_PER_PAGE);
                    }}
                    placeholder={
                      customerMode
                        ? 'Cari nama produk, merek, atau iPhone...'
                        : 'Cari SKU, SN, nama, iPhone...'
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  aria-expanded={mobileFiltersOpen}
                  className={`md:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border shrink-0 transition ${
                    mobileFiltersOpen || activeDropdownFilterCount > 0
                      ? 'bg-blue-600/10 border-blue-500 text-blue-600 dark:text-blue-400'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Filter{activeDropdownFilterCount > 0 ? ` (${activeDropdownFilterCount})` : ''}</span>
                </button>
              </div>

              <div
                className={`${
                  mobileFiltersOpen ? 'grid' : 'hidden md:grid'
                } grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 lg:col-span-4`}
              >
                {/* Filter Brand */}
                <select
                  aria-label="Filter Brand Accessories"
                  value={selectedBrand}
                  onChange={(e) => {
                    setSelectedBrand(e.target.value);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 sm:px-3 py-2 text-xs sm:text-sm"
                >
                  {brands.map((b) => (
                    <option key={b} value={b}>
                      {b === 'ALL' ? 'Semua Brand' : b}
                    </option>
                  ))}
                </select>

                {/* Filter Kategori */}
                <select
                  aria-label="Filter Kategori Accessories"
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 sm:px-3 py-2 text-xs sm:text-sm"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'ALL' ? 'Semua Kategori' : c}
                    </option>
                  ))}
                </select>

                {/* Filter Kompatibilitas Device */}
                <select
                  aria-label="Filter Kompatibilitas Device"
                  value={selectedCompatibility}
                  onChange={(e) => {
                    setSelectedCompatibility(e.target.value);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 sm:px-3 py-2 text-xs sm:text-sm"
                >
                  {compatibilities.map((comp) => (
                    <option key={comp} value={comp}>
                      {comp === 'ALL' ? 'Semua Kompatibilitas' : comp}
                    </option>
                  ))}
                </select>

                {/* Filter Tier Harga */}
                <select
                  aria-label="Filter Tier Harga"
                  value={selectedTierHarga}
                  onChange={(e) => {
                    setSelectedTierHarga(e.target.value);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 sm:px-3 py-2 text-xs sm:text-sm"
                >
                  {priceTiers.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier === 'ALL' ? 'Semua Tier Harga' : tier}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Sub-bar: Quick Best Seller Toggle & Result Counter */}
            <div className="flex items-center justify-between gap-2 pt-1.5 sm:pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOnlyBestSeller((v) => !v);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold border transition ${
                    onlyBestSeller
                      ? 'bg-amber-500 text-slate-950 border-amber-500'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Star className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Best Seller</span>
                </button>

                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] sm:text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                <span className="font-bold text-slate-900 dark:text-white">
                  {Math.min(visibleCount, filteredAccessories.length).toLocaleString('id-ID')}
                </span>{' '}
                / {filteredAccessories.length.toLocaleString('id-ID')}{' '}
                {customerMode ? 'produk' : 'SKU'}
              </p>
            </div>
          </div>

          {/* 1-Tap Quick Filter Chips */}
          <div
            data-testid="acc-quick-filter-chips"
            className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5"
          >
            {(
              [
                { id: 'ALL', label: 'Semua' },
                { id: 'BEST_SELLER', label: 'Best Seller' },
                { id: 'APPLE', label: 'Apple' },
                { id: 'CASING', label: 'Casing' },
                { id: 'CHARGER', label: 'Charger' },
                { id: 'SCREEN_PROTECTOR', label: 'Screen Protector' },
              ] as const
            ).map((chip) => {
              const active = quickChip === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setQuickChip(chip.id);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap shrink-0 transition ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Head-to-Head Comparison Drawer (Maksimal 3 Aksesoris) */}
          {comparedItems.length > 0 && (
            <div className="bg-gradient-to-br from-blue-50 to-indigo-50/70 dark:from-slate-900 dark:to-blue-950/30 border border-blue-200 dark:border-blue-800/70 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <GitCompare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Perbandingan Head-to-Head Aksesoris ({comparedItems.length}/3 Item)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareSlots(EMPTY_COMPARE_SLOTS)}
                  className="text-xs font-semibold text-slate-500 hover:text-rose-500"
                >
                  Reset Pilihan
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {comparedItems.map((item) => (
                  <div
                    key={item.sku}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between relative"
                  >
                    <button
                      type="button"
                      onClick={() => toggleCompare(item.sku)}
                      className="absolute top-3 right-3 text-slate-400 hover:text-rose-500"
                      title="Hapus dari perbandingan"
                    >
                      <X className="w-4 h-4" />
                    </button>

                    <div className="space-y-2 pr-5">
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                        {item.brand} • {item.kategori}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {item.namaProduk}
                      </h4>
                      <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                        <p>
                          Kompatibilitas:{' '}
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {item.kompatibilitas}
                          </span>
                        </p>
                        <p>
                          Tier Harga:{' '}
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {item.tierHarga || '-'}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        {!customerMode && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CopyableSku sku={item.sku} prefix="SKU: " className="text-[10px]" />
                            {item.serialNumber && (
                              <span className="text-[10px] font-mono text-slate-500">
                                SN: {item.serialNumber}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="text-sm font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                          {formatRupiah(item.hargaAktif)}
                        </div>
                      </div>
                      {onAddAccToCart && (
                        <button
                          type="button"
                          disabled={isCartLocked}
                          onClick={() => {
                            onAddAccToCart(item);
                            triggerToast(`${item.namaProduk} masuk ke Keranjang`);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-400"
                        >
                          {isCartLocked ? 'BOD Lock' : '+ Cart'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grid Kartu Produk Accessories */}
          {filteredAccessories.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {accessories.length === 0
                  ? 'Tidak ada aksesoris yang memiliki stok siap jual (SOH Available > 0). Silakan upload SOH di menu Master Pricelist > Stock On Hand.'
                  : 'Tidak ada article aksesoris yang cocok dengan filter saat ini.'}
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  Reset Semua Filter
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-4">
              {filteredAccessories.slice(0, visibleCount).map((acc, idx) => {
                const isBest = isItemBestSeller(acc);
                const isCompared = compareSkus.includes(acc.sku);

                return (
                  <div
                    key={`${acc.sku}-${idx}`}
                    data-testid="acc-product-card"
                    className="rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex flex-col justify-between shadow-sm hover:border-blue-400 transition"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {acc.brand}
                          </span>
                          {isBest && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              <Sparkles className="w-2.5 h-2.5" />
                              BEST SELLER
                            </span>
                          )}
                        </div>
                        {!customerMode && (
                          <CopyableSku sku={acc.sku} className="text-[10px] sm:text-[11px]" />
                        )}
                      </div>

                      {/* Fokus 1: Nama Produk yang Besar & Jelas */}
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                        {acc.namaProduk}
                      </h3>

                      {/* Fokus 2: Maksimal 2 Badge Kategori & Kompatibilitas */}
                      <div className="flex flex-wrap gap-1.5 text-[10px] sm:text-[11px]">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold">
                          {acc.kategori}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold">
                          {acc.kompatibilitas}
                        </span>
                      </div>

                      {!customerMode && (acc.serialNumber || (sohQtyBySku && sohQtyBySku.has(normalizeSkuKey(acc.sku)))) && (
                        <div className="flex flex-wrap gap-1 text-[10px] font-mono text-slate-500">
                          {acc.serialNumber && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              SN: {acc.serialNumber}
                            </span>
                          )}
                          {sohQtyBySku && sohQtyBySku.has(normalizeSkuKey(acc.sku)) && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-sans font-bold">
                              SOH Ready: {sohQtyBySku.get(normalizeSkuKey(acc.sku))}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Fokus 3: Harga Akhir Besar + Badge Hemat Rp ... */}
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {formatRupiah(acc.hargaAktif)}
                          </p>
                          {acc.nominalDiskon > 0 && (
                            <p className="text-[11px] sm:text-xs text-slate-400 line-through tabular-nums">
                              {formatRupiah(acc.hargaNormal)}
                            </p>
                          )}
                        </div>
                        {acc.nominalDiskon > 0 ? (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[11px] font-extrabold whitespace-nowrap tabular-nums">
                            Hemat {formatRupiah(acc.nominalDiskon)}
                          </span>
                        ) : acc.tierHarga ? (
                          <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 text-right">
                            {acc.tierHarga}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCompare(acc.sku)}
                          className={`flex-1 py-1.5 px-2.5 sm:px-3 rounded-lg sm:rounded-xl text-xs font-semibold border transition ${
                            isCompared
                              ? 'bg-blue-600/15 border-blue-500 text-blue-600 dark:text-blue-400'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500'
                          }`}
                        >
                          {isCompared ? '✓ Dibandingkan' : 'Bandingkan'}
                        </button>

                        {onAddAccToCart && (
                          <button
                            type="button"
                            disabled={isCartLocked}
                            onClick={() => {
                              onAddAccToCart(acc);
                              triggerToast(`${acc.namaProduk} ditambahkan ke Cart`);
                            }}
                            className="flex-1 py-1.5 px-2.5 sm:px-3 rounded-lg sm:rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white inline-flex items-center justify-center gap-1 transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isCartLocked ? 'BOD Lock' : 'Keranjang'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tombol Muat Lebih Banyak (Pagination Bertahap untuk Ribuan SKU) */}
          {filteredAccessories.length > visibleCount && (
            <div className="flex flex-col items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + ITEMS_PER_PAGE)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold hover:bg-blue-600 transition"
              >
                Tampilkan Lebih Banyak ({(filteredAccessories.length - visibleCount).toLocaleString('id-ID')} SKU tersisa)
              </button>
            </div>
          )}
        </>
      ) : activeTab === 'compare' ? (
        /* Tab Khusus Bandingkan Aksesoris (Head-to-Head maks 3 produk + Keunggulan & Spesifikasi Singkat) */
        <div className="space-y-4" data-testid="accessories-compare-section">
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <GitCompare className="w-4 h-4 text-emerald-600" />
                  Bandingkan Aksesoris Head-to-Head (Maksimal 3 Item)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pilih hingga 3 aksesoris dari dropdown di bawah atau tombol &ldquo;Bandingkan&rdquo; di katalog untuk membandingkan keunggulan produk &amp; spesifikasi singkat.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(filteredCompareAccessories.length >= 2 || compareBaseAccessories.length >= 2) &&
                  comparedItems.length === 0 && (
                  <button
                    type="button"
                    data-testid="compare-sample-ready-btn"
                    onClick={() => {
                      const pool =
                        filteredCompareAccessories.length >= 2
                          ? filteredCompareAccessories
                          : compareBaseAccessories;
                      const sample = pool.slice(0, 3).map((a) => a.sku);
                      setCompareSlots([sample[0] || '', sample[1] || '', sample[2] || '']);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                  >
                    Bandingkan 3 Sampel Ready
                  </button>
                )}
                {compareSkus.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCompareSlots(EMPTY_COMPARE_SLOTS)}
                    className="px-3 py-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition"
                  >
                    Reset Pilihan
                  </button>
                )}
              </div>
            </div>

            {/* Tata Letak Filter Ringkas 2 Baris (Search + Filter Bertingkat) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-3 sm:p-4 space-y-2.5">
              {/* Baris 1: Input Pencarian Lebar + Hapus + Lencana Hasil Cocok */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="compare-search-input"
                    aria-label="Search manual aksesoris untuk perbandingan"
                    value={compareFilter.searchQuery}
                    onChange={(e) =>
                      setCompareFilter((prev) =>
                        updateCompareFilterLevel(prev, 'searchQuery', e.target.value)
                      )
                    }
                    placeholder="Cari nama aksesoris, brand, kompatibilitas (cth: 20W, MagSafe), SKU, atau UPC..."
                    className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-9 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  {compareFilter.searchQuery && (
                    <button
                      type="button"
                      data-testid="compare-search-clear-btn"
                      onClick={() =>
                        setCompareFilter((prev) =>
                          updateCompareFilterLevel(prev, 'searchQuery', '')
                        )
                      }
                      aria-label="Hapus pencarian"
                      title="Hapus kata kunci"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <span
                  data-testid="compare-filter-count"
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0 whitespace-nowrap"
                >
                  <strong className="text-blue-600 dark:text-blue-400">
                    {filteredCompareAccessories.length.toLocaleString('id-ID')}
                  </strong>{' '}
                  produk cocok
                </span>
              </div>

              {/* Baris 2: Grid 3 Kolom Filter Bertingkat + Reset Filter Kondisional */}
              <div className="flex flex-col lg:flex-row lg:items-end gap-2">
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="compare-filter-category"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      1. Kategori
                    </label>
                    <select
                      id="compare-filter-category"
                      data-testid="compare-filter-category"
                      value={compareFilter.category}
                      onChange={(e) =>
                        setCompareFilter((prev) =>
                          updateCompareFilterLevel(prev, 'category', e.target.value)
                        )
                      }
                      className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="ALL">
                        Semua Kategori ({cascadingCompareOptions.categories.length})
                      </option>
                      {cascadingCompareOptions.categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="compare-filter-brand"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      2. Brand {compareFilter.category !== 'ALL' ? '(Tersaring)' : ''}
                    </label>
                    <select
                      id="compare-filter-brand"
                      data-testid="compare-filter-brand"
                      value={compareFilter.brand}
                      onChange={(e) =>
                        setCompareFilter((prev) =>
                          updateCompareFilterLevel(prev, 'brand', e.target.value)
                        )
                      }
                      className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="ALL">
                        Semua Brand ({cascadingCompareOptions.brands.length})
                      </option>
                      {cascadingCompareOptions.brands.map((brand) => (
                        <option key={brand} value={brand}>
                          {brand}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="compare-filter-compatibility"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      3. Kompatibilitas
                    </label>
                    <select
                      id="compare-filter-compatibility"
                      data-testid="compare-filter-compatibility"
                      value={compareFilter.compatibility}
                      onChange={(e) =>
                        setCompareFilter((prev) =>
                          updateCompareFilterLevel(prev, 'compatibility', e.target.value)
                        )
                      }
                      className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="ALL">
                        Semua Kompatibilitas ({cascadingCompareOptions.compatibilities.length})
                      </option>
                      {cascadingCompareOptions.compatibilities.map((comp) => (
                        <option key={comp} value={comp}>
                          {comp}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {hasCompareFilterOrSearch && (
                  <button
                    type="button"
                    data-testid="compare-filter-reset-btn"
                    onClick={resetCompareFilters}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Reset Filter</span>
                  </button>
                )}
              </div>
            </div>

            {/* Daftar Hasil Cepat (Quick Pick List) saat Search / Filter aktif */}
            {hasCompareFilterOrSearch && (
              <div
                data-testid="compare-quick-pick-panel"
                className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                    Hasil Cepat (Quick Pick) —{' '}
                    {quickPickCompareAccessories.length > 0
                      ? `${quickPickCompareAccessories.length} dari ${filteredCompareAccessories.length} cocok`
                      : '0 cocok'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Klik <strong>+ Bandingkan</strong> untuk mengisi slot #1 → #2 → #3 otomatis
                  </span>
                </div>

                {quickPickCompareAccessories.length === 0 ? (
                  <div className="rounded-lg bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-500">
                    Tidak ada aksesoris yang cocok dengan kombinasi filter atau kata kunci pencarian tersebut.
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                    {quickPickCompareAccessories.map((acc) => {
                      const sohQty =
                        lookupSohQty(sohQtyBySku, acc.sku, acc.serialNumber, acc.upc) ?? 0;
                      const assignedSlotIdx = compareSlots.indexOf(acc.sku);
                      return (
                        <div
                          key={`qp-${acc.sku}`}
                          data-testid={`quick-pick-row-${acc.sku}`}
                          className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {acc.namaProduk}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {acc.brand}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  sohQty > 0
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                SOH: {sohQty}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                                {formatRupiah(acc.hargaAktif).replace(/\u00a0/g, ' ')}
                              </span>
                              <span>•</span>
                              <span className="truncate">{acc.kompatibilitas}</span>
                              {!customerMode && (
                                <>
                                  <span>•</span>
                                  <span className="font-mono text-[10px]">{acc.sku}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              data-testid={`quick-pick-next-${acc.sku}`}
                              onClick={() => assignCompareQuickNext(acc.sku)}
                              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-extrabold transition whitespace-nowrap ${
                                assignedSlotIdx !== -1
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                              }`}
                            >
                              {assignedSlotIdx !== -1
                                ? `✓ Slot #${assignedSlotIdx + 1}`
                                : '+ Bandingkan'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Dropdown Slot #1, #2, #3 dengan Tombol × Hapus Individual */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[0, 1, 2].map((slotIdx) => {
                const selectedSku = compareSlots[slotIdx] || '';
                const { pinnedSelected, filtered } = getSlotSelectOptions(
                  filteredCompareAccessories,
                  accessories,
                  selectedSku
                );
                return (
                  <div key={slotIdx} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`acc-compare-slot-${slotIdx}`}
                        className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                      >
                        Aksesoris #{slotIdx + 1}
                      </label>
                      {selectedSku && (
                        <button
                          type="button"
                          data-testid={`acc-compare-slot-clear-${slotIdx}`}
                          onClick={() => setCompareSlot(slotIdx, '')}
                          aria-label={`Kosongkan Aksesoris #${slotIdx + 1}`}
                          title={`Kosongkan Slot #${slotIdx + 1}`}
                          className="inline-flex items-center justify-center w-5 h-5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <select
                      id={`acc-compare-slot-${slotIdx}`}
                      data-testid={`acc-compare-slot-${slotIdx}`}
                      value={selectedSku}
                      onChange={(e) => setCompareSlot(slotIdx, e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
                    >
                      <option value="">-- Pilih Aksesoris --</option>
                      {pinnedSelected && (
                        <option value={pinnedSelected.sku}>
                          [Terpilih]{' '}
                          {formatCompareOptionLabel(
                            pinnedSelected,
                            lookupSohQty(
                              sohQtyBySku,
                              pinnedSelected.sku,
                              pinnedSelected.serialNumber,
                              pinnedSelected.upc
                            ) ?? 0,
                            formatRupiah
                          )}
                        </option>
                      )}
                      {filtered.map((acc, i) => {
                        const sohQty =
                          lookupSohQty(sohQtyBySku, acc.sku, acc.serialNumber, acc.upc) ?? 0;
                        return (
                          <option key={`${acc.sku}-${i}`} value={acc.sku}>
                            {formatCompareOptionLabel(acc, sohQty, formatRupiah)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {comparedItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/40 p-8 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Belum ada aksesoris yang dipilih untuk dibandingkan.
              </p>
              <p className="text-xs text-slate-500">
                Pilih minimal 2 aksesoris pada dropdown di atas untuk melihat perbandingan Keunggulan Produk dan Spesifikasi Singkat berdampingan.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {comparedItems.map((item) => {
                const isBest = isItemBestSeller(item);
                const discPct =
                  item.hargaNormal > 0 && item.nominalDiskon > 0
                    ? Math.round((item.nominalDiskon / item.hargaNormal) * 100)
                    : 0;
                const readyQty = sohQtyBySku?.get(normalizeSkuKey(item.sku));
                const highlights = item.tagValue
                  ? item.tagValue
                      .split(/[•|,;]/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : [];

                return (
                  <div
                    key={item.sku}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-4 shadow-sm relative"
                  >
                    <button
                      type="button"
                      onClick={() => toggleCompare(item.sku)}
                      title="Hapus dari perbandingan"
                      className="absolute top-3 right-3 text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-4 h-4" />
                    </button>

                    <div className="space-y-3 pr-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                          {item.brand} • {item.kategori}
                        </span>
                        {isBest && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                            <Sparkles className="w-2.5 h-2.5" />
                            BEST SELLER
                          </span>
                        )}
                      </div>

                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                        {item.namaProduk}
                      </h4>

                      {!customerMode && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CopyableSku sku={item.sku} prefix="SKU: " className="text-[10px]" />
                          {item.serialNumber && (
                            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                              SN: {item.serialNumber}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Keunggulan Produk */}
                      <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 p-3 space-y-1.5">
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                          Keunggulan Produk
                        </div>
                        {highlights.length > 0 ? (
                          <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200 list-disc list-inside">
                            {highlights.slice(0, 4).map((hl, i) => (
                              <li key={i}>{hl}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-slate-700 dark:text-slate-300">
                            {item.kategori} resmi {item.brand} yang dirancang optimal untuk {item.kompatibilitas}.
                          </p>
                        )}
                        {(item.keteranganPromo || discPct > 0) && (
                          <div className="pt-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {item.keteranganPromo
                              ? `Promo: ${item.keteranganPromo}`
                              : `Hemat ${discPct}% (${formatRupiah(item.nominalDiskon)})`}
                          </div>
                        )}
                      </div>

                      {/* Spesifikasi Singkat */}
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3 space-y-1.5 text-xs">
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Spesifikasi Singkat
                        </div>
                        <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                          <span className="text-slate-500">Brand</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                            {item.brand}
                          </span>
                          <span className="text-slate-500">Kompatibilitas</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                            {item.kompatibilitas}
                          </span>
                          <span className="text-slate-500">Material / Fitur</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                            {item.materialProteksi || '-'}
                          </span>
                          <span className="text-slate-500">Varian</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                            {item.varian || '-'}
                          </span>
                          <span className="text-slate-500">Tier / Segmen</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                            {item.tierHarga || '-'}
                          </span>
                          {!customerMode && readyQty !== undefined && (
                            <>
                              <span className="text-slate-500">Stok SOH Ready</span>
                              <span className="font-bold text-emerald-600 dark:text-emerald-400 text-right">
                                {readyQty} unit
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-base font-extrabold text-blue-600 dark:text-blue-400">
                          {formatRupiah(item.hargaAktif)}
                        </div>
                        {item.nominalDiskon > 0 && (
                          <div className="text-[11px] text-slate-400 line-through">
                            {formatRupiah(item.hargaNormal)}
                          </div>
                        )}
                      </div>
                      {onAddAccToCart && (
                        <button
                          type="button"
                          disabled={isCartLocked}
                          onClick={() => {
                            onAddAccToCart(item);
                            triggerToast(`${item.namaProduk} masuk ke Keranjang`);
                          }}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-400 transition"
                        >
                          {isCartLocked ? 'BOD Lock' : '+ Keranjang'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Tab Khusus Essential Bundles (4 Essential Bundles + Rekomendasi Komponen Konteks) */
        <div className="space-y-4" data-testid="accessories-bundles-section">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap gap-2">
              {bundleCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedBundleCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                    selectedBundleCategory === cat
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {cat === 'ALL' ? 'Semua Kategori Bundle' : cat}
                </button>
              ))}
            </div>

            <input
              type="text"
              data-testid="bundle-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari paket bundle atau target device..."
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-1.5 text-xs sm:text-sm min-w-[240px]"
            />
          </div>

          {filteredBundles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-6 text-center space-y-1.5">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {activeContextBanner && focusedDeviceContext
                  ? `Belum ada paket Essential Bundle preset khusus untuk ${focusedDeviceContext.model}.`
                  : 'Tidak ada paket Essential Bundle yang cocok dengan filter.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeContextBanner && focusedDeviceContext
                  ? 'Gunakan rekomendasi komponen Essential Bundling SOH Ready di bawah atau klik "Reset ke Semua Aksesoris" untuk melihat seluruh paket.'
                  : 'Coba ubah kata kunci pencarian atau kategori bundle.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="bundle-cards-grid">
              {filteredBundles.map((b, idx) => (
                <div
                  key={`${b.bundleCategory}-${b.bundleId}-${idx}`}
                  data-testid={`bundle-card-${b.bundleId}-${idx}`}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                          {customerMode ? b.bundleCategory : `${b.bundleCategory} • ${b.bundleId}`}
                        </span>
                        {activeContextBanner && focusedDeviceContext && (
                          <span
                            data-testid="bundle-context-match-badge"
                            className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>Cocok untuk {focusedDeviceContext.model}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {b.namaPaket}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Target:{' '}
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {b.targetDevice}
                      </span>{' '}
                      • Item: <span className="font-medium">{b.itemAksesoris}</span>
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between items-center gap-3 text-sm">
                      <div>
                        <p className="text-xs text-slate-500">Harga Paket Promo</p>
                        <p className="text-lg font-extrabold text-blue-600 dark:text-blue-400">
                          {formatRupiah(b.hargaPaketPromo)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-500">Benefit</p>
                        <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {b.benefitPelanggan}
                        </p>
                      </div>
                    </div>

                    {onAddAccToCart && (
                      <button
                        type="button"
                        disabled={isCartLocked}
                        onClick={() => {
                          onAddAccToCart({
                            sku: b.sapArticleAksesoris || b.bundleId,
                            namaProduk: `${b.namaPaket} (${b.itemAksesoris})`,
                            brand: b.brand || b.bundleCategory,
                            kategori: 'Essential Bundle',
                            kompatibilitas: b.targetDevice,
                            hargaAktif: b.hargaPaketPromo,
                            hargaNormal: b.hargaPaketPromo,
                            nominalDiskon: 0,
                            tierHarga: b.bundleCategory,
                          });
                          triggerToast(`${b.namaPaket} ditambahkan ke Cart`);
                        }}
                        className="w-full py-2 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isCartLocked ? 'Terkunci (Jalankan BOD)' : 'Masukkan Paket Bundle ke Keranjang'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Rekomendasi Komponen Essential Bundling Sesuai Konteks Komparasi (Prioritas: Apple -> Mutural BS -> Ibacks BS -> Kompatibel Lainnya) */}
          {activeContextBanner &&
            focusedDeviceContext &&
            contextBundlingPlan &&
            contextBundlingPlan.groups.length > 0 && (
              <div
                data-testid="bundle-context-components-section"
                className="rounded-2xl bg-teal-50/90 border border-teal-300 border-l-4 border-l-teal-500 text-teal-950 dark:bg-teal-950/60 dark:border-teal-500/45 dark:border-l-4 dark:border-l-teal-400 dark:text-teal-50 p-4 sm:p-5 space-y-4 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-teal-200 dark:border-teal-500/30 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-extrabold text-teal-950 dark:text-white">
                        Komponen Essential Bundling — {focusedDeviceContext.model}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowBundlingRuleDetail((prev) => !prev)}
                        className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 dark:text-teal-300 dark:hover:text-teal-100 underline underline-offset-2"
                      >
                        {showBundlingRuleDetail ? 'Tutup Detail' : 'Detail'}
                      </button>
                    </div>
                    {showBundlingRuleDetail && (
                      <p className="text-xs text-slate-600 dark:text-teal-200/80 mt-0.5">
                        Prioritas stok: Apple → Mutural Best Seller → Ibacks Best Seller → kompatibel lainnya.
                      </p>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-teal-500/20 dark:text-teal-200 border border-teal-300 dark:border-teal-400/30 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{contextBundlingPlan.groups.length} Kategori Siap Bundling</span>
                  </span>
                </div>

                {contextBundlingPlan.qoala24 && onAddQoalaToCart && (() => {
                  const q = contextBundlingPlan.qoala24;
                  const matchedTier =
                    qoalaTiers.find(
                      (t) =>
                        String(t.Kode_Tier ?? t.qoalaId ?? t.Tier_ID ?? "") === q.tierCode ||
                        Number(t.premi24Bulan ?? t.Premi_24_Bln ?? 0) === q.price
                    ) ||
                    qoalaTiers[0] || {
                      qoalaId: q.tierCode,
                      Kode_Tier: q.tierCode,
                      Rentang_Harga: q.rangeLabel,
                      premi24Bulan: q.price,
                      sku24: q.sku,
                    };
                  return (
                    <div
                      data-testid="bundle-context-qoala-card"
                      className="rounded-xl border border-teal-200/90 dark:border-teal-500/35 bg-white dark:bg-slate-900/75 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {q.name}
                          </span>
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 uppercase">
                            ★ Rekomendasi
                          </span>
                        </div>
                        <div className="text-[11px] text-teal-700 dark:text-teal-300 mt-0.5">
                          Tier {q.rangeLabel}
                        </div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatRupiah(q.price)}
                        </span>
                        <button
                          type="button"
                          data-testid="bundle-context-add-qoala-btn"
                          disabled={isCartLocked}
                          aria-label={`Tambah ${q.name} ke keranjang`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddQoalaToCart(matchedTier, 24);
                            triggerToast(`${q.name} ditambahkan ke Cart`);
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 text-white text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1 transition"
                        >
                          <span>{isCartLocked ? "Terkunci (BOD)" : "+ Keranjang"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {contextBundlingPlan.groups.map((group) => (
                    <div
                      key={group.key}
                      className="rounded-xl border border-teal-200/80 dark:border-teal-500/30 bg-white dark:bg-slate-900/75 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-teal-950 dark:text-teal-50">
                            {group.label}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-teal-200/75">
                            {group.description}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {group.options.map((opt, optIdx) => (
                          <div
                            key={`${group.key}-${opt.sku}-${optIdx}`}
                            className="rounded-lg border border-teal-200/60 dark:border-teal-500/20 bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-900 dark:text-white whitespace-normal break-words">
                                  {opt.name}
                                </span>
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 dark:bg-teal-500/20 dark:text-teal-200">
                                  {opt.brand}
                                </span>
                                {opt.isBestSeller && (
                                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950">
                                    ★ BEST SELLER
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-teal-200/75">
                                <span className="font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                  {formatRupiah(opt.price)}
                                </span>
                              </div>
                            </div>

                            {onAddAccToCart && (
                              <button
                                type="button"
                                disabled={isCartLocked}
                                onClick={() => {
                                  onAddAccToCart({
                                    sku: opt.sku,
                                    namaProduk: opt.name,
                                    brand: opt.brand,
                                    kategori: opt.categoryLabel,
                                    kompatibilitas: focusedDeviceContext.model,
                                    hargaAktif: opt.price,
                                    hargaNormal: opt.normalPrice,
                                    nominalDiskon: Math.max(0, opt.normalPrice - opt.price),
                                    tierHarga: opt.tierLabel || opt.categoryLabel,
                                  });
                                  triggerToast(`${opt.name} ditambahkan ke Cart`);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 text-white text-[11px] font-bold shrink-0 transition"
                              >
                                + Keranjang
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Opsional: Matriks Tarif Qoala (hanya muncul jika parent mengirim qoalaTiers) */}
      {qoalaTiers.length > 0 && (
        <section className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 shadow-sm space-y-3.5 sm:space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 border-b border-slate-200 dark:border-slate-800 pb-3 sm:pb-4">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div>
                <h2 className="text-sm sm:text-lg font-extrabold text-slate-900 dark:text-white">
                  Tarif Resmi Proteksi Qoala (Prioritas 24 Bulan)
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Perlindungan layar pecah, cairan, dan kerusakan tidak terduga.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-start gap-2 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-slate-700">
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Cek Tier Unit:
              </span>
              <input
                type="number"
                step={500000}
                value={devicePriceHelper}
                onChange={(e) => setDevicePriceHelper(Number(e.target.value))}
                className="w-32 sm:w-36 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold text-right focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] sm:text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2.5 py-2 sm:px-4 sm:py-3">Tier</th>
                  <th className="px-2.5 py-2 sm:px-4 sm:py-3">Rentang Harga</th>
                  <th className="px-2.5 py-2 sm:px-4 sm:py-3 text-right">12 Bln</th>
                  <th className="px-2.5 py-2 sm:px-4 sm:py-3 text-right">18 Bln</th>
                  <th className="px-2.5 py-2 sm:px-4 sm:py-3 text-right">24 Bln (Rek.)</th>
                  {onAddQoalaToCart && <th className="px-2.5 py-2 sm:px-4 sm:py-3 text-center">Tambah</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {qoalaTiers.map((tier, idx) => {
                  const tierKey = String(tier.qoalaId ?? tier.Tier_ID ?? tier.Kode_Tier ?? idx);
                  const isRecommended = recommendedTierId === tierKey;
                  const minHarga = Number(tier.minHargaDevice ?? tier.Min_Harga ?? 0);
                  const maxHarga = Number(tier.maxHargaDevice ?? tier.Max_Harga ?? 0);
                  const premi24 = Number(tier.premi24Bulan ?? tier.Premi_24_Bln ?? 0);
                  const premi18 =
                    Number(tier.premi18Bulan ?? tier.Premi_18_Bln ?? 0) ||
                    Math.round(premi24 * 0.89);
                  const premi12 = Number(tier.premi12Bulan ?? tier.Premi_12_Bln ?? 0);

                  return (
                    <tr
                      key={tierKey}
                      className={
                        isRecommended
                          ? 'bg-emerald-500/10 dark:bg-emerald-500/15'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-3 font-bold whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{String(tier.Kode_Tier ?? tier.qoalaId ?? `Tier ${idx + 1}`)}</span>
                          {isRecommended && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                              COCOK
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {String(
                          tier.Rentang_Harga ??
                            `${formatRupiah(minHarga)} – ${
                              maxHarga >= 90000000 ? 'Ke Atas' : formatRupiah(maxHarga)
                            }`
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {formatRupiah(premi12)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-blue-600 dark:text-blue-400">
                        {formatRupiah(premi18)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                        {formatRupiah(premi24)}
                      </td>
                      {onAddQoalaToCart && (
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddQoalaToCart(tier, 12);
                                triggerToast('Qoala 12 Bulan masuk ke Cart');
                              }}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 text-teal-900 border border-teal-200 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 hover:bg-teal-600 hover:text-white disabled:opacity-50 inline-flex items-center transition"
                            >
                              + 12 Bln
                            </button>
                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddQoalaToCart(tier, 18);
                                triggerToast('Qoala 18 Bulan masuk ke Cart');
                              }}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 text-teal-900 border border-teal-200 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 hover:bg-teal-600 hover:text-white disabled:opacity-50 inline-flex items-center transition"
                            >
                              + 18 Bln
                            </button>
                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddQoalaToCart(tier, 24);
                                triggerToast('Qoala 24 Bulan (Rekomendasi) masuk ke Cart');
                              }}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold bg-teal-600 text-white hover:bg-teal-700 disabled:bg-slate-400 inline-flex items-center transition"
                            >
                              ★ + 24 Bln
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Rekomendasi Provider (VAS) — Posisi Paling Bawah Essential Bundling */}
      {(availableVasDurations.length > 0 || !customerMode) &&
        (controlledActiveTab === 'bundles' || !hideInternalTabs) && (
          <section
            data-testid="essential-bundling-vas-section"
            aria-label="Rekomendasi Provider (VAS)"
            className="bg-white dark:bg-slate-900/90 border border-teal-200/80 dark:border-teal-500/30 rounded-xl sm:rounded-2xl p-4 sm:p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    Rekomendasi Provider (VAS)
                  </h2>
                  {activeVasDurationMeta?.key === '12M' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-800 dark:text-teal-300 border border-teal-500/25">
                      Rekomendasi Utama (1 Tahun)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {focusedDeviceContext?.model
                    ? `Pilihan paket provider aktif yang cocok untuk ${focusedDeviceContext.model}.`
                    : 'Pilihan paket provider dan layanan VAS aktif (terpisah dari Proteksi Qoala).'}
                </p>
              </div>

              {availableVasDurations.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="tablist"
                  aria-label="Pilih durasi paket provider VAS"
                >
                  {availableVasDurations.map((dur) => {
                    const isSelected = dur.key === effectiveVasDurationKey;
                    return (
                      <button
                        key={dur.key}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        data-testid={`vas-duration-chip-${dur.key}`}
                        onClick={() => setSelectedVasDurationKey(dur.key)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                          isSelected
                            ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                        }`}
                      >
                        <span>{dur.label}</span>
                        {dur.key === '12M' && (
                          <span
                            className={`text-[10px] font-extrabold ${
                              isSelected ? 'text-amber-200' : 'text-teal-600 dark:text-teal-400'
                            }`}
                          >
                            Utama
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {filteredProviderVasCards.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Belum ada paket Provider (VAS) aktif. Upload sheet PRICELIST VAS dari tombol Upload Data di sidebar untuk menampilkan rekomendasi di sini.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {filteredProviderVasCards.map((vas, idx) => {
                  const vp = getVasEffectivePricing(vas);
                  const dur = normalizeVasDuration(vas.durasiTenor);
                  return (
                    <article
                      key={`${vas.provider}-${vas.namaLayananVas}-${idx}`}
                      data-testid="essential-bundling-vas-card"
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-teal-100 text-teal-900 dark:bg-teal-500/20 dark:text-teal-200">
                            {vas.provider}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {dur.shortLabel}
                          </span>
                          {dur.key === '12M' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-400/90 text-slate-950">
                              ★ Rekomendasi Utama
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                          {vas.namaLayananVas}
                        </h3>

                        {vas.tipeLayananKuota && (
                          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            {vas.tipeLayananKuota}
                          </div>
                        )}

                        {vas.keteranganPromoBr && (
                          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {vas.keteranganPromoBr}
                          </div>
                        )}

                        {vas.benefitCakupan && vas.benefitCakupan !== '-' && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                            {vas.benefitCakupan}
                          </p>
                        )}
                      </div>

                      <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {formatRupiah(vp.activePrice)}
                          </div>
                          {vp.discountAmount > 0 && vp.normalPrice > vp.activePrice && (
                            <div className="text-[11px] text-slate-400 line-through tabular-nums">
                              {formatRupiah(vp.normalPrice)}
                            </div>
                          )}
                        </div>

                        {onAddVasToCart && (
                          <button
                            type="button"
                            disabled={isCartLocked}
                            onClick={() => {
                              onAddVasToCart(vas);
                              triggerToast(`${vas.namaLayananVas} ditambahkan ke keranjang`);
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap transition shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isCartLocked ? 'BOD' : 'Tambah'}</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
    </div>
  );
}
