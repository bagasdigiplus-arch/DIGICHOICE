"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from "lucide-react";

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
  legacyDevices?: any[];
  onAddToCart: (item: {
    sku: string;
    name: string;
    category: string;
    price: number;
  }) => void;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);

// Daftar lengkap 8. Legacy Apple Devices untuk semua LOB
const FULL_LEGACY_DEVICES: LegacyBaselineDevice[] = [
  // iPhone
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
  { id: "LEG-IP13MINI", lob: "iPhone", name: "iPhone 13 / 13 mini", year: "2021", chip: "A15 Bionic", display: "6.1\" / 5.4\" OLED", cameraOrAudio: "12MP Dual Camera", battery: "Hingga 19 jam video", port: "Lightning" },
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
  { id: "LEG-AP-PRO1", lob: "AirPods", name: "AirPods Pro (Gen 1 / Gen 2 Lightning)", year: "2019-2022", chip: "H1 / H2 Chip", display: "In-Ear Silicone Tips", cameraOrAudio: "Active Noise Cancellation", battery: "4.5 - 6 jam dengar", port: "Lightning / MagSafe" },
  { id: "LEG-AP-3", lob: "AirPods", name: "AirPods (Gen 3)", year: "2021", chip: "H1 Chip", display: "Open-Ear Contoured", cameraOrAudio: "Spatial Audio + Adaptive EQ", battery: "Hingga 6 jam dengar", port: "Lightning / MagSafe" },
  { id: "LEG-AP-2", lob: "AirPods", name: "AirPods (Gen 2)", year: "2019", chip: "H1 Chip", display: "Classic Stem Design", cameraOrAudio: "Standard Stereo Audio", battery: "Hingga 5 jam dengar", port: "Lightning" },
];

type LobType = "iPhone" | "iPad" | "MacBook" | "Apple Watch" | "AirPods";

export default function ComparisonMatrixView({
  customDevices = [],
  legacyDevices = [],
  onAddToCart,
}: ComparisonMatrixViewProps) {
  const [selectedLob, setSelectedLob] = useState<LobType>("iPhone");
  const [selectedLegacyId, setSelectedLegacyId] = useState<string>("");
  const [selectedTargetId, setSelectedTargetId] = useState<string>("");
  const [addedMsg, setAddedMsg] = useState<string | null>(null);

  // Gabungkan legacy bawaan + data sheet Legacy jika ada
  const allLegacyOptions = useMemo(() => {
    const mappedExternal: LegacyBaselineDevice[] = (legacyDevices || [])
      .filter((r: any) => r && (r.Model || r.Nama_Device || r.Tipe_Device))
      .map((r: any, idx: number) => ({
        id: String(r.Legacy_ID || `EXT-LEG-${idx}`),
        lob: (r.LOB || "iPhone") as LobType,
        name: String(r.Model || r.Nama_Device || r.Tipe_Device).trim(),
        year: String(r.Tahun_Rilis || r.Rilis || "Legacy").trim(),
        chip: String(r.Chipset || "-"),
        display: String(r.Layar || "-"),
        cameraOrAudio: String(r.Kamera || r.Fitur || "-"),
        battery: String(r.Baterai || "-"),
        port: String(r.Konektivitas || r.Port || "-"),
      }));
    return [...FULL_LEGACY_DEVICES, ...mappedExternal];
  }, [legacyDevices]);

  const lobLegacyList = useMemo(
    () => allLegacyOptions.filter((item) => item.lob === selectedLob),
    [allLegacyOptions, selectedLob]
  );

  // Filter target upgrade per LOB (memisahkan AirPods dari iPhone)
  const lobTargetDevices = useMemo(() => {
    return customDevices.filter((d) => {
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
  }, [customDevices, selectedLob]);

  // Deduplikasi nama model untuk dropdown Model B (tanpa storage & harga)
  const uniqueTargetModels = useMemo(() => {
    const seen = new Set<string>();
    return lobTargetDevices.filter((d) => {
      const cleanModel = d.Model.trim();
      if (seen.has(cleanModel)) return false;
      seen.add(cleanModel);
      return true;
    });
  }, [lobTargetDevices]);

  useEffect(() => {
    if (lobLegacyList.length > 0) {
      setSelectedLegacyId(lobLegacyList[0].id);
    }
    if (uniqueTargetModels.length > 0) {
      setSelectedTargetId(uniqueTargetModels[0].id);
    } else {
      setSelectedTargetId("");
    }
  }, [selectedLob, lobLegacyList, uniqueTargetModels]);

  const activeLegacy =
    lobLegacyList.find((l) => l.id === selectedLegacyId) || lobLegacyList[0];

  const activeTarget =
    uniqueTargetModels.find((t) => t.id === selectedTargetId) ||
    uniqueTargetModels[0];

  const isProSegment = useMemo(() => {
    const modelName = (activeTarget?.Model || "").toLowerCase();
    return (
      modelName.includes("pro") ||
      modelName.includes("ultra") ||
      modelName.includes("air")
    );
  }, [activeTarget]);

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
    setAddedMsg(msg);
    setTimeout(() => setAddedMsg(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Selector Pill LOB (Termasuk AirPods) */}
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

      {/* Dua Kolom Perbandingan: Baseline Customer vs Rekomendasi Upgrade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Kiri: Perangkat Customer Saat Ini (Legacy Lengkap) */}
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Perangkat Customer Saat Ini ({selectedLob} Baseline)
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
              {lobLegacyList.length} Tipe Tersedia
            </span>
          </div>

          <select
            value={selectedLegacyId}
            onChange={(e) => setSelectedLegacyId(e.target.value)}
            className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border-2 border-blue-500/60 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
          >
            {lobLegacyList.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} • Rilis {item.year}
              </option>
            ))}
          </select>

          {activeLegacy && (
            <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-400 uppercase">Chipset</div>
                <div className="font-bold mt-0.5">{activeLegacy.chip}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-400 uppercase">Layar / Desain</div>
                <div className="font-bold mt-0.5">{activeLegacy.display}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-400 uppercase">Kamera / Audio</div>
                <div className="font-bold mt-0.5">{activeLegacy.cameraOrAudio}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-400 uppercase">Konektor &amp; Baterai</div>
                <div className="font-bold mt-0.5">
                  {activeLegacy.port} • {activeLegacy.battery}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Kanan: Rekomendasi Upgrade / Model B (Dropdown tanpa storage & harga) */}
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-500">
              Rekomendasi Upgrade / Model B
            </span>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
              {isProSegment ? "Pro/Flagship" : "Base/Entry"}
            </span>
          </div>

          <select
            value={selectedTargetId}
            onChange={(e) => setSelectedTargetId(e.target.value)}
            className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 focus:border-blue-500 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
          >
            {uniqueTargetModels.map((dev) => (
              <option key={dev.id} value={dev.id}>
                {dev.Model}
              </option>
            ))}
          </select>

          {activeTarget ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs pt-1 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <span className="font-mono text-slate-400">
                  SKU: {activeTarget.SKU}
                </span>
                <span className="text-base font-extrabold text-blue-600 dark:text-blue-400">
                  Mulai {formatIDR(activeTarget.Promo || activeTarget.SRP)}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-blue-600 dark:text-blue-400">
                  <Sparkles className="w-4 h-4" />
                  <span>
                    What You Gain If You Upgrade ke {activeTarget.Model}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Lompatan performa generasi terbaru dari{" "}
                  <strong>{activeLegacy?.name}</strong> menuju{" "}
                  <strong>{activeTarget.Model}</strong> dengan dukungan penuh
                  ekosistem Apple terbaru, efisiensi daya lebih tinggi, serta
                  garansi resmi Digimap.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-500">
              Belum ada data unit untuk kategori {selectedLob}. Silakan unggah
              pada Master Pricelist Excel.
            </div>
          )}
        </div>
      </div>

      {/* SMART ATTACH-RATE ENGINE (SELALU TAWARKAN QOALA 24 BULAN DULU) */}
      {activeTarget && (
        <div className="bg-slate-900 text-white border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-lg space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>SMART ATTACH-RATE ENGINE • {recommendedBundle.segmenLabel}</span>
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
            {/* Item 1: Casing */}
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

            {/* Item 2: Power / Protection */}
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

            {/* Item 3: Qoala 24 Bulan (Prioritas Utama) */}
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
                    name: `${activeTarget.Model} (${activeTarget.Storage})`,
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
                    name: `${activeTarget.Model} (${activeTarget.Storage})`,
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
