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
  accessories?: any[];
  qoalaTiers?: any[];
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
  { id: "leg-mba-m3", sku: "LEG-MBA-M3", lob: "MacBook", model: "MacBook Air 13\" / 15\" (M3)", variant: "Legacy", year: 2024, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M3", chipScore: 90, display: "13.6\" / 15.3\" Liquid Retina", refreshRate: "60Hz", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba-m2", sku: "LEG-MBA-M2", lob: "MacBook", model: "MacBook Air 13\" / 15\" (M2)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M2", chipScore: 84, display: "13.6\" / 15.3\" Liquid Retina", refreshRate: "60Hz", camera: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mba-m1", sku: "LEG-MBA-M1", lob: "MacBook", model: "MacBook Air 13\" (M1)", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple M1", chipScore: 78, display: "13.3\" Retina Display", refreshRate: "60Hz", camera: "720p FaceTime HD", battery: "Hingga 18 jam", port: "2x Thunderbolt / USB 4", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp-13", sku: "LEG-MBP-13", lob: "MacBook", model: "MacBook Pro 13\" (M1 / M2 Touch Bar)", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple M1 / M2", chipScore: 82, display: "13.3\" Retina 500 nits", refreshRate: "60Hz", camera: "720p FaceTime HD", battery: "Hingga 20 jam", port: "2x Thunderbolt", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mbp-14-16", sku: "LEG-MBP-14-16", lob: "MacBook", model: "MacBook Pro 14\" / 16\" (M1 Pro / M2 Pro)", variant: "Legacy", year: 2023, isActive: false, segment: "Pro/Flagship", price: 0, chip: "M1 Pro / M2 Pro", chipScore: 91, display: "Liquid Retina XDR", refreshRate: "120Hz ProMotion", camera: "1080p + 6-Speaker", battery: "Hingga 18–22 jam", port: "HDMI, SDXC, MagSafe 3", appleIntelligence: true, keyHighlights: [] },
  { id: "leg-mac-intel", sku: "LEG-MAC-INTEL", lob: "MacBook", model: "MacBook Air / Pro (Intel Core i5 / i7)", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "Intel Core i5 / i7", chipScore: 45, display: "13.3\" / 16\" Retina", refreshRate: "60Hz", camera: "720p HD", battery: "Hingga 10–11 jam", port: "USB-C Thunderbolt 3", appleIntelligence: false, keyHighlights: [] },

  // Apple Watch Legacy
  { id: "leg-aw-s9", sku: "LEG-AW-S9", lob: "Apple Watch", model: "Apple Watch Series 9", variant: "Legacy", year: 2023, isActive: false, segment: "Base/Entry", price: 0, chip: "S9 SiP (Double Tap)", chipScore: 85, display: "Always-On Retina 2000 nits", refreshRate: "LTPO OLED", camera: "Sensor Oksigen & EKG", battery: "Hingga 18 jam (36j Low Power)", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s8", sku: "LEG-AW-S8", lob: "Apple Watch", model: "Apple Watch Series 8 / Series 7", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "S8 / S7 SiP", chipScore: 76, display: "Always-On Retina 1000 nits", refreshRate: "LTPO OLED", camera: "Sensor Suhu & EKG", battery: "Hingga 18 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-se", sku: "LEG-AW-SE", lob: "Apple Watch", model: "Apple Watch SE (Gen 1 / Gen 2)", variant: "Legacy", year: 2022, isActive: false, segment: "Base/Entry", price: 0, chip: "S5 / S8 SiP", chipScore: 72, display: "Retina LTPO 1000 nits", refreshRate: "60Hz", camera: "Deteksi Jatuh & Tabrakan", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-s6", sku: "LEG-AW-S6", lob: "Apple Watch", model: "Apple Watch Series 6 / Series 5 / Series 4", variant: "Legacy", year: 2020, isActive: false, segment: "Base/Entry", price: 0, chip: "S6 / S5 / S4 SiP", chipScore: 60, display: "Retina OLED", refreshRate: "60Hz", camera: "Monitor Detak Jantung", battery: "Hingga 18 jam", port: "Magnetic Charger", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-aw-u1", sku: "LEG-AW-U1", lob: "Apple Watch", model: "Apple Watch Ultra (Gen 1)", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "S8 SiP", chipScore: 80, display: "49mm Titanium 2000 nits", refreshRate: "LTPO OLED", camera: "Dual-Freq GPS + Depth Gauge", battery: "Hingga 36 jam", port: "Magnetic Fast Charger", appleIntelligence: false, keyHighlights: [] },

  // AirPods Legacy
  { id: "leg-ap-pro2l", sku: "LEG-AP-PRO2L", lob: "AirPods", model: "AirPods Pro (Gen 2 Lightning)", variant: "Legacy", year: 2022, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple H2 Chip", chipScore: 84, display: "In-Ear Silicone Tips", refreshRate: "Adaptive EQ", camera: "2x Active Noise Cancellation", battery: "Hingga 6 jam (30j dengan case)", port: "Lightning / MagSafe", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-pro1", sku: "LEG-AP-PRO1", lob: "AirPods", model: "AirPods Pro (Gen 1)", variant: "Legacy", year: 2019, isActive: false, segment: "Pro/Flagship", price: 0, chip: "Apple H1 Chip", chipScore: 68, display: "In-Ear Silicone Tips", refreshRate: "Adaptive EQ", camera: "Active Noise Cancellation", battery: "Hingga 4.5 jam (24j dengan case)", port: "Lightning / Wireless", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-3", sku: "LEG-AP-3", lob: "AirPods", model: "AirPods (Gen 3)", variant: "Legacy", year: 2021, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple H1 Chip", chipScore: 70, display: "Open-Ear Contoured", refreshRate: "Adaptive EQ", camera: "Personalized Spatial Audio", battery: "Hingga 6 jam (30j dengan case)", port: "Lightning / MagSafe", appleIntelligence: false, keyHighlights: [] },
  { id: "leg-ap-2", sku: "LEG-AP-2", lob: "AirPods", model: "AirPods (Gen 2)", variant: "Legacy", year: 2019, isActive: false, segment: "Base/Entry", price: 0, chip: "Apple H1 Chip", chipScore: 58, display: "Classic Stem Design", refreshRate: "Standard Audio", camera: "Dual Beamforming Mics", battery: "Hingga 5 jam (24j dengan case)", port: "Lightning", appleIntelligence: false, keyHighlights: [] },
];

// Fallback model aktif AirPods agar selalu tersedia di Rekomendasi Upgrade / Model B
const FALLBACK_ACTIVE_AIRPODS: LobDeviceSpec[] = [
  {
    id: "act-ap4",
    sku: "APPMXP63ID/A",
    lob: "AirPods" as any,
    model: "AirPods 4",
    variant: "Standard",
    year: 2024,
    isActive: true,
    segment: "Base/Entry",
    price: 2499000,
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
    sku: "APPMXP93ID/A",
    lob: "AirPods" as any,
    model: "AirPods 4 with Active Noise Cancellation",
    variant: "ANC",
    year: 2024,
    isActive: true,
    segment: "Base/Entry",
    price: 3199000,
    chip: "Apple H2 Chip",
    chipScore: 89,
    display: "Open-Ear + Speaker Case",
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
    id: "act-app2-usbc",
    sku: "APPMTJ03ID/A",
    lob: "AirPods" as any,
    model: "AirPods Pro 2 (USB-C)",
    variant: "USB-C",
    year: 2024,
    isActive: true,
    segment: "Pro/Flagship",
    price: 3999000,
    promoPrice: 3799000,
    chip: "Apple H2 Chip",
    chipScore: 94,
    display: "In-Ear 4 Ukuran Ear Tips",
    refreshRate: "Adaptive Audio",
    camera: "2x Pro ANC + Conversation Awareness + Hearing Health",
    battery: "Hingga 6 jam (30 jam dengan case)",
    port: "USB-C + MagSafe + U1 Find My",
    appleIntelligence: false,
    keyHighlights: [
      "Peredam kebisingan aktif hingga 2x lebih senyap dengan fitur Conversation Awareness",
      "Tahan debu, keringat, dan air IP54 pada AirPods maupun MagSafe Charging Case",
    ],
  },
  {
    id: "act-apmax-usbc",
    sku: "APPMWW43ID/A",
    lob: "AirPods" as any,
    model: "AirPods Max (USB-C)",
    variant: "USB-C",
    year: 2024,
    isActive: true,
    segment: "Pro/Flagship",
    price: 8999000,
    chip: "Dual Apple H1 Chip",
    chipScore: 95,
    display: "Over-Ear Knit Mesh Canopy",
    refreshRate: "Computational Audio",
    camera: "Pro-Level ANC + Lossless USB-C Audio",
    battery: "Hingga 20 jam dengan ANC aktif",
    port: "USB-C",
    appleIntelligence: false,
    keyHighlights: [
      "Audio high-fidelity dengan driver dinamis rancangan Apple & Pro-level ANC",
      "Konektor USB-C universal untuk pengisian daya maupun audio lossless",
    ],
  },
];

export default function ComparisonMatrixView({
  customDevices = [],
  accessories = [],
  qoalaTiers = [],
  onAddToCart,
}: ComparisonMatrixViewProps) {
  const [selectedLob, setSelectedLob] = useState<LobCategory>("iPhone");
  const [mode, setMode] = useState<"UPGRADE" | "HEAD_TO_HEAD">("UPGRADE");
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  // Gabungkan data bawaan LOB_APPLE_DEVICES + EXTRA_LEGACY_DEVICES + data upload Excel/Google Sheets jika ada
  const allDevices: LobDeviceSpec[] = useMemo(() => {
    const safeCustom = Array.isArray(customDevices) ? customDevices : [];
    const safeStatic = Array.isArray(LOB_APPLE_DEVICES) ? LOB_APPLE_DEVICES : [];
    const referenceCatalog: LobDeviceSpec[] = [
      ...safeStatic,
      ...EXTRA_LEGACY_DEVICES,
      ...FALLBACK_ACTIVE_AIRPODS,
    ];

    const mappedCustom: LobDeviceSpec[] =
      safeCustom.length > 0
        ? safeCustom
            .filter(
              (d: any) =>
                d &&
                typeof d === "object" &&
                (Number(d.Promo || d.Promo_Price || d.promoPrice || d.SRP || d.Price || d.price || 0) > 0)
            )
            .map((d: any, idx: number) => {
              const modelName = String(
                d.Model || d.model || d.Nama_Produk || `Apple Device ${idx + 1}`
              );
              const rawLob = String(d.LOB || d.lob || "");
              const detectedLob = /airpods/i.test(`${modelName} ${rawLob}`)
                ? "AirPods"
                : /ipad/i.test(`${modelName} ${rawLob}`)
                ? "iPad"
                : /mac/i.test(`${modelName} ${rawLob}`)
                ? "MacBook"
                : /watch/i.test(`${modelName} ${rawLob}`)
                ? "Apple Watch"
                : rawLob || "iPhone";
              const isPro = /pro|max|ultra/i.test(modelName);

              // Cocokkan spesifikasi teknis akurat dari katalog referensi jika kolom spek di Sheets kosong
              const normTarget = normalizeModelKey(modelName);
              const matchedRef = referenceCatalog.find(
                (ref) =>
                  ref &&
                  String(ref.lob).toLowerCase() === detectedLob.toLowerCase() &&
                  normalizeModelKey(ref.model) === normTarget
              );

              const resolvedChip = String(
                d.Chip || d.chip || matchedRef?.chip || "Apple Silicon"
              );
              const resolvedDisplay = String(
                d.Display ||
                  d.display ||
                  matchedRef?.display ||
                  "Retina XDR Display"
              );
              const resolvedRefresh = String(
                d.RefreshRate ||
                  d.refreshRate ||
                  matchedRef?.refreshRate ||
                  (isPro ? "120Hz ProMotion" : "60Hz")
              );
              const resolvedCamera = String(
                d.Camera ||
                  d.camera ||
                  matchedRef?.camera ||
                  "Advanced Apple Camera"
              );
              const resolvedBattery = String(
                d.Battery ||
                  d.battery ||
                  matchedRef?.battery ||
                  "All-Day Battery Life"
              );
              const resolvedPort = String(
                d.Port || d.port || matchedRef?.port || "USB-C"
              );
              const resolvedAi =
                typeof d.appleIntelligence === "boolean"
                  ? d.appleIntelligence
                  : matchedRef
                  ? matchedRef.appleIntelligence
                  : detectedLob !== "AirPods" && detectedLob !== "Apple Watch";

              return {
                id: String(d.id || `custom-dev-${idx}`),
                sku: String(d.SKU || d.sku || `SKU-DEV-${idx + 1}`),
                lob: detectedLob as any,
                model: modelName,
                variant: String(
                  d.Storage || d.Variant || d.variant || "Standard"
                ),
                year: Number(d.Year || matchedRef?.year || 2026),
                isActive: d.Status ? d.Status !== "Legacy" : true,
                segment: isPro ? "Pro/Flagship" : "Base/Entry",
                price: Number(d.SRP || d.Price || d.price || 0),
                promoPrice:
                  Number(d.Promo || d.Promo_Price || d.promoPrice || 0) ||
                  undefined,
                chip: resolvedChip,
                chipScore: Number(
                  d.chipScore || matchedRef?.chipScore || (isPro ? 96 : 85)
                ),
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
        : [];

    const basePool: LobDeviceSpec[] = [...mappedCustom];

    safeStatic.forEach((st) => {
      if (!st) return;
      const stModelKey = normalizeModelKey(st.model);
      const stStorageKey = normalizeStorageKey(st.variant, st.model);
      const alreadyExists = basePool.some((b) => {
        if (b.sku && st.sku && b.sku.toLowerCase() === st.sku.toLowerCase()) return true;
        if (b.isActive !== st.isActive || b.lob !== st.lob) return false;
        const bModelKey = normalizeModelKey(b.model);
        const bStorageKey = normalizeStorageKey(b.variant, b.model);
        return (
          bModelKey === stModelKey &&
          (!stStorageKey || !bStorageKey || bStorageKey === stStorageKey)
        );
      });
      if (!alreadyExists) {
        basePool.push(st);
      }
    });

    EXTRA_LEGACY_DEVICES.forEach((leg) => {
      if (
        !basePool.some(
          (b) =>
            !b.isActive &&
            b.lob === leg.lob &&
            String(b.model || "").toLowerCase() === leg.model.toLowerCase()
        )
      ) {
        basePool.push(leg);
      }
    });

    FALLBACK_ACTIVE_AIRPODS.forEach((ap) => {
      if (
        !basePool.some(
          (b) =>
            b.isActive &&
            b.lob === ("AirPods" as any) &&
            String(b.model || "").toLowerCase() === ap.model.toLowerCase()
        )
      ) {
        basePool.push(ap);
      }
    });

    return basePool;
  }, [customDevices]);

  const activeList = useMemo(
    () =>
      (Array.isArray(allDevices) ? allDevices : []).filter(
        (d) => d && d.lob === (selectedLob as any) && d.isActive
      ),
    [allDevices, selectedLob]
  );

  const baselineList = useMemo(
    () =>
      mode === "UPGRADE"
        ? (Array.isArray(allDevices) ? allDevices : []).filter(
            (d) => d && d.lob === (selectedLob as any) && !d.isActive
          )
        : activeList,
    [allDevices, selectedLob, mode, activeList]
  );

  // Daftar nama model unik untuk dropdown Model B (TANPA storage & harga)
  const uniqueActiveModels = useMemo(() => {
    const safeActive = Array.isArray(activeList) ? activeList : [];
    return Array.from(
      new Set(safeActive.map((d) => String(d.model || "").trim()))
    ).filter(Boolean);
  }, [activeList]);

  const [leftId, setLeftId] = useState<string>("");
  const [rightModel, setRightModel] = useState<string>("");
  const [rightId, setRightId] = useState<string>("");

  const leftDevice = useMemo(() => {
    const safeBaseline = Array.isArray(baselineList) ? baselineList : [];
    return safeBaseline.find((d) => d.id === leftId) || safeBaseline[0];
  }, [baselineList, leftId]);

  const selectedRightModelName = useMemo(() => {
    if (rightModel && uniqueActiveModels.includes(rightModel)) {
      return rightModel;
    }
    return uniqueActiveModels[0] || "";
  }, [rightModel, uniqueActiveModels]);

  const variantsForSelectedModel = useMemo(
    () =>
      (Array.isArray(activeList) ? activeList : []).filter(
        (d) => d && String(d.model || "").trim() === selectedRightModelName
      ),
    [activeList, selectedRightModelName]
  );

  const rightDevice = useMemo(() => {
    const safeVariants = Array.isArray(variantsForSelectedModel)
      ? variantsForSelectedModel
      : [];
    return safeVariants.find((d) => d.id === rightId) || safeVariants[0];
  }, [variantsForSelectedModel, rightId]);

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

  // Ambil tier Qoala 24 Bulan langsung dari data Google Sheets ("3 Proteksi Qoala")
  const resolveLiveQoala24 = (devicePrice: number) => {
    const safePrice = Number(devicePrice || 0);
    const safeTiers = Array.isArray(qoalaTiers)
      ? qoalaTiers.filter((q: any) => q && typeof q === "object")
      : [];

    if (safeTiers.length > 0) {
      const matched =
        safeTiers.find(
          (q: any) =>
            safePrice >= Number(q.Min_Harga ?? 0) &&
            safePrice <= Number(q.Max_Harga ?? 999999999)
        ) || safeTiers[safeTiers.length - 1];

      if (matched && Number(matched.Premi_24_Bln) > 0) {
        return {
          sku: String(matched.SKU_24_Bln || `${matched.Kode_Tier}-24M`),
          name: `Proteksi Qoala ${matched.Kode_Tier} (24 Bulan)`,
          price: Number(matched.Premi_24_Bln),
        };
      }
    }

    // Fallback resmi sesuai tab 3 Proteksi Qoala
    if (safePrice <= 3000000) {
      return {
        sku: "KLABRONZE-24M",
        name: "Proteksi Qoala KLABRONZE (24 Bulan)",
        price: 280000,
      };
    }
    if (safePrice <= 5000000) {
      return {
        sku: "KLASILVER-24M",
        name: "Proteksi Qoala KLASILVER (24 Bulan)",
        price: 490000,
      };
    }
    if (safePrice <= 10000000) {
      return {
        sku: "KLAGOLD-24M",
        name: "Proteksi Qoala KLAGOLD (24 Bulan)",
        price: 700000,
      };
    }
    if (safePrice <= 20000000) {
      return {
        sku: "KLAEMERALD-24M",
        name: "Proteksi Qoala KLAEMERALD (24 Bulan)",
        price: 1315000,
      };
    }
    if (safePrice <= 25000000) {
      return {
        sku: "KLADIAMOND-24M",
        name: "Proteksi Qoala KLADIAMOND (24 Bulan)",
        price: 1975000,
      };
    }
    if (safePrice <= 35000000) {
      return {
        sku: "KLAPLATINUM-24M",
        name: "Proteksi Qoala KLAPLATINUM (24 Bulan)",
        price: 2645000,
      };
    }
    if (safePrice <= 50000000) {
      return {
        sku: "KLATITANIUM-24M",
        name: "Proteksi Qoala KLATITANIUM (24 Bulan)",
        price: 3735000,
      };
    }
    return {
      sku: "KLAVVIP-24M",
      name: "Proteksi Qoala KLAVVIP (24 Bulan)",
      price: 5065000,
    };
  };

  // Smart Attach-Rate Engine: SELALU tawarkan Proteksi Qoala 24 Bulan terlebih dahulu
  const essentialBundle = useMemo(() => {
    if (!rightDevice) return [];
    const isPro = rightDevice.segment === "Pro/Flagship";
    const devPrice = Number(rightDevice.promoPrice || rightDevice.price || 0);
    const qoala24 = resolveLiveQoala24(devPrice);

    const resolveLiveAccessory = (
      fallbackSku: string,
      fallbackName: string,
      fallbackPrice: number,
      keywords: RegExp
    ) => {
      const safeAccs = Array.isArray(accessories) ? accessories : [];
      const exact = safeAccs.find(
        (a: any) =>
          String(a?.SAP_Article || a?.sku || "").toUpperCase() ===
          fallbackSku.toUpperCase()
      );
      if (exact) {
        return {
          sku: String(exact.SAP_Article || exact.sku || fallbackSku),
          name: String(exact.Nama_Produk || exact.namaProduk || fallbackName),
          price: Number(exact.Harga_Promo ?? exact.hargaAktif ?? fallbackPrice) || fallbackPrice,
        };
      }
      const byKeyword = safeAccs.find((a: any) => {
        const text = `${a?.Merek || ""} ${a?.Nama_Produk || ""} ${a?.Kategori_Aksesoris || ""}`;
        const price = Number(a?.Harga_Promo ?? a?.hargaAktif ?? 0);
        return price > 0 && keywords.test(text);
      });
      if (byKeyword) {
        return {
          sku: String(byKeyword.SAP_Article || byKeyword.sku || fallbackSku),
          name: String(byKeyword.Nama_Produk || byKeyword.namaProduk || fallbackName),
          price: Number(byKeyword.Harga_Promo ?? byKeyword.hargaAktif ?? fallbackPrice) || fallbackPrice,
        };
      }
      return { sku: fallbackSku, name: fallbackName, price: fallbackPrice };
    };

    if (selectedLob === "iPhone") {
      if (isPro) {
        const caseItem = resolveLiveAccessory(
          "ACC-CASE-T5-MAG",
          "Casing Tier 4–6 (Pro MagSafe / FineWoven / Aramid)",
          899000,
          /(case|casing).*(magsafe|pro|aramid|finewoven)/i
        );
        const tgItem = resolveLiveAccessory(
          "ACC-TG-SAPPHIRE",
          "Tempered Glass Full-Cover + Lens Ring Protector",
          449000,
          /(tempered|screen|glass|sapphire)/i
        );
        const adpItem = resolveLiveAccessory(
          "ACC-ADP-30W-ORIG",
          "Apple 30W USB-C Power Adapter Original",
          649000,
          /(30w|35w).*adapter|usb-c power adapter/i
        );
        return [
          {
            sku: qoala24.sku,
            name: qoala24.name,
            tag: "Qoala 24 Bln • Prioritas",
            price: qoala24.price,
          },
          { ...caseItem, tag: "Casing Tier 4–6" },
          { ...tgItem, tag: "Protection" },
          { ...adpItem, tag: "Fast Charge" },
        ];
      }

      const caseItem = resolveLiveAccessory(
        "ACC-CASE-T2-CLR",
        "Casing Tier 1–3 (Clear MagSafe / Silicone Essential)",
        499000,
        /(case|casing).*(clear|silicone|magsafe)/i
      );
      const tgItem = resolveLiveAccessory(
        "ACC-TG-STD",
        "Tempered Glass HD Anti-Scratch",
        299000,
        /(tempered|screen|glass)/i
      );
      const adpItem = resolveLiveAccessory(
        "ACC-ADP-20W-ORIG",
        "Apple 20W USB-C Power Adapter Original",
        449000,
        /20w.*(adapter|power)/i
      );
      return [
        {
          sku: qoala24.sku,
          name: qoala24.name,
          tag: "Qoala 24 Bln • Prioritas",
          price: qoala24.price,
        },
        { ...caseItem, tag: "Casing Tier 1–3" },
        { ...tgItem, tag: "Protection" },
        { ...adpItem, tag: "Fast Charge" },
      ];
    }

    if (selectedLob === "MacBook") {
      return [
        {
          sku: qoala24.sku,
          name: qoala24.name,
          tag: "Qoala 24 Bln • Prioritas",
          price: qoala24.price,
        },
        {
          sku: isPro ? "ACC-SLV-PRO14" : "ACC-SLV-AIR13",
          name: isPro
            ? "Premium Leather Sleeve + USB-C Multiport Hub"
            : "Minimalist Sleeve + USB-C Adapter",
          tag: isPro ? "Tier 4–6" : "Tier 1–3",
          price: isPro ? 1299000 : 799000,
        },
      ];
    }

    if (selectedLob === "AirPods") {
      return [
        {
          sku: qoala24.sku,
          name: qoala24.name,
          tag: "Qoala 24 Bln • Prioritas",
          price: qoala24.price,
        },
        {
          sku: "ACC-CASE-AIRPODS",
          name: "Protective MagSafe / Carabiner Case + Cleaning Kit",
          tag: "Essential Care",
          price: 399000,
        },
      ];
    }

    return [
      {
        sku: qoala24.sku,
        name: qoala24.name,
        tag: "Qoala 24 Bln • Prioritas",
        price: qoala24.price,
      },
      {
        sku: "ACC-ESSENTIAL-PACK",
        name: isPro
          ? "Pro Accessory Bundle (Tier 4–6)"
          : "Essential Accessory Bundle (Tier 1–3)",
        tag: isPro ? "Pro Bundle" : "Essential",
        price: isPro ? 999000 : 599000,
      },
    ];
  }, [rightDevice, selectedLob, qoalaTiers, accessories]);

  const bundleTotal = essentialBundle.reduce(
    (acc, b) => acc + Number(b.price || 0),
    0
  );

  const handlePushToCart = (includeBundle: boolean) => {
    if (!rightDevice || !onAddToCart) return;
    onAddToCart({
      sku: rightDevice.sku,
      name: `${rightDevice.model} (${rightDevice.variant})`,
      category: rightDevice.lob,
      price: Number(rightDevice.promoPrice || rightDevice.price || 0),
      qty: 1,
    });
    if (includeBundle) {
      essentialBundle.forEach((b) =>
        onAddToCart({
          sku: b.sku,
          name: b.name,
          category: b.tag.toLowerCase().includes("qoala") ? "Qoala" : "Accessory Bundle",
          price: Number(b.price || 0),
          qty: 1,
        })
      );
    }
    setAddedFeedback(
      includeBundle
        ? "Perangkat + Essential Bundle (Qoala 24 Bln) masuk ke Simulasi Cart!"
        : "Perangkat masuk ke Simulasi Cart!"
    );
    setTimeout(() => setAddedFeedback(null), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Top Bar: LOB Filter & Mode Switcher */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {(
            ["iPhone", "iPad", "MacBook", "Apple Watch", "AirPods"] as const
          ).map((lob) => (
            <button
              key={lob}
              onClick={() => {
                setSelectedLob(lob);
                setLeftId("");
                setRightModel("");
                setRightId("");
              }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                selectedLob === lob
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {lob}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl">
          <button
            onClick={() => {
              setMode("UPGRADE");
              setLeftId("");
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              mode === "UPGRADE"
                ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-sm"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            Upgrade dari Perangkat Lama
          </button>
          <button
            onClick={() => {
              setMode("HEAD_TO_HEAD");
              setLeftId("");
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              mode === "HEAD_TO_HEAD"
                ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-sm"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            Bandingkan Seri Aktif
          </button>
        </div>
      </div>

      {/* Selector Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-11 gap-4 items-center">
        {/* Left Device Selector */}
        <div className="lg:col-span-5 bg-white dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 shadow-sm">
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            {mode === "UPGRADE"
              ? "Perangkat Customer Saat Ini (LOB Baseline)"
              : "Pilihan Model A"}
          </label>
          <select
            value={leftDevice?.id || ""}
            onChange={(e) => setLeftId(e.target.value)}
            className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {baselineList.map((d) => (
              <option key={d.id} value={d.id}>
                {d.model}{" "}
                {d.variant !== "Legacy" ? `(${d.variant})` : `• Rilis ${d.year}`}
              </option>
            ))}
          </select>
          {leftDevice && (
            <div className="mt-3 flex items-center justify-between text-xs text-zinc-500">
              <span>Chip: {leftDevice.chip}</span>
              <span>Tahun: {leftDevice.year}</span>
            </div>
          )}
        </div>

        {/* Arrow Divider */}
        <div className="lg:col-span-1 flex justify-center">
          <div className="w-10 h-10 rounded-full bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <ArrowRight className="w-5 h-5 rotate-90 lg:rotate-0" />
          </div>
        </div>

        {/* Right Device Selector (Dropdown HANYA menampilkan nama model tanpa storage & harga) */}
        <div className="lg:col-span-5 bg-gradient-to-br from-blue-50/80 to-indigo-50/50 dark:from-blue-950/30 dark:to-zinc-900 border border-blue-200 dark:border-blue-800/60 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Rekomendasi Upgrade / Model B
            </label>
            {rightDevice && (
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  rightDevice.segment === "Pro/Flagship"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {rightDevice.segment}
              </span>
            )}
          </div>
          <select
            value={selectedRightModelName}
            onChange={(e) => {
              setRightModel(e.target.value);
              setRightId("");
            }}
            className="w-full rounded-xl border border-blue-300 dark:border-blue-700 bg-white dark:bg-zinc-800 px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {uniqueActiveModels.map((modelName) => (
              <option key={modelName} value={modelName}>
                {modelName}
              </option>
            ))}
          </select>

          {variantsForSelectedModel.length > 1 && rightDevice && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {variantsForSelectedModel.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setRightId(v.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                    v.id === rightDevice.id
                      ? "bg-blue-600 text-white"
                      : "bg-white/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700"
                  }`}
                >
                  {v.variant}
                </button>
              ))}
            </div>
          )}

          {rightDevice && (
            <div className="mt-3 flex items-center justify-between text-xs">
              <span className="font-mono text-zinc-500">
                SKU: {rightDevice.sku}
              </span>
              <span className="font-bold text-blue-600 dark:text-blue-400">
                {formatIDR(rightDevice.promoPrice || rightDevice.price)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* What You Gain If You Upgrade Banner */}
      {rightDevice && (
        <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                What You Gain If You Upgrade ke {rightDevice.model}
              </h3>
              <p className="text-xs text-zinc-500">
                Poin nilai tambah utama untuk disampaikan saat konsultasi customer
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {upgradeGains.map((gain, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex flex-col justify-between"
              >
                <div>
                  <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-600/10 text-blue-600 dark:text-blue-400 mb-2">
                    {gain.badge}
                  </span>
                  <h4 className="text-sm font-bold mb-1">{gain.title}</h4>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {gain.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Side-by-Side Spec Matrix */}
      {leftDevice && rightDevice && (
        <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold">
              Matriks Perbandingan Spesifikasi Teknis
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-800/60 text-xs uppercase text-zinc-500">
                <tr>
                  <th className="px-6 py-3.5 w-1/4">Parameter</th>
                  <th className="px-6 py-3.5 w-[37.5%]">{leftDevice.model}</th>
                  <th className="px-6 py-3.5 w-[37.5%] text-blue-600 dark:text-blue-400">
                    {rightDevice.model} ({rightDevice.variant})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                <tr>
                  <td className="px-6 py-3.5 font-medium text-zinc-500">
                    Chipset &amp; Performa
                  </td>
                  <td className="px-6 py-3.5">{leftDevice.chip}</td>
                  <td className="px-6 py-3.5 font-semibold text-zinc-900 dark:text-white">
                    {rightDevice.chip}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3.5 font-medium text-zinc-500">
                    Layar &amp; Refresh Rate
                  </td>
                  <td className="px-6 py-3.5">
                    {leftDevice.display} ({leftDevice.refreshRate})
                  </td>
                  <td className="px-6 py-3.5 font-semibold text-zinc-900 dark:text-white">
                    {rightDevice.display} ({rightDevice.refreshRate})
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3.5 font-medium text-zinc-500">
                    Sistem Kamera / Sensor
                  </td>
                  <td className="px-6 py-3.5">{leftDevice.camera}</td>
                  <td className="px-6 py-3.5 font-semibold text-zinc-900 dark:text-white">
                    {rightDevice.camera}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3.5 font-medium text-zinc-500">
                    Daya Tahan Baterai
                  </td>
                  <td className="px-6 py-3.5">{leftDevice.battery}</td>
                  <td className="px-6 py-3.5 font-semibold text-zinc-900 dark:text-white">
                    {rightDevice.battery}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3.5 font-medium text-zinc-500">
                    Konektivitas / Port
                  </td>
                  <td className="px-6 py-3.5">{leftDevice.port}</td>
                  <td className="px-6 py-3.5 font-semibold text-zinc-900 dark:text-white">
                    {rightDevice.port}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3.5 font-medium text-zinc-500">
                    Apple Intelligence
                  </td>
                  <td className="px-6 py-3.5">
                    {leftDevice.appleIntelligence
                      ? "Didukung"
                      : "Tidak Didukung"}
                  </td>
                  <td className="px-6 py-3.5 font-semibold text-emerald-600 dark:text-emerald-400">
                    {rightDevice.appleIntelligence
                      ? "Didukung Penuh"
                      : "Standard Ecosystem"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Segmented Essential Bundle Recommendation (SELALU tawarkan Qoala 24 Bulan dulu) */}
      {rightDevice && (
        <div className="bg-gradient-to-r from-zinc-900 to-zinc-800 dark:from-zinc-900 dark:to-zinc-950 text-white rounded-2xl p-6 border border-zinc-700 shadow-lg">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-zinc-700/80">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Smart Attach-Rate Engine • Profil {rightDevice.segment}
                </span>
              </div>
              <h3 className="text-lg font-bold">
                Rekomendasi Essential Bundle untuk {rightDevice.model}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {rightDevice.segment === "Pro/Flagship"
                  ? "Prioritas Proteksi Qoala 24 Bulan + Casing Tier 4–6 untuk perlindungan maksimal 2 tahun."
                  : "Prioritas Proteksi Qoala 24 Bulan + Casing Tier 1–3 & Paket Charger Essential."}
              </p>
            </div>
            <div className="text-left md:text-right">
              <div className="text-xs text-zinc-400">
                Estimasi Paket Aksesoris &amp; Qoala 24 Bln
              </div>
              <div className="text-xl font-extrabold text-emerald-400">
                {formatIDR(bundleTotal)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 my-5">
            {essentialBundle.map((item) => (
              <div
                key={item.sku}
                className="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10"
              >
                <div className="pr-3">
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    {item.tag}
                  </span>
                  <div className="text-sm font-medium mt-1">{item.name}</div>
                  <div className="text-[11px] font-mono text-zinc-400">
                    SKU: {item.sku}
                  </div>
                </div>
                <div className="text-sm font-bold whitespace-nowrap">
                  {formatIDR(item.price)}
                </div>
              </div>
            ))}
          </div>

          {onAddToCart && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {addedFeedback ? (
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  {addedFeedback}
                </div>
              ) : (
                <span className="text-xs text-zinc-400">
                  Langsung masukkan ke Simulasi Pembayaran &amp; Kasir ETP:
                </span>
              )}

              <div className="flex flex-wrap gap-2.5 ml-auto">
                <button
                  onClick={() => handlePushToCart(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 transition"
                >
                  + Unit Saja
                </button>
                <button
                  onClick={() => handlePushToCart(true)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 flex items-center gap-2 shadow transition"
                >
                  <ShoppingBag className="w-4 h-4" />
                  + Unit &amp; Essential Bundle
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
