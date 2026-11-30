"use client";

import React, { useEffect, useState } from "react";
import {
  Layers,
  ShieldCheck,
  Calculator,
  FileSpreadsheet,
  Upload,
  ScanBarcode,
  Sun,
  Moon,
  ShoppingCart,
  Sparkles,
} from "lucide-react";
import ComparisonMatrixView from "@/components/ComparisonMatrixView";
import AccessoriesCatalogView from "@/components/AccessoriesCatalogView";
import PaymentSimulatorView from "@/components/PaymentSimulatorView";
import MasterPricelistView from "@/components/MasterPricelistView";
import DataUploadModal from "@/components/DataUploadModal";
import BarcodeModal from "@/components/BarcodeModal";
import {
  SEED_MASTER_DEVICES,
  SEED_ACCESSORIES,
  SEED_QOALA_TIERS,
  SEED_BANK_PROMOS,
  SEED_BNPL_PROVIDERS,
  SEED_TRADEIN_DEVICES,
} from "@/data/seedData";
import {
  MasterDevice,
  AccessoryItem,
  QoalaTier,
  BankPromo,
  BnplProvider,
  TradeInDevice,
  CartItem,
} from "@/types/ascg";
import {
  normalizeAccessoryRows,
  normalizeBankPromoRows,
  normalizeBnplRows,
  normalizeDeviceRows,
  normalizeMasterBundle,
  normalizeTradeInRows,
} from "@/lib/dataNormalizer";
import { fetchLiveQoalaTiers, LiveQoalaTier } from "@/lib/qoalaSheetSync";

type NavTab = "COMPARISON" | "ACCESSORIES" | "SIMULATOR" | "PRICELIST";

const STORAGE_KEY = "digi_choice_ascg_db_v1";
const QOALA_MANUAL_KEY = "digi_choice_qoala_manual_v1";

function detectLob(model: string): string {
  const t = model.toUpperCase();
  if (/AIRPODS/.test(t)) return "AirPods";
  if (/IPAD/.test(t)) return "iPad";
  if (/WATCH/.test(t)) return "Apple Watch";
  if (/MACBOOK|IMAC|\bMAC\b|\bMBA\b|\bMBP\b/.test(t)) return "MacBook";
  if (/IPHONE/.test(t)) return "iPhone";
  return "Lainnya";
}

export default function DigiChoiceHomePage() {
  const [activeTab, setActiveTab] = useState<NavTab>("COMPARISON");
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(false);
  const [isBarcodeOpen, setIsBarcodeOpen] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: "ok" | "warn"; text: string } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(t);
  }, [notice]);

  // true = boleh diterapkan; false = batalkan (data lama dipertahankan)
  const report = (label: string, input: number, output: number): boolean => {
    if (output === 0) {
      setNotice({
        type: "warn",
        text: `${label}: 0 dari ${input} baris valid. Upload DIBATALKAN, data sebelumnya dipertahankan. Cek nama kolom dan format harga.`,
      });
      return false;
    }
    setNotice({
      type: output < input ? "warn" : "ok",
      text: `${label}: ${output} dari ${input} baris diterapkan.${
        output < input ? ` ${input - output} baris dilewati (SKU/harga tidak valid).` : ""
      }`,
    });
    return true;
  };

  // Master Data States
  const [devices, setDevices] = useState<MasterDevice[]>(SEED_MASTER_DEVICES);
  const [accessories, setAccessories] = useState<AccessoryItem[]>(SEED_ACCESSORIES);
  const [qoalaTiers, setQoalaTiers] = useState<LiveQoalaTier[]>(
    SEED_QOALA_TIERS as LiveQoalaTier[]
  );
  const [bankPromos, setBankPromos] = useState<BankPromo[]>(SEED_BANK_PROMOS);
  const [bnplProviders, setBnplProviders] = useState<BnplProvider[]>(SEED_BNPL_PROVIDERS);
  const [tradeInDevices, setTradeInDevices] = useState<TradeInDevice[]>(SEED_TRADEIN_DEVICES);

  // Unified ETP Consultation Cart
  const [cart, setCart] = useState<CartItem[]>([
    {
      id: "DEV-IP17PRO-256",
      sku: "APPMG8G4ID/A",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      segmen: "Pro/Flagship",
      brand: "Apple",
      price: 23499000,
      qty: 1,
    },
  ]);

  // Apply Dark/Light theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [darkMode]);

  // Load & normalize persisted Master Data updates from localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = normalizeMasterBundle(JSON.parse(raw));
        if (Array.isArray(parsed.devices) && parsed.devices.length)
          setDevices(parsed.devices);
        if (Array.isArray(parsed.accessories) && parsed.accessories.length)
          setAccessories(parsed.accessories);
        if (Array.isArray(parsed.qoalaTiers) && parsed.qoalaTiers.length)
          setQoalaTiers(parsed.qoalaTiers as LiveQoalaTier[]);
        if (Array.isArray(parsed.bankPromos) && parsed.bankPromos.length)
          setBankPromos(parsed.bankPromos);
        if (Array.isArray(parsed.bnplProviders) && parsed.bnplProviders.length)
          setBnplProviders(parsed.bnplProviders);
        if (Array.isArray(parsed.tradeInDevices) && parsed.tradeInDevices.length)
          setTradeInDevices(parsed.tradeInDevices);
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  // Sinkronisasi otomatis harga Qoala dari tab "3 Proteksi Qoala" Google Sheets
  useEffect(() => {
    let active = true;
    fetchLiveQoalaTiers().then((liveTiers) => {
      let manual = false;
      try {
        manual = window.localStorage.getItem(QOALA_MANUAL_KEY) === "1";
      } catch {}
      if (active && !manual && Array.isArray(liveTiers) && liveTiers.length > 0) {
        setQoalaTiers(liveTiers);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const persistMaster = (next: {
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoalaTiers?: LiveQoalaTier[];
    bankPromos?: BankPromo[];
    bnplProviders?: BnplProvider[];
    tradeInDevices?: TradeInDevice[];
  }) => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          devices: next.devices ?? devices,
          accessories: next.accessories ?? accessories,
          qoalaTiers: next.qoalaTiers ?? qoalaTiers,
          bankPromos: next.bankPromos ?? bankPromos,
          bnplProviders: next.bnplProviders ?? bnplProviders,
          tradeInDevices: next.tradeInDevices ?? tradeInDevices,
        })
      );
    } catch {
      // Ignore storage quota
    }
  };

  // Cart Actions
  const upsertCartItem = (newItem: Omit<CartItem, "qty">) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.id === newItem.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
        return copy;
      }
      return [...prev, { ...newItem, qty: 1 }];
    });
  };

  const handleAddDeviceToCart = (device: MasterDevice) => {
    upsertCartItem({
      id: device.Device_ID,
      sku: device.SAP_Article,
      name: `${device.Model_Varian} (${device.Storage})`,
      category: "Device",
      segmen: device.Segmen_Target,
      brand: "Apple",
      price: device.Harga_SRP_Promo,
    });
  };

  const handleAddAccToCart = (acc: AccessoryItem) => {
    upsertCartItem({
      id: acc.Acc_ID,
      sku: acc.SAP_Article,
      name: `${acc.Merek} - ${acc.Nama_Produk}`,
      category: "Accessory",
      brand: acc.Merek,
      bestSeller: acc.Label_Best_Seller === "BEST SELLER",
      price: acc.Harga_Promo,
    });
  };

  const handleAddQoalaToCart = (tier: QoalaTier, duration: 12 | 24) => {
    const sku = duration === 12 ? tier.SKU_12_Bln : tier.SKU_24_Bln;
    const price = duration === 12 ? tier.Premi_12_Bln : tier.Premi_24_Bln;
    upsertCartItem({
      id: `${tier.Tier_ID}-${duration}M`,
      sku,
      name: `Proteksi Qoala ${tier.Kode_Tier} (${duration} Bulan)`,
      category: "Qoala",
      brand: "Qoala",
      price,
    });
  };

  const handleAddManualItem = (name: string, sku: string, price: number) => {
    upsertCartItem({
      id: `MANUAL-${sku}-${Date.now()}`,
      sku,
      name,
      category: "Manual",
      price,
    });
  };

  const handleUpdateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.id === id ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  const handleRemoveItem = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearCart = () => setCart([]);

  const handleResetAllToDefault = () => {
    setDevices(SEED_MASTER_DEVICES);
    setAccessories(SEED_ACCESSORIES);
    setQoalaTiers(SEED_QOALA_TIERS as LiveQoalaTier[]);
    setBankPromos(SEED_BANK_PROMOS);
    setBnplProviders(SEED_BNPL_PROVIDERS);
    setTradeInDevices(SEED_TRADEIN_DEVICES);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(QOALA_MANUAL_KEY);
    } catch {
      // Ignore
    }
    fetchLiveQoalaTiers().then((liveTiers) => {
      if (liveTiers.length > 0) setQoalaTiers(liveTiers);
    });
  };

  const totalCartQty = cart.reduce((acc, item) => acc + item.qty, 0);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Top Sticky Glass Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/80 dark:bg-slate-950/80 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Brand Identity */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold shadow-md shadow-blue-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-base sm:text-lg">
                  DIGI CHOICE
                </span>
                <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                  Digimap Retail Suite
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:block">
                Compare Smart, Bundle Right, Checkout Fast
              </p>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsBarcodeOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-200/70 dark:bg-slate-900 hover:bg-blue-500/15 border border-slate-300/60 dark:border-slate-800 transition"
              title="Scan Barcode / Cari SAP Article"
            >
              <ScanBarcode className="w-4 h-4 text-blue-500" />
              <span className="hidden sm:inline">Scan Barcode</span>
            </button>

            <button
              type="button"
              onClick={() => setIsUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/30 transition"
              title="Upload Excel / CSV Pricelist Digimap"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Upload Excel</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("SIMULATOR")}
              className="relative inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 shadow-sm transition"
              title="Buka Keranjang ETP & Simulasi Cicilan"
            >
              <ShoppingCart className="w-4 h-4" />
              <span className="hidden md:inline">Keranjang ETP</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-white text-blue-700 font-extrabold">
                {totalCartQty}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Toggle Dark/Light Mode"
              className="p-2 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-800 hover:border-blue-500 transition"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>

        {/* Navigation Pill Bar */}
        <div className="border-t border-slate-200/60 dark:border-slate-800/60 bg-slate-100/50 dark:bg-slate-900/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab("COMPARISON")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "COMPARISON"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <Layers className="w-4 h-4" />
              1. Komparasi &amp; Upgrade LOB
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("ACCESSORIES")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "ACCESSORIES"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              2. Aksesoris &amp; Proteksi Qoala
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("SIMULATOR")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "SIMULATOR"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <Calculator className="w-4 h-4" />
              3. Simulasi Trade-In, Cicilan &amp; ETP
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("PRICELIST")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "PRICELIST"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              4. Master Pricelist SAP
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      {notice && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-4">
          <div
            className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              notice.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="font-semibold">
              ✕
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeTab === "COMPARISON" && (
          <ComparisonMatrixView
            customDevices={devices.map((d) => ({
              id: d.Device_ID,
              SKU: d.SAP_Article,
              LOB: detectLob(d.Model_Varian),
              Model: d.Model_Varian,
              Storage: d.Storage,
              SRP: (d as any).Harga_Normal ?? d.Harga_SRP_Promo,
              Promo: d.Harga_SRP_Promo,
            }))}
            qoalaTiers={qoalaTiers}
            onAddToCart={(item) =>
              upsertCartItem({
                id: `${item.sku}-${Date.now()}`,
                sku: item.sku,
                name: item.name,
                category: item.category.includes("Qoala")
                  ? "Qoala"
                  : item.category.includes("Bundle")
                  ? "Accessory"
                  : "Device",
                price: item.price,
              })
            }
          />
        )}

        {activeTab === "ACCESSORIES" && (
          <AccessoriesCatalogView
            accessories={accessories}
            qoalaTiers={qoalaTiers}
            onAddAccToCart={handleAddAccToCart}
            onAddQoalaToCart={handleAddQoalaToCart}
          />
        )}

        {activeTab === "SIMULATOR" && (
          <PaymentSimulatorView
            cart={cart}
            devices={devices}
            accessories={accessories}
            qoalaTiers={qoalaTiers}
            bankPromos={bankPromos}
            bnplProviders={bnplProviders}
            tradeInDevices={tradeInDevices}
            onUpdateQty={handleUpdateQty}
            onRemoveItem={handleRemoveItem}
            onClearCart={handleClearCart}
            onAddDeviceToCart={handleAddDeviceToCart}
            onAddAccToCart={handleAddAccToCart}
            onAddQoalaToCart={handleAddQoalaToCart}
            onAddManualItem={handleAddManualItem}
            onOpenBarcodeModal={() => setIsBarcodeOpen(true)}
          />
        )}

        {activeTab === "PRICELIST" && (
          {activeTab === "PRICELIST" && (
          <MasterPricelistView
            customDevices={devices.map((d) => ({
              SKU: d.SAP_Article,
              "SAP Article": d.SAP_Article,
              LOB: detectLob(d.Model_Varian),
              Category: detectLob(d.Model_Varian),
              Model: d.Model_Varian,
              Storage: d.Storage,
              SAPDescription: `${d.Model_Varian} ${d.Storage || ""}`.trim(),
              SRP: (d as any).Harga_Normal ?? d.Harga_SRP_Promo,
              "Normal Price": (d as any).Harga_Normal ?? d.Harga_SRP_Promo,
              Promo: d.Harga_SRP_Promo,
              "Promotion Price": d.Harga_SRP_Promo,
            }))}
            customAccessories={accessories.map((a) => ({
              SKU: a.SAP_Article,
              "SAP Article": a.SAP_Article,
              Tier: (a as any).Kategori || (a as any).Segmen || "Aksesoris",
              Category: (a as any).Kategori || (a as any).Segmen || "Aksesoris",
              Merk: a.Merek,
              Nama_Produk: a.Nama_Produk,
              SAPDescription: a.Nama_Produk,
              SRP: (a as any).Harga_Normal ?? a.Harga_Promo,
              MSRP: (a as any).Harga_Normal ?? a.Harga_Promo,
              Promo: a.Harga_Promo,
              "Harga Jual Promo": a.Harga_Promo,
              Badge: a.Label_Best_Seller,
            }))}
            customQoala={qoalaTiers.flatMap((q) => {
              const items = [
                {
                  SKU_ETP: q.SKU_12_Bln,
                  Durasi: "12 Bulan",
                  Tier: q.Kode_Tier,
                  Nama_Paket: `Proteksi Qoala ${q.Kode_Tier} (12 Bulan)`,
                  Premi: q.Premi_12_Bln,
                },
              ];

              if (q.Premi_18_Bln && q.Premi_18_Bln > 0) {
                items.push({
                  SKU_ETP: q.SKU_18_Bln || `${q.Kode_Tier}-18M`,
                  Durasi: "18 Bulan",
                  Tier: q.Kode_Tier,
                  Nama_Paket: `Proteksi Qoala ${q.Kode_Tier} (18 Bulan)`,
                  Premi: q.Premi_18_Bln,
                });
              }

              items.push({
                SKU_ETP: q.SKU_24_Bln,
                Durasi: "24 Bulan",
                Tier: q.Kode_Tier,
                Nama_Paket: `Proteksi Qoala ${q.Kode_Tier} (24 Bulan)`,
                Premi: q.Premi_24_Bln,
              });

              return items;
            })}
            onAddToCart={(item) =>
              handleAddManualItem(item.name, item.sku, item.price)
            }
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 dark:border-slate-800/70 py-5 px-4 sm:px-6 lg:px-8 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            <strong>DIGI CHOICE — Apple Smart Choice Guide (ASCG)</strong> •
            Digimap Retail Consultation System
          </div>
          <div>
            Master Pricelist 23 November 2026 • Siap Deploy GitHub Codespaces
            &amp; Vercel
          </div>
        </div>
      </footer>

      {/* Excel / CSV Upload Modal */}
      <DataUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        devices={devices}
        accessories={accessories}
        bankPromos={bankPromos}
        bnplProviders={bnplProviders}
        tradeInDevices={tradeInDevices}
        qoalaTiers={qoalaTiers}
        onApplyDevices={(updated) => {
          const normalized = normalizeDeviceRows(updated) as MasterDevice[];
          if (!report("Devices", updated.length, normalized.length)) return;
          setDevices(normalized);
          persistMaster({ devices: normalized });
        }}
        onApplyAccessories={(updated) => {
          const normalized = normalizeAccessoryRows(updated) as AccessoryItem[];
          if (!report("Accessories", updated.length, normalized.length)) return;
          setAccessories(normalized);
          persistMaster({ accessories: normalized });
        }}
        onApplyBankPromos={(updated) => {
          const normalized = normalizeBankPromoRows(updated) as BankPromo[];
          if (!report("Promo CC", updated.length, normalized.length)) return;
          setBankPromos(normalized);
          persistMaster({ bankPromos: normalized });
        }}
        onApplyBnpl={(updated) => {
          const normalized = normalizeBnplRows(updated) as BnplProvider[];
          if (!report("BNPL", updated.length, normalized.length)) return;
          setBnplProviders(normalized);
          persistMaster({ bnplProviders: normalized });
        }}
        onApplyTradeIn={(updated) => {
          const normalized = normalizeTradeInRows(updated) as TradeInDevice[];
          if (!report("Trade In", updated.length, normalized.length)) return;
          setTradeInDevices(normalized);
          persistMaster({ tradeInDevices: normalized });
        }}
        onApplyQoala={(updated) => {
          if (!report("Qoala", updated.length, updated.length)) return;
          const enriched = updated.map((q: any) => ({
            ...q,
            SRP_12_Bln: q.SRP_12_Bln ?? Math.round((q.Premi_12_Bln || 0) * 1.25),
            SRP_18_Bln: q.SRP_18_Bln ?? Math.round((q.Premi_18_Bln || 0) * 1.25),
            SRP_24_Bln: q.SRP_24_Bln ?? Math.round((q.Premi_24_Bln || 0) * 1.25),
          }));
          try {
            window.localStorage.setItem(QOALA_MANUAL_KEY, "1");
          } catch {}
          setQoalaTiers(enriched);
          persistMaster({ qoalaTiers: enriched });
        }}
        onResetAllToDefault={handleResetAllToDefault}
      />

      {/* Barcode / SAP Lookup Modal */}
      <BarcodeModal
        isOpen={isBarcodeOpen}
        onClose={() => setIsBarcodeOpen(false)}
        devices={devices}
        accessories={accessories}
        onAddDeviceToCart={handleAddDeviceToCart}
        onAddAccToCart={handleAddAccToCart}
      />
    </div>
  );
}
