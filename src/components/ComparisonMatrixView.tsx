"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Layers,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { LOB_APPLE_DEVICES, LobDeviceSpec } from "../data/lobDevices";

interface ComparisonMatrixViewProps {
  customDevices?: any[];
  onAddToCart?: (item: {
    sku: string;
    name: string;
    category: string;
    price: number;
    qty: number;
  }) => void;
}

type LobCategory = "iPhone" | "iPad" | "MacBook" | "Apple Watch" | "AirPods";

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val);

// Tambahan daftar lengkap Legacy Apple Devices (termasuk AirPods & seri lama lintas LOB)
const EXTRA_LEGACY_DEVICES: LobDeviceSpec[] = [
  // iPhone Legacy
  { id: "leg-ip16pm", sku: "LEG-IP16PM", lob: "iPhone", model: "iPhone 16 Pro Max", variant: "Legacy", year: 2024, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A18 Pro", chipScore: 95, display: "6.9\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "48MP Fusion + 5x Telephoto", battery: "Hingga 33 jam video", port: "USB-C (USB 3)", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ip16p", sku: "LEG-IP16P", lob: "iPhone", model: "iPhone 16 Pro", variant: "Legacy", year: 2024, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A18 Pro", chipScore: 94, display: "6.3\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "48MP Fusion + 5x Telephoto", battery: "Hingga 27 jam video", port: "USB-C (USB 3)", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ip16plus", sku: "LEG-IP16PLUS", lob: "iPhone", model: "iPhone 16 Plus", variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "A18", chipScore: 88, display: "6.7\" Super Retina XDR", refreshRate: "60Hz", camera: "48MP Fusion Dual Camera", battery: "Hingga 27 jam video", port: "USB-C (USB 2)", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ip16", sku: "LEG-IP16", lob: "iPhone", model: "iPhone 16", variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "A18", chipScore: 87, display: "6.1\" Super Retina XDR", refreshRate: "60Hz", camera: "48MP Fusion Dual Camera", battery: "Hingga 22 jam video", port: "USB-C (USB 2)", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ip15pm", sku: "LEG-IP15PM", lob: "iPhone", model: "iPhone 15 Pro Max", variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A17 Pro", chipScore: 90, display: "6.7\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "48MP Pro + 5x Telephoto", battery: "Hingga 29 jam video", port: "USB-C (USB 3)", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ip15p", sku: "LEG-IP15P", lob: "iPhone", model: "iPhone 15 Pro", variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A17 Pro", chipScore: 89, display: "6.1\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "48MP Pro + 3x Telephoto", battery: "Hingga 23 jam video", port: "USB-C (USB 3)", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ip15plus", sku: "LEG-IP15PLUS", lob: "iPhone", model: "iPhone 15 Plus", variant: "Legacy", year: 2023, isActive: false, segment: "Base/Entry", price: 0, chip: "A16 Bionic", chipScore: 82, display: "6.7\" Super Retina XDR", refreshRate: "60Hz", camera: "48MP Dual Camera", battery: "Hingga 26 jam video", port: "USB-C (USB 2)", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip15", sku: "LEG-IP15", lob: "iPhone", model: "iPhone 15", variant: "Legacy", year: 2023, isActive: false, segment: "Base/Entry", price: 0, chip: "A16 Bionic", chipScore: 81, display: "6.1\" Super Retina XDR", refreshRate: "60Hz", camera: "48MP Dual Camera", battery: "Hingga 20 jam video", port: "USB-C (USB 2)", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14pm", sku: "LEG-IP14PM", lob: "iPhone", model: "iPhone 14 Pro Max", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A16 Bionic", chipScore: 82, display: "6.7\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "48MP Pro RAW Triple", battery: "Hingga 29 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14p", sku: "LEG-IP14P", lob: "iPhone", model: "iPhone 14 Pro", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A16 Bionic", chipScore: 81, display: "6.1\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "48MP Pro RAW Triple", battery: "Hingga 23 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14plus", sku: "LEG-IP14PLUS", lob: "iPhone", model: "iPhone 14 Plus", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 76, display: "6.7\" Super Retina XDR", refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 26 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip14", sku: "LEG-IP14", lob: "iPhone", model: "iPhone 14", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 75, display: "6.1\" Super Retina XDR", refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 20 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13pm", sku: "LEG-IP13PM", lob: "iPhone", model: "iPhone 13 Pro Max", variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A15 Bionic", chipScore: 76, display: "6.7\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "12MP Pro Triple", battery: "Hingga 28 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13p", sku: "LEG-IP13P", lob: "iPhone", model: "iPhone 13 Pro", variant: "Legacy", year: 2021, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A15 Bionic", chipScore: 75, display: "6.1\" Super Retina XDR", refreshRate: "120Hz ProMotion", camera: "12MP Pro Triple", battery: "Hingga 22 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip13", sku: "LEG-IP13", lob: "iPhone", model: "iPhone 13 / 13 mini", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A15 Bionic", chipScore: 74, display: "6.1\" / 5.4\" OLED", refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 19 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip12pro", sku: "LEG-IP12PRO", lob: "iPhone", model: "iPhone 12 Pro / 12 Pro Max", variant: "Legacy", year: 2020, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A14 Bionic", chipScore: 68, display: "6.1\" / 6.7\" OLED", refreshRate: "60Hz", camera: "12MP Triple + LiDAR", battery: "Hingga 17–20 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip12", sku: "LEG-IP12", lob: "iPhone", model: "iPhone 12 / 12 mini", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "A14 Bionic", chipScore: 67, display: "6.1\" / 5.4\" OLED", refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip11pro", sku: "LEG-IP11PRO", lob: "iPhone", model: "iPhone 11 Pro / 11 Pro Max", variant: "Legacy", year: 2019, isActive: false, segment: "Pro/Flagship", price: 0, chip: "A13 Bionic", chipScore: 60, display: "5.8\" / 6.5\" OLED", refreshRate: "60Hz", camera: "12MP Triple Camera", battery: "Hingga 18–20 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ip11", sku: "LEG-IP11", lob: "iPhone", model: "iPhone 11", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "A13 Bionic", chipScore: 58, display: "6.1\" Liquid Retina LCD", refreshRate: "60Hz", camera: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipse", sku: "LEG-IPSE", lob: "iPhone", model: "iPhone SE (Gen 2 / Gen 3)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A13 / A15 Bionic", chipScore: 65, display: "4.7\" Retina HD LCD", refreshRate: "60Hz", camera: "12MP Single Camera", battery: "Hingga 15 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipxr", sku: "LEG-IPXR", lob: "iPhone", model: "iPhone XR / XS / XS Max", variant: "Legacy", year: 2018, isActive: false, segment: "Base/Entry", price: 0, chip: "A12 Bionic", chipScore: 50, display: "6.1\" LCD / 5.8\"-6.5\" OLED", refreshRate: "60Hz", camera: "12MP Camera", battery: "Hingga 15 jam video", port: "Lightning", appleIntelligence: false, keyHighlights: [] },

  // iPad Legacy
  { id: "leg-ipadpro-m2", sku: "LEG-IPADPRO-M2", lob: "iPad", model: "iPad Pro 11\" / 12.9\" (M1 / M2)", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M1 / M2", chipScore: 86, display: "Liquid Retina / XDR", refreshRate: "120Hz ProMotion", camera: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipadair-m1", sku: "LEG-IPADAIR-M1", lob: "iPad", model: "iPad Air (Gen 4 / Gen 5 M1)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A14 / Apple M1", chipScore: 80, display: "10.9\" Liquid Retina", refreshRate: "60Hz", camera: "12MP Wide", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-ipad10", sku: "LEG-IPAD10", lob: "iPad", model: "iPad (Gen 10)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "A14 Bionic", chipScore: 68, display: "10.9\" Liquid Retina", refreshRate: "60Hz", camera: "12MP Landscape", battery: "Hingga 10 jam", port: "USB-C", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipad9", sku: "LEG-IPAD9", lob: "iPad", model: "iPad (Gen 8 / Gen 9)", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A12 / A13 Bionic", chipScore: 58, display: "10.2\" Retina Display", refreshRate: "60Hz", camera: "8MP Back / 12MP Front", battery: "Hingga 10 jam", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ipadmini6", sku: "LEG-IPADMINI6", lob: "iPad", model: "iPad mini (Gen 5 / Gen 6)", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "A12 / A15 Bionic", chipScore: 72, display: "7.9\" / 8.3\" Liquid Retina", refreshRate: "60Hz", camera: "12MP Wide", battery: "Hingga 10 jam", port: "Lightning / USB-C", appleIntelligence: false, keyHighlights: [] },

  // MacBook Legacy
  { id: "leg-mba-m3", sku: "LEG-MBA-M3", lob: "MacBook", model: "MacBook Air 13\" / 15\" (M3)", variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price:
