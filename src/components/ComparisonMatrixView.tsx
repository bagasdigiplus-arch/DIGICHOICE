"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Table2,
} from "lucide-react";
import * as SeedModule from "@/data/seedData";

interface ComparisonDevice {
  id: string;
  SKU: string;
  Barcode_EAN?: string;
  LOB: string;
  Model: string;
  Storage: string;
  SRP: number;
  Promo: number;
  Segmen?: string;
  Chipset?: string;
  Layar?: string;
  Kamera?: string;
  Baterai?: string;
  Konektivitas?: string;
}

interface LegacyBaselineDevice {
  id: string;
  lob: "iPhone" | "iPad" | "MacBook" | "Apple Watch" | "AirPods";
  name: string;
  year: string;
  chip: string;
  display: string;
  cameraOrAudio: string;
  battery: string;
  port: string;
}

interface ComparisonMatrixViewProps {
  customDevices?: ComparisonDevice[];
  onAddToCart: (item: {
    sku: string;
    name: string;
    category: string;
    price: number;
  }) => void;
}

type LobType = "iPhone" | "iPad" | "MacBook" | "Apple Watch" | "AirPods";

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);

// Data lengkap 8. Legacy Apple Devices untuk semua LOB
const FULL_LEGACY_DEVICES: LegacyBaselineDevice[] = [
  // iPhone
  { id: "LEG-IP16PM", lob: "iPhone", name: "iPhone 16 Pro Max", year: "2024", chip: "A18 Pro", display: "6.9\" Super Retina XDR 120Hz", cameraOrAudio: "48MP Fusion + 5x Telephoto", battery: "Hingga 33 jam video", port: "USB-C (USB 3)" },
  { id: "LEG-IP16P", lob: "iPhone", name: "iPhone 16 Pro", year: "2024", chip: "A18 Pro", display: "6.3\" Super Retina XDR 120Hz", cameraOrAudio: "48MP Fusion + 5x Telephoto", battery: "Hingga 27 jam video", port: "USB-C (USB 3)" },
  { id: "LEG-IP16PLUS", lob: "iPhone", name: "iPhone 16 Plus", year: "2024", chip: "A18", display: "6.7\" Super Retina XDR 60Hz", cameraOrAudio: "48MP Fusion Dual Camera", battery: "Hingga 27 jam video", port: "USB-C (USB 2)" },
  { id: "LEG-IP16", lob: "iPhone", name: "iPhone 16", year: "2024", chip: "A18", display: "6.1\" Super Retina XDR 60Hz", cameraOrAudio: "48MP Fusion Dual Camera", battery: "Hingga 22 jam video", port: "USB-C (USB 2)" },
  { id: "LEG-IP15PM", lob: "iPhone", name: "iPhone 15 Pro Max", year: "2023", chip: "A17 Pro", display: "6.7\" Super Retina XDR 120Hz", cameraOrAudio: "48MP Pro + 5x Telephoto", battery: "Hingga 29 jam video", port: "USB-C (USB 3)" },
  { id: "LEG-IP15P", lob: "iPhone", name: "iPhone 15 Pro", year: "2023", chip: "A17 Pro", display: "6.1\" Super Retina XDR 120Hz", cameraOrAudio: "48MP Pro + 3x Telephoto", battery: "Hingga 23 jam video", port: "USB-C (USB 3)" },
  { id: "LEG-IP15PLUS", lob: "iPhone", name: "iPhone 15 Plus", year: "2023", chip: "A16 Bionic", display: "6.7\" Super Retina XDR 60Hz", cameraOrAudio: "48MP Dual Camera", battery: "Hingga 26 jam video", port: "USB-C (USB 2)" },
  { id: "LEG-IP15", lob: "iPhone", name: "iPhone 15", year: "2023", chip: "A16 Bionic", display: "6.1\" Super Retina XDR 60Hz", cameraOrAudio: "48MP Dual Camera", battery: "Hingga 20 jam video", port: "USB-C (USB 2)" },
  { id: "LEG-IP14PM", lob: "iPhone", name: "iPhone 14 Pro Max", year: "2022", chip: "A16 Bionic", display: "6.7\" ProMotion 120Hz", cameraOrAudio: "48MP Pro RAW", battery: "Hingga 29 jam video", port: "Lightning" },
  { id: "LEG-IP14P", lob: "iPhone", name: "iPhone 14 Pro", year: "2022", chip: "A16 Bionic", display: "6.1\" ProMotion 120Hz", cameraOrAudio: "48MP Pro RAW", battery: "Hingga 23 jam video", port: "Lightning" },
  { id: "LEG-IP14PLUS", lob: "iPhone", name: "iPhone 14 Plus", year: "2022", chip: "A15 Bionic", display: "6.7\" OLED 60Hz", cameraOrAudio: "
