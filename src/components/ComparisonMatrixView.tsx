"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
const ProductAdvantages=dynamic(()=>import("./ProductAdvantages"),{ssr:false});
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Headphones,
  Layers,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react";
import { LOB_APPLE_DEVICES, LobDeviceSpec } from "../data/lobDevices";
import {
  classifyDeviceEligibility,
  cleanUpgradeModelGroupName,
  extractVariantColorAndStorage,
  formatSimplifiedVariantLabel,
  normalizeAppleLob,
  type FocusedDeviceContext,
} from "@/lib/deviceCatalogRules";
import { buildEssentialBundlingPlan } from "@/lib/essentialBundling";
import { detectPwpPromoForAccessory } from "@/lib/promoEngine";
import { lookupSohQty, normalizeSkuKey } from "@/lib/storeOperations";
import type { ActivePromoRule, LobDevice } from "@/types/ascg";
import type { AddableCartItem } from "@/lib/batchCart";
import {
  type ComparisonSpecDevice,
  compareDeviceModelsDescending,
  formatBaselineDeviceTypeLabel,
  mapLobDeviceToComparisonSpec,
  normalizeBaselineDedupKey,
  resolveFallbackSpecsByLob,
  sanitizeComparisonSpecText,
} from "@/lib/comparisonBaseline";
import {
  type ComparisonBaselineMode,
  type ComparisonLobCategory,
  type PersistedComparisonState,
  buildBaselineSelectionPool,
  calculateVariantBundleSummary,
  changeComparisonLob,
  createInitialComparisonState,
  formatStoragePriceCompact,
  getModalStorageOptionsWithPrice,
  isExcludedActiveBaselineModel,
  resetComparisonState,
  selectComparisonBaselineModel,
  selectComparisonTargetModel,
  switchComparisonBaselineMode,
} from "@/lib/comparisonState";
import {
  getSohReadyVariantsForModel,
  groupActiveUpgradeModels,
  isExcludedCatalogStatus,
  resolveActiveColorAndStorageSelection,
} from "@/lib/upgradeRecommendation";

interface ComparisonMatrixViewProps {
  customDevices?: any[];
  lobDevices?: LobDevice[];
  accessories?: any[];
  qoalaTiers?: any[];
  activePromos?: ActivePromoRule[];
  isCartLocked?: boolean;
  sohQtyBySku?: Map<string, number>;
  customerMode?: boolean;
  comparisonState?: PersistedComparisonState;
  onComparisonStateChange?: React.Dispatch<React.SetStateAction<PersistedComparisonState>>;
  onResetComparison?: () => void;
  onAddToCart?: (item: {
    sku: string;
    name: string;
    category: string;
    price: number;
    qty: number;
  }) => void;
  onAddBundleToCart?: (items: AddableCartItem[]) => void;
  onFocusedDeviceChange?: (ctx: FocusedDeviceContext | null) => void;
  onNavigateToCompatibleAccessories?: (ctx: FocusedDeviceContext) => void;
}

type ComparisonDeviceSpec = ComparisonSpecDevice;

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(val) || 0);

const normalizeModelKey = (name: string) =>
  String(name || "")
    .toLowerCase()
    .replace(/\b(base|standard|regular)\b/g, "")
    .replace(/\(\d+\s*(gb|tb)\)/gi, "")
    .replace(/\b\d+\s*(gb|tb)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

const normalizeStorageKey = (storage: string, fallbackName = "") => {
  const combined = `${storage || ""} ${fallbackName || ""}`;
  const m = combined.match(/\b(\d+\s*(?:gb|tb|mm))\b/i);
  return m ? m[1].replace(/\s+/g, "").toLowerCase() : String(storage || "").toLowerCase().trim();
};

const COLOR_SWATCH_CLASSES: Array<[RegExp, string]> = [
  [/black|obsidian|graphite/i, "bg-zinc-900 border-zinc-600"],
  [/white|starlight|cloud/i, "bg-stone-100 border-zinc-300"],
  [/silver|natural/i, "bg-zinc-300 border-zinc-400"],
  [/space\s*gr[ae]y|slate/i, "bg-zinc-500 border-zinc-600"],
  [/desert|gold|sand|cream/i, "bg-amber-200 border-amber-400"],
  [/cosmic\s*orange|orange|coral/i, "bg-orange-500 border-orange-600"],
  [/burgundy|red/i, "bg-rose-800 border-rose-950"],
  [/glacier|sky\s*blue|mist\s*blue/i, "bg-sky-200 border-sky-400"],
  [/deep\s*blue|ultramarine|indigo|night\s*sky|blue|cobalt/i, "bg-blue-700 border-blue-900"],
  [/teal|dark\s*teal/i, "bg-teal-600 border-teal-800"],
  [/green|sage/i, "bg-emerald-500 border-emerald-700"],
  [/pink|blush|rose/i, "bg-pink-300 border-pink-400"],
  [/purple|lavender/i, "bg-purple-400 border-purple-600"],
  [/yellow|citrus/i, "bg-yellow-300 border-yellow-500"],
  [/midnight/i, "bg-slate-800 border-slate-950"],
];

function getColorSwatchClass(colorName: string): string {
  for (const [re, cls] of COLOR_SWATCH_CLASSES) {
    if (re.test(colorName)) return cls;
  }
  return "bg-zinc-400 border-zinc-500";
}

// Daftar lengkap Baseline Apple Devices (Seri Lama per LOB, bersih per tipe perangkat tanpa warna/storage)
const EXTRA_LEGACY_DEVICES: LobDeviceSpec[] = [
  // iPhone Baseline: Maksimal iPhone 14 Series ke bawah
  { id: "leg-ip14pm", sku: "LEG-IP14PM", lob: "iPhone", model: "iPhone 14 Pro Max", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A16 Bionic", chipScore: 76, display: '6.7" Super Retina XDR', refreshRate: "120Hz ProMotion", camera: "48MP Pro RAW Triple", battery: "Hingga 29 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14p", sku: "LEG-IP14P", lob: "iPhone", model: "iPhone 14 Pro", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A16 Bionic", chipScore: 75, display: '6.1" Super Retina XDR', refreshRate: "120Hz ProMotion", camera: "48MP Pro RAW Triple", battery: "Hingga 23 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14plus", sku: "LEG-IP14PLUS", lob: "iPhone", model: "iPhone 14 Plus", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 68, display: '6.7" Super Retina XDR', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 26 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14", sku: "LEG-IP14", lob: "iPhone", model: "iPhone 14", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 67, display: '6.1" Super Retina XDR', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 20 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13pm", sku: "LEG-IP13PM", lob: "iPhone", model: "iPhone 13 Pro Max", variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A15 Bionic", chipScore: 66, display: '6.7" Super Retina XDR', refreshRate: "120Hz ProMotion", camera: "12MP Pro Triple", battery: "Hingga 28 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13p", sku: "LEG-IP13P", lob: "iPhone", model: "iPhone 13 Pro", variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A15 Bionic", chipScore: 65, display: '6.1" Super Retina XDR', refreshRate: "120Hz ProMotion", camera: "12MP Pro Triple", battery: "Hingga 22 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13", sku: "LEG-IP13", lob: "iPhone", model: "iPhone 13", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 62, display: '6.1" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 19 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13mini", sku: "LEG-IP13MINI", lob: "iPhone", model: "iPhone 13 mini", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 61, display: '5.4" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipse3", sku: "LEG-IPSE3", lob: "iPhone", model: "iPhone SE (Gen 3)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 60, display: '4.7" Retina HD LCD', refreshRate: "60Hz", camera: "12MP Single Camera", battery: "Hingga 15 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip12pm", sku: "LEG-IP12PM", lob: "iPhone", model: "iPhone 12 Pro Max", variant: "Legacy", year: 2020, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A14 Bionic", chipScore: 57, display: '6.7" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Triple + LiDAR", battery: "Hingga 20 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip12pro", sku: "LEG-IP12PRO", lob: "iPhone", model: "iPhone 12 Pro", variant: "Legacy", year: 2020, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A14 Bionic", chipScore: 56, display: '6.1" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Triple + LiDAR", battery: "Hingga 17 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip12", sku: "LEG-IP12", lob: "iPhone", model: "iPhone 12", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "A14 Bionic", chipScore: 54, display: '6.1" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip12mini", sku: "LEG-IP12MINI", lob: "iPhone", model: "iPhone 12 mini", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "A14 Bionic", chipScore: 53, display: '5.4" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 15 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip11pm", sku: "LEG-IP11PM", lob: "iPhone", model: "iPhone 11 Pro Max", variant: "Legacy", year: 2019, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A13 Bionic", chipScore: 49, display: '6.5" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Triple Camera", battery: "Hingga 20 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip11pro", sku: "LEG-IP11PRO", lob: "iPhone", model: "iPhone 11 Pro", variant: "Legacy", year: 2019, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A13 Bionic", chipScore: 48, display: '5.8" Super Retina XDR OLED', refreshRate: "60Hz", camera: "12MP Triple Camera", battery: "Hingga 18 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip11", sku: "LEG-IP11", lob: "iPhone", model: "iPhone 11", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "A13 Bionic", chipScore: 46, display: '6.1" Liquid Retina LCD', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipse2", sku: "LEG-IPSE2", lob: "iPhone", model: "iPhone SE (Gen 2)", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "A13 Bionic", chipScore: 45, display: '4.7" Retina HD LCD', refreshRate: "60Hz", camera: "12MP Single Camera", battery: "Hingga 13 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipxsm", sku: "LEG-IPXSM", lob: "iPhone", model: "iPhone XS Max", variant: "Legacy", year: 2018, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A12 Bionic", chipScore: 42, display: '6.5" Super Retina OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 15 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipxs", sku: "LEG-IPXS", lob: "iPhone", model: "iPhone XS", variant: "Legacy", year: 2018, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A12 Bionic", chipScore: 41, display: '5.8" Super Retina OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 14 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipxr", sku: "LEG-IPXR", lob: "iPhone", model: "iPhone XR", variant: "Legacy", year: 2018, isActive: false, segment: "Base/Entry", price: 0, chip: "A12 Bionic", chipScore: 40, display: '6.1" Liquid Retina LCD', refreshRate: "60Hz", camera: "12MP Single Camera", battery: "Hingga 16 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipx", sku: "LEG-IPX", lob: "iPhone", model: "iPhone X", variant: "Legacy", year: 2017, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A11 Bionic", chipScore: 36, display: '5.8" Super Retina OLED', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 13 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip8plus", sku: "LEG-IP8PLUS", lob: "iPhone", model: "iPhone 8 Plus", variant: "Legacy", year: 2017, isActive: false, segment: "Base/Entry", price: 0, chip: "A11 Bionic", chipScore: 35, display: '5.5" Retina HD LCD', refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 14 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip8", sku: "LEG-IP8", lob: "iPhone", model: "iPhone 8", variant: "Legacy", year: 2017, isActive: false, segment: "Base/Entry", price: 0, chip: "A11 Bionic", chipScore: 34, display: '4.7" Retina HD LCD', refreshRate: "60Hz", camera: "12MP Single Camera", battery: "Hingga 13 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },

  // iPad Baseline: Pro M4 & bawah, Air M2 & bawah, Gen 10 & bawah, mini 6 & bawah
  { id: "leg-ipadpro13-m4", sku: "LEG-IPADPRO13-M4", lob: "iPad", model: 'iPad Pro 13" (M4)', variant: "Legacy", year: 2024, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M4", chipScore: 90, display: '13" Ultra Retina Tandem OLED', refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadpro11-m4", sku: "LEG-IPADPRO11-M4", lob: "iPad", model: 'iPad Pro 11" (M4)', variant: "Legacy", year: 2024, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M4", chipScore: 89, display: '11" Ultra Retina Tandem OLED', refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadpro129-m2", sku: "LEG-IPADPRO129-M2", lob: "iPad", model: 'iPad Pro 12.9" (M2)', variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M2", chipScore: 82, display: '12.9" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadpro11-m2", sku: "LEG-IPADPRO11-M2", lob: "iPad", model: 'iPad Pro 11" (M2)', variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M2", chipScore: 81, display: '11" Liquid Retina', refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadair13-m2", sku: "LEG-IPADAIR13-M2", lob: "iPad", model: 'iPad Air 13" (M2)', variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M2", chipScore: 78, display: '13" Liquid Retina', refreshRate: "60Hz", camera: "12MP Landscape Wide", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadair11-m2", sku: "LEG-IPADAIR11-M2", lob: "iPad", model: 'iPad Air 11" (M2)', variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M2", chipScore: 77, display: '11" Liquid Retina', refreshRate: "60Hz", camera: "12MP Landscape Wide", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadpro129-m1", sku: "LEG-IPADPRO129-M1", lob: "iPad", model: 'iPad Pro 12.9" (M1)', variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M1", chipScore: 75, display: '12.9" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadpro11-m1", sku: "LEG-IPADPRO11-M1", lob: "iPad", model: 'iPad Pro 11" (M1)', variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M1", chipScore: 74, display: '11" Liquid Retina', refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadair109-m1", sku: "LEG-IPADAIR109-M1", lob: "iPad", model: 'iPad Air 10.9" (M1)', variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M1", chipScore: 72, display: '10.9" Liquid Retina', refreshRate: "60Hz", camera: "12MP Wide", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadmini6", sku: "LEG-IPADMINI6", lob: "iPad", model: "iPad mini (Gen 6)", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 66, display: '8.3" Liquid Retina', refreshRate: "60Hz", camera: "12MP Wide", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipad10", sku: "LEG-IPAD10", lob: "iPad", model: "iPad (Gen 10)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A14 Bionic", chipScore: 62, display: '10.9" Liquid Retina', refreshRate: "60Hz", camera: "12MP Landscape", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipad9", sku: "LEG-IPAD9", lob: "iPad", model: "iPad (Gen 9)", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A13 Bionic", chipScore: 52, display: '10.2" Retina Display', refreshRate: "60Hz", camera: "8MP Back / 12MP Front", battery: "Hingga 10 jam", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipad8", sku: "LEG-IPAD8", lob: "iPad", model: "iPad (Gen 8)", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "A12 Bionic", chipScore: 46, display: '10.2" Retina Display', refreshRate: "60Hz", camera: "8MP Wide", battery: "Hingga 10 jam", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipadmini5", sku: "LEG-IPADMINI5", lob: "iPad", model: "iPad mini (Gen 5)", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "A12 Bionic", chipScore: 45, display: '7.9" Retina Display', refreshRate: "60Hz", camera: "8MP Wide", battery: "Hingga 10 jam", port: "Lightning", appleIntelligence: false, keyHighlights: [] },

  // MacBook Baseline: Chip M3 ke bawah
  { id: "leg-mbp16-m3max", sku: "LEG-MBP16-M3MAX", lob: "MacBook", model: 'MacBook Pro 16" (M3 Max)', variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M3 Max", chipScore: 89, display: '16.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 22 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp16-m3pro", sku: "LEG-MBP16-M3PRO", lob: "MacBook", model: 'MacBook Pro 16" (M3 Pro)', variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M3 Pro", chipScore: 87, display: '16.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 22 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp14-m3pro", sku: "LEG-MBP14-M3PRO", lob: "MacBook", model: 'MacBook Pro 14" (M3 Pro)', variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M3 Pro", chipScore: 86, display: '14.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp14-m3", sku: "LEG-MBP14-M3", lob: "MacBook", model: 'MacBook Pro 14" (M3)', variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M3", chipScore: 84, display: '14.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 22 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba15-m3", sku: "LEG-MBA15-M3", lob: "MacBook", model: 'MacBook Air 15" (M3)', variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M3", chipScore: 83, display: '15.3" Liquid Retina', refreshRate: "60Hz", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba13-m3", sku: "LEG-MBA13-M3", lob: "MacBook", model: 'MacBook Air 13" (M3)', variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M3", chipScore: 82, display: '13.6" Liquid Retina', refreshRate: "60Hz", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp16-m2pro", sku: "LEG-MBP16-M2PRO", lob: "MacBook", model: 'MacBook Pro 16" (M2 Pro)', variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M2 Pro", chipScore: 80, display: '16.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 22 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp14-m2pro", sku: "LEG-MBP14-M2PRO", lob: "MacBook", model: 'MacBook Pro 14" (M2 Pro)', variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M2 Pro", chipScore: 79, display: '14.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba15-m2", sku: "LEG-MBA15-M2", lob: "MacBook", model: 'MacBook Air 15" (M2)', variant: "Legacy", year: 2023, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M2", chipScore: 77, display: '15.3" Liquid Retina', refreshRate: "60Hz", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp13-m2", sku: "LEG-MBP13-M2", lob: "MacBook", model: 'MacBook Pro 13" (M2)', variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M2", chipScore: 76, display: '13.3" Retina Display', refreshRate: "60Hz", camera: "720p FaceTime HD", battery: "Hingga 20 jam", port: "2x Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba13-m2", sku: "LEG-MBA13-M2", lob: "MacBook", model: 'MacBook Air 13" (M2)', variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M2", chipScore: 75, display: '13.6" Liquid Retina', refreshRate: "60Hz", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp14-m1pro", sku: "LEG-MBP14-M1PRO", lob: "MacBook", model: 'MacBook Pro 14" (M1 Pro)', variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M1 Pro", chipScore: 74, display: '14.2" Liquid Retina XDR', refreshRate: "120Hz ProMotion", camera: "1080p FaceTime HD", battery: "Hingga 17 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp13-m1", sku: "LEG-MBP13-M1", lob: "MacBook", model: 'MacBook Pro 13" (M1)', variant: "Legacy", year: 2020, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M1", chipScore: 71, display: '13.3" Retina Display', refreshRate: "60Hz", camera: "720p FaceTime HD", battery: "Hingga 20 jam", port: "2x Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba-m1", sku: "LEG-MBA-M1", lob: "MacBook", model: 'MacBook Air 13" (M1)', variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M1", chipScore: 70, display: '13.3" Retina Display', refreshRate: "60Hz", camera: "720p FaceTime HD", battery: "Hingga 18 jam", port: "2x Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mac-intel", sku: "LEG-MAC-INTEL", lob: "MacBook", model: "MacBook Air / Pro (Intel Core i5 / i7)", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "Intel Core i5 / i7", chipScore: 38, display: '13.3" / 16" Retina', refreshRate: "60Hz", camera: "720p HD", battery: "Hingga 10–11 jam", port: "USB-C Thunderbolt 3", appleIntelligence: false, keyHighlights: [] },

  // Apple Watch Baseline: Seri di bawah generasi aktif (Series 10 -> Ultra 2 -> Series 9 -> Ultra 1 -> Series 8 -> SE 2 -> Series 7 -> Series 6 -> SE 1 -> Series 5 -> Series 4)
  { id: "leg-aw-s10", sku: "LEG-AW-S10", lob: "Apple Watch", model: "Apple Watch Series 10", variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "S10 SiP", chipScore: 80, display: "Wide-Angle Always-On OLED", refreshRate: "LTPO OLED", camera: "EKG & Sensor Suhu", battery: "Hingga 18 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-u2", sku: "LEG-AW-U2", lob: "Apple Watch", model: "Apple Watch Ultra 2", variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "S9 SiP", chipScore: 84, display: "49mm Titanium 3000 nits", refreshRate: "LTPO OLED", camera: "Dual-Freq GPS + Depth", battery: "Hingga 36 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s9", sku: "LEG-AW-S9", lob: "Apple Watch", model: "Apple Watch Series 9", variant: "Legacy", year: 2023, isActive: false, segment: "Base/Entry", price: 0, chip: "S9 SiP (Double Tap)", chipScore: 76, display: "Always-On Retina 2000 nits", refreshRate: "LTPO OLED", camera: "Sensor Oksigen & EKG", battery: "Hingga 18 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-u1", sku: "LEG-AW-U1", lob: "Apple Watch", model: "Apple Watch Ultra (Gen 1)", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "S8 SiP", chipScore: 72, display: "49mm Titanium 2000 nits", refreshRate: "LTPO OLED", camera: "Dual-Freq GPS + Depth", battery: "Hingga 36 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s8", sku: "LEG-AW-S8", lob: "Apple Watch", model: "Apple Watch Series 8", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "S8 SiP", chipScore: 68, display: "Always-On Retina 1000 nits", refreshRate: "LTPO OLED", camera: "Sensor Suhu & EKG", battery: "Hingga 18 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-se2", sku: "LEG-AW-SE2", lob: "Apple Watch", model: "Apple Watch SE (Gen 2)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "S8 SiP", chipScore: 64, display: "Retina LTPO 1000 nits", refreshRate: "60Hz", camera: "Deteksi Jatuh & Tabrakan", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s7", sku: "LEG-AW-S7", lob: "Apple Watch", model: "Apple Watch Series 7", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "S7 SiP", chipScore: 60, display: "Always-On Retina OLED", refreshRate: "LTPO OLED", camera: "Sensor Oksigen & EKG", battery: "Hingga 18 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s6", sku: "LEG-AW-S6", lob: "Apple Watch", model: "Apple Watch Series 6", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "S6 SiP", chipScore: 54, display: "Always-On Retina OLED", refreshRate: "LTPO OLED", camera: "Sensor Oksigen & EKG", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-se1", sku: "LEG-AW-SE1", lob: "Apple Watch", model: "Apple Watch SE (Gen 1)", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "S5 SiP", chipScore: 50, display: "Retina LTPO OLED", refreshRate: "60Hz", camera: "Monitor Detak Jantung", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s5", sku: "LEG-AW-S5", lob: "Apple Watch", model: "Apple Watch Series 5", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "S5 SiP", chipScore: 46, display: "Always-On Retina OLED", refreshRate: "LTPO OLED", camera: "Kompas & Detak Jantung", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s4", sku: "LEG-AW-S4", lob: "Apple Watch", model: "Apple Watch Series 4", variant: "Legacy", year: 2018, isActive: false, segment: "Base/Entry", price: 0, chip: "S4 SiP", chipScore: 42, display: "Retina OLED", refreshRate: "60Hz", camera: "Monitor Detak Jantung", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },

  // AirPods Baseline: Pro 2 -> 3 -> Max Gen 1 -> Pro 1 -> 2 -> 1
  { id: "leg-ap-pro2", sku: "LEG-AP-PRO2", lob: "AirPods", model: "AirPods Pro (Gen 2)", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple H2 Chip", chipScore: 80, display: "In-Ear Silicone Tips", refreshRate: "Adaptive EQ", camera: "2x Active Noise Cancellation", battery: "Hingga 6 jam (30j dengan case)", port: "Lightning / USB-C", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-3", sku: "LEG-AP-3", lob: "AirPods", model: "AirPods (Gen 3)", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple H1 Chip", chipScore: 66, display: "Open-Ear Contoured", refreshRate: "Adaptive EQ", camera: "Personalized Spatial Audio", battery: "Hingga 6 jam (30j dengan case)", port: "Lightning / MagSafe", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-max1", sku: "LEG-AP-MAX1", lob: "AirPods", model: "AirPods Max (Gen 1)", variant: "Legacy", year: 2020, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Dual Apple H1 Chip", chipScore: 74, display: "Over-Ear Mesh Canopy", refreshRate: "Computational Audio", camera: "Active Noise Cancellation", battery: "Hingga 20 jam", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-pro1", sku: "LEG-AP-PRO1", lob: "AirPods", model: "AirPods Pro (Gen 1)", variant: "Legacy", year: 2019, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple H1 Chip", chipScore: 64, display: "In-Ear Silicone Tips", refreshRate: "Adaptive EQ", camera: "Active Noise Cancellation", battery: "Hingga 4.5 jam (24j dengan case)", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-2", sku: "LEG-AP-2", lob: "AirPods", model: "AirPods (Gen 2)", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple H1 Chip", chipScore: 54, display: "Classic Stem Design", refreshRate: "Standard Audio", camera: "Dual Beamforming Mics", battery: "Hingga 5 jam (24j dengan case)", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-1", sku: "LEG-AP-1", lob: "AirPods", model: "AirPods (Gen 1)", variant: "Legacy", year: 2016, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple W1 Chip", chipScore: 44, display: "Classic Stem Design", refreshRate: "Standard Audio", camera: "Optical Sensor & Motion", battery: "Hingga 5 jam (24j dengan case)", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
];

// Model aktif AirPods: AirPods 4 Series, AirPods 5 Series, AirPods Pro 3, AirPods Max (Gen 2)
const FALLBACK_ACTIVE_AIRPODS: LobDeviceSpec[] = [
  {
    id: "act-ap4",
    sku: "APPMXP63ID/A",
    lob: "AirPods",
    model: "AirPods 4",
    variant: "Standard USB-C",
    year: 2024,
    isActive: true,
    segment: "Base/Entry",
    price: 2499000,
    promoPrice: 2249000,
    chip: "Apple H2 Chip",
    chipScore: 86,
    display: "Open-Ear Desain Baru",
    refreshRate: "Adaptive EQ",
    camera: "Personalized Spatial Audio + Voice Isolation",
    battery: "Hingga 30 jam total (dengan case)",
    port: "USB-C",
    appleIntelligence: false,
    keyHighlights: [
      "Chip Apple H2 menghadirkan kualitas suara & kejernihan panggilan jauh lebih jernih",
      "Mendukung Personalized Spatial Audio & pengisian daya USB-C universal",
    ],
  },
  {
    id: "act-ap4-anc",
    sku: "APPMXP93ZA/A",
    lob: "AirPods",
    model: "AirPods 4 with Active Noise Cancellation",
    variant: "ANC Wireless",
    year: 2024,
    isActive: true,
    segment: "Base/Entry",
    price: 3499000,
    promoPrice: 3199000,
    chip: "Apple H2 Chip",
    chipScore: 89,
    display: "Open-Ear + Speaker Case Find My",
    refreshRate: "Adaptive Audio",
    camera: "Active Noise Cancellation + Transparency Mode",
    battery: "Hingga 30 jam total + Wireless Charging",
    port: "USB-C + MagSafe / Qi",
    appleIntelligence: false,
    keyHighlights: [
      "AirPods open-ear pertama dengan Active Noise Cancellation & Adaptive Audio",
      "Case mendukung USB-C, pengisian nirkabel, dan speaker Find My",
    ],
  },
  {
    id: "act-ap5",
    sku: "APP-AP5-STD",
    lob: "AirPods",
    model: "AirPods 5",
    variant: "Standard",
    year: 2026,
    isActive: true,
    segment: "Base/Entry",
    price: 2679000,
    promoPrice: 2679000,
    chip: "Apple H2/H3 Audio",
    chipScore: 92,
    display: "Open-Ear Ergonomis",
    refreshRate: "Adaptive Audio",
    camera: "Voice Isolation + Spatial Audio Generasi Baru",
    battery: "Hingga 30+ jam total",
    port: "USB-C",
    appleIntelligence: false,
    keyHighlights: [
      "Generasi terbaru AirPods 5 Series dengan efisiensi daya & kejernihan mikrofon ditingkatkan",
      "Integrasi perpindahan perangkat otomatis antar iPhone, iPad, dan MacBook",
    ],
  },
  {
    id: "act-ap5-wc",
    sku: "APP-AP5-WC",
    lob: "AirPods",
    model: "AirPods 5 (Wireless Charging)",
    variant: "ANC + Wireless Case",
    year: 2026,
    isActive: true,
    segment: "Base/Entry",
    price: 3059000,
    promoPrice: 3059000,
    chip: "Apple H2/H3 Audio",
    chipScore: 93,
    display: "Open-Ear + Find My Case",
    refreshRate: "Adaptive Audio",
    camera: "Active Noise Cancellation + Conversation Awareness",
    battery: "Hingga 30+ jam total + Qi2 / Watch Charger",
    port: "USB-C + Wireless",
    appleIntelligence: false,
    keyHighlights: [
      "Peredam bising aktif pada desain nyaman + pengisian daya nirkabel universal",
      "Speaker Precision Finding pada case untuk pelacakan cepat",
    ],
  },
  {
    id: "act-ap-pro3",
    sku: "APPMFHP4ZA/A",
    lob: "AirPods",
    model: "AirPods Pro 3",
    variant: "USB-C + MagSafe",
    year: 2026,
    isActive: true,
    segment: "Pro/Flagship",
    price: 4899000,
    promoPrice: 4899000,
    chip: "Apple H3 Chip",
    chipScore: 98,
    display: "In-Ear Silicone + U2 Find My",
    refreshRate: "Adaptive Pro Audio",
    camera: "2x Pro ANC + Sensor Detak Jantung + Hearing Health",
    battery: "Hingga 30 jam total",
    port: "USB-C + MagSafe + Apple Watch Charger",
    appleIntelligence: false,
    keyHighlights: [
      "Peredam kebisingan aktif 2x lebih senyap dengan chip Apple H3 & Live Translation",
      "Dilengkapi fitur Hearing Health & ketahanan debu/air IP57",
    ],
  },
  {
    id: "act-apmax-gen2",
    sku: "APPMWW43ID/A",
    lob: "AirPods",
    model: "AirPods Max (Gen 2 USB-C)",
    variant: "Over-Ear USB-C",
    year: 2024,
    isActive: true,
    segment: "Pro/Flagship",
    price: 8999000,
    promoPrice: 8799000,
    chip: "Dual Apple Audio Silicon",
    chipScore: 96,
    display: "Over-Ear Knit Mesh Canopy",
    refreshRate: "Computational Audio",
    camera: "Pro-Level ANC + Lossless USB-C Audio",
    battery: "Hingga 20 jam dengan ANC aktif",
    port: "USB-C",
    appleIntelligence: false,
    keyHighlights: [
      "Audio studio high-fidelity & Pro-level ANC dengan konektor USB-C lossless",
      "Pilihan warna terbaru generasi ke-2 dengan bahan aluminium anodized",
    ],
  },
];

export default function ComparisonMatrixView({
  customDevices = [],
  lobDevices = [],
  accessories = [],
  qoalaTiers = [],
  activePromos = [],
  isCartLocked = false,
  sohQtyBySku,
  customerMode = false,
  comparisonState: controlledState,
  onComparisonStateChange,
  onResetComparison,
  onAddToCart,
  onAddBundleToCart,
  onFocusedDeviceChange,
  onNavigateToCompatibleAccessories,
}: ComparisonMatrixViewProps) {
  const [internalState, setInternalState] = useState<PersistedComparisonState>(
    createInitialComparisonState
  );
  const state = controlledState ?? internalState;
  const updateComparisonState = onComparisonStateChange ?? setInternalState;

  const selectedLob: ComparisonLobCategory = state.selectedLob;
  const baselineMode: ComparisonBaselineMode = state.baselineMode;
  const leftModel = state.selectedBaselineModel;
  const leftId = state.selectedBaselineVariantId;
  const rightModel = state.selectedTargetModel;
  const rightId = state.selectedTargetVariantId;
  const activeBundleGroupKey = state.activeBundleGroupKey;
  const selectedBundleOptions = state.selectedBundleOptions;
  const selectedQoalaDuration = state.selectedQoalaDuration;

  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);
  const [isGainsExpanded, setIsGainsExpanded] = useState<boolean>(true);
  const [isMatrixExpanded, setIsMatrixExpanded] = useState<boolean>(true);
  const [showBundlingDetail, setShowBundlingDetail] = useState<boolean>(false);
  const [collapsedBundleGroups, setCollapsedBundleGroups] = useState<Record<string, boolean>>({});
  const [variantModalState, setVariantModalState] = useState<{
    open: boolean;
    includeBundle: boolean;
  }>({ open: false, includeBundle: false });
  const [selectedModalColor, setSelectedModalColor] = useState<string>("");
  const [selectedModalStorage, setSelectedModalStorage] = useState<string>("");

  // Gabungkan data bawaan + Tab 8 Legacy Apple Devices + AirPods + data live Google Sheets/Excel dengan rule Baseline vs Upgrade ketat
  const allDevices: ComparisonDeviceSpec[] = useMemo(() => {
    const safeCustom = Array.isArray(customDevices) ? customDevices : [];
    const safeLobDevices = Array.isArray(lobDevices) ? lobDevices : [];
    const safeStatic = Array.isArray(LOB_APPLE_DEVICES) ? LOB_APPLE_DEVICES : [];
    const safeAcc = Array.isArray(accessories) ? accessories : [];

    const referenceCatalog: ComparisonDeviceSpec[] = [
      ...safeStatic,
      ...EXTRA_LEGACY_DEVICES,
      ...FALLBACK_ACTIVE_AIRPODS,
    ];

    const mappedLobDevices: ComparisonDeviceSpec[] = safeLobDevices
      .map((d) => mapLobDeviceToComparisonSpec(d, referenceCatalog))
      .filter((x): x is ComparisonDeviceSpec => x !== null);

    const mappedCustom: ComparisonDeviceSpec[] =
      safeCustom.length > 0
        ? safeCustom
            .filter((d: any) => {
              if (!d || typeof d !== "object") return false;
              const price = Number(
                d.Promo || d.Promo_Price || d.promoPrice || d.SRP || d.Price || d.price || 0
              );
              if (price > 0) return true;
              const sohQty = lookupSohQty(
                sohQtyBySku,
                d.SKU || d.sku,
                d.Barcode || d.barcode,
                d.UPC || d.upc
              );
              return typeof sohQty === "number" && sohQty > 0;
            })
            .map((d: any, idx: number): ComparisonDeviceSpec | null => {
              const rawModelName = String(
                d.Model || d.model || d.Nama_Produk || `Apple Device ${idx + 1}`
              );
              const detectedLob = normalizeAppleLob(
                String(d.LOB || d.lob || ""),
                rawModelName
              );
              if (detectedLob === "Other") return null;

              const sku = String(d.SKU || d.sku || `SKU-DEV-${idx + 1}`);
              const chipRaw = String(d.Chip || d.chip || "");
              const variantRaw = String(d.Storage || d.Variant || d.variant || "Standard");
              const statusRaw = String(d.Status || d.Status_SKU || "").trim();

              if (isExcludedCatalogStatus(statusRaw)) return null;

              const eligibility = classifyDeviceEligibility({
                id: String(d.id || `custom-dev-${idx}`),
                sku,
                lob: detectedLob,
                model: rawModelName,
                variant: variantRaw,
                chip: chipRaw,
                year: d.Year,
                isActive: statusRaw ? !isExcludedCatalogStatus(statusRaw) : true,
              });

              if (eligibility === "exclude") return null;

              const isUpgrade = eligibility === "upgrade";
              const groupModelName = isUpgrade
                ? cleanUpgradeModelGroupName(rawModelName, detectedLob)
                : formatBaselineDeviceTypeLabel(
                    rawModelName,
                    detectedLob,
                    chipRaw,
                    d.Year
                  );

              const isPro = /pro|max|ultra/i.test(`${rawModelName} ${groupModelName}`);
              const normTarget = normalizeModelKey(groupModelName);
              const matchedRef = referenceCatalog.find(
                (ref) =>
                  ref &&
                  ref.lob === detectedLob &&
                  normalizeModelKey(ref.model) === normTarget
              );
              const lobDefaults = resolveFallbackSpecsByLob(detectedLob, groupModelName, isPro);

              const resolvedChip =
                sanitizeComparisonSpecText(chipRaw) ||
                sanitizeComparisonSpecText(matchedRef?.chip) ||
                lobDefaults.chip;
              const resolvedDisplay =
                sanitizeComparisonSpecText(d.Display) ||
                sanitizeComparisonSpecText(matchedRef?.display) ||
                lobDefaults.display;
              const resolvedRefresh =
                sanitizeComparisonSpecText(d.RefreshRate || d.refreshRate) ||
                sanitizeComparisonSpecText(matchedRef?.refreshRate) ||
                lobDefaults.refreshRate;
              const resolvedCamera =
                sanitizeComparisonSpecText(d.Camera) ||
                sanitizeComparisonSpecText(matchedRef?.camera) ||
                lobDefaults.camera;
              const resolvedBattery =
                sanitizeComparisonSpecText(d.Battery) ||
                sanitizeComparisonSpecText(matchedRef?.battery) ||
                lobDefaults.battery;
              const resolvedPort =
                sanitizeComparisonSpecText(d.Port || d.port) ||
                sanitizeComparisonSpecText(matchedRef?.port) ||
                lobDefaults.port;
              const resolvedAi =
                typeof d.appleIntelligence === "boolean"
                  ? d.appleIntelligence
                  : matchedRef
                  ? matchedRef.appleIntelligence
                  : detectedLob !== "AirPods" && detectedLob !== "Apple Watch";

              const parsedColorStorage = isUpgrade
                ? extractVariantColorAndStorage({
                    rawModelName,
                    groupModelName,
                    storage: String(d.Storage || d.Variant || d.variant || ""),
                    color: String(d.Color || d.Warna || ""),
                    lob: detectedLob,
                  })
                : null;

              const simplifiedVariant = isUpgrade
                ? formatSimplifiedVariantLabel({
                    rawModelName,
                    groupModelName,
                    storage: String(d.Storage || d.Variant || d.variant || ""),
                    color: String(d.Color || d.Warna || ""),
                    lob: detectedLob,
                  })
                : variantRaw !== "-" && variantRaw !== "Standard"
                ? variantRaw
                : rawModelName !== groupModelName
                ? rawModelName
                : variantRaw;

              return {
                id: String(d.id || `custom-dev-${idx}`),
                sku,
                barcode: String(d.Barcode || d.Barcode_EAN || d.barcode || "") || undefined,
                upc: String(d.UPC || d.upc || d.Barcode || d.Barcode_EAN || "") || undefined,
                color: parsedColorStorage?.color,
                storage: parsedColorStorage?.storage,
                lob: detectedLob,
                model: groupModelName,
                variant: simplifiedVariant,
                year: Number(String(d.Year || matchedRef?.year || (isUpgrade ? 2026 : 2022)).match(/\d{4}/)?.[0] || 2025),
                isActive: isUpgrade,
                statusSku: statusRaw || "Active",
                segment: isPro ? "Pro/Flagship" : "Base/Entry",
                price: Number(d.SRP || d.Price || d.price || 0),
                promoPrice: (() => {
                  const srpVal = Number(d.SRP || d.Price || d.price || 0);
                  const rawPromoVal = Number(d.Promo || d.Promo_Price || d.promoPrice || 0);
                  const discVal = Math.max(0, Number(d.Nominal_Diskon || d.nominalDiskon || 0));
                  if (rawPromoVal > 0 && rawPromoVal < srpVal) return rawPromoVal;
                  if (rawPromoVal > 0 && srpVal <= 0) return rawPromoVal;
                  if (discVal > 0 && srpVal > discVal) return srpVal - discVal;
                  return rawPromoVal || undefined;
                })(),
                chip: resolvedChip,
                chipScore: Number(d.chipScore || matchedRef?.chipScore || (isPro ? 95 : 85)),
                display: resolvedDisplay,
                refreshRate: resolvedRefresh,
                camera: resolvedCamera,
                battery: resolvedBattery,
                port: resolvedPort,
                appleIntelligence: resolvedAi,
                keyHighlights:
                  Array.isArray(matchedRef?.keyHighlights) &&
                  matchedRef.keyHighlights.length > 0
                    ? matchedRef.keyHighlights
                    : [
                        `Performa ${resolvedChip} responsif untuk produktivitas harian`,
                        `Dukungan penuh ekosistem Apple & garansi resmi Indonesia`,
                      ],
              };
            })
            .filter((x): x is ComparisonDeviceSpec => x !== null)
        : [];

    // Ambil juga unit AirPods aktif dari live Accessories (PRICE LIST ACCESSORIES memuat AirPods 4, 5, Pro 3, Max)
    const mappedAirpodsFromAcc: ComparisonDeviceSpec[] = safeAcc
      .filter((a: any) => {
        const name = String(a?.Nama_Produk ?? a?.namaProduk ?? "");
        const price = Number(a?.Harga_Promo ?? a?.hargaAktif ?? 0);
        if (price <= 0 || !/\bairpods\b/i.test(name)) return false;
        if (/\b(case|casing|protective|silicone|carabiner|strap|clean)\b/i.test(name)) return false;
        return true;
      })
      .map((a: any, idx: number): ComparisonDeviceSpec | null => {
        const rawName = String(a?.Nama_Produk ?? a?.namaProduk ?? "");
        const sku = String(a?.SAP_Article ?? a?.sku ?? `AP-ACC-${idx}`);
        const price = Number(a?.Harga_Promo ?? a?.hargaAktif ?? 0);
        const normalPrice = Number(a?.Harga_Normal ?? a?.hargaNormal ?? price) || price;
        const eligibility = classifyDeviceEligibility({
          sku,
          lob: "AirPods",
          model: rawName,
          year:
            /\bmax\b/i.test(rawName) &&
            !/\b(max\s*2|usb-c|usbc|2024|2025|2026)\b/i.test(rawName)
              ? 2020
              : 2025,
        });
        if (eligibility !== "upgrade") return null;
        const groupName = cleanUpgradeModelGroupName(rawName, "AirPods");
        const isPro = /pro|max/i.test(groupName);
        const matchedRef = FALLBACK_ACTIVE_AIRPODS.find(
          (f) => normalizeModelKey(f.model) === normalizeModelKey(groupName)
        );
        const apDefaults = resolveFallbackSpecsByLob("AirPods", groupName, isPro);
        const parsedAp = extractVariantColorAndStorage({
          rawModelName: rawName,
          groupModelName: groupName,
          lob: "AirPods",
        });
        return {
          id: `live-ap-${sku}`,
          sku,
          barcode: String(a?.Barcode_EAN || a?.barcode || "") || undefined,
          color: parsedAp.color,
          storage: parsedAp.storage,
          lob: "AirPods",
          model: groupName,
          variant: formatSimplifiedVariantLabel({
            rawModelName: rawName,
            groupModelName: groupName,
            lob: "AirPods",
          }),
          year: matchedRef?.year || 2025,
          isActive: true,
          segment: isPro ? "Pro/Flagship" : "Base/Entry",
          price: normalPrice,
          promoPrice: price,
          chip: sanitizeComparisonSpecText(matchedRef?.chip) || apDefaults.chip,
          chipScore: matchedRef?.chipScore || 90,
          display: sanitizeComparisonSpecText(matchedRef?.display) || apDefaults.display,
          refreshRate: sanitizeComparisonSpecText(matchedRef?.refreshRate) || apDefaults.refreshRate,
          camera: sanitizeComparisonSpecText(matchedRef?.camera) || apDefaults.camera,
          battery: sanitizeComparisonSpecText(matchedRef?.battery) || apDefaults.battery,
          port: sanitizeComparisonSpecText(matchedRef?.port) || apDefaults.port,
          appleIntelligence: false,
          keyHighlights: matchedRef?.keyHighlights || [
            "Resmi dikategorikan sebagai aksesoris audio Apple ekosistem",
            "Integrasi instan ke iPhone, MacBook, iPad & Apple Watch",
          ],
        };
      })
      .filter((x): x is ComparisonDeviceSpec => x !== null);

    const basePool: ComparisonDeviceSpec[] = [
      ...mappedLobDevices,
      ...mappedCustom,
      ...mappedAirpodsFromAcc,
    ];

    safeStatic.forEach((st) => {
      if (!st) return;
      const stEligibility = classifyDeviceEligibility(st);
      if (stEligibility === "exclude") return;
      const expectedActive = stEligibility === "upgrade";
      // Lewati entri gabungan "/" pada baseline statis karena sudah digantikan model individual yang bersih
      if (!expectedActive && /\//.test(st.model)) return;
      // Lewati fallback statis iPad Air (M3/M4) jika data live sudah menyediakan varian spesifik M3 atau M4
      if (
        expectedActive &&
        st.lob === "iPad" &&
        /\(M3\/M4\)/i.test(st.model)
      ) {
        const sizePrefix = /\b13"/i.test(st.model) ? 'iPad Air 13"' : 'iPad Air 11"';
        const hasSpecificAir = basePool.some(
          (b) =>
            b.isActive &&
            b.lob === "iPad" &&
            b.model.startsWith(sizePrefix) &&
            /\((?:M3|M4)\)/i.test(b.model)
        );
        if (hasSpecificAir) return;
      }
      const normalizedSt: ComparisonDeviceSpec = { ...st, isActive: expectedActive };
      const stModelKey = normalizeModelKey(st.model);
      const stStorageKey = normalizeStorageKey(st.variant, st.model);
      const alreadyExists = basePool.some((b) => {
        if (b.sku && st.sku && b.sku.toLowerCase() === st.sku.toLowerCase()) return true;
        if (b.isActive !== expectedActive || b.lob !== st.lob) return false;
        const bModelKey = normalizeModelKey(b.model);
        const bStorageKey = normalizeStorageKey(b.variant, b.model);
        if (!expectedActive) {
          return normalizeBaselineDedupKey(b.model) === normalizeBaselineDedupKey(st.model);
        }
        return (
          bModelKey === stModelKey &&
          (!stStorageKey || !bStorageKey || bStorageKey === stStorageKey)
        );
      });
      if (!alreadyExists) {
        basePool.push(normalizedSt);
      }
    });

    EXTRA_LEGACY_DEVICES.forEach((leg) => {
      if (classifyDeviceEligibility(leg) !== "baseline") return;
      if (
        !basePool.some(
          (b) =>
            !b.isActive &&
            b.lob === leg.lob &&
            normalizeBaselineDedupKey(b.model) === normalizeBaselineDedupKey(leg.model)
        )
      ) {
        basePool.push({ ...leg, isActive: false });
      }
    });

    return basePool;
  }, [customDevices, accessories, lobDevices, sohQtyBySku]);

  // Kelompokkan seluruh Unit Aktif menjadi 1 entri per tipe model unik (agregasi SOH & harga mulai terendah, tanpa filter SOH > 0)
  const groupedUpgradeModels = useMemo(
    () =>
      groupActiveUpgradeModels({
        allDevices,
        selectedLob,
        getSohQty: (d) => lookupSohQty(sohQtyBySku, d.sku, d.barcode, d.upc),
        compareModels: (a, b) => compareDeviceModelsDescending(a, b, selectedLob),
      }),
    [allDevices, selectedLob, sohQtyBySku]
  );

  // Baseline Customer:
  // - "legacy": dari Tab 8. Legacy Apple Device (+ fallback legacy bersih)
  // - "active": dari seluruh katalog Seri Aktif untuk LOB terpilih (hanya nama tipe model, tanpa warna/GB/tahun/duplikasi)
  const baselinePool = useMemo(
    () => buildBaselineSelectionPool(allDevices, selectedLob, baselineMode),
    [allDevices, selectedLob, baselineMode]
  );

  // Daftar nama model unik untuk dropdown Model B (Rekomendasi Upgrade, TANPA warna & storage, urut terbaru -> terlama)
  const uniqueActiveModels = useMemo(
    () => groupedUpgradeModels.map((g) => g.model),
    [groupedUpgradeModels]
  );

  const selectedBaselineModelName = useMemo(() => {
    if (!leftModel) return "";
    if (baselinePool.modelOptions.includes(leftModel)) return leftModel;
    const targetNorm = normalizeBaselineDedupKey(leftModel);
    const matched = baselinePool.modelOptions.find(
      (m) => normalizeBaselineDedupKey(m) === targetNorm
    );
    return matched || "";
  }, [leftModel, baselinePool.modelOptions]);

  useEffect(() => {
    if (
      baselineMode === "active" &&
      leftModel &&
      isExcludedActiveBaselineModel(leftModel, selectedLob)
    ) {
      updateComparisonState((prev) =>
        prev.baselineMode === "active" &&
        prev.selectedBaselineModel &&
        isExcludedActiveBaselineModel(prev.selectedBaselineModel, prev.selectedLob)
          ? {
              ...prev,
              selectedBaselineModel: "",
              selectedBaselineVariantId: "",
            }
          : prev
      );
    }
  }, [baselineMode, leftModel, selectedLob, updateComparisonState]);

  const variantsForLeftModel = useMemo(() => {
    if (baselineMode !== "active" || !selectedBaselineModelName) return [];
    const targetNorm = normalizeBaselineDedupKey(selectedBaselineModelName);
    return baselinePool.activeEntries.filter(
      (d) =>
        d.model === selectedBaselineModelName ||
        normalizeBaselineDedupKey(d.model) === targetNorm
    );
  }, [baselineMode, baselinePool.activeEntries, selectedBaselineModelName]);

  const leftDevice = useMemo(() => {
    if (!selectedBaselineModelName) return undefined;
    if (baselineMode === "active") {
      if (variantsForLeftModel.length === 0) return undefined;
      return (
        variantsForLeftModel.find((d) => d.id === leftId) ||
        variantsForLeftModel.find((d) => Number(d.promoPrice || d.price || 0) > 0) ||
        variantsForLeftModel[0]
      );
    }
    const targetNorm = normalizeBaselineDedupKey(selectedBaselineModelName);
    return baselinePool.legacyEntries.find(
      (d) =>
        d.model === selectedBaselineModelName ||
        normalizeBaselineDedupKey(d.model) === targetNorm
    );
  }, [
    baselineMode,
    selectedBaselineModelName,
    variantsForLeftModel,
    baselinePool.legacyEntries,
    leftId,
  ]);

  const selectedRightModelName = useMemo(() => {
    if (rightModel && uniqueActiveModels.includes(rightModel)) {
      return rightModel;
    }
    return "";
  }, [rightModel, uniqueActiveModels]);

  const selectedTargetGroup = useMemo(
    () =>
      groupedUpgradeModels.find((g) => g.model === selectedRightModelName),
    [groupedUpgradeModels, selectedRightModelName]
  );

  const rightDevice = useMemo(() => {
    if (!selectedTargetGroup) return undefined;
    if (rightId) {
      const matched = selectedTargetGroup.variants.find((d) => d.id === rightId);
      if (matched) return matched;
    }
    return selectedTargetGroup.representative;
  }, [selectedTargetGroup, rightId]);

  const rightFocusModel = rightDevice?.model || "";
  const rightFocusSku = rightDevice?.sku || "";
  const rightFocusPrice =
    selectedTargetGroup?.minPrice || Number(rightDevice?.promoPrice || rightDevice?.price || 0);
  const onFocusedDeviceChangeRef = useRef(onFocusedDeviceChange);
  onFocusedDeviceChangeRef.current = onFocusedDeviceChange;
  const lastEmittedFocusKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const cb = onFocusedDeviceChangeRef.current;
    if (!cb) return;
    const nextKey = rightFocusModel ? `${selectedLob}::${rightFocusModel}::${rightFocusSku}` : "";
    if (lastEmittedFocusKeyRef.current === nextKey) return;
    lastEmittedFocusKeyRef.current = nextKey;
    if (rightFocusModel) {
      cb({
        lob: selectedLob,
        model: rightFocusModel,
        sku: rightFocusSku,
        price: rightFocusPrice > 0 ? rightFocusPrice : undefined,
      });
    } else {
      cb(null);
    }
  }, [rightFocusModel, rightFocusSku, rightFocusPrice, selectedLob]);

  // Kalkulasi "What You Gain If You Upgrade" secara dinamis
  const upgradeGains = useMemo(() => {
    if (!leftDevice || !rightDevice) return [];
    const gains: { title: string; detail: string; badge: string }[] = [];

    const rightScore = Number(rightDevice.chipScore || 85);
    const leftScore = Number(leftDevice.chipScore || 70);
    const speedDiff = Math.max(
      15,
      Math.round(((rightScore - leftScore) / Math.max(30, leftScore)) * 100)
    );
    if (rightDevice.chip !== leftDevice.chip) {
      gains.push({
        title: `Lonjakan Performa ke ${rightDevice.chip}`,
        detail: `Estimasi peningkatan kecepatan proses & grafis hingga +${speedDiff}% dibanding ${leftDevice.chip}.`,
        badge: `+${speedDiff}% Faster`,
      });
    }

    if (!leftDevice.appleIntelligence && rightDevice.appleIntelligence) {
      gains.push({
        title: "Siap Apple Intelligence (AI)",
        detail:
          "Mendukung Writing Tools, Clean Up foto, Genmoji, dan Siri generasi terbaru.",
        badge: "New AI Era",
      });
    }

    if (
      String(leftDevice.port || "").includes("Lightning") &&
      String(rightDevice.port || "").includes("USB-C")
    ) {
      gains.push({
        title: "Transisi ke Port Universal USB-C",
        detail:
          "Satu kabel untuk iPhone, iPad, dan MacBook dengan transfer data jauh lebih cepat.",
        badge: "USB-C Universal",
      });
    }

    if (
      !String(leftDevice.refreshRate || "").includes("120Hz") &&
      String(rightDevice.refreshRate || "").includes("120Hz")
    ) {
      gains.push({
        title: "Layar Super Mulus 120Hz ProMotion",
        detail:
          "Scrolling 2x lebih halus dengan dukungan Always-On Display yang hemat daya.",
        badge: "120Hz ProMotion",
      });
    }

    if (leftDevice.camera !== rightDevice.camera) {
      gains.push({
        title: "Upgrade Sistem Kamera & Optik",
        detail: `Beralih dari ${leftDevice.camera} ke ${rightDevice.camera}.`,
        badge: "Pro Optics",
      });
    }

    const fallbackHighlights = Array.isArray(rightDevice.keyHighlights)
      ? rightDevice.keyHighlights
      : [];

    return gains.length > 0
      ? gains
      : fallbackHighlights.map((h, i) => ({
          title: `Keunggulan Utama #${i + 1}`,
          detail: h,
          badge: "Highlight",
        }));
  }, [leftDevice, rightDevice]);

  // Essential Bundling Engine:
  // - Proteksi Qoala: Pilihan 12, 18, dan 24 Bulan (prioritas rekomendasi 24 Bulan)
  // - Multi-opsi per kategori strictly compatible dengan model device & ready SOH (tanpa fallback palsu)
  // - AirPods otomatis muncul sebagai Aksesoris di iPhone, MacBook, iPad, Apple Watch
  const bundlingPlan = useMemo(() => {
    if (!rightDevice) return null;
    const devPrice = Number(rightDevice.promoPrice || rightDevice.price || 0);
    const fullDeviceLabel =
      rightDevice.variant && rightDevice.variant !== "Standar"
        ? `${rightDevice.model} ${rightDevice.variant}`
        : rightDevice.model;
    return buildEssentialBundlingPlan({
      lob: selectedLob,
      deviceName: fullDeviceLabel,
      devicePrice: devPrice,
      segment: rightDevice.segment,
      accessories,
      qoalaTiers,
      sohQtyBySku,
    });
  }, [rightDevice, selectedLob, accessories, qoalaTiers, sohQtyBySku]);

  const accSnBySku = useMemo(() => {
    const map = new Map<string, string>();
    (Array.isArray(accessories) ? accessories : []).forEach((a: any) => {
      const key = normalizeSkuKey(a?.SAP_Article ?? a?.sku ?? "");
      const sn = String(a?.Serial_Number ?? a?.serialNumber ?? "").trim();
      if (key && sn) map.set(key, sn);
    });
    return map;
  }, [accessories]);

  const activeQoalaOption = useMemo(() => {
    if (!bundlingPlan) return null;
    return (
      bundlingPlan.qoalaOptions.find((q) => q.duration === selectedQoalaDuration) ||
      bundlingPlan.qoala24
    );
  }, [bundlingPlan, selectedQoalaDuration]);

  // Default item terpilih di Essential Bundling = Best Seller #1 tiap kategori inti + Qoala terpilih
  const effectiveSelectedSkus = useMemo(() => {
    if (!bundlingPlan) return new Set<string>();
    const set = new Set<string>();
    const hasCustomChoices = Object.keys(selectedBundleOptions).length > 0;
    if (!hasCustomChoices) {
      // Pre-select Best Seller pertama pada 3 kategori utama untuk estimasi ringkas
      bundlingPlan.groups.slice(0, 3).forEach((g) => {
        const best = g.options.find((o) => o.isBestSeller) || g.options[0];
        if (best) set.add(best.sku);
      });
    } else {
      Object.entries(selectedBundleOptions).forEach(([sku, checked]) => {
        if (checked) set.add(sku);
      });
    }
    return set;
  }, [bundlingPlan, selectedBundleOptions]);

  const toggleBundleOption = (sku: string) => {
    const baseSelected = Array.from(effectiveSelectedSkus);
    updateComparisonState((prev) => {
      const next: Record<string, boolean> =
        Object.keys(prev.selectedBundleOptions).length > 0
          ? { ...prev.selectedBundleOptions }
          : Object.fromEntries(baseSelected.map((s) => [s, true]));
      next[sku] = !next[sku];
      return {
        ...prev,
        selectedBundleOptions: next,
      };
    });
  };

  const selectedAccessoryItems = useMemo(() => {
    if (!bundlingPlan) return [];
    const items: Array<{
      sku: string;
      name: string;
      price: number;
      brand: string;
      categoryLabel: string;
    }> = [];
    const seen = new Set<string>();
    bundlingPlan.groups.forEach((g) => {
      g.options.forEach((opt) => {
        if (effectiveSelectedSkus.has(opt.sku) && !seen.has(opt.sku)) {
          seen.add(opt.sku);
          items.push({
            sku: opt.sku,
            name: `${opt.brand} - ${opt.name}`,
            price: opt.price,
            brand: opt.brand,
            categoryLabel: g.label,
          });
        }
      });
    });
    return items;
  }, [bundlingPlan, effectiveSelectedSkus]);

  const bundleTotal =
    (activeQoalaOption?.price || 0) +
    selectedAccessoryItems.reduce((acc, item) => acc + item.price, 0);

  const visibleGroups = useMemo(() => {
    if (!bundlingPlan) return [];
    if (activeBundleGroupKey === "ALL") return bundlingPlan.groups;
    const filtered = bundlingPlan.groups.filter((g) => g.key === activeBundleGroupKey);
    return filtered.length > 0 ? filtered : bundlingPlan.groups;
  }, [bundlingPlan, activeBundleGroupKey]);

  const sohReadyModalVariants = useMemo(() => {
    const targetModel = selectedRightModelName || rightDevice?.model || "";
    if (!targetModel) return [];
    return getSohReadyVariantsForModel({
      allDevices,
      variants: selectedTargetGroup?.variants,
      targetModel,
      selectedLob,
      getSohQty: (d) => lookupSohQty(sohQtyBySku, d.sku, d.barcode, d.upc),
    });
  }, [allDevices, selectedTargetGroup, selectedRightModelName, rightDevice?.model, selectedLob, sohQtyBySku]);

  const modalSelection = useMemo(
    () =>
      resolveActiveColorAndStorageSelection(
        sohReadyModalVariants,
        selectedModalColor,
        selectedModalStorage
      ),
    [sohReadyModalVariants, selectedModalColor, selectedModalStorage]
  );

  const selectedModalVariantOption = modalSelection.selectedOption;

  const modalStoragePriceOptions = useMemo(
    () =>
      getModalStorageOptionsWithPrice(
        sohReadyModalVariants,
        modalSelection.selectedColor
      ),
    [sohReadyModalVariants, modalSelection.selectedColor]
  );

  const modalQoalaPreview = useMemo(() => {
    if (!variantModalState.open || !variantModalState.includeBundle || !rightDevice) {
      return activeQoalaOption;
    }
    const targetOption = selectedModalVariantOption;
    if (!targetOption) return activeQoalaOption;
    const chosenDevice = targetOption.variant;
    const chosenPrice =
      Number(targetOption.activePrice || chosenDevice.promoPrice || chosenDevice.price || 0);
    const fullName =
      chosenDevice.variant && chosenDevice.variant !== "Standar"
        ? `${chosenDevice.model} ${chosenDevice.variant}`
        : chosenDevice.model;
    const recalculated = buildEssentialBundlingPlan({
      lob: selectedLob,
      deviceName: fullName,
      devicePrice: chosenPrice,
      segment: chosenDevice.segment,
      accessories,
      qoalaTiers,
      sohQtyBySku,
    });
    return (
      recalculated.qoalaOptions.find((q) => q.duration === selectedQoalaDuration) ||
      recalculated.qoala24
    );
  }, [
    variantModalState.open,
    variantModalState.includeBundle,
    rightDevice,
    selectedModalVariantOption,
    activeQoalaOption,
    selectedLob,
    accessories,
    qoalaTiers,
    sohQtyBySku,
    selectedQoalaDuration,
  ]);

  useEffect(() => {
    if (!variantModalState.open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setVariantModalState((prev) => ({ ...prev, open: false }));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [variantModalState.open]);

  const handleOpenVariantModal = (includeBundle: boolean) => {
    if (!rightDevice || isCartLocked) return;
    const preferred =
      sohReadyModalVariants.find((o) => o.sku === rightDevice.sku) ||
      sohReadyModalVariants[0];
    const resolved = resolveActiveColorAndStorageSelection(
      sohReadyModalVariants,
      preferred?.color || "",
      preferred?.storage || ""
    );
    setSelectedModalColor(resolved.selectedColor);
    setSelectedModalStorage(resolved.selectedStorage);
    setVariantModalState({ open: true, includeBundle });
  };

  const handleSelectModalColor = (color: string) => {
    const resolved = resolveActiveColorAndStorageSelection(
      sohReadyModalVariants,
      color,
      ""
    );
    setSelectedModalColor(resolved.selectedColor);
    setSelectedModalStorage(resolved.selectedStorage);
  };

  const handleSelectModalStorage = (storage: string) => {
    const resolved = resolveActiveColorAndStorageSelection(
      sohReadyModalVariants,
      modalSelection.selectedColor,
      storage
    );
    setSelectedModalColor(resolved.selectedColor);
    setSelectedModalStorage(resolved.selectedStorage);
  };

  const handleCloseVariantModal = () => {
    setVariantModalState((prev) => ({ ...prev, open: false }));
  };

  const handleConfirmVariantToCart = () => {
    if (!selectedModalVariantOption || (!onAddBundleToCart && !onAddToCart)) return;
    const chosenDevice = selectedModalVariantOption.variant;
    const chosenPrice = Number(
      selectedModalVariantOption.activePrice ||
        chosenDevice.promoPrice ||
        chosenDevice.price ||
        0
    );
    const includeBundle = variantModalState.includeBundle;
    const colorLbl = selectedModalVariantOption.color;
    const storageLbl = selectedModalVariantOption.storage;
    const pairLabel =
      colorLbl === "Standar" && storageLbl === "Standar"
        ? "Standar"
        : colorLbl === "Standar"
        ? storageLbl
        : storageLbl === "Standar"
        ? colorLbl
        : `${colorLbl} • ${storageLbl}`;

    const deviceSku = selectedModalVariantOption.sku || chosenDevice.sku;
    const bundlePayload: AddableCartItem[] = [
      {
        id: chosenDevice.id || `DEV-${deviceSku}`,
        sku: deviceSku,
        name: `${chosenDevice.model} (${pairLabel})`,
        category: "Device",
        segmen: chosenDevice.segment,
        brand: "Apple",
        price: chosenPrice,
        qty: 1,
      },
    ];

    let qDur = selectedQoalaDuration || 24;
    if (includeBundle) {
      const fullDeviceLabel =
        chosenDevice.variant && chosenDevice.variant !== "Standar"
          ? `${chosenDevice.model} ${chosenDevice.variant}`
          : chosenDevice.model;
      const planForVariant = buildEssentialBundlingPlan({
        lob: selectedLob,
        deviceName: fullDeviceLabel,
        devicePrice: chosenPrice,
        segment: chosenDevice.segment,
        accessories,
        qoalaTiers,
        sohQtyBySku,
      });
      const chosenQoala =
        planForVariant.qoalaOptions.find((q) => q.duration === selectedQoalaDuration) ||
        planForVariant.qoala24;
      qDur = chosenQoala.duration;
      bundlePayload.push({
        id: `QOALA-${chosenQoala.sku}-${qDur}M`,
        sku: chosenQoala.sku,
        name: chosenQoala.name,
        category: "Qoala",
        brand: "Qoala",
        price: Number(chosenQoala.price || 0),
        qty: 1,
      });
      selectedAccessoryItems.forEach((item) => {
        bundlePayload.push({
          id: `ACC-${item.sku}`,
          sku: item.sku,
          name: item.name,
          category: "Accessory",
          brand: item.brand,
          price: Number(item.price || 0),
          qty: 1,
        });
      });
    }

    if (onAddBundleToCart) {
      onAddBundleToCart(bundlePayload);
    } else if (onAddToCart) {
      bundlePayload.forEach((item, idx) => {
        onAddToCart({
          sku: item.sku,
          name: item.name,
          category: idx === 0 ? chosenDevice.lob : item.category,
          price: item.price,
          qty: 1,
        });
      });
    }

    updateComparisonState((prev) => ({
      ...prev,
      selectedTargetVariantId: chosenDevice.id,
    }));
    setVariantModalState((prev) => ({ ...prev, open: false }));
    setAddedFeedback(
      includeBundle
        ? `${chosenDevice.model} (${pairLabel}) + Qoala ${qDur} Bln + ${selectedAccessoryItems.length} Aksesoris dipilih.`
        : `${chosenDevice.model} (${pairLabel}) dipilih.`
    );
    setTimeout(() => setAddedFeedback(null), 3500);
  };

  const hasAnySelection = Boolean(
    leftModel || rightModel || selectedLob !== "iPhone" || baselineMode !== "legacy"
  );

  const handleResetAll = () => {
    if (onResetComparison) {
      onResetComparison();
    } else {
      updateComparisonState(resetComparisonState());
    }
  };

  return (
    <div className="space-y-3.5 sm:space-y-6">
      {/* Top Bar: LOB Filter & Reset Button */}
      <div className="flex items-center justify-between gap-2 sm:gap-4 bg-white dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 rounded-xl sm:rounded-2xl p-2 sm:p-4 shadow-sm">
        <div className="flex flex-1 min-w-0 flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
          {(
            ["iPhone", "iPad", "MacBook", "Apple Watch", "AirPods"] as const
          ).map((lob) => (
            <button
              key={lob}
              type="button"
              onClick={() => updateComparisonState((prev) => changeComparisonLob(prev, lob))}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
                selectedLob === lob
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {lob}
            </button>
          ))}
        </div>

        <button
          type="button"
          data-testid="comparison-reset-btn"
          onClick={handleResetAll}
          disabled={!hasAnySelection}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800/80 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-45 disabled:cursor-not-allowed transition shrink-0 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          <span>Reset Pilihan</span>
        </button>
      </div>

      {/* Selector Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-11 gap-2.5 sm:gap-4 items-stretch">
        {/* Left Device Selector: Perangkat Customer (Baseline) with embedded 2-option Switcher */}
        <div
          data-testid="baseline-selector-card"
          className="lg:col-span-5 flex flex-col bg-white dark:bg-zinc-900/90 border-2 border-zinc-200 dark:border-zinc-700/80 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <label
              htmlFor="matrix-left-device"
              className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300"
            >
              Perangkat Customer
            </label>
            {leftDevice && (
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                  leftDevice.segment === "Pro/Flagship"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {leftDevice.segment}
              </span>
            )}
          </div>

          {/* Embedded 2-option Mode Switcher inside Baseline Card */}
          <div
            role="group"
            aria-label="Sumber Perangkat Baseline"
            className="grid grid-cols-2 gap-1.5 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl mb-3"
          >
            <button
              type="button"
              data-testid="baseline-mode-legacy"
              aria-pressed={baselineMode === "legacy"}
              onClick={() =>
                updateComparisonState((prev) =>
                  switchComparisonBaselineMode(prev, "legacy")
                )
              }
              className={`min-h-[36px] flex items-center justify-center px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold text-center leading-snug whitespace-normal transition ${
                baselineMode === "legacy"
                  ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-sm ring-1 ring-zinc-200/80 dark:ring-zinc-700"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              Upgrade dari Perangkat Lama
            </button>
            <button
              type="button"
              data-testid="baseline-mode-active"
              aria-pressed={baselineMode === "active"}
              onClick={() =>
                updateComparisonState((prev) =>
                  switchComparisonBaselineMode(prev, "active")
                )
              }
              className={`min-h-[36px] flex items-center justify-center px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold text-center leading-snug whitespace-normal transition ${
                baselineMode === "active"
                  ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-sm ring-1 ring-zinc-200/80 dark:ring-zinc-700"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              Bandingkan dari Seri Aktif
            </button>
          </div>

          <select
            id="matrix-left-device"
            data-testid="baseline-model-select"
            value={selectedBaselineModelName}
            onChange={(e) =>
              updateComparisonState((prev) =>
                selectComparisonBaselineModel(prev, e.target.value)
              )
            }
            className="w-full min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 sm:px-3.5 py-2.5 text-base sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">-- Pilih Perangkat --</option>
            {baselinePool.modelOptions.map((modelName) => (
              <option key={modelName} value={modelName}>
                {modelName}
              </option>
            ))}
          </select>

          {leftDevice ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span
                data-testid="baseline-release-year"
                className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200/90 dark:border-zinc-700"
              >
                Tahun Rilis: {leftDevice.year}
              </span>
            </div>
          ) : (
            <div className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">
              {baselineMode === "legacy"
                ? "Pilih seri lama customer."
                : "Pilih seri aktif pembanding."}
            </div>
          )}
        </div>

        {/* Arrow Divider */}
        <div className="hidden lg:flex lg:col-span-1 justify-center lg:self-center">
          <div className="w-10 h-10 rounded-full bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <ArrowRight className="w-5 h-5" />
          </div>
        </div>

        {/* Right Device Selector (Rekomendasi Upgrade / Unit Aktif) */}
        <div
          data-testid="target-selector-card"
          className="lg:col-span-5 flex flex-col bg-gradient-to-br from-blue-50/90 via-blue-50/50 to-indigo-50/40 dark:from-blue-950/35 dark:via-blue-950/20 dark:to-zinc-900 border-2 border-blue-300/90 dark:border-blue-700/80 ring-1 ring-blue-500/10 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm"
        >
          <div className="flex items-center justify-between mb-2.5 gap-2">
            <label
              htmlFor="matrix-right-model"
              className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400"
            >
              {baselineMode === "active"
                ? "Perangkat Pembanding"
                : "Rekomendasi Upgrade"}
            </label>
            {selectedTargetGroup && rightDevice && (
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                  selectedTargetGroup.segment === "Pro/Flagship"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {selectedTargetGroup.segment}
              </span>
            )}
          </div>
          <select
            id="matrix-right-model"
            data-testid="target-model-select"
            value={selectedRightModelName}
            onChange={(e) =>
              updateComparisonState((prev) =>
                selectComparisonTargetModel(prev, e.target.value)
              )
            }
            className="w-full min-h-[44px] rounded-xl border border-blue-300 dark:border-blue-700 bg-white dark:bg-zinc-800 px-3 sm:px-3.5 py-2.5 text-base sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {groupedUpgradeModels.length === 0 ? (
              <option value="">Belum ada unit aktif di LOB {selectedLob}</option>
            ) : (
              <>
                <option value="">-- Pilih Perangkat --</option>
                {groupedUpgradeModels.map((group) => (
                  <option key={group.key} value={group.model}>
                    {group.model}
                  </option>
                ))}
              </>
            )}
          </select>

          {rightDevice && selectedTargetGroup ? (
            <div className="mt-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  data-testid="target-release-year"
                  className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/90 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border border-blue-200/90 dark:border-blue-800/80"
                >
                  Tahun Rilis: {rightDevice.year}
                </span>
                {(() => {
                  const startingPrice =
                    selectedTargetGroup.minPrice ||
                    Number(rightDevice.promoPrice || rightDevice.price || 0);
                  const matchingBase =
                    selectedTargetGroup.variants.find(
                      (v) => Number(v.promoPrice || v.price || 0) === startingPrice
                    ) || rightDevice;
                  const normalRef = Number(matchingBase.price || 0);
                  const hasPromo =
                    startingPrice > 0 && normalRef > startingPrice;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 justify-end">
                      {hasPromo && (
                        <span className="text-[11px] text-slate-400 line-through tabular-nums">
                          {formatIDR(normalRef)}
                        </span>
                      )}
                      <span
                        data-testid="target-starting-price"
                        className="font-bold text-blue-700 dark:text-blue-300 tabular-nums"
                      >
                        {startingPrice > 0
                          ? `Mulai ${formatIDR(startingPrice)}`
                          : "Hubungi Staff"}
                      </span>
                      {hasPromo && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 tabular-nums">
                          Hemat {formatIDR(normalRef - startingPrice)}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              {onNavigateToCompatibleAccessories && (
                <button
                  type="button"
                  data-testid="compare-to-compatible-acc-btn"
                  onClick={() =>
                    onNavigateToCompatibleAccessories({
                      lob: selectedLob,
                      model: rightDevice.model,
                      sku: rightDevice.sku,
                      price:
                        selectedTargetGroup.minPrice ||
                        Number(rightDevice.promoPrice || rightDevice.price || 0) ||
                        undefined,
                    })
                  }
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-blue-600/10 hover:bg-blue-600 text-blue-700 dark:text-blue-300 hover:text-white border border-blue-500/30 transition"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Lihat Aksesoris Kompatibel untuk {rightDevice.model}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : groupedUpgradeModels.length === 0 ? (
            <div className="mt-2.5 text-xs text-amber-600 dark:text-amber-400 font-semibold">
              Belum ada data unit aktif untuk LOB {selectedLob}. Upload pricelist di Master Pricelist &gt; Apple Device.
            </div>
          ) : (
            <div className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">
              Pilih Target Upgrade.
            </div>
          )}
        </div>
      </div>

      {/* What You Gain If You Upgrade Banner (Collapsible on Mobile/Tablet for Ergonomics) */}
      {rightDevice && (
        <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2.5 mb-2.5 sm:mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-1.5 sm:p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold truncate">
                  What You Gain: {rightDevice.model}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsGainsExpanded((prev) => !prev)}
              aria-expanded={isGainsExpanded}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 shrink-0"
            >
              <span>{isGainsExpanded ? "Ringkas" : `Lihat (${upgradeGains.length})`}</span>
              {isGainsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div
            className={`${
              isGainsExpanded ? "grid" : "hidden lg:grid"
            } grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3.5`}
          >
            {upgradeGains.map((gain, idx) => (
              <div
                key={idx}
                className="p-3 sm:p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex flex-col justify-between"
              >
                <div>
                  <span className="inline-block text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-600/10 text-blue-600 dark:text-blue-400 mb-1.5 sm:mb-2">
                    {gain.badge}
                  </span>
                  <h4 className="text-xs sm:text-sm font-bold mb-0.5 sm:mb-1">{gain.title}</h4>
                  <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {gain.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Side-by-Side Spec Matrix (Collapsible on Mobile/Tablet for Ergonomics) */}
      {leftDevice && rightDevice && (() => {
        const leftFallbacks = resolveFallbackSpecsByLob(
          leftDevice.lob,
          leftDevice.model,
          leftDevice.segment === "Pro/Flagship"
        );
        const rightFallbacks = resolveFallbackSpecsByLob(
          rightDevice.lob,
          rightDevice.model,
          rightDevice.segment === "Pro/Flagship"
        );
        const lChip = sanitizeComparisonSpecText(leftDevice.chip) || leftFallbacks.chip;
        const rChip = sanitizeComparisonSpecText(rightDevice.chip) || rightFallbacks.chip;
        const lDisplay = sanitizeComparisonSpecText(leftDevice.display) || leftFallbacks.display;
        const rDisplay = sanitizeComparisonSpecText(rightDevice.display) || rightFallbacks.display;
        const lRefresh = sanitizeComparisonSpecText(leftDevice.refreshRate) || leftFallbacks.refreshRate;
        const rRefresh = sanitizeComparisonSpecText(rightDevice.refreshRate) || rightFallbacks.refreshRate;
        const lCamera = sanitizeComparisonSpecText(leftDevice.camera) || leftFallbacks.camera;
        const rCamera = sanitizeComparisonSpecText(rightDevice.camera) || rightFallbacks.camera;
        const lBattery = sanitizeComparisonSpecText(leftDevice.battery) || leftFallbacks.battery;
        const rBattery = sanitizeComparisonSpecText(rightDevice.battery) || rightFallbacks.battery;
        const lPort = sanitizeComparisonSpecText(leftDevice.port) || leftFallbacks.port;
        const rPort = sanitizeComparisonSpecText(rightDevice.port) || rightFallbacks.port;

        const leftActivePrice = Number(leftDevice.promoPrice || leftDevice.price || 0);
        const rightActivePrice = Number(rightDevice.promoPrice || rightDevice.price || 0);
        const rightNormalPrice = Number(rightDevice.price || rightActivePrice);
        const rightSavings = Math.max(0, rightNormalPrice - rightActivePrice);
        const priceDiff =
          leftActivePrice > 0 && rightActivePrice > 0
            ? Math.abs(rightActivePrice - leftActivePrice)
            : 0;
        const higherModelName =
          rightActivePrice >= leftActivePrice ? rightDevice.model : leftDevice.model;

        return (
        <div className="space-y-3.5 sm:space-y-5">
          {/* Ringkasan Perbedaan Utama (Customer-Friendly Summary Card) */}
          <div
            data-testid="comparison-key-differences"
            className="bg-white dark:bg-zinc-900/90 border border-blue-200/80 dark:border-blue-900/60 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h3 className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-white">
                  Ringkasan Perbedaan Utama
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 truncate">
                {leftDevice.model} vs {rightDevice.model}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/80 dark:border-zinc-700/70 p-3 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Layar
                </div>
                <div className="text-xs font-bold text-blue-700 dark:text-blue-300 leading-snug">
                  {rDisplay} ({rRefresh})
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                  Sebelumnya: {lDisplay} ({lRefresh})
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/80 dark:border-zinc-700/70 p-3 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Kamera
                </div>
                <div className="text-xs font-bold text-blue-700 dark:text-blue-300 leading-snug">
                  {rCamera}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                  Sebelumnya: {lCamera}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/80 dark:border-zinc-700/70 p-3 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Chipset
                </div>
                <div className="text-xs font-bold text-blue-700 dark:text-blue-300 leading-snug">
                  {rChip}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                  Sebelumnya: {lChip}
                </div>
              </div>

              <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-3 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  {leftActivePrice > 0 && rightActivePrice > 0 ? "Selisih Harga" : "Harga Pilihan"}
                </div>
                <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {leftActivePrice > 0 && rightActivePrice > 0
                    ? priceDiff === 0
                      ? "Harga Sama"
                      : formatIDR(priceDiff)
                    : formatIDR(rightActivePrice)}
                </div>
                <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 leading-snug">
                  {leftActivePrice > 0 && rightActivePrice > 0
                    ? priceDiff === 0
                      ? "Kedua varian bernilai sama"
                      : `${higherModelName} lebih tinggi ${formatIDR(priceDiff)}`
                    : rightSavings > 0
                    ? `Hemat ${formatIDR(rightSavings)} dari harga normal`
                    : rightDevice.model}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-xl sm:rounded-2xl overflow-hidden shadow-sm">
          <div className="px-3.5 sm:px-6 py-3 sm:py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600 shrink-0" />
              <h3 className="text-xs sm:text-sm font-bold">
                Matriks Perbandingan Spesifikasi Teknis
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setIsMatrixExpanded((prev) => !prev)}
              aria-expanded={isMatrixExpanded}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 shrink-0"
            >
              <span>{isMatrixExpanded ? "Tutup Tabel" : "Buka Spesifikasi"}</span>
              {isMatrixExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className={`${isMatrixExpanded ? "block" : "hidden lg:block"} relative`}>
            <div className="sm:hidden px-3 py-1 text-[10px] font-medium text-zinc-500 dark:text-zinc-400 bg-zinc-50/80 dark:bg-zinc-800/40 border-b border-zinc-200/70 dark:border-zinc-800 flex items-center justify-end gap-1">
              <span>Geser tabel ke samping →</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs sm:text-sm text-left">
                <thead className="bg-zinc-50 dark:bg-zinc-800/60 text-[11px] sm:text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="sticky left-0 z-10 bg-zinc-50 dark:bg-zinc-800 px-3 py-2.5 sm:px-6 sm:py-3.5 w-1/4 shadow-[1px_0_0_rgba(148,163,184,0.25)]">Parameter</th>
                    <th className="px-3 py-2.5 sm:px-6 sm:py-3.5 w-[37.5%]">{leftDevice.model}</th>
                    <th className="px-3 py-2.5 sm:px-6 sm:py-3.5 w-[37.5%] text-blue-600 dark:text-blue-400">
                      {rightDevice.model}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  <tr>
                    <td className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2.5 sm:px-6 sm:py-3.5 font-medium text-zinc-500 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                      Chipset &amp; Performa
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5">{lChip}</td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5 font-semibold text-zinc-900 dark:text-white">
                      {rChip}
                    </td>
                  </tr>
                  <tr>
                    <td className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2.5 sm:px-6 sm:py-3.5 font-medium text-zinc-500 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                      Layar &amp; Refresh Rate
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5">
                      {lDisplay} ({lRefresh})
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5 font-semibold text-zinc-900 dark:text-white">
                      {rDisplay} ({rRefresh})
                    </td>
                  </tr>
                  <tr>
                    <td className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2.5 sm:px-6 sm:py-3.5 font-medium text-zinc-500 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                      Kamera / Sensor
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5">{lCamera}</td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5 font-semibold text-zinc-900 dark:text-white">
                      {rCamera}
                    </td>
                  </tr>
                  <tr>
                    <td className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2.5 sm:px-6 sm:py-3.5 font-medium text-zinc-500 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                      Baterai
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5">{lBattery}</td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5 font-semibold text-zinc-900 dark:text-white">
                      {rBattery}
                    </td>
                  </tr>
                  <tr>
                    <td className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2.5 sm:px-6 sm:py-3.5 font-medium text-zinc-500 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                      Port &amp; Koneksi
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5">{lPort}</td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5 font-semibold text-zinc-900 dark:text-white">
                      {rPort}
                    </td>
                  </tr>
                  <tr>
                    <td className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2.5 sm:px-6 sm:py-3.5 font-medium text-zinc-500 shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                      Apple Intelligence
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5">
                      {leftDevice.appleIntelligence
                        ? "Didukung"
                        : "Tidak Didukung"}
                    </td>
                    <td className="px-3 py-2.5 sm:px-6 sm:py-3.5 font-semibold text-emerald-600 dark:text-emerald-400">
                      {rightDevice.appleIntelligence
                        ? "Didukung Penuh"
                        : "Standard Ecosystem"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          </div>
        </div>
        );
      })()}

      {/* Essential Bundling per LOB (Qoala 12B / 18B / Rekomendasi 24B + Stock-Only Compatible Accessories + AirPods) */}
      {rightDevice && bundlingPlan && activeQoalaOption && (
        <section
          aria-label="Rekomendasi Essential Bundling"
          className="bg-teal-50/90 border border-teal-300 border-l-4 border-l-teal-500 text-teal-950 dark:bg-teal-950/60 dark:border-teal-500/45 dark:border-l-4 dark:border-l-teal-400 dark:text-teal-50 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 shadow-md space-y-3.5 sm:space-y-5"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-teal-200 dark:border-teal-500/30">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-300" />
                <span className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                  Essential Bundling • LOB {bundlingPlan.lob} ({bundlingPlan.segment})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <h3 className="text-lg font-bold text-teal-950 dark:text-white">
                  Essential Bundling — {rightDevice.model}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowBundlingDetail((prev) => !prev)}
                  className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 dark:text-teal-300 dark:hover:text-teal-100 underline underline-offset-2"
                >
                  {showBundlingDetail ? "Tutup Detail" : "Detail"}
                </button>
              </div>
              {showBundlingDetail && (
                <p className="text-xs text-slate-600 dark:text-teal-200/80 mt-1">
                  {customerMode
                    ? "Proteksi Qoala (12 / 18 / Rekomendasi 24 Bulan) + aksesoris kompatibel yang tersedia di toko."
                    : "Proteksi Qoala (12 / 18 / Rekomendasi 24 Bulan) + aksesoris kompatibel ber-SOH ready."}
                </p>
              )}
            </div>
            <div className="text-left md:text-right shrink-0">
              <div className="text-xs text-slate-600 dark:text-teal-200/80">
                Estimasi Qoala {activeQoalaOption.duration} Bln + {selectedAccessoryItems.length} Aksesoris Terpilih
              </div>
              <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
                {formatIDR(bundleTotal)}
              </div>
            </div>
          </div>

          {/* Pilihan VAS Proteksi Qoala: 12 Bulan, 18 Bulan, 24 Bulan (Rekomendasi) */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-teal-200/90 dark:bg-slate-900/75 dark:border-teal-500/35 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-teal-600 text-white">
                    {activeQoalaOption.duration === 24
                      ? customerMode
                        ? "Layanan Proteksi Qoala (Rekomendasi 24 Bulan)"
                        : "VAS • Proteksi Qoala (Rekomendasi 24 Bulan)"
                      : customerMode
                      ? `Layanan Proteksi Qoala (${activeQoalaOption.duration} Bulan)`
                      : `VAS • Proteksi Qoala (${activeQoalaOption.duration} Bulan)`}
                  </span>
                  <span className="text-[11px] font-mono text-teal-700 dark:text-teal-300">
                    Tier Harga: {activeQoalaOption.rangeLabel}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeQoalaOption.name}
                </div>
                <div className="text-xs text-slate-600 dark:text-teal-100/80 flex flex-wrap items-center gap-1.5">
                  <span>{activeQoalaOption.coverage}</span>
                </div>
              </div>
              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                  {formatIDR(activeQoalaOption.price)}
                </div>
                {onAddToCart && (
                  <button
                    type="button"
                    data-testid="comparison-add-qoala-btn"
                    disabled={isCartLocked}
                    aria-label={`Tambah ${activeQoalaOption.name} ke keranjang`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddToCart({
                        sku: activeQoalaOption.sku,
                        name: activeQoalaOption.name,
                        category: "Qoala",
                        price: activeQoalaOption.price,
                        qty: 1,
                      });
                      setAddedFeedback(`${activeQoalaOption.name} ditambahkan ke Batch Cart!`);
                      setTimeout(() => setAddedFeedback(null), 2500);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 disabled:text-white text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 whitespace-nowrap transition"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isCartLocked ? "Terkunci (BOD)" : `Keranjang Qoala ${activeQoalaOption.duration}B`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2.5 border-t border-teal-200/70 dark:border-teal-500/25 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-200 mr-1">
                Pilih Tenor Qoala:
              </span>
              {bundlingPlan.qoalaOptions.map((qOpt) => {
                const isSelected = qOpt.duration === activeQoalaOption.duration;
                return (
                  <button
                    key={qOpt.duration}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      updateComparisonState((prev) => ({
                        ...prev,
                        selectedQoalaDuration: qOpt.duration,
                      }))
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1.5 border transition ${
                      isSelected
                        ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                        : "bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 dark:hover:bg-teal-800/50"
                    }`}
                  >
                    <span>{qOpt.duration} Bulan</span>
                    {qOpt.isRecommended && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-amber-400 text-slate-950"
                        }`}
                      >
                        ★ Rekomendasi
                      </span>
                    )}
                    <span className="font-mono opacity-85">
                      ({formatIDR(qOpt.price)})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter Tab Kategori Essential Bundling */}
          {bundlingPlan.groups.length === 0 ? (
            <div className="p-4 rounded-xl bg-white border border-teal-200/80 dark:bg-slate-900/75 dark:border-teal-500/30 text-xs text-slate-600 dark:text-teal-200/80">
              {customerMode
                ? "Belum ada aksesoris tersedia di toko yang sesuai dengan tipe "
                : "Belum ada aksesoris ber-SOH > 0 yang sesuai dengan tipe "}
              <strong className="text-slate-900 dark:text-white">{rightDevice.model}</strong>.
            </div>
          ) : (
            <>
              <div className="flex flex-nowrap sm:flex-wrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
                <button
                  type="button"
                  onClick={() =>
                    updateComparisonState((prev) => ({
                      ...prev,
                      activeBundleGroupKey: "ALL",
                    }))
                  }
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition ${
                    activeBundleGroupKey === "ALL"
                      ? "bg-teal-600 text-white border-teal-600"
                      : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 dark:hover:bg-teal-800/50"
                  }`}
                >
                  Semua ({bundlingPlan.groups.length})
                </button>
                {bundlingPlan.groups.map((grp) => (
                  <button
                    key={grp.key}
                    type="button"
                    onClick={() =>
                      updateComparisonState((prev) => ({
                        ...prev,
                        activeBundleGroupKey: grp.key,
                      }))
                    }
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition ${
                      activeBundleGroupKey === grp.key
                        ? "bg-teal-600 text-white border-teal-600"
                        : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 dark:hover:bg-teal-800/50"
                    }`}
                  >
                    {grp.key === "airpods" && <Headphones className="w-3 h-3" />}
                    <span>{grp.label}</span>
                  </button>
                ))}
              </div>

              {/* Grid Kategori Aksesoris Multi-Opsi + Badge BEST SELLER */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
                {visibleGroups.map((group) => {
                  const isGroupCollapsed = Boolean(collapsedBundleGroups[group.key]);
                  return (
                  <div
                    key={group.key}
                    className="rounded-xl bg-white border border-teal-200/80 text-slate-900 dark:bg-slate-900/75 dark:border-teal-500/30 dark:text-slate-100 p-3 sm:p-4 space-y-2.5 sm:space-y-3"
                  >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      {group.key === "airpods" && (
                        <Headphones className="w-4 h-4 text-teal-600 dark:text-teal-300" />
                      )}
                      <h4 className="text-sm font-bold text-teal-950 dark:text-teal-50">
                        {group.label}
                      </h4>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-teal-200/75 mt-0.5">
                      {group.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-teal-500/20 dark:text-teal-200 whitespace-nowrap">
                      {group.options.length} Opsi
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedBundleGroups((prev) => ({
                          ...prev,
                          [group.key]: !prev[group.key],
                        }))
                      }
                      aria-expanded={!isGroupCollapsed}
                      aria-label={`Toggle grup ${group.label}`}
                      className="lg:hidden p-1 rounded bg-teal-100 hover:bg-teal-200 text-teal-900 dark:bg-teal-900/50 dark:hover:bg-teal-800/60 dark:text-teal-100"
                    >
                      {isGroupCollapsed ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className={`${isGroupCollapsed ? "hidden lg:block" : "block"} space-y-2`}>
                  {group.options.map((opt) => {
                    const isChecked = effectiveSelectedSkus.has(opt.sku);
                    const pwp = detectPwpPromoForAccessory({
                      sku: opt.sku,
                      name: `${opt.brand} ${opt.name}`,
                      price: opt.price,
                      deviceLob: selectedLob,
                      deviceSku: rightDevice.sku,
                      activePromos,
                    });
                    return (
                      <div
                        key={opt.sku}
                        className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 transition ${
                          isChecked
                            ? "bg-teal-50 border-teal-500 dark:bg-teal-500/20 dark:border-teal-400/60"
                            : "bg-slate-50/70 border-teal-200/60 dark:bg-slate-950/50 dark:border-teal-500/20"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleBundleOption(opt.sku)}
                            aria-pressed={isChecked}
                            aria-label={`Pilih bundling ${opt.name}`}
                            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                              isChecked
                                ? "bg-teal-600 border-teal-600 text-white"
                                : "border-teal-400 bg-transparent hover:border-teal-600 dark:border-teal-500/60"
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleBundleOption(opt.sku)}
                              aria-pressed={isChecked}
                              className="text-left w-full block"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 dark:bg-teal-500/20 dark:text-teal-200">
                                  {opt.brand}
                                </span>
                                {opt.isBestSeller && (
                                  <span className="inline-flex items-center gap-1 text-xs font-black px-2 py-1 rounded-md bg-amber-300 text-amber-950 border border-amber-600">
                                    ★ BEST SELLER
                                  </span>
                                )}
                                {pwp && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-500 text-white dark:bg-emerald-400 dark:text-slate-950">
                                    {pwp.badgeText}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-white mt-1 whitespace-normal break-words">
                                {opt.name}
                              </div>
                            </button>
                            <ProductAdvantages sku={opt.sku} brand={opt.brand} category={String(accessories.find(a=>normalizeSkuKey(a.SAP_Article??a.sku)===normalizeSkuKey(opt.sku))?.Kategori_Aksesoris??opt.categoryLabel)} name={opt.name}/>
                            {!customerMode && (() => {
                              const sn = accSnBySku.get(normalizeSkuKey(opt.sku));
                              const q = lookupSohQty(sohQtyBySku, opt.sku);
                              if (!sn && q === undefined) return null;
                              return (
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-600 dark:text-teal-200/75">
                                  {sn && <span>SN: {sn}</span>}
                                  {sn && q !== undefined && <span>•</span>}
                                  {q !== undefined && <span>SOH: {q}</span>}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {pwp ? (
                            <div className="text-right">
                              <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                {formatIDR(pwp.promoPrice)}
                              </div>
                              <div className="text-[10px] text-slate-400 dark:text-teal-200/60 line-through whitespace-nowrap">
                                {formatIDR(opt.price)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                              {formatIDR(opt.price)}
                            </span>
                          )}
                          {onAddToCart && (
                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={() => {
                                onAddToCart({
                                  sku: opt.sku,
                                  name: `${opt.brand} - ${opt.name}`,
                                  category: "Accessory",
                                  price: opt.price,
                                  qty: 1,
                                });
                                setAddedFeedback(`${opt.name} masuk ke Batch Cart!`);
                                setTimeout(() => setAddedFeedback(null), 2500);
                              }}
                              aria-label={`Tambah ${opt.name} ke keranjang`}
                              className="px-2 py-1 rounded bg-white border border-teal-300 hover:bg-teal-600 hover:text-white hover:border-teal-600 disabled:opacity-40 text-[10px] font-bold text-teal-900 dark:bg-teal-900/50 dark:border-teal-500/40 dark:text-teal-100 dark:hover:bg-teal-600 transition"
                            >
                              {isCartLocked ? "BOD Lock" : "+ Cart"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
                  );
                })}
          </div>
            </>
          )}

          {onAddToCart && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-teal-200 dark:border-teal-500/30">
              {addedFeedback ? (
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  {addedFeedback}
                </div>
              ) : (
                <span className="text-xs text-slate-600 dark:text-teal-200/80">
                  Pilih varian unit untuk keranjang:
                </span>
              )}

              <div className="flex flex-wrap gap-2.5 ml-auto">
                <button
                  type="button"
                  data-testid="add-unit-only-btn"
                  disabled={isCartLocked}
                  onClick={() => handleOpenVariantModal(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white text-teal-900 border border-teal-300 hover:bg-teal-100 disabled:opacity-40 dark:bg-teal-900/50 dark:text-teal-100 dark:border-teal-500/40 dark:hover:bg-teal-800/60 transition"
                >
                  {isCartLocked ? "Terkunci (BOD)" : "+ Unit Saja"}
                </button>
                <button
                  type="button"
                  data-testid="add-unit-bundle-btn"
                  disabled={isCartLocked}
                  onClick={() => handleOpenVariantModal(true)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 disabled:text-white text-white flex items-center gap-2 shadow transition"
                >
                  <ShoppingBag className="w-4 h-4" />
                  {isCartLocked ? "Jalankan BOD untuk Cart" : "+ Unit & Essential Bundling"}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Modal Pilihan Warna & Storage (Hanya Varian SOH > 0) */}
      {variantModalState.open && rightDevice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-zinc-950/75 backdrop-blur-sm"
          onClick={handleCloseVariantModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="variant-picker-modal-title"
            data-testid="variant-picker-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden text-zinc-900 dark:text-zinc-100"
          >
            {/* Header Modal (Sticky) */}
            <div className="sticky top-0 z-10 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3 bg-zinc-50/95 dark:bg-zinc-900/95 backdrop-blur-sm shrink-0">
              <div className="min-w-0">
                <h3
                  id="variant-picker-modal-title"
                  className="text-sm sm:text-base font-extrabold text-zinc-900 dark:text-white leading-snug"
                >
                  Pilih Warna &amp; Storage — {rightDevice.model}
                </h3>
                <p
                  data-testid="variant-modal-mode-subtitle"
                  className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400"
                >
                  <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Mode:{" "}
                    {variantModalState.includeBundle
                      ? "Unit & Essential Bundling"
                      : "Unit Saja"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseVariantModal}
                aria-label="Tutup dialog pilihan varian"
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body Modal */}
            <div className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto space-y-4">
              {sohReadyModalVariants.length === 0 ? (
                <div
                  data-testid="variant-modal-empty-soh"
                  className="rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3"
                >
                  <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs sm:text-sm text-amber-900 dark:text-amber-200 font-medium leading-relaxed">
                    Stok fisik (SOH) untuk semua warna &amp; storage{" "}
                    <strong className="font-bold">{rightDevice.model}</strong>{" "}
                    saat ini kosong (SOH: 0).
                  </div>
                </div>
              ) : (
                <>
                  {/* Bagian 1 — Pilih Warna */}
                  <div
                    data-testid="variant-picker-color-section"
                    className="space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                        1. Pilih Warna
                      </span>
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        {modalSelection.availableColors.length} warna tersedia (SOH &gt; 0)
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label={`Pilih warna untuk ${rightDevice.model}`}
                      className="flex flex-wrap gap-2"
                    >
                      {modalSelection.availableColors.map((color) => {
                        const isSelected =
                          color.toLowerCase() ===
                          modalSelection.selectedColor.toLowerCase();
                        return (
                          <button
                            key={color}
                            type="button"
                            aria-pressed={isSelected}
                            data-testid="variant-modal-color-option"
                            data-color={color}
                            onClick={() => handleSelectModalColor(color)}
                            className={`min-h-[36px] inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold transition ${
                              isSelected
                                ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:border-blue-500 dark:text-blue-200 shadow-sm ring-1 ring-blue-500/30"
                                : "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-200 hover:border-blue-300 dark:hover:border-blue-700"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-3 h-3 rounded-full border shrink-0 ${getColorSwatchClass(
                                color
                              )}`}
                            />
                            <span>{color}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bagian 2 — Pilih Storage (Menampilkan Kapasitas + Harga) */}
                  <div
                    data-testid="variant-picker-storage-section"
                    className="space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                        2. Pilih Storage
                      </span>
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Ready untuk {modalSelection.selectedColor}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label={`Pilih kapasitas storage untuk ${rightDevice.model} warna ${modalSelection.selectedColor}`}
                      className="flex flex-wrap gap-2"
                    >
                      {modalStoragePriceOptions.map((opt) => {
                        const isSelected =
                          opt.storage.toLowerCase() ===
                          modalSelection.selectedStorage.toLowerCase();
                        return (
                          <button
                            key={opt.storage}
                            type="button"
                            aria-pressed={isSelected}
                            data-testid="variant-modal-storage-option"
                            data-storage={opt.storage}
                            onClick={() => handleSelectModalStorage(opt.storage)}
                            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs transition ${
                              isSelected
                                ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                                : "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/70 text-zinc-800 dark:text-zinc-200 hover:border-blue-300 dark:hover:border-blue-700"
                            }`}
                          >
                            <span className="font-bold">{opt.storage}</span>
                            <span
                              className={`text-[11px] font-semibold tabular-nums ${
                                isSelected
                                  ? "text-blue-100"
                                  : "text-blue-600 dark:text-blue-400"
                              }`}
                            >
                              • {formatStoragePriceCompact(opt.activePrice)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Kartu Ringkasan Varian Terpilih + Kalkulasi Transparan */}
                  {selectedModalVariantOption && (() => {
                    const accessoriesTotal = selectedAccessoryItems.reduce(
                      (sum, item) => sum + item.price,
                      0
                    );
                    const modalSummary = calculateVariantBundleSummary({
                      unitPrice: selectedModalVariantOption.activePrice,
                      qoalaPrice: modalQoalaPreview?.price || 0,
                      accessoriesTotal,
                      includeBundle: variantModalState.includeBundle,
                    });

                    return (
                      <div
                        data-testid="variant-modal-summary-card"
                        className="rounded-xl border-2 border-blue-600/30 dark:border-blue-500/40 bg-blue-50/75 dark:bg-blue-950/30 p-3.5 sm:p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                              Varian Terpilih
                            </div>
                            <div
                              data-testid="variant-modal-summary-title"
                              className="mt-0.5 text-sm sm:text-base font-extrabold text-zinc-900 dark:text-white leading-snug break-words"
                            >
                              {rightDevice.model} —{" "}
                              {selectedModalVariantOption.color === "Standar" &&
                              selectedModalVariantOption.storage === "Standar"
                                ? "Standar"
                                : selectedModalVariantOption.color === "Standar"
                                ? selectedModalVariantOption.storage
                                : selectedModalVariantOption.storage === "Standar"
                                ? selectedModalVariantOption.color
                                : `${selectedModalVariantOption.color} • ${selectedModalVariantOption.storage}`}
                            </div>
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            {(() => {
                              const normalVal = Number(selectedModalVariantOption.variant?.price || 0);
                              const activeVal = selectedModalVariantOption.activePrice;
                              const hasDisc = activeVal > 0 && normalVal > activeVal;
                              return (
                                <>
                                  {hasDisc && (
                                    <div className="text-[11px] text-zinc-400 line-through tabular-nums whitespace-nowrap">
                                      {formatIDR(normalVal)}
                                    </div>
                                  )}
                                  <div
                                    data-testid="variant-modal-summary-price"
                                    className="text-sm sm:text-base font-extrabold text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap"
                                  >
                                    {activeVal > 0
                                      ? formatIDR(activeVal)
                                      : "Hubungi Staff"}
                                  </div>
                                  {hasDisc && (
                                    <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 tabular-nums">
                                      Hemat {formatIDR(normalVal - activeVal)}
                                    </span>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-blue-200/70 dark:border-blue-800/50">
                          <span
                            data-testid="variant-modal-summary-soh"
                            className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          >
                            SOH: {selectedModalVariantOption.onHandQty} unit
                          </span>
                          <div
                            data-testid="variant-modal-summary-sku"
                            className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400"
                          >
                            SKU: {selectedModalVariantOption.sku}
                            {(selectedModalVariantOption.upc ||
                              selectedModalVariantOption.variant.barcode) && (
                              <span>
                                {" "}
                                • UPC:{" "}
                                {selectedModalVariantOption.upc ||
                                  selectedModalVariantOption.variant.barcode}
                              </span>
                            )}
                          </div>
                        </div>

                        {variantModalState.includeBundle && (
                          <div
                            data-testid="variant-modal-bundle-breakdown"
                            className="pt-2.5 border-t border-blue-200/80 dark:border-blue-800/60 space-y-1.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2 text-zinc-700 dark:text-zinc-300">
                              <span>Harga Unit</span>
                              <span className="font-bold tabular-nums">
                                {formatIDR(modalSummary.unitPrice)}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-2 text-emerald-700 dark:text-emerald-300">
                              <div className="min-w-0">
                                <div className="font-semibold">+ Paket Bundling</div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                                  {modalQoalaPreview
                                    ? `${
                                        /\(\s*(12|18|24)\s*(bulan|bln)\s*\)/i.test(
                                          modalQoalaPreview.name
                                        )
                                          ? modalQoalaPreview.name
                                          : `${modalQoalaPreview.name} (${modalQoalaPreview.duration} Bln)`
                                      } (${formatIDR(modalQoalaPreview.price)})`
                                    : "Tanpa Qoala"}
                                  {" + "}
                                  {selectedAccessoryItems.length} Aksesoris (
                                  {formatIDR(modalSummary.accessoriesTotal)})
                                </div>
                              </div>
                              <span className="font-bold tabular-nums shrink-0">
                                + {formatIDR(modalSummary.bundlingTotal)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-blue-200/80 dark:border-blue-800/60 text-sm font-extrabold text-zinc-900 dark:text-white">
                              <span>= Total Estimasi</span>
                              <span
                                data-testid="variant-modal-bundle-grand-total"
                                className="text-blue-700 dark:text-blue-300 tabular-nums"
                              >
                                {formatIDR(modalSummary.grandTotal)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            {/* Footer Modal (Sticky) */}
            <div className="sticky bottom-0 z-10 px-4 sm:px-6 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/95 dark:bg-zinc-900/95 backdrop-blur-sm flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                data-testid={
                  sohReadyModalVariants.length === 0
                    ? "variant-modal-close-btn"
                    : "variant-modal-cancel-btn"
                }
                onClick={handleCloseVariantModal}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
              >
                {sohReadyModalVariants.length === 0 ? "Tutup" : "Batal"}
              </button>
              <button
                type="button"
                data-testid="variant-modal-confirm-btn"
                disabled={
                  sohReadyModalVariants.length === 0 ||
                  !selectedModalVariantOption
                }
                onClick={handleConfirmVariantToCart}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:text-zinc-500 disabled:cursor-not-allowed text-white inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>+ Masukkan ke Keranjang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
