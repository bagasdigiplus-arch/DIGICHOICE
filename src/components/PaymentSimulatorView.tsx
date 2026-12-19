"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Layers,
  Minus,
  PauseCircle,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  ShoppingCart,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import type {
  ActivePromoRule,
  BatchPaymentConfig,
  BatchStatus,
  CartBatch,
} from "@/types/ascg";
import {
  DEFAULT_BATCH_PAYMENT_CONFIG,
  STAFF_PRESETS,
  buildEtpBatchSummary,
  validateMemberMapPhone,
} from "@/lib/batchCart";
import {
  getCascadingDeviceLobs,
  getCascadingDeviceTypes,
  getCascadingDeviceVariants,
  normalizeAppleLob,
  normalizeDevicesForCascade,
} from "@/lib/deviceCatalogRules";
import {
  buildEssentialBundlingPlan,
  getCascadingBrands,
  getCascadingCategories,
  getCascadingProducts,
  normalizeAccessoriesForCascade,
} from "@/lib/essentialBundling";
import {
  detectApplicableCartPromos,
  detectPwpPromoForAccessory,
} from "@/lib/promoEngine";
import { buildEtpKasirItemBreakdown } from "@/lib/masterPricelistCascade";
import {
  computeBnplMonthlyInstallment,
  formatBnplAdminLabel,
  resolveBnplSelection,
} from "@/lib/bnplCascade";
import { lookupSohQty, normalizeSkuKey } from "@/lib/storeOperations";
import {
  computeTradeInBuybackValue,
  deriveTradeInCascadeMeta,
  filterTradeInCascadeItems,
  formatIdrDigits,
  getTradeInFilterOptions,
  resolveTradeInId,
  stripTradeInEstimateSuffix,
} from "@/lib/tradeInCascade";
import { applyFormattedIdrInputChange } from "@/lib/batchSyncGuard";

interface PaymentSimulatorViewProps {
  batches: CartBatch[];
  activeBatch: CartBatch | null;
  devices?: any[];
  accessories?: any[];
  qoalaTiers?: any[];
  bankPromos?: any[];
  bnplProviders?: any[];
  tradeInDevices?: any[];
  activePromos?: ActivePromoRule[];
  staffPresets?: string[];
  isCartLocked?: boolean;
  sohQtyBySku?: Map<string, number>;
  customerMode?: boolean;
  onSelectBatch: (batchId: string) => void;
  onOpenNewBatchModal: () => void;
  onDeleteBatch: (batchId: string) => void;
  onSetBatchStatus: (batchId: string, status: BatchStatus) => void;
  onUpdateBatchMeta: (
    batchId: string,
    patch: {
      staffName?: string;
      memberMapPhone?: string;
      paymentConfig?: Partial<BatchPaymentConfig>;
    }
  ) => void;
  onUpdateQty: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onClearCart: () => void;
  onAddDeviceToCart: (device: any) => void;
  onAddAccToCart: (acc: any) => void;
  onAddQoalaToCart: (tier: any, duration: 12 | 18 | 24) => void;
  onAddManualItem: (name: string, sku: string, price: number) => void;
  onOpenBarcodeModal: () => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(val || 0)));

export default function PaymentSimulatorView({
  batches = [],
  activeBatch = null,
  devices = [],
  accessories = [],
  qoalaTiers = [],
  bankPromos = [],
  bnplProviders = [],
  tradeInDevices = [],
  activePromos = [],
  staffPresets,
  isCartLocked = false,
  sohQtyBySku,
  customerMode = false,
  onSelectBatch,
  onOpenNewBatchModal,
  onDeleteBatch,
  onSetBatchStatus,
  onUpdateBatchMeta,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onAddDeviceToCart,
  onAddAccToCart,
  onAddQoalaToCart,
  onAddManualItem,
  onOpenBarcodeModal,
}: PaymentSimulatorViewProps) {
  const [statusFilter, setStatusFilter] = useState<"ALL" | BatchStatus>("ALL");
  const [mobileBatchPanelOpen, setMobileBatchPanelOpen] = useState(false);
  const [localConfig, setLocalConfig] = useState<BatchPaymentConfig>(
    DEFAULT_BATCH_PAYMENT_CONFIG
  );

  const [quickAddType, setQuickAddType] = useState<"DEVICE" | "ACC" | "QOALA">("DEVICE");
  const [quickAddId, setQuickAddId] = useState("");
  const [quickQoalaDuration, setQuickQoalaDuration] = useState<12 | 18 | 24>(24);
  const [selectedAutoQoalaDuration, setSelectedAutoQoalaDuration] = useState<12 | 18 | 24>(24);
  const [cascadeDevLob, setCascadeDevLob] = useState("");
  const [cascadeDevType, setCascadeDevType] = useState("");
  const [cascadeCategory, setCascadeCategory] = useState("");
  const [cascadeBrand, setCascadeBrand] = useState("");
  const [autoBundleGroupKey, setAutoBundleGroupKey] = useState("ALL");
  const [selectedAutoDeviceId, setSelectedAutoDeviceId] = useState("");
  const [tiBrand, setTiBrand] = useState("Semua");
  const [tiCategory, setTiCategory] = useState("Semua");
  const [tiStorage, setTiStorage] = useState("Semua");
  const [manualName, setManualName] = useState("");
  const [manualSku, setManualSku] = useState("");
  const [manualPrice, setManualPrice] = useState(0);

  const [copiedSummary, setCopiedSummary] = useState(false);

  const cart = useMemo(() => activeBatch?.items ?? [], [activeBatch]);
  const cfg: BatchPaymentConfig = activeBatch?.paymentConfig || localConfig;

  const currentBatchId = activeBatch?.id ?? "__LOCAL__";
  const [manualTradeInDraft, setManualTradeInDraft] = useState<{
    batchId: string;
    value: number;
  } | null>(null);
  const manualTradeInInputRef = useRef<HTMLInputElement | null>(null);
  const manualTradeInTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPendingManualCommitRef = useRef(false);
  const manualTradeInDraftRef = useRef<{ batchId: string; value: number } | null>(null);
  manualTradeInDraftRef.current = manualTradeInDraft;
  const prevBatchIdRef = useRef<string>(currentBatchId);

  const flushManualTradeInDraft = useCallback(
    (targetBatchId?: string) => {
      if (manualTradeInTimerRef.current) {
        clearTimeout(manualTradeInTimerRef.current);
        manualTradeInTimerRef.current = null;
      }
      const draft = manualTradeInDraftRef.current;
      if (!draft) {
        hasPendingManualCommitRef.current = false;
        return;
      }
      const commitBatchId = targetBatchId || draft.batchId;
      hasPendingManualCommitRef.current = false;
      if (commitBatchId === "__LOCAL__") {
        setLocalConfig((prev) => ({
          ...prev,
          tradeInManualPrice: draft.value,
          tradeInBonus: 0,
        }));
      } else {
        onUpdateBatchMeta(commitBatchId, {
          paymentConfig: {
            tradeInManualPrice: draft.value,
            tradeInBonus: 0,
          },
        });
      }
    },
    [onUpdateBatchMeta]
  );

  useEffect(() => {
    if (prevBatchIdRef.current !== currentBatchId) {
      if (hasPendingManualCommitRef.current) {
        flushManualTradeInDraft(prevBatchIdRef.current);
      }
      prevBatchIdRef.current = currentBatchId;
      setManualTradeInDraft(null);
    }
  }, [currentBatchId, flushManualTradeInDraft]);

  useEffect(() => {
    if (
      !hasPendingManualCommitRef.current &&
      manualTradeInDraft &&
      manualTradeInDraft.batchId === currentBatchId &&
      Number(cfg.tradeInManualPrice || 0) === manualTradeInDraft.value
    ) {
      setManualTradeInDraft(null);
    }
  }, [cfg.tradeInManualPrice, currentBatchId, manualTradeInDraft]);

  useEffect(() => {
    return () => {
      if (manualTradeInTimerRef.current) {
        clearTimeout(manualTradeInTimerRef.current);
      }
    };
  }, []);

  const updatePaymentCfg = (patch: Partial<BatchPaymentConfig>) => {
    if (activeBatch) {
      onUpdateBatchMeta(activeBatch.id, { paymentConfig: patch });
    } else {
      setLocalConfig((prev) => ({ ...prev, ...patch }));
    }
  };

  const holdCount = batches.filter((b) => b.status === "Hold").length;
  const finishCount = batches.filter((b) => b.status === "Finish").length;
  const filteredBatches = useMemo(() => {
    if (statusFilter === "ALL") return batches;
    return batches.filter((b) => b.status === statusFilter);
  }, [batches, statusFilter]);

  const subtotal = useMemo(
    () => cart.reduce((s, i) => s + Number(i.price || 0) * Number(i.qty || 1), 0),
    [cart]
  );

  const deviceItemsInCart = useMemo(
    () => cart.filter((i) => i.category === "Device"),
    [cart]
  );
  const primaryDeviceItem = useMemo(() => {
    if (deviceItemsInCart.length === 0) return null;
    if (selectedAutoDeviceId) {
      const found = deviceItemsInCart.find((d) => d.id === selectedAutoDeviceId);
      if (found) return found;
    }
    return deviceItemsInCart[0];
  }, [deviceItemsInCart, selectedAutoDeviceId]);

  const autoBundlingPlan = useMemo(() => {
    if (!primaryDeviceItem) return null;
    const matchedMaster = devices.find(
      (d: any) =>
        String(d.SAP_Article || "").toUpperCase() ===
          String(primaryDeviceItem.sku || "").toUpperCase() ||
        String(d.Device_ID || "") === String(primaryDeviceItem.id || "")
    );
    const detectedLob =
      matchedMaster?.Kategori ||
      matchedMaster?.LOB_Kategori ||
      normalizeAppleLob("", primaryDeviceItem.name);
    const resolvedPrice =
      Number(primaryDeviceItem.price || matchedMaster?.Harga_SRP_Promo || 0) || 0;

    return buildEssentialBundlingPlan({
      lob: detectedLob === "Other" ? "iPhone" : detectedLob,
      deviceName: primaryDeviceItem.name,
      devicePrice: resolvedPrice,
      segment: matchedMaster?.Segmen_Target || primaryDeviceItem.segmen,
      accessories,
      qoalaTiers,
      sohQtyBySku,
    });
  }, [primaryDeviceItem, devices, accessories, qoalaTiers, sohQtyBySku]);

  const activeAutoQoala = useMemo(() => {
    if (!autoBundlingPlan) return null;
    return (
      autoBundlingPlan.qoalaOptions.find((q) => q.duration === selectedAutoQoalaDuration) ||
      autoBundlingPlan.qoala24
    );
  }, [autoBundlingPlan, selectedAutoQoalaDuration]);

  const visibleAutoGroups = useMemo(() => {
    if (!autoBundlingPlan) return [];
    if (autoBundleGroupKey === "ALL") return autoBundlingPlan.groups;
    const filtered = autoBundlingPlan.groups.filter((g) => g.key === autoBundleGroupKey);
    return filtered.length > 0 ? filtered : autoBundlingPlan.groups;
  }, [autoBundlingPlan, autoBundleGroupKey]);

  const cartSkuSet = useMemo(
    () => new Set(cart.map((c) => String(c.sku || "").toUpperCase())),
    [cart]
  );

  const cascadeDevPool = useMemo(
    () => normalizeDevicesForCascade(devices),
    [devices]
  );
  const cascadeDevLobs = useMemo(
    () => getCascadingDeviceLobs(cascadeDevPool),
    [cascadeDevPool]
  );
  const cascadeDevTypes = useMemo(
    () => (cascadeDevLob ? getCascadingDeviceTypes(cascadeDevPool, cascadeDevLob) : []),
    [cascadeDevPool, cascadeDevLob]
  );
  const cascadeDevVariants = useMemo(
    () =>
      cascadeDevLob && cascadeDevType
        ? getCascadingDeviceVariants(cascadeDevPool, cascadeDevLob, cascadeDevType)
        : [],
    [cascadeDevPool, cascadeDevLob, cascadeDevType]
  );

  const cascadePool = useMemo(
    () => normalizeAccessoriesForCascade(accessories),
    [accessories]
  );
  const cascadeCategories = useMemo(
    () => getCascadingCategories(cascadePool),
    [cascadePool]
  );
  const cascadeBrands = useMemo(
    () => (cascadeCategory ? getCascadingBrands(cascadePool, cascadeCategory) : []),
    [cascadePool, cascadeCategory]
  );
  const cascadeProducts = useMemo(
    () =>
      cascadeCategory
        ? getCascadingProducts(cascadePool, cascadeCategory, cascadeBrand)
        : [],
    [cascadePool, cascadeCategory, cascadeBrand]
  );

  const hasDevice = deviceItemsInCart.length > 0;
  const hasAcc = cart.some((i) => i.category === "Accessory");
  const hasQoala = cart.some((i) => i.category === "Qoala");

  const tradeInPool = useMemo(
    () =>
      (Array.isArray(tradeInDevices) ? tradeInDevices : []).map((t: any, idx: number) => ({
        raw: t,
        meta: deriveTradeInCascadeMeta(t, idx),
      })),
    [tradeInDevices]
  );

  const tiCascadeOptions = useMemo(
    () =>
      getTradeInFilterOptions(
        tradeInPool.map((x) => x.meta),
        tiBrand,
        tiCategory
      ),
    [tradeInPool, tiBrand, tiCategory]
  );

  const filteredTradeInPool = useMemo(() => {
    const matchedIds = new Set(
      filterTradeInCascadeItems(
        tradeInPool.map((x) => x.meta),
        tiBrand,
        tiCategory,
        tiStorage
      ).map((m) => m.id)
    );
    return tradeInPool.filter((x) => matchedIds.has(x.meta.id));
  }, [tradeInPool, tiBrand, tiCategory, tiStorage]);

  const selectedTradeIn = useMemo(
    () =>
      tradeInDevices.find(
        (t: any, idx: number) => resolveTradeInId(t, idx) === cfg.selectedTradeInId
      ),
    [tradeInDevices, cfg.selectedTradeInId]
  );

  const handleSelectTradeIn = (id: string) => {
    updatePaymentCfg({
      selectedTradeInId: id,
      tradeInBonus: 0,
    });
  };

  const effectiveManualTradeInPrice =
    manualTradeInDraft && manualTradeInDraft.batchId === currentBatchId
      ? manualTradeInDraft.value
      : Number(cfg.tradeInManualPrice || 0);

  const tradeInCalc = useMemo(
    () =>
      computeTradeInBuybackValue({
        item: selectedTradeIn,
        grade: cfg.tradeInGrade,
        manualPrice: effectiveManualTradeInPrice,
      }),
    [selectedTradeIn, cfg.tradeInGrade, effectiveManualTradeInPrice]
  );
  const tradeInValue = tradeInCalc.value;
  const isManualTradeInActive = tradeInCalc.source === "manual";

  const selectedBank = useMemo(
    () =>
      bankPromos.find(
        (b: any, idx: number) =>
          String(b.Bank_ID || b.Promo_ID || b.Nama_Bank || idx) ===
          cfg.selectedBankId
      ),
    [bankPromos, cfg.selectedBankId]
  );

  const handleSelectBank = (id: string) => {
    const found = bankPromos.find(
      (b: any, idx: number) =>
        String(b.Bank_ID || b.Promo_ID || b.Nama_Bank || idx) === id
    );
    if (!found) {
      updatePaymentCfg({ selectedBankId: id, manualBankDiscount: 0 });
      return;
    }
    const explicit = Number(found.Nominal_Diskon || found.Cashback || 0);
    if (explicit > 0) {
      updatePaymentCfg({ selectedBankId: id, manualBankDiscount: explicit });
      return;
    }
    const match = String(found.Catatan_Promo || "").match(/(\d{1,3}(?:\.\d{3})+)/);
    updatePaymentCfg({
      selectedBankId: id,
      manualBankDiscount: match ? Number(match[1].replace(/\./g, "")) : 0,
    });
  };

  const activeBnplSelectionId = cfg.selectedBnplProgramId || cfg.selectedBnplId;
  const bnplResolution = useMemo(
    () => resolveBnplSelection(bnplProviders, activeBnplSelectionId, cfg.tenor),
    [bnplProviders, activeBnplSelectionId, cfg.tenor]
  );

  const selectedBnplProgramId = bnplResolution.selectedEntryId;
  const selectedBnpl = bnplResolution.selectedEntry;

  const availableTenors = useMemo(() => {
    if (cfg.paymentMethod === "BNPL") {
      return bnplResolution.availableTenors;
    }
    return [3, 6, 12, 24];
  }, [cfg.paymentMethod, bnplResolution.availableTenors]);

  const effectiveTenor =
    cfg.paymentMethod === "BNPL"
      ? bnplResolution.effectiveTenor
      : availableTenors.includes(cfg.tenor)
      ? cfg.tenor
      : availableTenors[0] || cfg.tenor;

  const rawPromoEval = useMemo(
    () =>
      detectApplicableCartPromos({
        items: cart,
        activePromos,
        paymentMethod: cfg.paymentMethod,
        selectedBank: cfg.paymentMethod === "CC_0" ? selectedBank : null,
        selectedBnpl: cfg.paymentMethod === "BNPL" ? selectedBnpl : null,
        maxPromos: 1,
      }),
    [cart, activePromos, cfg.paymentMethod, selectedBank, selectedBnpl]
  );

  const promoEval = useMemo(
    () =>
      cfg.promoDisabled
        ? {
            matches: [],
            devicePromoTotal: 0,
            accessoryPromoTotal: 0,
            providerPromoTotal: 0,
            vasPromoTotal: 0,
            totalPromoDiscount: 0,
          }
        : rawPromoEval,
    [cfg.promoDisabled, rawPromoEval]
  );

  const etpBreakdown = useMemo(
    () => buildEtpKasirItemBreakdown(cart, promoEval.matches),
    [cart, promoEval.matches]
  );

  const tradeInDisplayName = stripTradeInEstimateSuffix(
    selectedTradeIn?.Tipe_Device_Lama ||
      selectedTradeIn?.Model_Lama ||
      selectedTradeIn?.Model ||
      (isManualTradeInActive ? "Input Manual Laku6" : "")
  );

  const bankDiscount =
    selectedBank && subtotal >= Number(selectedBank.Min_Transaksi || 0)
      ? Number(cfg.manualBankDiscount || 0)
      : 0;

  const bnplMinTx = Number(selectedBnpl?.Min_Transaksi || 0);
  const isBnplEligible =
    cfg.paymentMethod === "BNPL" && Boolean(selectedBnpl) && subtotal >= bnplMinTx;
  const bnplCashback = isBnplEligible
    ? Number(selectedBnpl?.Nominal_Diskon || 0)
    : 0;
  const bnplPromoTitle = selectedBnpl
    ? String(selectedBnpl.Nama_Promo || selectedBnpl.Benefit || "Program Reguler").trim()
    : "";
  const bnplPromoLabel =
    cfg.paymentMethod === "BNPL" && selectedBnpl
      ? `${bnplResolution.activeGroup?.partnerName || selectedBnpl.Nama_Provider || "BNPL"} — ${bnplPromoTitle}`
      : "";

  const promoDiscount = promoEval.totalPromoDiscount;

  const totalSavings =
    promoDiscount +
    tradeInValue +
    bankDiscount +
    bnplCashback +
    Number(cfg.voucherAmount || 0) +
    Number(cfg.mapclubPoints || 0);

  const netPayable = Math.max(0, subtotal - totalSavings);
  const financedAmount = Math.max(0, netPayable - Number(cfg.splitDpCash || 0));

  const monthlyInstallment = useMemo(() => {
    if (cfg.paymentMethod === "FULL" || effectiveTenor <= 0) return financedAmount;
    if (cfg.paymentMethod === "CC_0") return financedAmount / effectiveTenor;
    return computeBnplMonthlyInstallment({
      financedAmount,
      tenor: effectiveTenor,
      entry: selectedBnpl,
    });
  }, [cfg.paymentMethod, effectiveTenor, financedAmount, selectedBnpl]);

  const handleQuickAdd = () => {
    if (quickAddType === "DEVICE") {
      if (!cascadeDevLob || !cascadeDevType || cascadeDevVariants.length === 0) return;
      const picked =
        cascadeDevVariants.find(
          (d) => d.sku === quickAddId || d.id === quickAddId
        ) || cascadeDevVariants[0];
      if (picked) {
        onAddDeviceToCart(
          picked.raw || {
            Device_ID: picked.id,
            SAP_Article: picked.sku,
            Kategori: picked.lob,
            Model_Varian: picked.deviceType,
            Storage: picked.variantLabel,
            Harga_SRP_Promo: picked.price,
            MSRP_Normal: picked.normalPrice,
          }
        );
      }
    } else if (quickAddType === "ACC") {
      if (!cascadeCategory || cascadeProducts.length === 0) return;
      const picked =
        cascadeProducts.find(
          (p) => p.sku === quickAddId || p.id === quickAddId
        ) || cascadeProducts[0];
      if (picked) {
        onAddAccToCart(
          picked.raw || {
            Acc_ID: picked.id,
            SAP_Article: picked.sku,
            Merek: picked.brand,
            Nama_Produk: picked.name,
            Harga_Promo: picked.price,
            Harga_Normal: picked.normalPrice,
            Label_Best_Seller: picked.isBestSeller ? "BEST SELLER" : "",
          }
        );
      }
    } else {
      const target =
        qoalaTiers.find((q: any) => String(q.Tier_ID) === quickAddId) ||
        qoalaTiers[0];
      if (target) onAddQoalaToCart(target, quickQoalaDuration);
    }
  };

  const handleAddRecommendedQoala = () => {
    if (!autoBundlingPlan || !activeAutoQoala) return;
    const q = activeAutoQoala;
    const matchedTier = qoalaTiers.find(
      (t: any) =>
        String(t.Kode_Tier || "").toUpperCase() === q.tierCode.toUpperCase() ||
        String(t.SKU_24_Bln || "").toUpperCase() === q.sku.toUpperCase() ||
        String(t.SKU_18_Bln || "").toUpperCase() === q.sku.toUpperCase() ||
        String(t.SKU_12_Bln || "").toUpperCase() === q.sku.toUpperCase()
    );
    if (matchedTier) {
      onAddQoalaToCart(matchedTier, q.duration);
      return;
    }
    const q12 = autoBundlingPlan.qoalaOptions.find((o) => o.duration === 12);
    const q18 = autoBundlingPlan.qoalaOptions.find((o) => o.duration === 18);
    const q24 = autoBundlingPlan.qoala24;
    onAddQoalaToCart(
      {
        Tier_ID: q.tierCode,
        Kode_Tier: q.tierCode,
        SKU_12_Bln: q12?.sku || `${q.tierCode}-12M`,
        Premi_12_Bln: q12?.price || Math.round(q24.price * 0.71),
        SKU_18_Bln: q18?.sku || `${q.tierCode}-18M`,
        Premi_18_Bln: q18?.price || Math.round(q24.price * 0.89),
        SKU_24_Bln: q24.sku,
        Premi_24_Bln: q24.price,
      },
      q.duration
    );
  };

  const handleCopyEtpSummary = () => {
    if (hasPendingManualCommitRef.current) {
      flushManualTradeInDraft(currentBatchId);
    }
    const devName = stripTradeInEstimateSuffix(
      selectedTradeIn?.Tipe_Device_Lama ||
        selectedTradeIn?.Model_Lama ||
        (isManualTradeInActive ? "Input Manual Laku6" : "Device Lama")
    );
    const summaryText = buildEtpBatchSummary(activeBatch, {
      items: cart,
      subtotal,
      promoDiscount,
      promoLabels: promoEval.matches.map((m) => m.promo.title),
      tradeInValue,
      tradeInLabel: devName,
      tradeInGrade: isManualTradeInActive ? "Harga Manual" : cfg.tradeInGrade,
      bankDiscount,
      bnplPromoLabel,
      bnplCashback,
      voucherAmount: cfg.voucherAmount,
      mapclubPoints: cfg.mapclubPoints,
      netPayable,
      splitDpCash: cfg.splitDpCash,
      paymentMethod: cfg.paymentMethod,
      tenor: effectiveTenor,
      monthlyInstallment,
    });
    navigator.clipboard?.writeText(summaryText);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const phoneValidation = validateMemberMapPhone(activeBatch?.memberMapPhone || "");
  const activeSchemeLabel =
    cfg.paymentMethod === "FULL"
      ? "Full Payment"
      : cfg.paymentMethod === "BNPL"
      ? `${bnplPromoLabel || "BNPL"} • ${effectiveTenor} Bln`
      : `Cicilan 0%${selectedBank?.Nama_Bank ? ` (${selectedBank.Nama_Bank})` : ""} • ${effectiveTenor} Bln`;

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* KARTU SOROTAN PEMBAYARAN CUSTOMER */}
      <section
        data-testid="customer-payment-highlight"
        aria-label="Sorotan Pembayaran Customer"
        className="rounded-xl sm:rounded-2xl bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white border border-blue-800/60 p-3.5 sm:p-5 shadow-md"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5 items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200/90">
                {cfg.paymentMethod === "FULL"
                  ? "Total Pembayaran"
                  : "Estimasi Cicilan / Bulan"}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-blue-500/20 border border-blue-400/30 text-[10px] font-bold text-blue-200">
                {activeSchemeLabel}
              </span>
            </div>
            <div
              data-testid="highlight-monthly-amount"
              className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-white"
            >
              {formatIDR(monthlyInstallment)}
              {cfg.paymentMethod !== "FULL" ? (
                <span className="text-sm sm:text-base font-bold text-blue-300">/bln</span>
              ) : null}
            </div>
            <div className="text-[11px] text-slate-300 tabular-nums">
              {cfg.paymentMethod === "FULL"
                ? `Subtotal ${formatIDR(subtotal)}`
                : `Total Net ${formatIDR(netPayable)}${
                    cfg.splitDpCash > 0 ? ` • DP ${formatIDR(cfg.splitDpCash)}` : ""
                  }`}
            </div>
          </div>

          <div className="sm:border-l sm:border-white/15 sm:pl-5 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Total Hemat Anda
            </div>
            <div
              data-testid="highlight-total-savings"
              className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-emerald-400"
            >
              {formatIDR(totalSavings)}
            </div>
            <div className="text-[11px] text-emerald-100/80">
              {totalSavings > 0
                ? "Gabungan Promo + Trade-In + Bank / Voucher / BNPL"
                : "Pilih promo, Trade-In, atau voucher untuk melihat potongan"}
            </div>
          </div>
        </div>
      </section>

      {/* PANEL ANTREAN BATCH MULTI-STAF */}
      {!customerMode && (
      <section
        aria-label="Antrean Batch Keranjang Multi-Staf"
        className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-sm space-y-2.5 sm:space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-base font-extrabold truncate">
                  Batch Multi-Staf ({batches.length})
                </h2>
              </div>
            </div>

            <div className="flex sm:hidden items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenNewBatchModal}
                className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-extrabold inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Baru
              </button>
              <button
                type="button"
                onClick={() => setMobileBatchPanelOpen((v) => !v)}
                aria-expanded={mobileBatchPanelOpen}
                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-0.5 border border-slate-200 dark:border-slate-700"
              >
                <span>{mobileBatchPanelOpen ? "Tutup" : `Lihat (${holdCount}H/${finishCount}F)`}</span>
                {mobileBatchPanelOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div
            className={`${
              mobileBatchPanelOpen ? "flex" : "hidden sm:flex"
            } flex-wrap items-center gap-1.5`}
          >
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === "ALL"
                  ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-transparent"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              Semua ({batches.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("Hold")}
              className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === "Hold"
                  ? "bg-amber-500 text-slate-950 border-amber-500"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400"
              }`}
            >
              Hold ({holdCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("Finish")}
              className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === "Finish"
                  ? "bg-emerald-500 text-slate-950 border-emerald-500"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              Finish ({finishCount})
            </button>

            <button
              type="button"
              onClick={onOpenNewBatchModal}
              className="hidden sm:inline-flex px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Batch Baru
            </button>
          </div>
        </div>

        <div className={`${mobileBatchPanelOpen ? "block" : "hidden sm:block"}`}>
        {batches.length === 0 ? (
          <div className="p-3 sm:p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/40 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <strong className="block text-xs sm:text-sm text-slate-900 dark:text-white mb-0.5">
                {isCartLocked ? "Keranjang Terkunci (Menunggu BOD)" : "Belum ada Batch Transaksi aktif"}
              </strong>
              {isCartLocked
                ? "Jalankan Begin of Day (BOD) terlebih dahulu sebelum membuat Batch atau menambahkan item ke keranjang."
                : "Pilih atau isi identitas staf terlebih dahulu sebelum memasukkan unit, aksesoris, atau Qoala ke keranjang."}
            </div>
            <button
              type="button"
              disabled={isCartLocked}
              onClick={onOpenNewBatchModal}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <UserCheck className="w-4 h-4" />
              {isCartLocked ? "Terkunci (BOD)" : "Pilih Staf & Mulai Batch #1"}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 sm:gap-2.5">
            {filteredBatches.map((b) => {
              const isSelected = activeBatch?.id === b.id;
              const batchQty = b.items.reduce((s, i) => s + i.qty, 0);
              const batchSubtotal = b.items.reduce(
                (s, i) => s + Number(i.price || 0) * Number(i.qty || 1),
                0
              );

              return (
                <div
                  key={b.id}
                  className={`p-3 rounded-xl border transition space-y-2 ${
                    isSelected
                      ? "bg-blue-500/10 border-blue-500 shadow-sm"
                      : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectBatch(b.id)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                          Batch #{b.batchNumber}
                        </span>
                        <span className="text-xs font-bold text-blue-600 dark:text-blue-400 truncate">
                          • {b.staffName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">
                        Member MAP: {b.memberMapPhone || "Belum diisi"}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold inline-flex items-center gap-1 ${
                          b.status === "Finish"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                        }`}
                      >
                        {b.status === "Finish" ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <PauseCircle className="w-3 h-3" />
                        )}
                        {b.status}
                      </span>

                      <button
                        type="button"
                        onClick={() => onDeleteBatch(b.id)}
                        aria-label={`Hapus Batch #${b.batchNumber}`}
                        className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => onSelectBatch(b.id)}
                      className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-blue-500"
                    >
                      {batchQty} item • {formatIDR(batchSubtotal)}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSetBatchStatus(b.id, b.status === "Hold" ? "Finish" : "Hold")
                      }
                      aria-label={`Ubah status Batch #${b.batchNumber} ke ${
                        b.status === "Hold" ? "Finish" : "Hold"
                      }`}
                      className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition ${
                        b.status === "Hold"
                          ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                          : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {b.status === "Hold" ? "Tandai Finish" : "Set Hold"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 sm:gap-6 items-start">
        {/* ZONA 1: KERANJANG KONSULTASI */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold truncate">
                  {customerMode
                    ? "1. Pilihan Produk"
                    : activeBatch
                    ? `1. Batch #${activeBatch.batchNumber} (${activeBatch.staffName})`
                    : "1. Keranjang Konsultasi"}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenBarcodeModal}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600/10 text-blue-600 dark:text-blue-400"
              >
                <ScanBarcode className="w-3.5 h-3.5" /> Scan
              </button>
              {cart.length > 0 && activeBatch && (
                <button
                  type="button"
                  onClick={onClearCart}
                  className="text-xs text-slate-400 hover:text-red-500"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          {/* Detail Staf, Status Hold/Finish & Member MAP untuk Batch Aktif */}
          {!customerMode && activeBatch && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="sim-staff-name"
                    className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                  >
                    Staf Menangani
                  </label>
                  <select
                    id="sim-staff-name"
                    value={activeBatch.staffName}
                    onChange={(e) =>
                      onUpdateBatchMeta(activeBatch.id, { staffName: e.target.value })
                    }
                    className="w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold focus:border-blue-500 focus:outline-none"
                  >
                    {Array.from(
                      new Set([
                        ...(Array.isArray(staffPresets) && staffPresets.length > 0
                          ? staffPresets
                          : STAFF_PRESETS),
                        ...(activeBatch.staffName ? [activeBatch.staffName] : []),
                      ])
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sim-member-map"
                    className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400 mb-1"
                  >
                    <Phone className="w-3 h-3 text-emerald-500" />
                    <span>Member MAP (No. Telepon)</span>
                  </label>
                  <input
                    id="sim-member-map"
                    type="tel"
                    inputMode="numeric"
                    value={activeBatch.memberMapPhone}
                    onChange={(e) =>
                      onUpdateBatchMeta(activeBatch.id, {
                        memberMapPhone: e.target.value,
                      })
                    }
                    placeholder="081234567890"
                    className="w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {activeBatch.memberMapPhone.trim() !== "" && !phoneValidation.valid && (
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {phoneValidation.message}
                </p>
              )}

              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-400">
                  Status Transaksi Batch #{activeBatch.batchNumber}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onSetBatchStatus(activeBatch.id, "Hold")}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition ${
                      activeBatch.status === "Hold"
                        ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <PauseCircle className="w-4 h-4" />
                    Hold (Ditunda)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetBatchStatus(activeBatch.id, "Finish")}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition ${
                      activeBatch.status === "Finish"
                        ? "bg-emerald-500 text-slate-950 border-emerald-500 shadow-sm"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Finish (Siap ETP)
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeBatch.status === "Hold"
                    ? "Hold: Masih bisa ditambah item."
                    : "Finish: Siap proses kasir ETP."}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
            <span
              className={`px-2.5 py-1 rounded-full ${
                hasDevice
                  ? "bg-blue-500/15 text-blue-500"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-400"
              }`}
            >
              {hasDevice ? "✓ Unit" : "○ Unit"}
            </span>
            <span
              className={`px-2.5 py-1 rounded-full ${
                hasAcc
                  ? "bg-amber-500/15 text-amber-500"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-400"
              }`}
            >
              {hasAcc ? "✓ Casing/Acc" : "○ Casing/Acc"}
            </span>
            <span
              className={`px-2.5 py-1 rounded-full ${
                hasQoala
                  ? "bg-emerald-500/15 text-emerald-500"
                  : "bg-red-500/10 text-red-500"
              }`}
            >
              {hasQoala ? "✓ 100% Qoala" : "! Wajib Qoala"}
            </span>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {cart.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-500">
                {activeBatch
                  ? `Batch #${activeBatch.batchNumber} masih kosong. Tambahkan item dari katalog atau Tambah Cepat di bawah.`
                  : "Buat atau pilih Batch staf terlebih dahulu untuk mulai mengisi keranjang."}
              </div>
            ) : (
              cart.map((item) => {
                const isSohTracked =
                  item.category === "Device" || item.category === "Accessory";
                const hasActiveSohMap = Boolean(sohQtyBySku && sohQtyBySku.size > 0);
                const remainingSoh =
                  isSohTracked && hasActiveSohMap
                    ? lookupSohQty(sohQtyBySku, item.sku) ?? 0
                    : undefined;
                const atSohLimit = remainingSoh !== undefined && remainingSoh <= 0;

                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
                        <span>{item.category}</span>
                        {remainingSoh !== undefined && !customerMode && (
                          <span
                            className={`normal-case tracking-normal font-bold ${
                              atSohLimit
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            • {atSohLimit ? "SOH maks" : `Sisa SOH: ${remainingSoh}`}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold truncate">{item.name}</div>
                      <div className="text-xs font-extrabold text-blue-500">
                        {formatIDR(item.price * item.qty)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Kurangi jumlah ${item.name}`}
                        onClick={() => onUpdateQty(item.id, -1)}
                        className="p-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-5 text-center text-xs font-bold">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Tambah jumlah ${item.name}`}
                        disabled={atSohLimit}
                        title={
                          atSohLimit
                            ? "Mencapai batas stok SOH tersedia"
                            : `Tambah jumlah ${item.name}`
                        }
                        onClick={() => onUpdateQty(item.id, 1)}
                        className="p-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus ${item.name}`}
                        onClick={() => onRemoveItem(item.id)}
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Integrasi Otomatis Essential Bundling berdasarkan Unit di Batch Aktif */}
          {autoBundlingPlan && activeAutoQoala && (
            <section
              aria-label="Essential Bundling Otomatis"
              className="rounded-xl bg-teal-50/90 border border-teal-300 border-l-4 border-l-teal-500 text-teal-950 dark:bg-teal-950/60 dark:border-teal-500/45 dark:border-l-4 dark:border-l-teal-400 dark:text-teal-50 p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1.5 rounded-lg bg-teal-600/15 text-teal-700 dark:text-teal-300 shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-teal-950 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span>Essential Bundling Otomatis</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-teal-500/20 dark:text-teal-200">
                        {autoBundlingPlan.lob}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-teal-200/80 whitespace-normal break-words">
                      Disesuaikan otomatis untuk {autoBundlingPlan.deviceName}
                    </p>
                  </div>
                </div>
              </div>

              {deviceItemsInCart.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {deviceItemsInCart.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => {
                        setSelectedAutoDeviceId(dev.id);
                        setAutoBundleGroupKey("ALL");
                        setSelectedAutoQoalaDuration(24);
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                        primaryDeviceItem?.id === dev.id
                          ? "bg-teal-600 text-white border-teal-600"
                          : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:border-teal-500/30 dark:text-teal-100"
                      }`}
                    >
                      {dev.name}
                    </button>
                  ))}
                </div>
              )}

              {/* Pilihan Proteksi Qoala: 12B, 18B & Rekomendasi 24 Bulan */}
              <div className="p-3 rounded-xl bg-white border border-teal-200/90 dark:bg-slate-900/75 dark:border-teal-500/35 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-teal-600 text-white">
                        {activeAutoQoala.duration === 24
                          ? "VAS Qoala 24 Bulan (Rekomendasi)"
                          : `VAS Qoala ${activeAutoQoala.duration} Bulan`}
                      </span>
                      {!customerMode && (
                        <span className="text-[10px] font-mono text-teal-700 dark:text-teal-300">
                          {activeAutoQoala.sku}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white mt-1 whitespace-normal break-words">
                      {activeAutoQoala.name}
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-teal-200/75">
                      Tier harga {activeAutoQoala.rangeLabel} •{" "}
                      <strong className="text-emerald-700 dark:text-emerald-300">
                        {formatIDR(activeAutoQoala.price)}
                      </strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isCartLocked}
                    onClick={handleAddRecommendedQoala}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold shrink-0 transition disabled:opacity-40 ${
                      cartSkuSet.has(activeAutoQoala.sku.toUpperCase())
                        ? "bg-teal-100 text-teal-900 border border-teal-300 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-400/40"
                        : "bg-teal-600 hover:bg-teal-700 text-white"
                    }`}
                  >
                    {isCartLocked
                      ? "BOD Lock"
                      : cartSkuSet.has(activeAutoQoala.sku.toUpperCase())
                      ? "+ Tambah Lagi"
                      : `+ Qoala ${activeAutoQoala.duration}B`}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-teal-200/70 dark:border-teal-500/25">
                  <span className="text-[10px] font-semibold text-teal-800 dark:text-teal-200">
                    Tenor:
                  </span>
                  {autoBundlingPlan.qoalaOptions.map((qOpt) => {
                    const isSelected = qOpt.duration === activeAutoQoala.duration;
                    return (
                      <button
                        key={qOpt.duration}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedAutoQoalaDuration(qOpt.duration)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-extrabold inline-flex items-center gap-1 border transition ${
                          isSelected
                            ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                            : "bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:border-teal-500/30 dark:text-teal-100"
                        }`}
                      >
                        <span>{qOpt.duration} Bln</span>
                        {qOpt.isRecommended && (
                          <span
                            className={`px-1 py-0.5 rounded text-[8px] font-black uppercase ${
                              isSelected
                                ? "bg-white/20 text-white"
                                : "bg-amber-400 text-slate-950"
                            }`}
                          >
                            Rekomendasi
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Filter Kategori Essential Bundling */}
              {autoBundlingPlan.groups.length === 0 ? (
                <div className="p-3 rounded-xl bg-white border border-teal-200/80 dark:bg-slate-900/75 dark:border-teal-500/30 text-[11px] text-slate-600 dark:text-teal-200/80">
                  Belum ada aksesoris ber-SOH &gt; 0 yang sesuai dengan tipe{" "}
                  <strong>{autoBundlingPlan.deviceName}</strong>.
                </div>
              ) : (
                <>
                  <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setAutoBundleGroupKey("ALL")}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border transition ${
                        autoBundleGroupKey === "ALL"
                          ? "bg-teal-600 text-white border-teal-600"
                          : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:border-teal-500/30 dark:text-teal-100"
                      }`}
                    >
                      Semua ({autoBundlingPlan.groups.length})
                    </button>
                    {autoBundlingPlan.groups.map((grp) => (
                      <button
                        key={grp.key}
                        type="button"
                        onClick={() => setAutoBundleGroupKey(grp.key)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border transition ${
                          autoBundleGroupKey === grp.key
                            ? "bg-teal-600 text-white border-teal-600"
                            : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:border-teal-500/30 dark:text-teal-100"
                        }`}
                      >
                        {grp.label}
                      </button>
                    ))}
                  </div>

                  {/* Multi-opsi Aksesoris per Kategori */}
                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {visibleAutoGroups.map((grp) => (
                      <div
                        key={grp.key}
                        className="p-2.5 rounded-xl bg-white dark:bg-slate-900/75 border border-teal-200/80 dark:border-teal-500/30 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-teal-950 dark:text-teal-50 flex items-center gap-1">
                            <Layers className="w-3 h-3 text-teal-600 dark:text-teal-300" />
                            {grp.label}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-teal-500/20 dark:text-teal-200">
                            {grp.options.length} opsi
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {grp.options.map((opt) => {
                            const inCart = cartSkuSet.has(opt.sku.toUpperCase());
                            const sohCount = sohQtyBySku?.get(normalizeSkuKey(opt.sku));
                            const pwp = detectPwpPromoForAccessory({
                              sku: opt.sku,
                              name: `${opt.brand} ${opt.name}`,
                              price: opt.price,
                              deviceLob: autoBundlingPlan.lob,
                              deviceSku: primaryDeviceItem?.sku,
                              activePromos,
                            });
                            return (
                              <div
                                key={opt.sku}
                                className="p-2 rounded-lg bg-slate-50/70 dark:bg-slate-950/50 border border-teal-200/60 dark:border-teal-500/20 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-bold text-teal-900 dark:text-teal-200">
                                      {opt.brand}
                                    </span>
                                    {opt.isBestSeller && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase">
                                        <Star className="w-2.5 h-2.5 fill-current" />
                                        BEST SELLER
                                      </span>
                                    )}
                                    {pwp && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500 text-white dark:bg-emerald-400 dark:text-slate-950 text-[9px] font-extrabold uppercase">
                                        {pwp.badgeText}
                                      </span>
                                    )}
                                    {!customerMode && sohCount !== undefined && (
                                      <span className="text-[9px] font-mono text-emerald-700 dark:text-emerald-300">
                                        SOH: {sohCount}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-900 dark:text-white whitespace-normal break-words">
                                    {opt.name}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                                    <span>{formatIDR(pwp ? pwp.promoPrice : opt.price)}</span>
                                    {pwp && (
                                      <span className="text-[9px] text-slate-400 dark:text-teal-200/60 line-through font-normal">
                                        {formatIDR(opt.price)}
                                      </span>
                                    )}
                                  </div>
                                </div>

                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={() =>
                                onAddAccToCart({
                                  SAP_Article: opt.sku,
                                  Merek: opt.brand,
                                  Nama_Produk: opt.name,
                                  Harga_Promo: opt.price,
                                  Harga_Normal: opt.normalPrice,
                                  Label_Best_Seller: opt.isBestSeller
                                    ? "BEST SELLER"
                                    : "",
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold shrink-0 transition disabled:opacity-40 ${
                                inCart
                                  ? "bg-teal-100 text-teal-900 border border-teal-300 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-400/40"
                                  : "bg-teal-600 hover:bg-teal-700 text-white"
                              }`}
                            >
                              {isCartLocked ? "BOD Lock" : inCart ? "✓ +1" : "+ Tambah"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
                </>
              )}
            </section>
          )}

          {/* Tambah Cepat + Filter Bertingkat Unit Device & Aksesoris */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] font-extrabold uppercase text-slate-500 dark:text-slate-400">
                Tambah Cepat Item
              </span>
              <div className="flex gap-1.5">
                {(["DEVICE", "ACC", "QOALA"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setQuickAddType(t);
                      setQuickAddId("");
                      if (t === "DEVICE") {
                        setCascadeDevLob("");
                        setCascadeDevType("");
                      } else if (t === "ACC") {
                        setCascadeCategory("");
                        setCascadeBrand("");
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition ${
                      quickAddType === t
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300"
                    }`}
                  >
                    {t === "DEVICE" ? (
                      "Unit"
                    ) : t === "ACC" ? (
                      "Aksesoris"
                    ) : (
                      <>
                        <span className="sm:hidden">Qoala</span>
                        <span className="hidden sm:inline">Proteksi Qoala</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {quickAddType === "DEVICE" ? (
              <div className="space-y-1.5 sm:space-y-2 p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                <div className="text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase">
                  Filter Unit (LOB → Tipe → Warna &amp; Memori)
                </div>

                {/* Tahap 1: Kategori LOB */}
                <div>
                  <label
                    htmlFor="cascade-dev-lob"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-0.5 sm:mb-1"
                  >
                    1. Pilih Kategori LOB
                  </label>
                  <select
                    id="cascade-dev-lob"
                    aria-label="Filter Tahap 1 Kategori LOB Unit"
                    value={cascadeDevLob}
                    onChange={(e) => {
                      const nextLob = e.target.value;
                      setCascadeDevLob(nextLob);
                      setCascadeDevType("");
                      setQuickAddId("");
                    }}
                    className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold"
                  >
                    <option value="">
                      -- Pilih Kategori LOB ({cascadeDevLobs.length} kategori) --
                    </option>
                    {cascadeDevLobs.map((lob) => (
                      <option key={lob} value={lob}>
                        {lob}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tahap 2: Tipe Device */}
                <div>
                  <label
                    htmlFor="cascade-dev-type"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    2. Pilih Tipe Device{" "}
                    {cascadeDevLob
                      ? `(${cascadeDevTypes.length} tipe tersedia)`
                      : ""}
                  </label>
                  <select
                    id="cascade-dev-type"
                    aria-label="Filter Tahap 2 Tipe Device Unit"
                    disabled={!cascadeDevLob}
                    value={cascadeDevType}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setCascadeDevType(nextType);
                      const variants = getCascadingDeviceVariants(
                        cascadeDevPool,
                        cascadeDevLob,
                        nextType
                      );
                      setQuickAddId(variants[0]?.sku || "");
                    }}
                    className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {!cascadeDevLob ? (
                      <option value="">-- Pilih Kategori LOB terlebih dahulu --</option>
                    ) : (
                      <>
                        <option value="">
                          -- Pilih Tipe Device ({cascadeDevTypes.length} tipe) --
                        </option>
                        {cascadeDevTypes.map((dtype) => (
                          <option key={dtype} value={dtype}>
                            {dtype}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                {/* Tahap 3: Warna & Penyimpanan */}
                <div className="flex gap-2 items-end">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="cascade-dev-variant"
                      className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                    >
                      3. Pilih Warna &amp; Penyimpanan{" "}
                      {cascadeDevType
                        ? `(${cascadeDevVariants.length} varian)`
                        : ""}
                    </label>
                    <select
                      id="cascade-dev-variant"
                      aria-label="Filter Tahap 3 Warna dan Penyimpanan Unit"
                      disabled={!cascadeDevLob || !cascadeDevType || cascadeDevVariants.length === 0}
                      value={quickAddId || cascadeDevVariants[0]?.sku || ""}
                      onChange={(e) => setQuickAddId(e.target.value)}
                      className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs disabled:opacity-50"
                    >
                      {!cascadeDevLob ? (
                        <option value="">-- Pilih Kategori LOB terlebih dahulu --</option>
                      ) : !cascadeDevType ? (
                        <option value="">-- Pilih Tipe Device terlebih dahulu --</option>
                      ) : cascadeDevVariants.length === 0 ? (
                        <option value="">Tidak ada varian ber-SOH &gt; 0</option>
                      ) : (
                        cascadeDevVariants.map((v) => {
                          const sQty = sohQtyBySku?.get(normalizeSkuKey(v.sku));
                          return (
                            <option key={v.sku} value={v.sku}>
                              {v.variantLabel} — {formatIDR(v.price)}
                              {!customerMode && sQty !== undefined ? ` (SOH: ${sQty})` : ""}
                            </option>
                          );
                        })
                      )}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={isCartLocked || !cascadeDevLob || !cascadeDevType || cascadeDevVariants.length === 0}
                    onClick={handleQuickAdd}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold shrink-0"
                  >
                    {isCartLocked ? "BOD Lock" : "+ Tambah"}
                  </button>
                </div>
              </div>
            ) : quickAddType === "ACC" ? (
              <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase">
                  Filter Bertingkat Aksesoris (Kategori → Merek → Produk)
                </div>

                {/* Tahap 1: Kategori */}
                <div>
                  <label
                    htmlFor="cascade-acc-category"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    1. Pilih Kategori Produk
                  </label>
                  <select
                    id="cascade-acc-category"
                    aria-label="Filter Tahap 1 Kategori Aksesoris"
                    value={cascadeCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setCascadeCategory(nextCat);
                      setCascadeBrand("");
                      setQuickAddId("");
                    }}
                    className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">
                      -- Pilih Kategori ({cascadeCategories.length} kategori) --
                    </option>
                    {cascadeCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tahap 2: Merek (dinamis hanya merek di dalam kategori terpilih) */}
                <div>
                  <label
                    htmlFor="cascade-acc-brand"
                    className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                  >
                    2. Pilih Merek / Brand{" "}
                    {cascadeCategory
                      ? `(${cascadeBrands.length} merek tersedia)`
                      : ""}
                  </label>
                  <select
                    id="cascade-acc-brand"
                    aria-label="Filter Tahap 2 Merek Aksesoris"
                    disabled={!cascadeCategory}
                    value={cascadeBrand}
                    onChange={(e) => {
                      const nextBrand = e.target.value;
                      setCascadeBrand(nextBrand);
                      const prods = getCascadingProducts(
                        cascadePool,
                        cascadeCategory,
                        nextBrand
                      );
                      setQuickAddId(prods[0]?.sku || "");
                    }}
                    className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {!cascadeCategory ? (
                      <option value="">-- Pilih Kategori terlebih dahulu --</option>
                    ) : (
                      <>
                        <option value="">
                          Semua Merek di {cascadeCategory} ({cascadeBrands.length} merek)
                        </option>
                        {cascadeBrands.map((brand) => (
                          <option key={brand} value={brand}>
                            {brand}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                {/* Tahap 3: Produk Akhir */}
                <div className="flex gap-2 items-end">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="cascade-acc-product"
                      className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                    >
                      3. Pilih Produk Akhir{" "}
                      {cascadeCategory ? `(${cascadeProducts.length} produk)` : ""}
                    </label>
                    <select
                      id="cascade-acc-product"
                      aria-label="Filter Tahap 3 Produk Aksesoris"
                      disabled={!cascadeCategory || cascadeProducts.length === 0}
                      value={quickAddId || cascadeProducts[0]?.sku || ""}
                      onChange={(e) => setQuickAddId(e.target.value)}
                      className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs disabled:opacity-50"
                    >
                      {!cascadeCategory ? (
                        <option value="">-- Pilih Kategori terlebih dahulu --</option>
                      ) : cascadeProducts.length === 0 ? (
                        <option value="">Tidak ada produk ber-SOH &gt; 0</option>
                      ) : (
                        cascadeProducts.map((p) => {
                          const sQty = sohQtyBySku?.get(normalizeSkuKey(p.sku));
                          return (
                            <option key={p.sku} value={p.sku}>
                              {p.isBestSeller ? "★ BEST SELLER | " : ""}
                              {p.brand} - {p.name} ({formatIDR(p.price)})
                              {!customerMode && sQty !== undefined ? ` [SOH: ${sQty}]` : ""}
                            </option>
                          );
                        })
                      )}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={isCartLocked || !cascadeCategory || cascadeProducts.length === 0}
                    onClick={handleQuickAdd}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold shrink-0"
                  >
                    {isCartLocked ? "BOD Lock" : "+ Tambah"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 font-semibold">Durasi:</span>
                  {([12, 18, 24] as const).map((dur) => (
                    <button
                      key={dur}
                      type="button"
                      onClick={() => setQuickQoalaDuration(dur)}
                      className={`px-2.5 py-1 rounded-lg font-bold transition ${
                        quickQoalaDuration === dur
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {dur} Bulan {dur === 24 ? "(Rekomendasi)" : ""}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <select
                    value={quickAddId}
                    onChange={(e) => setQuickAddId(e.target.value)}
                    aria-label="Pilih item tambah cepat"
                    className="flex-1 min-w-0 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs"
                  >
                    {qoalaTiers.map((q: any) => (
                      <option key={q.Tier_ID} value={q.Tier_ID}>
                        Qoala {q.Kode_Tier} (
                        {formatIDR(
                          quickQoalaDuration === 24
                            ? q.Premi_24_Bln
                            : quickQoalaDuration === 18
                            ? q.Premi_18_Bln || Math.round((q.Premi_24_Bln || 0) * 0.89)
                            : q.Premi_12_Bln
                        )}
                        )
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isCartLocked}
                    onClick={handleQuickAdd}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold shrink-0"
                  >
                    {isCartLocked ? "BOD Lock" : "+ Tambah"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Manual Item */}
          {!customerMode && (
          <details className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <summary className="text-xs font-semibold text-slate-500 cursor-pointer">
              + Input Item Manual
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Nama Item"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                className="col-span-2 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="SKU"
                value={manualSku}
                onChange={(e) => setManualSku(e.target.value)}
                className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                placeholder="Harga"
                value={manualPrice || ""}
                onChange={(e) => setManualPrice(Number(e.target.value))}
                className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={isCartLocked}
                onClick={() => {
                  if (manualName && manualPrice > 0) {
                    onAddManualItem(
                      manualName,
                      manualSku || "MANUAL",
                      manualPrice
                    );
                    setManualName("");
                    setManualSku("");
                    setManualPrice(0);
                  }
                }}
                className="col-span-2 py-1.5 rounded-lg bg-blue-600 disabled:bg-slate-400 text-white text-xs font-bold"
              >
                {isCartLocked ? "Terkunci (BOD)" : "Simpan Item"}
              </button>
            </div>
          </details>
          )}
        </div>

        {/* ZONA 2: TRADE-IN LAKU6, PROMO & SKEMA CICILAN */}
        <div className="xl:col-span-4 space-y-3 sm:space-y-4">
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-emerald-500" />
                <h3 className="text-xs sm:text-sm font-extrabold">2A. Trade-In Laku6</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTiBrand("Semua");
                  setTiCategory("Semua");
                  setTiStorage("Semua");
                }}
                disabled={tiBrand === "Semua" && tiCategory === "Semua" && tiStorage === "Semua"}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            {/* Filter Bertingkat 3 Level */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <div className="space-y-1">
                <label
                  htmlFor="sim-ti-brand"
                  className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Merk
                </label>
                <select
                  id="sim-ti-brand"
                  value={tiBrand}
                  onChange={(e) => {
                    setTiBrand(e.target.value);
                    setTiCategory("Semua");
                    setTiStorage("Semua");
                  }}
                  className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="Semua">Semua</option>
                  {tiCascadeOptions.brands.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="sim-ti-category"
                  className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Kategori Device
                </label>
                <select
                  id="sim-ti-category"
                  value={tiCategory}
                  onChange={(e) => {
                    setTiCategory(e.target.value);
                    setTiStorage("Semua");
                  }}
                  className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="Semua">Semua</option>
                  {tiCascadeOptions.categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="sim-ti-storage"
                  className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Penyimpanan
                </label>
                <select
                  id="sim-ti-storage"
                  value={tiStorage}
                  onChange={(e) => setTiStorage(e.target.value)}
                  className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="Semua">Semua</option>
                  {tiCascadeOptions.storages.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <label htmlFor="sim-ti-unit">Unit Perangkat Trade-In</label>
                <span>{filteredTradeInPool.length} unit</span>
              </div>
              <select
                id="sim-ti-unit"
                value={cfg.selectedTradeInId}
                onChange={(e) => handleSelectTradeIn(e.target.value)}
                aria-label="Pilih perangkat Trade-In"
                className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium"
              >
                <option value="">-- Tanpa Trade-In --</option>
                {selectedTradeIn &&
                  !filteredTradeInPool.some((x) => x.meta.id === cfg.selectedTradeInId) && (
                    <option value={cfg.selectedTradeInId}>
                      {stripTradeInEstimateSuffix(
                        selectedTradeIn.Tipe_Device_Lama ||
                          selectedTradeIn.Model_Lama ||
                          selectedTradeIn.Model ||
                          cfg.selectedTradeInId
                      )}
                    </option>
                  )}
                {filteredTradeInPool.map((item) => (
                  <option key={item.meta.id} value={item.meta.id}>
                    {item.meta.cleanName}
                  </option>
                ))}
              </select>
            </div>

            {selectedTradeIn && (
              <div className="grid grid-cols-3 gap-1.5">
                {(["A", "B", "C"] as const).map((g) => {
                  const gradeNominal = tradeInCalc.gradePrices[g];
                  const isActiveGrade = !isManualTradeInActive && cfg.tradeInGrade === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        updatePaymentCfg({ tradeInGrade: g, tradeInBonus: 0 })
                      }
                      className={`px-2 py-2 rounded-xl text-left border transition ${
                        isActiveGrade
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : cfg.tradeInGrade === g && isManualTradeInActive
                          ? "bg-slate-100 dark:bg-slate-800/80 border-amber-500/40 text-slate-600 dark:text-slate-300"
                          : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50"
                      }`}
                    >
                      <div className="text-[11px] font-extrabold leading-tight">
                        Grade {g}
                      </div>
                      <div
                        className={`text-[10px] font-mono font-semibold mt-0.5 truncate ${
                          isActiveGrade
                            ? "text-emerald-50"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {formatIDR(gradeNominal)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Harga Manual (Opsional) */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="sim-ti-manual-price"
                  className="text-xs font-bold text-slate-600 dark:text-slate-300"
                >
                  Harga Manual (Opsional)
                </label>
                {isManualTradeInActive && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Mode Harga Manual Aktif
                  </span>
                )}
              </div>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-xs font-bold text-slate-400 pointer-events-none">
                  Rp
                </span>
                <input
                  ref={manualTradeInInputRef}
                  id="sim-ti-manual-price"
                  type="text"
                  inputMode="numeric"
                  placeholder="Masukkan nominal hasil cek Laku6..."
                  value={formatIdrDigits(effectiveManualTradeInPrice)}
                  onKeyDown={(e) => {
                    if (e.key !== "Backspace") return;
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    if (
                      start === null ||
                      end === null ||
                      start !== end ||
                      start <= 0
                    ) {
                      return;
                    }
                    const currentVal = el.value;
                    if (currentVal[start - 1] === ".") {
                      e.preventDefault();
                      const rawEdited =
                        currentVal.slice(0, Math.max(0, start - 2)) +
                        currentVal.slice(start);
                      const { amount, nextCaretPos } = applyFormattedIdrInputChange(
                        rawEdited,
                        Math.max(0, start - 2)
                      );
                      hasPendingManualCommitRef.current = true;
                      setManualTradeInDraft({ batchId: currentBatchId, value: amount });
                      if (manualTradeInTimerRef.current) {
                        clearTimeout(manualTradeInTimerRef.current);
                      }
                      manualTradeInTimerRef.current = setTimeout(() => {
                        flushManualTradeInDraft(currentBatchId);
                      }, 160);
                      requestAnimationFrame(() => {
                        if (
                          manualTradeInInputRef.current &&
                          document.activeElement === manualTradeInInputRef.current
                        ) {
                          manualTradeInInputRef.current.setSelectionRange(
                            nextCaretPos,
                            nextCaretPos
                          );
                        }
                      });
                    }
                  }}
                  onChange={(e) => {
                    const { amount, nextCaretPos } = applyFormattedIdrInputChange(
                      e.target.value,
                      e.target.selectionStart
                    );
                    hasPendingManualCommitRef.current = true;
                    setManualTradeInDraft({ batchId: currentBatchId, value: amount });
                    if (manualTradeInTimerRef.current) {
                      clearTimeout(manualTradeInTimerRef.current);
                    }
                    manualTradeInTimerRef.current = setTimeout(() => {
                      flushManualTradeInDraft(currentBatchId);
                    }, 160);
                    requestAnimationFrame(() => {
                      if (
                        manualTradeInInputRef.current &&
                        document.activeElement === manualTradeInInputRef.current
                      ) {
                        manualTradeInInputRef.current.setSelectionRange(
                          nextCaretPos,
                          nextCaretPos
                        );
                      }
                    });
                  }}
                  onBlur={() => {
                    if (hasPendingManualCommitRef.current) {
                      flushManualTradeInDraft(currentBatchId);
                    }
                  }}
                  className={`w-full rounded-xl bg-slate-100 dark:bg-slate-800 border pl-9 pr-9 py-2 text-xs font-semibold ${
                    isManualTradeInActive
                      ? "border-amber-500/60 ring-1 ring-amber-500/30"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                />
                {effectiveManualTradeInPrice > 0 && (
                  <button
                    type="button"
                    aria-label="Hapus Harga Manual"
                    title="Hapus Harga Manual dan kembali ke harga Grade"
                    onClick={() => {
                      if (manualTradeInTimerRef.current) {
                        clearTimeout(manualTradeInTimerRef.current);
                        manualTradeInTimerRef.current = null;
                      }
                      hasPendingManualCommitRef.current = false;
                      setManualTradeInDraft(null);
                      updatePaymentCfg({ tradeInManualPrice: 0, tradeInBonus: 0 });
                    }}
                    className="absolute right-2 p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {(selectedTradeIn || tradeInValue > 0) && (
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                <span>
                  Potongan Buyback{" "}
                  <span className="text-[10px] font-semibold opacity-80">
                    ({isManualTradeInActive ? "Harga Manual" : `Grade ${cfg.tradeInGrade}`})
                  </span>
                  :
                </span>
                <span className="font-mono">-{formatIDR(tradeInValue)}</span>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-2.5 sm:space-y-3">
            <div className="flex items-center gap-2">
              <Banknote className="w-4 h-4 text-blue-500" />
              <h3 className="text-xs sm:text-sm font-extrabold">
                2B. Promo Bank, Voucher &amp; MAPCLUB
              </h3>
            </div>
            <select
              value={cfg.selectedBankId}
              onChange={(e) => handleSelectBank(e.target.value)}
              aria-label="Pilih Promo Bank"
              className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs"
            >
              <option value="">-- Pilih Promo Bank --</option>
              {bankPromos.map((b: any, idx: number) => (
                <option
                  key={String(b.Bank_ID || idx)}
                  value={String(b.Bank_ID || idx)}
                >
                  {b.Nama_Bank} {b.Catatan_Promo ? `— ${b.Catatan_Promo}` : ""}
                </option>
              ))}
            </select>
            {selectedBank && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">Nominal Diskon Bank:</span>
                <input
                  type="number"
                  step={50000}
                  value={cfg.manualBankDiscount || ""}
                  onChange={(e) =>
                    updatePaymentCfg({
                      manualBankDiscount: Number(e.target.value),
                    })
                  }
                  className="w-32 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-right font-semibold"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                placeholder="Voucher (Rp)"
                value={cfg.voucherAmount || ""}
                onChange={(e) =>
                  updatePaymentCfg({ voucherAmount: Number(e.target.value) })
                }
                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                placeholder="MAPCLUB (Rp)"
                value={cfg.mapclubPoints || ""}
                onChange={(e) =>
                  updatePaymentCfg({ mapclubPoints: Number(e.target.value) })
                }
                className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-2.5 sm:space-y-3">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-indigo-500" />
              <h3 className="text-xs sm:text-sm font-extrabold">
                2C. Skema Cicilan &amp; Split DP
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(["FULL", "CC_0", "BNPL"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => updatePaymentCfg({ paymentMethod: m })}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    cfg.paymentMethod === m
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {m === "FULL" ? "Full Pay" : m === "CC_0" ? "Cicilan 0%" : "BNPL"}
                </button>
              ))}
            </div>
            {cfg.paymentMethod === "BNPL" && bnplResolution.groups.length > 0 && (
              <div className="space-y-3" data-testid="bnpl-cascade-container">
                {/* TINGKAT 1: DROPDOWN PROVIDER BNPL */}
                <div className="space-y-1">
                  <label
                    htmlFor="sim-bnpl-provider"
                    className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    1. Pilih Provider BNPL
                  </label>
                  <select
                    id="sim-bnpl-provider"
                    value={bnplResolution.activeGroup?.partnerKey || ""}
                    onChange={(e) => {
                      const nextPartnerKey = e.target.value;
                      const resolved = resolveBnplSelection(
                        bnplProviders,
                        nextPartnerKey,
                        cfg.tenor
                      );
                      updatePaymentCfg({
                        selectedBnplId: resolved.selectedEntryId,
                        selectedBnplProgramId: resolved.selectedEntryId,
                        tenor: resolved.effectiveTenor,
                      });
                    }}
                    aria-label="Pilih Provider BNPL"
                    data-testid="bnpl-partner-select"
                    className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                  >
                    {bnplResolution.groups.map((group) => (
                      <option key={group.partnerKey} value={group.partnerKey}>
                        {group.partnerName}
                      </option>
                    ))}
                  </select>
                </div>

                {/* TINGKAT 2: TOMBOL PILIHAN BULAN (TENOR) */}
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2. Pilih Tenor Bulan
                  </div>
                  <div
                    className="grid grid-cols-3 sm:grid-cols-4 gap-1.5"
                    data-testid="payment-tenor-buttons"
                  >
                    {availableTenors.map((t: number) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={effectiveTenor === t}
                        onClick={() => {
                          const currentStillMatchesTenor =
                            bnplResolution.partnerPromoOptions.some(
                              (p) => p.id === selectedBnplProgramId && p.tenors.includes(t)
                            );
                          const resolved = resolveBnplSelection(
                            bnplProviders,
                            currentStillMatchesTenor
                              ? selectedBnplProgramId
                              : bnplResolution.activeGroup?.partnerKey ||
                                  selectedBnplProgramId,
                            t
                          );
                          updatePaymentCfg({
                            tenor: t,
                            selectedBnplId: resolved.selectedEntryId,
                            selectedBnplProgramId: resolved.selectedEntryId,
                          });
                        }}
                        className={`py-1.5 rounded-lg text-xs font-bold border transition ${
                          effectiveTenor === t
                            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                            : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-blue-400"
                        }`}
                      >
                        {t} Bln
                      </button>
                    ))}
                  </div>
                </div>

                {/* TINGKAT 3: PROGRAM BNPL AKTIF (TERFILTER BULAN) */}
                {bnplResolution.filteredPromoOptions.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <span>
                        3. Program BNPL Aktif • {effectiveTenor} Bln (
                        {bnplResolution.filteredPromoOptions.length} program)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {bnplResolution.filteredPromoOptions.map((opt) => {
                        const isSelectedOpt = opt.id === selectedBnplProgramId;
                        const optRate = Number(
                          opt.entry.Bunga_Bulanan_Pct ?? opt.entry.Bunga_Persen ?? 1.99
                        );
                        const optAdminLabel = formatBnplAdminLabel(opt.entry);
                        const optCashback = Number(opt.entry.Nominal_Diskon || 0);
                        const optMinTx = Number(opt.entry.Min_Transaksi || 0);
                        const meetsMinTx = optMinTx <= 0 || subtotal >= optMinTx;
                        const titleText =
                          String(
                            opt.entry.Nama_Promo ||
                              opt.entry.Benefit ||
                              "Program Reguler"
                          ).trim() || "Program Reguler";

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid="bnpl-promo-option"
                            data-program-id={opt.id}
                            aria-pressed={isSelectedOpt}
                            onClick={() => {
                              updatePaymentCfg({
                                selectedBnplId: opt.id,
                                selectedBnplProgramId: opt.id,
                                tenor: effectiveTenor,
                              });
                            }}
                            className={`w-full text-left p-2.5 rounded-xl border transition space-y-1 ${
                              isSelectedOpt
                                ? "bg-indigo-600/10 border-indigo-600 ring-1 ring-indigo-500/30"
                                : "bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                                {titleText}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 whitespace-nowrap ${
                                  optRate === 0
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                                }`}
                              >
                                {optRate === 0 ? "Bunga 0%" : `${optRate}%/bln`}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                              <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                Tenor {opt.tenors.join("/")} Bln
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {optAdminLabel}
                              </span>
                              {opt.entry.Kode_Voucher && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono whitespace-nowrap">
                                  {opt.entry.Kode_Voucher}
                                </span>
                              )}
                              {optCashback > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap">
                                  Cashback {formatIDR(optCashback)}
                                </span>
                              )}
                              {optMinTx > 0 && (
                                <span
                                  className={`px-1.5 py-0.5 rounded whitespace-nowrap ${
                                    meetsMinTx
                                      ? "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  }`}
                                >
                                  {meetsMinTx
                                    ? "Memenuhi Min."
                                    : `Min. ${formatIDR(optMinTx)}`}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedBnpl && (
                  <div
                    data-testid="bnpl-promo-detail"
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900 dark:text-white">
                        Detail Program: {bnplPromoTitle}
                      </span>
                      {selectedBnpl.Status_Promo && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                          {selectedBnpl.Status_Promo}
                        </span>
                      )}
                    </div>
                    {selectedBnpl.Benefit &&
                      String(selectedBnpl.Benefit).trim() !== bnplPromoTitle && (
                        <p className="text-slate-600 dark:text-slate-300 font-medium">
                          {selectedBnpl.Benefit}
                        </p>
                      )}
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                      <div className="flex justify-between gap-1">
                        <span className="text-slate-500">Bunga/bln:</span>
                        <strong className="tabular-nums text-slate-800 dark:text-slate-100">
                          {Number(
                            selectedBnpl.Bunga_Bulanan_Pct ??
                              selectedBnpl.Bunga_Persen ??
                              1.99
                          )}
                          %
                        </strong>
                      </div>
                      <div className="flex justify-between gap-1">
                        <span className="text-slate-500">Biaya Admin:</span>
                        <strong className="tabular-nums text-slate-800 dark:text-slate-100">
                          {formatBnplAdminLabel(selectedBnpl, {
                            includePrefix: false,
                            zeroLabel: "Bebas Admin",
                          })}
                        </strong>
                      </div>
                      <div className="flex justify-between gap-1">
                        <span className="text-slate-500">Tenor:</span>
                        <strong className="tabular-nums text-slate-800 dark:text-slate-100">
                          {Array.isArray(selectedBnpl.Tenor_Tersedia) &&
                          selectedBnpl.Tenor_Tersedia.length > 0
                            ? `${selectedBnpl.Tenor_Tersedia.join(", ")} Bln`
                            : `${availableTenors.join(", ")} Bln`}
                        </strong>
                      </div>
                      <div className="flex justify-between gap-1">
                        <span className="text-slate-500">Min. Transaksi:</span>
                        <strong className="tabular-nums text-slate-800 dark:text-slate-100">
                          {bnplMinTx > 0 ? formatIDR(bnplMinTx) : "Tidak ada"}
                        </strong>
                      </div>
                      {Number(selectedBnpl.Nominal_Diskon || 0) > 0 && (
                        <div className="flex justify-between gap-1 col-span-2">
                          <span className="text-slate-500">Diskon / Cashback:</span>
                          <strong
                            className={`tabular-nums ${
                              isBnplEligible
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {formatIDR(Number(selectedBnpl.Nominal_Diskon || 0))}
                            {!isBnplEligible
                              ? ` (Butuh min. ${formatIDR(bnplMinTx)})`
                              : " (Aktif)"}
                          </strong>
                        </div>
                      )}
                      {Number(selectedBnpl.Free_Cicilan || 0) > 0 && (
                        <div className="flex justify-between gap-1">
                          <span className="text-slate-500">Bebas Cicilan:</span>
                          <strong className="text-emerald-600 dark:text-emerald-400">
                            {selectedBnpl.Free_Cicilan}x
                          </strong>
                        </div>
                      )}
                      {selectedBnpl.Kode_Voucher && (
                        <div className="flex justify-between gap-1">
                          <span className="text-slate-500">Kode Voucher:</span>
                          <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                            {selectedBnpl.Kode_Voucher}
                          </strong>
                        </div>
                      )}
                    </div>
                    {selectedBnpl.Syarat_Ketentuan && (
                      <div className="pt-1 border-t border-slate-200 dark:border-slate-700 text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                        S&amp;K: {selectedBnpl.Syarat_Ketentuan}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {cfg.paymentMethod === "CC_0" && (
              <div
                className="grid grid-cols-4 gap-1.5"
                data-testid="payment-tenor-buttons"
              >
                {availableTenors.map((t: number) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updatePaymentCfg({ tenor: t })}
                    className={`py-1.5 rounded-lg text-xs font-bold border ${
                      effectiveTenor === t
                        ? "bg-blue-600 text-white border-blue-600"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {t} Bln
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Split DP Cash/Debit:</span>
              <input
                type="number"
                step={500000}
                value={cfg.splitDpCash || ""}
                placeholder="0"
                onChange={(e) =>
                  updatePaymentCfg({ splitDpCash: Number(e.target.value) })
                }
                className="w-32 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-right font-semibold"
              />
            </div>
          </div>
        </div>

        {/* ZONA 3: LAYAR KASIR MINI-ETP */}
        <div
          id="etp-cashier-panel"
          className="xl:col-span-3 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto bg-slate-900 text-white border border-slate-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-lg space-y-3 sm:space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-5 h-5 text-blue-400" />
              <h3 className="text-sm font-extrabold uppercase">
                {customerMode ? "3. Ringkasan Pembayaran" : "3. Layar Kasir ETP"}
              </h3>
            </div>
            {!customerMode && activeBatch && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  activeBatch.status === "Finish"
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-amber-500 text-slate-950"
                }`}
              >
                {activeBatch.status === "Finish" ? "FINISH • SIAP ETP" : "HOLD"}
              </span>
            )}
          </div>

          {!customerMode && activeBatch && (
            <div className="p-2.5 rounded-xl bg-white/5 border border-slate-800 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Batch / Staf:</span>
                <span className="font-bold text-blue-300">
                  Batch #{activeBatch.batchNumber} • {activeBatch.staffName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Member MAP:</span>
                <span className="font-mono font-bold text-emerald-300">
                  {activeBatch.memberMapPhone || "-"}
                </span>
              </div>
            </div>
          )}

          {/* Rincian Produk Terpilih & Item Diskon di depan nominal harga */}
          <div className="p-2.5 rounded-xl bg-white/5 border border-slate-800 space-y-2">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between gap-2">
              <span>Produk Terpilih &amp; Status Diskon</span>
              <span className="text-slate-300">
                {etpBreakdown.itemLabels.reduce((s, it) => s + it.qty, 0)} item
              </span>
            </div>

            {etpBreakdown.itemLabels.length === 0 && tradeInValue <= 0 ? (
              <div className="text-[11px] text-slate-500">
                Belum ada produk dipilih di keranjang.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
                {etpBreakdown.itemLabels.map((it) => {
                  const hasDiscount = it.discountAmount > 0 || it.discountNames.length > 0;
                  return (
                    <div
                      key={it.id}
                      className={`rounded-lg px-2 py-1.5 text-[11px] border ${
                        hasDiscount
                          ? "bg-emerald-500/10 border-emerald-500/35"
                          : "bg-slate-950/40 border-slate-800/80"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-bold uppercase text-slate-300">
                            {it.categoryLabel}
                          </span>
                          <span className="font-semibold text-slate-100 break-words">
                            {it.name}
                          </span>{" "}
                          <span className="font-mono font-bold text-blue-300">
                            x{it.qty}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-slate-200 shrink-0">
                          {formatIDR(it.lineTotal)}
                        </span>
                      </div>
                      {hasDiscount && (
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] font-bold text-emerald-300">
                          <span className="truncate">
                            Diskon Item ({it.discountNames.join(", ") || "Promo Aktif"})
                          </span>
                          <span className="font-mono shrink-0">
                            -{formatIDR(it.discountAmount)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
                {tradeInValue > 0 && (
                  <div className="rounded-lg px-2 py-1.5 text-[11px] border bg-emerald-500/10 border-emerald-500/35 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-[9px] font-bold uppercase text-emerald-300">
                        Trade-In
                      </span>
                      <span className="font-semibold text-emerald-100">
                        {tradeInDisplayName || "Unit Lama"} (
                        {isManualTradeInActive ? "Harga Manual" : `Grade ${cfg.tradeInGrade}`})
                      </span>
                    </div>
                    <span className="font-mono font-bold text-emerald-300 shrink-0">
                      -{formatIDR(tradeInValue)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Promo Berjalan Otomatis Terdeteksi (Maks. 1 Promo per Transaksi) */}
          {promoEval.matches.length > 0 ? (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 space-y-1.5">
              <div className="text-[11px] font-extrabold text-emerald-300 flex items-center justify-between gap-2">
                <span>Promo Berjalan Aktif ({promoEval.matches.length})</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span>-{formatIDR(promoDiscount)}</span>
                  <button
                    type="button"
                    data-testid="etp-hapus-promo-btn"
                    onClick={() => updatePaymentCfg({ promoDisabled: true })}
                    aria-label="Hapus Promo"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-[10px] font-bold text-rose-200 transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Hapus Promo</span>
                  </button>
                </div>
              </div>
              <div className="space-y-0.5 text-[10px] text-emerald-100">
                {promoEval.matches.map((m, i) => (
                  <div key={`${m.promo.id}-${i}`} className="flex justify-between gap-2">
                    <span className="truncate">
                      • {m.promo.title}
                      {m.matchedItemName ? ` (${m.matchedItemName})` : ""}
                    </span>
                    <span className="font-mono shrink-0">-{formatIDR(m.discountAmount)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : cfg.promoDisabled && rawPromoEval.matches.length > 0 ? (
            <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-300 truncate">
                Promo Berjalan dihapus untuk transaksi ini.
              </span>
              <button
                type="button"
                data-testid="etp-pulihkan-promo-btn"
                onClick={() => updatePaymentCfg({ promoDisabled: false })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-[10px] font-bold text-emerald-300 shrink-0 transition"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Aktifkan Promo</span>
              </button>
            </div>
          ) : null}

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 text-slate-300">
              <span className="font-semibold text-slate-300">Subtotal</span>
              <span className="font-mono font-semibold shrink-0">{formatIDR(subtotal)}</span>
            </div>
            {promoDiscount > 0 && (
              <div className="flex items-start justify-between gap-2 text-emerald-300 font-semibold">
                <div className="min-w-0">
                  <div>Promo Berjalan ({promoEval.matches.length})</div>
                  {etpBreakdown.discountedItemLabels.length > 0 && (
                    <div className="text-[10px] font-normal text-emerald-200/85 leading-snug">
                      Item didiskon:{" "}
                      {etpBreakdown.discountedItemLabels
                        .map((d) => `${d.name} (x${d.qty})`)
                        .join(", ")}
                    </div>
                  )}
                </div>
                <span className="font-mono shrink-0">-{formatIDR(promoDiscount)}</span>
              </div>
            )}
            {tradeInValue > 0 && (
              <div className="flex items-start justify-between gap-2 text-emerald-400">
                <div className="min-w-0">
                  <div>
                    Trade-In ({isManualTradeInActive ? "Harga Manual" : `Grade ${cfg.tradeInGrade}`})
                  </div>
                  {tradeInDisplayName && (
                    <div className="text-[10px] text-emerald-300/80 leading-snug">
                      {tradeInDisplayName}
                    </div>
                  )}
                </div>
                <span className="font-mono shrink-0">-{formatIDR(tradeInValue)}</span>
              </div>
            )}
            {bankDiscount > 0 && (
              <div className="flex justify-between text-blue-400">
                <span>
                  Promo Bank{selectedBank?.Nama_Bank ? ` (${selectedBank.Nama_Bank})` : ""}
                </span>
                <span className="font-mono">-{formatIDR(bankDiscount)}</span>
              </div>
            )}
            {bnplCashback > 0 && (
              <div className="flex justify-between text-indigo-300">
                <span className="truncate pr-2">
                  Promo BNPL ({bnplPromoTitle})
                </span>
                <span className="font-mono shrink-0">-{formatIDR(bnplCashback)}</span>
              </div>
            )}
            {cfg.voucherAmount > 0 && (
              <div className="flex justify-between text-amber-400">
                <span>Voucher</span>
                <span className="font-mono">-{formatIDR(cfg.voucherAmount)}</span>
              </div>
            )}
            {cfg.mapclubPoints > 0 && (
              <div className="flex justify-between text-purple-400">
                <span>MAPCLUB</span>
                <span className="font-mono">-{formatIDR(cfg.mapclubPoints)}</span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-800 flex justify-between items-baseline gap-2">
              <span className="font-bold">Total Net</span>
              <span className="text-lg font-extrabold text-emerald-400 shrink-0 tabular-nums">
                {formatIDR(netPayable)}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-600/20 border border-blue-500/40 space-y-0.5">
            <div className="text-[11px] text-blue-300">
              {cfg.paymentMethod === "FULL"
                ? "Full Payment"
                : cfg.paymentMethod === "BNPL" && selectedBnpl
                ? `${bnplPromoLabel} • ${effectiveTenor} Bln`
                : `Cicilan ${effectiveTenor} Bulan`}
            </div>
            <div className="text-xl font-black tabular-nums">
              {formatIDR(monthlyInstallment)}
              {cfg.paymentMethod !== "FULL" ? "/bln" : ""}
            </div>
          </div>

          <div className="space-y-2">
            {!customerMode && activeBatch && (
              <button
                type="button"
                onClick={() => {
                  if (hasPendingManualCommitRef.current) {
                    flushManualTradeInDraft(currentBatchId);
                  }
                  onSetBatchStatus(
                    activeBatch.id,
                    activeBatch.status === "Hold" ? "Finish" : "Hold"
                  );
                }}
                className={`w-full py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                  activeBatch.status === "Hold"
                    ? "bg-blue-600 hover:bg-blue-500 text-white"
                    : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30"
                }`}
              >
                {activeBatch.status === "Hold" ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Tandai Finish (Siap ETP)
                  </>
                ) : (
                  <>
                    <PauseCircle className="w-4 h-4" /> Kembalikan ke Hold
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyEtpSummary}
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2"
            >
              {copiedSummary ? (
                <>
                  <Check className="w-4 h-4" /> Tersalin!
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />{" "}
                  {customerMode ? "Salin Ringkasan" : "Salin Ringkasan ETP"}
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Tablet & Mobile Sticky Summary + Aksi Cepat Kasir ETP */}
      <div
        data-testid="mobile-etp-sticky-bar"
        className="xl:hidden sticky bottom-14 md:bottom-2 z-30 rounded-xl sm:rounded-2xl bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/80 shadow-xl px-3 py-2.5 sm:px-4 sm:py-3 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span>{customerMode ? "Total Bayar" : "Total Net ETP"}</span>
            {!customerMode && activeBatch && (
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                  activeBatch.status === "Finish"
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-amber-500 text-slate-950"
                }`}
              >
                {activeBatch.status === "Finish" ? "FINISH" : "HOLD"}
              </span>
            )}
          </div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-sm sm:text-base font-extrabold text-emerald-400 tabular-nums">
              {formatIDR(netPayable)}
            </span>
            <span className="text-[11px] font-semibold text-blue-300 tabular-nums">
              {cfg.paymentMethod === "FULL"
                ? "• Full Payment"
                : `• ${formatIDR(monthlyInstallment)}/bln (${effectiveTenor}x)`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={() => {
              document.getElementById("etp-cashier-panel")?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              });
            }}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-100 transition whitespace-nowrap"
          >
            {customerMode ? "Ringkasan" : "Layar ETP"}
          </button>
          {!customerMode && activeBatch && (
            <button
              type="button"
              onClick={() => {
                if (hasPendingManualCommitRef.current) {
                  flushManualTradeInDraft(currentBatchId);
                }
                onSetBatchStatus(
                  activeBatch.id,
                  activeBatch.status === "Hold" ? "Finish" : "Hold"
                );
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition whitespace-nowrap ${
                activeBatch.status === "Hold"
                  ? "bg-blue-600 hover:bg-blue-500 text-white"
                  : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
              }`}
            >
              {activeBatch.status === "Hold" ? "Finish" : "Hold"}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyEtpSummary}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold transition whitespace-nowrap"
          >
            {copiedSummary ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedSummary ? "Tersalin" : customerMode ? "Salin" : "Salin ETP"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
