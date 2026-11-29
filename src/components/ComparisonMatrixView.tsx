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
  { id: "LEG-IP14PLUS", lob: "iPhone", name: "iPhone 14 Plus", year: "2022", chip: "A15 Bionic", display: "6.7\" OLED 60Hz", cameraOrAudio: "12MP Dual Camera", battery: "Hingga 26 jam video", port: "Lightning" },
  { id: "LEG-IP14", lob: "iPhone", name: "iPhone 14", year: "2022", chip: "A15 Bionic", display: "6.1\" OLED 60Hz", cameraOrAudio: "12MP Dual Camera", battery: "Hingga 20 jam video", port: "Lightning" },
  { id: "LEG-IP13PM", lob: "iPhone", name: "iPhone 13 Pro Max", year: "2021", chip: "A15 Bionic", display: "6.7\" ProMotion 120Hz", cameraOrAudio: "12MP Pro Triple", battery: "Hingga 28 jam video", port: "Lightning" },
  { id: "LEG-IP13P", lob: "iPhone", name: "iPhone 13 Pro", year: "2021", chip: "A15 Bionic", display: "6.1\" ProMotion 120Hz", cameraOrAudio: "12MP Pro Triple", battery: "Hingga 22 jam video", port: "Lightning" },
  { id: "LEG-IP13", lob: "iPhone", name: "iPhone 13 / 13 mini", year: "2021", chip: "A15 Bionic", display: "6.1\" / 5.4\" OLED 60Hz", cameraOrAudio: "12MP Dual Camera", battery: "Hingga 19 jam video", port: "Lightning" },
  { id: "LEG-IP12PRO", lob: "iPhone", name: "iPhone 12 Pro / 12 Pro Max", year: "2020", chip: "A14 Bionic", display: "6.1\" / 6.7\" OLED 60Hz", cameraOrAudio: "12MP Triple + LiDAR", battery: "Hingga 17-20 jam video", port: "Lightning" },
  { id: "LEG-IP12", lob: "iPhone", name: "iPhone 12 / 12 mini", year: "2020", chip: "A14 Bionic", display: "6.1\" / 5.4\" OLED 60Hz", cameraOrAudio: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning" },
  { id: "LEG-IP11PRO", lob: "iPhone", name: "iPhone 11 Pro / 11 Pro Max", year: "2019", chip: "A13 Bionic", display: "5.8\" / 6.5\" OLED", cameraOrAudio: "12MP Triple Camera", battery: "Hingga 18-20 jam video", port: "Lightning" },
  { id: "LEG-IP11", lob: "iPhone", name: "iPhone 11", year: "2019", chip: "A13 Bionic", display: "6.1\" Liquid Retina LCD", cameraOrAudio: "12MP Dual Camera", battery: "Hingga 17 jam video", port: "Lightning" },
  { id: "LEG-IPSE", lob: "iPhone", name: "iPhone SE (Gen 2 / Gen 3)", year: "2020/2022", chip: "A13 / A15 Bionic", display: "4.7\" Retina HD LCD", cameraOrAudio: "12MP Single Camera", battery: "Hingga 15 jam video", port: "Lightning" },
  { id: "LEG-IPXR", lob: "iPhone", name: "iPhone XR / XS / XS Max", year: "2018", chip: "A12 Bionic", display: "6.1\" LCD / 5.8\"-6.5\" OLED", cameraOrAudio: "12MP Camera", battery: "Hingga 15 jam video", port: "Lightning" },

  // iPad
  { id: "LEG-IPADPRO-M2", lob: "iPad", name: "iPad Pro 11\" / 12.9\" (M1 / M2)", year: "2021-2022", chip: "Apple M1 / M2", display: "Liquid Retina / XDR", cameraOrAudio: "12MP Wide + LiDAR", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4" },
  { id: "LEG-IPADAIR-M1", lob: "iPad", name: "iPad Air (Gen 4 / Gen 5 M1)", year: "2020-2022", chip: "A14 / Apple M1", display: "10.9\" Liquid Retina", cameraOrAudio: "12MP Wide", battery: "Hingga 10 jam", port: "USB-C" },
  { id: "LEG-IPAD10", lob: "iPad", name: "iPad (Gen 10)", year: "2022", chip: "A14 Bionic", display: "10.9\" Liquid Retina", cameraOrAudio: "12MP Landscape", battery: "Hingga 10 jam", port: "USB-C" },
  { id: "LEG-IPAD9", lob: "iPad", name: "iPad (Gen 8 / Gen 9)", year: "2020-2021", chip: "A12 / A13 Bionic", display: "10.2\" Retina Display", cameraOrAudio: "8MP Back / 12MP Front", battery: "Hingga 10 jam", port: "Lightning" },
  { id: "LEG-IPADMINI6", lob: "iPad", name: "iPad mini (Gen 5 / Gen 6)", year: "2019-2021", chip: "A12 / A15 Bionic", display: "7.9\" / 8.3\" Liquid Retina", cameraOrAudio: "12MP Wide", battery: "Hingga 10 jam", port: "Lightning / USB-C" },

  // MacBook
  { id: "LEG-MBA-M3", lob: "MacBook", name: "MacBook Air 13\" / 15\" (M3)", year: "2024", chip: "Apple M3", display: "13.6\" / 15.3\" Liquid Retina", cameraOrAudio: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt" },
  { id: "LEG-MBA-M2", lob: "MacBook", name: "MacBook Air 13\" / 15\" (M2)", year: "2022-2023", chip: "Apple M2", display: "13.6\" / 15.3\" Liquid Retina", cameraOrAudio: "1080p FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt" },
  { id: "LEG-MBA-M1", lob: "MacBook", name: "MacBook Air 13\" (M1)", year: "2020", chip: "Apple M1", display: "13.3\" Retina Display", cameraOrAudio: "720p FaceTime HD", battery: "Hingga 18 jam", port: "2x Thunderbolt / USB 4" },
  { id: "LEG-MBP-13", lob: "MacBook", name: "MacBook Pro 13\" (M1 / M2 Touch Bar)", year: "2020-2022", chip: "Apple M1 / M2", display: "13.3\" Retina 500 nits", cameraOrAudio: "720p FaceTime HD", battery: "Hingga 20 jam", port: "2x Thunderbolt" },
  { id: "LEG-MBP-14-16", lob: "MacBook", name: "MacBook Pro 14\" / 16\" (M1 Pro / M2 Pro)", year: "2021-2023", chip: "M1 Pro / M2 Pro", display: "Liquid Retina XDR 120Hz", cameraOrAudio: "1080p + 6-Speaker", battery: "Hingga 18-22 jam", port: "HDMI, SDXC, MagSafe 3" },
  { id: "LEG-MAC-INTEL", lob: "MacBook", name: "MacBook Air / Pro (Intel Core i5 / i7)", year: "2018-2020", chip: "Intel Dual/Quad-Core", display: "13.3\" / 16\" Retina", cameraOrAudio: "720p HD", battery: "Hingga 10-11 jam", port: "USB-C Thunderbolt 3" },

  // Apple Watch
  { id: "LEG-AW-S9", lob: "Apple Watch", name: "Apple Watch Series 9", year: "2023", chip: "S9 SiP (Double Tap)", display: "Always-On Retina 2000 nits", cameraOrAudio: "Sensor Oksigen & EKG", battery: "Hingga 18 jam (36j Low Power)", port: "Magnetic Fast Charger" },
  { id: "LEG-AW-S8", lob: "Apple Watch", name: "Apple Watch Series 8 / Series 7", year: "2021-2022", chip: "S8 / S7 SiP", display: "Always-On Retina 1000 nits", cameraOrAudio: "Sensor Suhu & EKG", battery: "Hingga 18 jam", port: "Magnetic Fast Charger" },
  { id: "LEG-AW-SE", lob: "Apple Watch", name: "Apple Watch SE (Gen 1 / Gen 2)", year: "2020-2022", chip: "S5 / S8 SiP", display: "Retina LTPO 1000 nits", cameraOrAudio: "Deteksi Jatuh & Tabrakan", battery: "Hingga 18 jam", port: "Magnetic Charger" },
  { id: "LEG-AW-S6", lob: "Apple Watch", name: "Apple Watch Series 6 / Series 5 / Series 4", year: "2018-2020", chip: "S6 / S5 / S4 SiP", display: "Retina OLED", cameraOrAudio: "Monitor Detak Jantung", battery: "Hingga 18 jam", port: "Magnetic Charger" },
  { id: "LEG-AW-U1", lob: "Apple Watch", name: "Apple Watch Ultra (Gen 1)", year: "2022", chip: "S8 SiP", display: "49mm Titanium 2000 nits", cameraOrAudio: "Dual-Freq GPS + Depth Gauge", battery: "Hingga 36 jam", port: "Magnetic Fast Charger" },

  // AirPods
  { id: "LEG-AP-PRO2L", lob: "AirPods", name: "AirPods Pro (Gen 2 Lightning)", year: "2022", chip: "H2 Chip", display: "In-Ear Silicone Tips", cameraOrAudio: "2x Active Noise Cancellation", battery: "Hingga 6 jam dengar", port: "Lightning / MagSafe" },
  { id: "LEG-AP-PRO1", lob: "AirPods", name: "AirPods Pro (Gen 1)", year: "2019", chip: "H1 Chip", display: "In-Ear Silicone Tips", cameraOrAudio: "Active Noise Cancellation", battery: "Hingga 4.5 jam dengar", port: "Lightning / Wireless" },
  { id: "LEG-AP-3", lob: "AirPods", name: "AirPods (Gen 3)", year: "2021", chip: "H1 Chip", display: "Open-Ear Contoured", cameraOrAudio: "Spatial Audio + Adaptive EQ", battery: "Hingga 6 jam dengar", port: "Lightning / MagSafe" },
  { id: "LEG-AP-2", lob: "AirPods", name: "AirPods (Gen 2)", year: "2019", chip: "H1 Chip", display: "Classic Stem Design", cameraOrAudio: "Standard Stereo Audio", battery: "Hingga 5 jam dengar", port: "Lightning" },
];

// Fallback model rekomendasi lengkap untuk setiap LOB (jika belum terunggah di Excel)
const FALLBACK_TARGET_MODELS: ComparisonDevice[] = [
  // AirPods
  { id: "FB-AP4", SKU: "APPMXP63ID/A", LOB: "AirPods", Model: "AirPods 4", Storage: "-", SRP: 2499000, Promo: 2499000, Chipset: "Apple H2 Chip", Layar: "Open-Ear Desain Baru", Kamera: "Personalized Spatial Audio + Voice Isolation", Baterai: "Hingga 30 jam total (dengan case)", Konektivitas: "USB-C" },
  { id: "FB-AP4ANC", SKU: "APPMXP93ID/A", LOB: "AirPods", Model: "AirPods 4 with Active Noise Cancellation", Storage: "-", SRP: 3199000, Promo: 3199000, Chipset: "Apple H2 Chip", Layar: "Open-Ear + Speaker Case", Kamera: "Active Noise Cancellation + Adaptive Audio", Baterai: "Hingga 30 jam total + Wireless Charging", Konektivitas: "USB-C + MagSafe / Qi" },
  { id: "FB-APP2U", SKU: "APPMTJ03ID/A", LOB: "AirPods", Model: "AirPods Pro 2 (USB-C)", Storage: "-", SRP: 3999000, Promo: 3799000, Chipset: "Apple H2 Chip", Layar: "In-Ear 4 Ukuran Ear Tips", Kamera: "2x Pro ANC + Hearing Health + Conversation Awareness", Baterai: "Hingga 6 jam (30 jam dengan case)", Konektivitas: "USB-C + MagSafe + U1 Find My" },
  { id: "FB-APP3", SKU: "APP-APRO3-ID", LOB: "AirPods", Model: "AirPods Pro 3 USB-C", Storage: "-", SRP: 4299000, Promo: 4299000, Chipset: "Apple H3 Audio Chip", Layar: "In-Ear Acoustic Seal", Kamera: "Ultra-Wideband ANC + Sensor Detak Jantung", Baterai: "Hingga 8 jam dengar", Konektivitas: "USB-C + MagSafe" },
  { id: "FB-APMAX", SKU: "APPMWW43ID/A", LOB: "AirPods", Model: "AirPods Max (USB-C)", Storage: "-", SRP: 8999000, Promo: 8999000, Chipset: "Dual Apple H1 Chip", Layar: "Over-Ear Knit Mesh Canopy", Kamera: "Pro-Level ANC + Lossless USB-C Audio", Baterai: "Hingga 20 jam dengan ANC aktif", Konektivitas: "USB-C" },
];

function inferSpecsForTarget(dev: ComparisonDevice, lob: LobType) {
  const m = dev.Model.toLowerCase();
  if (dev.Chipset && dev.Layar && dev.Kamera && dev.Baterai) {
    return {
      chip: dev.Chipset,
      display: dev.Layar,
      cameraOrAudio: dev.Kamera,
      battery: dev.Baterai,
      port: dev.Konektivitas || "USB-C",
    };
  }

  if (lob === "AirPods") {
    if (m.includes("max")) {
      return { chip: "Apple H1 (2x)", display: "Over-Ear Aluminum Cup", cameraOrAudio: "Pro-Level ANC + Spatial Audio", battery: "Hingga 20 jam", port: "USB-C" };
    }
    if (m.includes("pro")) {
      return { chip: "Apple H2 / H3", display: "In-Ear Silicone Tips", cameraOrAudio: "2x Active Noise Cancellation + Adaptive Audio", battery: "Hingga 30 jam total", port: "USB-C + MagSafe" };
    }
    return { chip: "Apple H2", display: "Open-Ear Contoured", cameraOrAudio: m.includes("anc") ? "Active Noise Cancellation + Spatial Audio" : "Personalized Spatial Audio", battery: "Hingga 30 jam total", port: "USB-C" };
  }

  if (lob === "iPad") {
    if (m.includes("pro")) {
      return { chip: "Apple M4", display: "Ultra Retina XDR Tandem OLED 120Hz", cameraOrAudio: "12MP Wide + LiDAR + 4-Speaker", battery: "Hingga 10 jam", port: "Thunderbolt / USB 4" };
    }
    if (m.includes("air")) {
      return { chip: "Apple M2 / M3", display: "11\" / 13\" Liquid Retina", cameraOrAudio: "12MP Wide + Landscape Front", battery: "Hingga 10 jam", port: "USB-C" };
    }
    if (m.includes("mini")) {
      return { chip: "Apple A17 Pro", display: "8.3\" Liquid Retina", cameraOrAudio: "12MP Wide + Apple Intelligence", battery: "Hingga 10 jam", port: "USB-C" };
    }
    return { chip: "Apple A14 / A16", display: "10.9\" / 11\" Liquid Retina", cameraOrAudio: "12MP Landscape Camera", battery: "Hingga 10 jam", port: "USB-C" };
  }

  if (lob === "MacBook") {
    if (m.includes("pro")) {
      return { chip: "Apple M4 / M4 Pro / M4 Max", display: "14.2\" / 16.2\" Liquid Retina XDR 120Hz", cameraOrAudio: "12MP Center Stage + 6-Speaker", battery: "Hingga 22–24 jam", port: "3x Thunderbolt, HDMI, SDXC, MagSafe 3" };
    }
    return { chip: "Apple M3 / M4", display: "13.6\" / 15.3\" Liquid Retina", cameraOrAudio: "1080p / 12MP FaceTime HD", battery: "Hingga 18 jam", port: "MagSafe 3 + 2x Thunderbolt" };
  }

  if (lob === "Apple Watch") {
    if (m.includes("ultra")) {
      return { chip: "S9 / S10 SiP", display: "49mm Titanium 3000 nits", cameraOrAudio: "Dual-Freq GPS + Depth Gauge + Siren", battery: "Hingga 36 jam (72j Low Power)", port: "Magnetic Fast Charger" };
    }
    if (m.includes("se")) {
      return { chip: "S8 SiP", display: "Retina LTPO 1000 nits", cameraOrAudio: "Heart Rate + Crash Detection", battery: "Hingga 18 jam", port: "Magnetic Charger" };
    }
    return { chip: "S9 / S10 SiP", display: "Always-On Wide-Angle OLED 2000 nits", cameraOrAudio: "EKG + Sleep Apnea + Suhu Tubuh", battery: "Hingga 18 jam (Fast Charge 80% 30 mnt)", port: "Magnetic Fast Charger" };
  }

  // iPhone
  const isPro = m.includes("pro");
  const isAir = m.includes("air");
  const is18 = m.includes("18");
  const is17 = m.includes("17");
  const is16e = m.includes("16e");

  return {
    chip: is18
      ? isPro ? "A19 Pro (Apple Intelligence)" : "A19 (Apple Intelligence)"
      : is17
      ? isPro ? "A19 Pro (Apple Intelligence)" : "A19 (Apple Intelligence)"
      : is16e
      ? "A18 (Apple Intelligence)"
      : "A18 / A16 Bionic",
    display: isPro
      ? "Super Retina XDR ProMotion 120Hz + Always-On"
      : isAir
      ? "6.6\" Ultra-Thin ProMotion 120Hz"
      : is17 || is18
      ? "Super Retina XDR 120Hz"
      : "6.1\" / 6.7\" Super Retina XDR",
    cameraOrAudio: isPro
      ? "48MP Pro Fusion Triple Camera + ProRes Video"
      : is16e
      ? "48MP 2-in-1 Fusion Camera"
      : "48MP Fusion Dual Camera + Spatial Video",
    battery: isPro
      ? "Hingga 33–37 jam pemutaran video"
      : "Hingga 22–27 jam pemutaran video",
    port: "USB-C Universal + MagSafe",
  };
}

export default function ComparisonMatrixView({
  customDevices = [],
  onAddToCart,
}: ComparisonMatrixViewProps) {
  const [selectedLob, setSelectedLob] = useState<LobType>("iPhone");
  const [selectedLegacyId, setSelectedLegacyId] = useState<string>("");
  const [selectedTargetModel, setSelectedTargetModel] = useState<string>("");
  const [selectedVariantId, setSelectedVariantId] = useState<string>("");
  const [addedMsg, setAddedMsg] = useState<string | null>(null);

  // Gabungkan data 8. Legacy Apple Devices dari seedData (jika ada) + list lengkap bawaan
  const allLegacyOptions = useMemo(() => {
    const externalRaw =
      (SeedModule as any).LEGACY_APPLE_DEVICES ||
      (SeedModule as any).SEED_LEGACY_DEVICES ||
      [];
    const mappedExternal: LegacyBaselineDevice[] = Array.isArray(externalRaw)
      ? externalRaw
          .filter((r: any) => r && (r.Model || r.Nama_Device || r.Tipe_Device || r.name))
          .map((r: any, idx: number) => ({
            id: String(r.Legacy_ID || r.id || `SEED-LEG-${idx}`),
            lob: (r.LOB || r.lob || "iPhone") as LobType,
            name: String(r.Model || r.Nama_Device || r.Tipe_Device || r.name).trim(),
            year: String(r.Tahun_Rilis || r.Rilis || r.year || "Legacy").trim(),
            chip: String(r.Chipset || r.chip || "-"),
            display: String(r.Layar || r.display || "-"),
            cameraOrAudio: String(r.Kamera || r.cameraOrAudio || "-"),
            battery: String(r.Baterai || r.battery || "-"),
            port: String(r.Konektivitas || r.port || "Lightning / USB-C"),
          }))
      : [];

    const combined = [...FULL_LEGACY_DEVICES];
    mappedExternal.forEach((ext) => {
      if (!combined.some((c) => c.name.toLowerCase() === ext.name.toLowerCase())) {
        combined.push(ext);
      }
    });
    return combined;
  }, []);

  const lobLegacyList = useMemo(
    () => allLegacyOptions.filter((item) => item.lob === selectedLob),
    [allLegacyOptions, selectedLob]
  );

  // Gabungkan customDevices dari Master Pricelist + fallback jika LOB belum ada
  const allTargetPool = useMemo(() => {
    const pool = [...customDevices];
    FALLBACK_TARGET_MODELS.forEach((fb) => {
      if (!pool.some((p) => p.Model.toLowerCase() === fb.Model.toLowerCase())) {
        pool.push(fb);
      }
    });
    return pool;
  }, [customDevices]);

  const lobTargetDevices = useMemo(() => {
    return allTargetPool.filter((d) => {
      const m = `${d.Model} ${d.LOB}`.toLowerCase();
      if (selectedLob === "AirPods") return m.includes("airpods");
      if (selectedLob === "iPad") return m.includes("ipad");
      if (selectedLob === "MacBook") return m.includes("mac");
      if (selectedLob === "Apple Watch") return m.includes("watch");
      return (
        (m.includes("iphone") || d.LOB === "iPhone") &&
        !m.includes("airpods") &&
        !m.includes("ipad") &&
        !m.includes("mac") &&
        !m.includes("watch")
      );
    });
  }, [allTargetPool, selectedLob]);

  // Daftar nama model unik untuk dropdown Model B (TANPA penyimpanan dan harga)
  const uniqueTargetModelNames = useMemo(() => {
    return Array.from(new Set(lobTargetDevices.map((d) => d.Model.trim())));
  }, [lobTargetDevices]);

  // Varian kapasitas/SKU dari model terpilih
  const variantsOfSelectedModel = useMemo(() => {
    return lobTargetDevices.filter(
      (d) => d.Model.trim() === selectedTargetModel.trim()
    );
  }, [lobTargetDevices, selectedTargetModel]);

  useEffect(() => {
    if (lobLegacyList.length > 0) {
      setSelectedLegacyId(lobLegacyList[0].id);
    }
    if (uniqueTargetModelNames.length > 0) {
      setSelectedTargetModel(uniqueTargetModelNames[0]);
    } else {
      setSelectedTargetModel("");
    }
  }, [selectedLob, lobLegacyList, uniqueTargetModelNames]);

  useEffect(() => {
    if (variantsOfSelectedModel.length > 0) {
      setSelectedVariantId(variantsOfSelectedModel[0].id);
    } else {
      setSelectedVariantId("");
    }
  }, [selectedTargetModel, variantsOfSelectedModel]);

  const activeLegacy =
    lobLegacyList.find((l) => l.id === selectedLegacyId) || lobLegacyList[0];

  const activeTarget =
    variantsOfSelectedModel.find((v) => v.id === selectedVariantId) ||
    variantsOfSelectedModel[0];

  const targetSpecs = useMemo(() => {
    if (!activeTarget) return null;
    return inferSpecsForTarget(activeTarget, selectedLob);
  }, [activeTarget, selectedLob]);

  const isProSegment = useMemo(() => {
    const modelName = (activeTarget?.Model || "").toLowerCase();
    return (
      modelName.includes("pro") ||
      modelName.includes("ultra") ||
      modelName.includes("air")
    );
  }, [activeTarget]);

  // 3 Kartu "What You Gain If You Upgrade" (tampilan asli 3 kolom)
  const gainCards = useMemo(() => {
    if (!activeTarget) return [];
    const isLightning = activeLegacy?.port.toLowerCase().includes("lightning");

    if (selectedLob === "MacBook") {
      return [
        {
          badge: "APPLE SILICON",
          title: "Performa M-Series & Apple Intelligence",
          desc: `Multitasking aplikasi berat, editing, dan fitur Apple Intelligence berjalan jauh lebih cepat dibandingkan ${activeLegacy?.name || "MacBook lama"}.`,
        },
        {
          badge: "LIQUID RETINA",
          title: "Layar Tajam & Kamera Studio 1080p",
          desc: `Akurasi warna tinggi dengan mikrofon kualitas studio dan speaker spasial untuk kerja hybrid maupun kreatif.`,
        },
        {
          badge: "BATERAI 18–24 JAM",
          title: "Daya Tahan Seharian Penuh",
          desc: `Efisiensi daya Apple Silicon menjaga kecepatan tetap maksimal tanpa harus selalu terhubung ke charger.`,
        },
      ];
    }

    if (selectedLob === "iPad") {
      return [
        {
          badge: "CHIP & STAGE MANAGER",
          title: "Multitasking & Apple Intelligence",
          desc: `Mendukung fitur AI terbaru, catatan digital responsif, dan produktivitas setara laptop dibandingkan ${activeLegacy?.name || "iPad lama"}.`,
        },
        {
          badge: "APPLE PENCIL PRO",
          title: "Kreativitas & Catatan Presisi Tinggi",
          desc: `Mendukung ekosistem Apple Pencil dan Magic Keyboard terbaru dengan kamera depan landscape untuk video call.`,
        },
        {
          badge: "USB-C UNIVERSAL",
          title: isLightning
            ? "Transisi dari Lightning ke USB-C"
            : "Konektivitas SSD & Layar Eksternal",
          desc: `Satu kabel untuk transfer data cepat ke penyimpanan eksternal serta pengisian daya praktis.`,
        },
      ];
    }

    if (selectedLob === "Apple Watch") {
      return [
        {
          badge: "SIP GENERASI BARU",
          title: "Layar Lebih Terang & Gestur Double Tap",
          desc: `Navigasi satu tangan lebih cepat dengan tingkat kecerahan layar tinggi di luar ruangan dibandingkan ${activeLegacy?.name || "Apple Watch lama"}.`,
        },
        {
          badge: "HEALTH & SAFETY",
          title: "Pemantauan Kesehatan & Deteksi Kecelakaan",
          desc: `Dilengkapi sensor vital lengkap, pemantauan kualitas tidur, serta Crash Detection & Fall Detection.`,
        },
        {
          badge: "FAST CHARGING",
          title: "Pengisian Daya Cepat Seharian",
          desc: `Pengisian singkat 30 menit cukup untuk menemani aktivitas olahraga dan pelacakan tidur.`,
        },
      ];
    }

    if (selectedLob === "AirPods") {
      return [
        {
          badge: "CHIP H2 / ANC",
          title: "Peredam Kebisingan Aktif & Adaptive Audio",
          desc: `Isolasi suara luar jauh lebih senyap dengan kejernihan panggilan suara lebih jernih dibandingkan ${activeLegacy?.name || "AirPods lama"}.`,
        },
        {
          badge: "SPATIAL AUDIO",
          title: "Audio Spasial & Conversation Awareness",
          desc: `Suara otomatis mengecil saat Anda mulai berbicara dengan lawan bicara di sekitar Anda.`,
        },
        {
          badge: "USB-C CASE",
          title: "Casing Pengisi Daya USB-C Praktis",
          desc: `Menggunakan kabel USB-C yang sama dengan iPhone, iPad, dan MacBook serta dukungan Find My.`,
        },
      ];
    }

    // Default: iPhone
    return [
      {
        badge: "CHIPSET & AI",
        title: "Siap Apple Intelligence (AI)",
        desc: `Mendukung Writing Tools, Clean Up foto, Genmoji, dan Siri generasi baru dengan efisiensi baterai lebih hemat dibandingkan ${activeLegacy?.name || "iPhone lama"}.`,
      },
      {
        badge: isProSegment ? "PRO CAMERA 48MP" : "48MP FUSION CAMERA",
        title: isProSegment
          ? "Sistem Kamera Pro & Zoom Optik Tajam"
          : "Kamera Utama 48MP dengan Zoom Optik 2x",
        desc: `Hasil foto minim cahaya jauh lebih detail dan perekaman video stabil dibandingkan ${activeLegacy?.cameraOrAudio || "kamera lama"}.`,
      },
      {
        badge: "USB-C UNIVERSAL",
        title: isLightning
          ? "Transisi ke Port Universal USB-C"
          : "Ekosistem USB-C & MagSafe Praktis",
        desc: `Satu kabel untuk iPhone, iPad, dan MacBook dengan pengisian daya lebih cepat dan praktis.`,
      },
    ];
  }, [activeTarget, activeLegacy, selectedLob, isProSegment]);

  // Smart Attach-Rate Engine: SELALU tawarkan Qoala 24 Bulan terlebih dahulu
  const recommendedBundle = useMemo(() => {
    if (selectedLob === "AirPods") {
      return {
        segmenLabel: "AUDIO PROTECTION & CARE",
        caseItem: {
          sku: "ACC-CASE-AP-PROT",
          name: "Protective Case AirPods MagSafe / Carabiner",
          price: 399000,
        },
        extraItem: {
          sku: "ACC-CLEAN-KIT",
          name: "Apple Audio Cleaning & Care Kit",
          price: 199000,
        },
        qoala24Item: {
          sku: "QOALA-24M-AUDIO",
          name: "Proteksi Qoala 24 Bulan (Total Protection 2 Tahun)",
          price: 599000,
        },
      };
    }

    if (isProSegment) {
      return {
        segmenLabel: "PROFIL PRO / FLAGSHIP • HIGH VALUE BUNDLE",
        caseItem: {
          sku: "ACC-CASE-T4-PREM",
          name: "Casing Tier 4–5 (Apple Original / UAG / Pitaka MagSafe)",
          price: 899000,
        },
        extraItem: {
          sku: "ACC-TG-SAPPHIRE",
          name: "Tempered Glass Sapphire / Privacy + Adapter 35W",
          price: 699000,
        },
        qoala24Item: {
          sku: "QOALA-24M-PRO",
          name: "Proteksi Qoala 24 Bulan (Total Protection 2 Tahun)",
          price: 1899000,
        },
      };
    }

    return {
      segmenLabel: "PROFIL BASE / ENTRY • HIGH VALUE BUNDLE",
      caseItem: {
        sku: "ACC-CASE-T2-CLR",
        name: "Casing Tier 1–3 (Clear MagSafe / Silicone Essential)",
        price: 499000,
      },
      extraItem: {
        sku: "ACC-ADP-20W-ORIG",
        name: "Apple 20W USB-C Power Adapter + Tempered Glass",
        price: 649000,
      },
      qoala24Item: {
        sku: "QOALA-24M-BASE",
        name: "Proteksi Qoala 24 Bulan (Total Protection 2 Tahun)",
        price: 1399000,
      },
    };
  }, [selectedLob, isProSegment]);

  const bundleTotal =
    recommendedBundle.caseItem.price +
    recommendedBundle.extraItem.price +
    recommendedBundle.qoala24Item.price;

  const triggerFeedback = (msg: string) => {
const triggerFeedback = (msg: string) => {
    setAddedMsg(msg);
    setTimeout(() => setAddedMsg(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* 1. Pill LOB Selector (Termasuk AirPods) */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 flex flex-wrap gap-2">
        {(["iPhone", "iPad", "MacBook", "Apple Watch", "AirPods"] as LobType[]).map(
          (lob) => (
            <button
              key={lob}
              type="button"
              onClick={() => setSelectedLob(lob)}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
                selectedLob === lob
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-500/10"
              }`}
            >
              {lob}
            </button>
          )
        )}
      </div>

      {/* 2. Dua Kolom Dropdown: Perangkat Customer Saat Ini vs Rekomendasi Upgrade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Kiri: Perangkat Customer Saat Ini (Legacy Lengkap) */}
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Perangkat Customer Saat Ini (LOB Baseline)
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
              {lobLegacyList.length} Tipe Legacy
            </span>
          </div>

          <select
            value={selectedLegacyId}
            onChange={(e) => setSelectedLegacyId(e.target.value)}
            className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border-2 border-blue-500/70 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
          >
            {lobLegacyList.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} • Rilis {item.year}
              </option>
            ))}
          </select>

          {activeLegacy && (
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
              <span>Chipset: {activeLegacy.chip}</span>
              <span>Port: {activeLegacy.port}</span>
            </div>
          )}
        </div>

        {/* Kanan: Rekomendasi Upgrade / Model B (Dropdown TANPA storage & harga) */}
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-500">
              Rekomendasi Upgrade / Model B
            </span>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
              {isProSegment ? "Pro/Flagship" : "Base/Entry"}
            </span>
          </div>

          <select
            value={selectedTargetModel}
            onChange={(e) => setSelectedTargetModel(e.target.value)}
            className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 focus:border-blue-500 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
          >
            {uniqueTargetModelNames.map((modelName) => (
              <option key={modelName} value={modelName}>
                {modelName}
              </option>
            ))}
          </select>

          {activeTarget && (
            <div className="space-y-2 pt-1">
              {variantsOfSelectedModel.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {variantsOfSelectedModel.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                        v.id === activeTarget.id
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {v.Storage}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-slate-400">
                  SKU: {activeTarget.SKU}
                  {activeTarget.Barcode_EAN ? ` • UPC: ${activeTarget.Barcode_EAN}` : ""}
                </span>
                <span className="text-base font-extrabold text-blue-600 dark:text-blue-400">
                  {formatIDR(activeTarget.Promo || activeTarget.SRP)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. WHAT YOU GAIN IF YOU UPGRADE (TAMPILAN ASLI 3 KARTU BESAR) */}
      {activeTarget && (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                What You Gain If You Upgrade ke {activeTarget.Model}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Poin nilai tambah utama untuk disampaikan saat konsultasi customer
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {gainCards.map((card) => (
              <div
                key={card.badge}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2"
              >
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400">
                  {card.badge}
                </span>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {card.title}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {card.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. KOMPARASI SPESIFIKASI TEKNIS (TABEL BERDAMPINGAN ASLI) */}
      {activeTarget && activeLegacy && targetSpecs && (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Table2 className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-extrabold uppercase tracking-wider">
              Komparasi Spesifikasi Teknis
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] uppercase tracking-wider">
                  <th className="py-3 px-4 font-bold text-slate-500 w-1/4">
                    Aspek Teknis
                  </th>
                  <th className="py-3 px-4 font-extrabold text-slate-700 dark:text-slate-300 w-[37.5%]">
                    {activeLegacy.name} (Saat Ini)
                  </th>
                  <th className="py-3 px-4 font-extrabold text-blue-600 dark:text-blue-400 w-[37.5%]">
                    {activeTarget.Model}{" "}
                    {activeTarget.Storage && activeTarget.Storage !== "-"
                      ? `(${activeTarget.Storage})`
                      : ""}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-500">
                    Chipset / Prosesor
                  </td>
                  <td className="py-3 px-4 font-medium">{activeLegacy.chip}</td>
                  <td className="py-3 px-4 font-bold text-blue-600 dark:text-blue-400">
                    {targetSpecs.chip}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-500">
                    Layar / Desain
                  </td>
                  <td className="py-3 px-4 font-medium">{activeLegacy.display}</td>
                  <td className="py-3 px-4 font-bold">{targetSpecs.display}</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-500">
                    Kamera / Fitur Audio
                  </td>
                  <td className="py-3 px-4 font-medium">
                    {activeLegacy.cameraOrAudio}
                  </td>
                  <td className="py-3 px-4 font-bold">
                    {targetSpecs.cameraOrAudio}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-500">
                    Daya Tahan Baterai
                  </td>
                  <td className="py-3 px-4 font-medium">{activeLegacy.battery}</td>
                  <td className="py-3 px-4 font-bold">{targetSpecs.battery}</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-500">
                    Konektivitas / Port
                  </td>
                  <td className="py-3 px-4 font-medium">{activeLegacy.port}</td>
                  <td className="py-3 px-4 font-bold text-emerald-600 dark:text-emerald-400">
                    {targetSpecs.port}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-500">
                    Harga Resmi Digimap
                  </td>
                  <td className="py-3 px-4 text-slate-400 italic">
                    Perangkat Lama (Cek Trade-In Laku6)
                  </td>
                  <td className="py-3 px-4 font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatIDR(activeTarget.Promo || activeTarget.SRP)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. SMART ATTACH-RATE ENGINE (SELALU TAWARKAN QOALA 24 BULAN DULU) */}
      {activeTarget && (
        <div className="bg-slate-900 text-white border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-lg space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>
                  SMART ATTACH-RATE ENGINE • {recommendedBundle.segmenLabel}
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-extrabold mt-1">
                Rekomendasi Essential Bundle untuk {activeTarget.Model}
              </h3>
              <p className="text-xs text-slate-400">
                Prioritas proteksi <strong>Qoala 24 Bulan</strong> untuk perlindungan
                maksimal 2 tahun &amp; peningkatan value transaksi.
              </p>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[11px] text-slate-400">
                Estimasi Paket Aksesoris &amp; Qoala 24 Bln
              </div>
              <div className="text-xl font-black text-emerald-400">
                {formatIDR(bundleTotal)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 flex flex-col justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                  PROTEKSI FISIK
                </span>
                <div className="text-xs font-bold mt-1.5">
                  {recommendedBundle.caseItem.name}
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                  SKU: {recommendedBundle.caseItem.sku}
                </div>
              </div>
              <div className="text-sm font-extrabold text-white">
                {formatIDR(recommendedBundle.caseItem.price)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 flex flex-col justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-blue-500/20 text-blue-300">
                  ESSENTIAL ADD-ON
                </span>
                <div className="text-xs font-bold mt-1.5">
                  {recommendedBundle.extraItem.name}
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                  SKU: {recommendedBundle.extraItem.sku}
                </div>
              </div>
              <div className="text-sm font-extrabold text-white">
                {formatIDR(recommendedBundle.extraItem.price)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex flex-col justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-500 text-slate-950">
                  QOALA 24 BLN (PRIORITAS UTAMA)
                </span>
                <div className="text-xs font-bold mt-1.5 text-emerald-200">
                  {recommendedBundle.qoala24Item.name}
                </div>
                <div className="text-[10px] font-mono text-emerald-300/80 mt-0.5">
                  SKU: {recommendedBundle.qoala24Item.sku}
                </div>
              </div>
              <div className="text-sm font-extrabold text-emerald-400">
                {formatIDR(recommendedBundle.qoala24Item.price)}
              </div>
            </div>
          </div>

          {addedMsg && (
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>{addedMsg}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-blue-400" />
              Langsung masukkan ke Simulasi Pembayaran &amp; Kasir ETP:
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onAddToCart({
                    sku: activeTarget.SKU,
                    name: `${activeTarget.Model}${
                      activeTarget.Storage && activeTarget.Storage !== "-"
                        ? ` (${activeTarget.Storage})`
                        : ""
                    }`,
                    category: "Device",
                    price: activeTarget.Promo || activeTarget.SRP,
                  });
                  triggerFeedback(`${activeTarget.Model} ditambahkan ke keranjang!`);
                }}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition"
              >
                + Unit Saja
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddToCart({
                    sku: activeTarget.SKU,
                    name: `${activeTarget.Model}${
                      activeTarget.Storage && activeTarget.Storage !== "-"
                        ? ` (${activeTarget.Storage})`
                        : ""
                    }`,
                    category: "Device",
                    price: activeTarget.Promo || activeTarget.SRP,
                  });
                  onAddToCart({
                    sku: recommendedBundle.caseItem.sku,
                    name: recommendedBundle.caseItem.name,
                    category: "Bundle Accessory",
                    price: recommendedBundle.caseItem.price,
                  });
                  onAddToCart({
                    sku: recommendedBundle.extraItem.sku,
                    name: recommendedBundle.extraItem.name,
                    category: "Bundle Accessory",
                    price: recommendedBundle.extraItem.price,
                  });
                  onAddToCart({
                    sku: recommendedBundle.qoala24Item.sku,
                    name: recommendedBundle.qoala24Item.name,
                    category: "Qoala 24 Bulan",
                    price: recommendedBundle.qoala24Item.price,
                  });
                  triggerFeedback(
                    `${activeTarget.Model} + Essential Bundle & Qoala 24 Bulan masuk ke Kasir ETP!`
                  );
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 transition"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>+ Unit &amp; Bundle Qoala 24 Bln</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
