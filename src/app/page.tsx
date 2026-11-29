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

type NavTab = "COMPARISON" | "ACCESSORIES" | "SIMULATOR" | "PRICELIST";

const STORAGE_KEY = "digi_choice_ascg_db_v1";

export default function DigiChoiceHomePage() {
  const [activeTab, setActiveTab] = useState<NavTab>("COMPARISON");
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(false);
  const [isBarcodeOpen, setIsBarcodeOpen] = useState<boolean>(false);

  // Master Data States
  const [devices, setDevices] = useState<MasterDevice[]>(SEED_MASTER_DEVICES);
  const [accessories, setAccessories] =
    useState<AccessoryItem[]>(SEED_ACCESSORIES);
  const [qoalaTiers, setQoalaTiers] = useState<QoalaTier[]>(SEED_QOALA_TIERS);
  const [bankPromos, setBankPromos] = useState<BankPromo[]>(SEED_BANK_PROMOS);
  const [bnplProviders, setBnplProviders] =
    useState<BnplProvider[]>(SEED_BNPL_PROVIDERS);
  const [tradeInDevices, setTradeInDevices] = useState<TradeInDevice[]>(
    SEED_TRADEIN_DEVICES
  );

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
          setQoalaTiers(parsed.qoalaTiers);
        if (Array.isArray(parsed.bankPromos) && parsed.bankPromos.length)
          setBankPromos(parsed.bankPromos);
        if (Array.isArray(parsed.bnplProviders) && parsed.bnplProviders.length)
          setBnplProviders(parsed.bnplProviders);
        if (
          Array.isArray(parsed.tradeInDevices) &&
          parsed.tradeInDevices.length
        )
          setTradeInDevices(parsed.tradeInDevices);
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const persistMaster = (next: {
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoalaTiers?: QoalaTier[];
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
    const
