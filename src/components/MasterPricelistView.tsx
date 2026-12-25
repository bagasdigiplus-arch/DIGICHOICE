"use client";

import React, { useEffect, useMemo, useState } from "react";
import { GitCompare, Headphones, RotateCcw } from "lucide-react";
import type { FocusedDeviceContext } from "@/lib/deviceCatalogRules";
import type {
  ActivePromoRule,
  CartBatch,
  MasterVasItem,
  PromoCcBnplTable,
  SohDeductionLog,
  SohItem,
} from "@/types/ascg";
import {
  deriveMasterAccessoryCascadeMeta,
  deriveMasterDeviceCascadeMeta,
  getMasterAccessoryFilterOptions,
  getMasterDeviceFilterOptions,
  getMasterVasFilterOptions,
} from "@/lib/masterPricelistCascade";
import {
  deriveTradeInCascadeMeta,
  getTradeInFilterOptions,
} from "@/lib/tradeInCascade";
import { getSkuLookupCandidates } from "@/lib/storeOperations";
import { detectBestStandalonePromoDiscount } from "@/lib/promoEngine";
import { formatDeviceDisplayName } from "@/lib/barcodeDropdownFormat";
import SohStockView from "./SohStockView";
import PromoBerjalanView from "./PromoBerjalanView";
import CopyableSku from "./CopyableSku";

export interface MasterDeviceRow {
  SKU: string;
  UPC?: string;
  LOB: string;
  Model: string;
  Storage?: string;
  Warna?: string;
  Segmen?: string;
  SRP: number;
  Promo?: number;
  Nominal_Diskon?: number;
  Badge?: string;
}

export interface MasterAccessoryRow {
  SKU: string;
  SN?: string;
  Tier?: string;
  Merk?: string;
  Nama_Produk: string;
  SRP: number;
  Promo?: number;
  Nominal_Diskon?: number;
  Badge?: string;
}

export interface MasterQoalaRow {
  SKU_ETP: string;
  Durasi: string;
  Tier?: string;
  RangeHarga?: string;
  Nama_Paket: string;
  SRP?: number;
  Premi?: number;
}

export interface MasterTradeInRow {
  ID: string;
  Brand?: string;
  Kategori?: string;
  Model: string;
  Storage?: string;
  Estimasi_Harga: number;
  Harga_Grade_B?: number;
  Harga_Grade_C?: number;
  Kondisi?: string;
}

export interface MasterCartPayload {
  name: string;
  sku: string;
  price: number;
}

import type { SheetSyncMode, SheetTabSyncStatus } from "@/utils/csvParser";

export interface MasterPricelistViewProps {
  customDevices?: MasterDeviceRow[];
  customLegacyDevices?: MasterDeviceRow[];
  customAccessories?: MasterAccessoryRow[];
  customMasterVas?: MasterVasItem[];
  customQoala?: MasterQoalaRow[];
  customTradeIn?: MasterTradeInRow[];
  ccBnplTable?: PromoCcBnplTable;
  onAddToCart?: (
    item: MasterCartPayload & { category?: "Device" | "Accessory" | "Qoala" | "Manual" }
  ) => void;
  onOpenUpload?: (
    presetDataset?: "ALL_SHEETS" | "SOH" | "PROMO" | "PROMO_VAS" | "BNPL" | "MASTER_VAS"
  ) => void;
  onSyncSheets?: (mode?: SheetSyncMode) => void;
  isSyncing?: boolean;
  sheetSyncStatuses?: SheetTabSyncStatus[];
  lastSyncMode?: SheetSyncMode | null;
  lastSyncAt?: string;
  isCartLocked?: boolean;
  sohItems?: SohItem[];
  batches?: CartBatch[];
  sohDeductionLogs?: SohDeductionLog[];
  activePromos?: ActivePromoRule[];
  onClearSoh?: () => void;
  onSeedDefaultSoh?: () => void;
  onTogglePromo?: (id: string) => void;
  onClearPromos?: () => void;
  onNavigateToComparison?: (ctx: FocusedDeviceContext) => void;
  onNavigateToCompatibleAccessories?: (ctx: FocusedDeviceContext) => void;
  subMenu?: SubMenu;
  onSubMenuChange?: (subMenu: SubMenu) => void;
  activeMasterTab?: Tab;
  onActiveMasterTabChange?: (tab: Tab) => void;
  sohSubTab?: "STOCK" | "LOG";
  onSohSubTabChange?: (tab: "STOCK" | "LOG") => void;
  promoScope?: "Device" | "Accessory" | "VAS" | "CC_BNPL";
  onPromoScopeChange?: (scope: "Device" | "Accessory" | "VAS" | "CC_BNPL") => void;
  hideInternalTabs?: boolean;
  hideUploadButtons?: boolean;
}

type SubMenu = "MASTER" | "SOH" | "PROMO";
type Tab = "DEVICES" | "LEGACY" | "ACCESSORIES" | "MASTER_VAS" | "QOALA" | "TRADEIN";

interface Row {
  key: string;
  sku: string;
  upc?: string;
  sn?: string;
  brand?: string;
  name: string;
  subInfo?: string;
  category: string;
  lobCat?: string;
  deviceType?: string;
  variantLabel?: string;
  accCategory?: string;
  accBrand?: string;
  accModel?: string;
  vasItem?: MasterVasItem;
  tiBrand?: string;
  tiCategory?: string;
  tiStorage?: string;
  gradeA?: number;
  gradeB?: number;
  gradeC?: number;
  srp: number;
  promo?: number;
  nominalDiskon?: number;
  premi?: number;
  tenor?: string;
  benefit?: string;
  badge?: string;
  canAddToCart?: boolean;
}

const safeStr = (val: unknown, fallback = ""): string => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (val instanceof Date) return val.toLocaleDateString("id-ID");
  if (Array.isArray(val)) return val.map((v) => safeStr(v)).filter(Boolean).join(", ");
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (obj.v !== undefined) return safeStr(obj.v, fallback);
    if (obj.text !== undefined) return safeStr(obj.text, fallback);
    if (obj.name !== undefined) return safeStr(obj.name, fallback);
    return fallback;
  }
  return fallback;
};

const safeNum = (val: unknown, fallback = 0): number => {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.-]/g, "");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
};

const rupiah = (n: unknown) => {
  const num = safeNum(n, 0);
  return "Rp " + num.toLocaleString("id-ID");
};

const JUNK_ROW_RE =
  /DIGIMAP\s+PRICE\s+LIST|PRICE\s+LIST|MASTER\s+DATABASE|PT\.?\s*MAP|SKEMA\s+PROTEKSI|RATA-RATA|TOTAL\s+PROMO|SKU\s*\/\s*ARTICLE\s*CODE|^SAP\s*ARTICLE$|^INFINITE\s+ARTICLE$|^#(ERROR|REF|N\/A|VALUE)/i;

const isJunkRow = (sku: string, name: string, srp: number, promo: number): boolean => {
  if (JUNK_ROW_RE.test(sku) || JUNK_ROW_RE.test(name)) return true;
  if (srp <= 0 && promo <= 0) return true;
  return false;
};

const PAGE = 200;

class PricelistErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="space-y-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-sm text-red-700 dark:text-red-300">
          <div className="text-base font-bold">Terjadi Error Saat Memuat Master Pricelist</div>
          <p className="rounded-xl bg-black/10 p-3 font-mono text-xs break-all dark:bg-black/30">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                window.localStorage.removeItem("digi_choice_ascg_db_v1");
                window.localStorage.removeItem("digi_choice_manual_upload_v1");
              } catch {}
              window.location.reload();
            }}
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            Reset Cache Data Lokal &amp; Muat Ulang
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function MasterPricelistContent({
  customDevices = [],
  customLegacyDevices = [],
  customAccessories = [],
  customMasterVas = [],
  customQoala = [],
  customTradeIn = [],
  ccBnplTable,
  onAddToCart,
  onOpenUpload,
  onSyncSheets,
  isSyncing = false,
  sheetSyncStatuses = [],
  lastSyncMode = null,
  lastSyncAt = "",
  isCartLocked = false,
  sohItems = [],
  batches = [],
  sohDeductionLogs = [],
  activePromos = [],
  onClearSoh,
  onSeedDefaultSoh,
  onTogglePromo,
  onClearPromos,
  onNavigateToComparison,
  onNavigateToCompatibleAccessories,
  subMenu: controlledSubMenu,
  onSubMenuChange,
  activeMasterTab: controlledMasterTab,
  onActiveMasterTabChange,
  sohSubTab,
  onSohSubTabChange,
  promoScope,
  onPromoScopeChange,
  hideInternalTabs = false,
  hideUploadButtons = false,
}: MasterPricelistViewProps) {
  const [internalSubMenu, setInternalSubMenu] = useState<SubMenu>("SOH");
  const [internalTab, setInternalTab] = useState<Tab>("DEVICES");
  const subMenu = controlledSubMenu ?? internalSubMenu;
  const setSubMenu = (next: SubMenu) => {
    if (controlledSubMenu === undefined) setInternalSubMenu(next);
    onSubMenuChange?.(next);
  };
  const tab = controlledMasterTab ?? internalTab;
  const setTab = (next: Tab) => {
    if (controlledMasterTab === undefined) setInternalTab(next);
    onActiveMasterTabChange?.(next);
  };
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Semua");

  // 3-Level Cascading Filter States — Master Devices
  const [devLob, setDevLob] = useState("Semua");
  const [devType, setDevType] = useState("Semua");
  const [devVariant, setDevVariant] = useState("Semua");

  // 3-Level Cascading Filter States — Master Accessories
  const [accCategory, setAccCategory] = useState("Semua");
  const [accBrand, setAccBrand] = useState("Semua");
  const [accModel, setAccModel] = useState("Semua");

  // 3-Level Cascading Filter States — Master VAS
  const [vasProvider, setVasProvider] = useState("Semua");
  const [vasCategory, setVasCategory] = useState("Semua");
  const [vasDuration, setVasDuration] = useState("Semua");

  // 3-Level Cascading Filter States — Trade-In
  const [tiBrand, setTiBrand] = useState("Semua");
  const [tiCategory, setTiCategory] = useState("Semua");
  const [tiStorage, setTiStorage] = useState("Semua");

  const [limit, setLimit] = useState(PAGE);

  const masterPriceBySku = useMemo(() => {
    const m = new Map<string, number>();
    const putPrice = (codes: Array<unknown>, price: number) => {
      if (price <= 0) return;
      for (const code of codes) {
        for (const cand of getSkuLookupCandidates(code)) {
          m.set(cand, price);
        }
      }
    };
    customDevices.forEach((d) => {
      const price = safeNum(d.Promo, 0) || safeNum(d.SRP, 0);
      putPrice([safeStr(d.SKU), safeStr(d.UPC)], price);
    });
    customAccessories.forEach((a) => {
      const price = safeNum(a.Promo, 0) || safeNum(a.SRP, 0);
      putPrice([safeStr(a.SKU), safeStr(a.SN)], price);
    });
    customMasterVas.forEach((v) => {
      const price = safeNum(v.hargaJualAktif, 0) || safeNum(v.hargaNormal, 0);
      putPrice([safeStr(v.sku), safeStr(v.articleMapemall)], price);
    });
    return m;
  }, [customDevices, customAccessories, customMasterVas]);

  const toDevRows = (list: MasterDeviceRow[], prefix: string, requirePrice = true): Row[] =>
    (Array.isArray(list) ? list : [])
      .filter((d) => d && typeof d === "object")
      .map((d, i) => {
        const sku = safeStr(d.SKU).trim();
        const model = safeStr(d.Model, sku || "Produk Apple").trim();
        const storage = safeStr(d.Storage).trim();
        const warna = safeStr(d.Warna).trim();
        const srp = safeNum(d.SRP, 0);
        const rawPromo = safeNum(d.Promo, 0);
        const explicitDisc = safeNum(d.Nominal_Diskon, 0);
        const baseActivePrice =
          rawPromo > 0
            ? rawPromo
            : explicitDisc > 0 && srp > explicitDisc
            ? srp - explicitDisc
            : srp;
        const displayName = formatDeviceDisplayName(model, storage);
        const refSrp = srp > 0 ? srp : baseActivePrice;
        const standalonePromo = detectBestStandalonePromoDiscount({
          sku,
          name: displayName,
          scope: "Device",
          lobOrCat: safeStr(d.LOB, "Lainnya"),
          basePrice: refSrp,
          activePromos,
        });
        const finalPromo =
          standalonePromo && standalonePromo.promoPrice < (baseActivePrice || refSrp)
            ? standalonePromo.promoPrice
            : baseActivePrice;
        const resolvedDiscount = Math.max(
          explicitDisc,
          refSrp > finalPromo ? refSrp - finalPromo : 0,
          standalonePromo?.discountAmount ?? 0
        );
        const badge = safeStr(d.Badge).trim();
        if (JUNK_ROW_RE.test(sku) || JUNK_ROW_RE.test(model)) return null;
        if (requirePrice && isJunkRow(sku, model, srp, rawPromo)) return null;
        const meta = deriveMasterDeviceCascadeMeta({
          SKU: sku,
          LOB: safeStr(d.LOB, "Lainnya"),
          Model: model,
          Storage: storage,
          Warna: warna,
          Segmen: safeStr(d.Segmen),
        });
        return {
          key: `${prefix}-${sku}-${i}`,
          sku,
          upc: safeStr(d.UPC).trim() || undefined,
          name: displayName,
          subInfo: safeStr(d.Segmen) || undefined,
          category: meta.lob,
          lobCat: meta.lob,
          deviceType: meta.deviceType,
          variantLabel: meta.variantLabel,
          srp: refSrp,
          promo: finalPromo > 0 ? finalPromo : refSrp,
          nominalDiskon: resolvedDiscount,
          badge: badge && badge !== "Regular" ? badge : undefined,
          canAddToCart: refSrp > 0 || finalPromo > 0,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

  const data = useMemo<Record<Tab, Row[]>>(
    () => ({
      DEVICES: toDevRows(customDevices, "dev", true),
      LEGACY: toDevRows(customLegacyDevices, "leg", false),
      ACCESSORIES: (Array.isArray(customAccessories) ? customAccessories : [])
        .filter((a) => a && typeof a === "object")
        .map((a, i) => {
          const sku = safeStr(a.SKU).trim();
          const srp = safeNum(a.SRP, 0);
          const rawPromo = safeNum(a.Promo, 0);
          const explicitDisc = safeNum(a.Nominal_Diskon, 0);
          const badge = safeStr(a.Badge);
          const namaProduk = safeStr(a.Nama_Produk, sku || "Aksesoris").trim();
          if (isJunkRow(sku, namaProduk, srp, rawPromo)) return null;
          const tier = safeStr(a.Tier, "Aksesoris");
          const brand = safeStr(a.Merk, "-");
          const meta = deriveMasterAccessoryCascadeMeta({
            Tier: tier,
            Merk: brand,
            Nama_Produk: namaProduk,
          });
          const baseActivePrice =
            rawPromo > 0
              ? rawPromo
              : explicitDisc > 0 && srp > explicitDisc
              ? srp - explicitDisc
              : srp;
          const refSrp = srp > 0 ? srp : baseActivePrice;
          const standalonePromo = detectBestStandalonePromoDiscount({
            sku,
            name: `${meta.accBrand} ${namaProduk}`.trim(),
            scope: "Accessory",
            lobOrCat: meta.accCategory,
            basePrice: refSrp,
            activePromos,
          });
          const finalPromo =
            standalonePromo && standalonePromo.promoPrice < (baseActivePrice || refSrp)
              ? standalonePromo.promoPrice
              : baseActivePrice;
          const resolvedDiscount = Math.max(
            explicitDisc,
            refSrp > finalPromo ? refSrp - finalPromo : 0,
            standalonePromo?.discountAmount ?? 0
          );
          return {
            key: `acc-${sku}-${i}`,
            sku,
            sn: safeStr(a.SN).trim() || undefined,
            brand: meta.accBrand,
            name: namaProduk,
            category: meta.accCategory,
            accCategory: meta.accCategory,
            accBrand: meta.accBrand,
            accModel: meta.accModel,
            srp: refSrp,
            promo: finalPromo > 0 ? finalPromo : refSrp,
            nominalDiskon: resolvedDiscount,
            badge: badge && badge !== "Regular" ? badge : undefined,
            canAddToCart: true,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null),
      MASTER_VAS: (Array.isArray(customMasterVas) ? customMasterVas : [])
        .filter((v) => v && typeof v === "object")
        .map((v, i) => {
          const sku = safeStr(v.sku).trim();
          const nama = safeStr(v.namaLayananVas, sku || "Layanan VAS").trim();
          const srp = safeNum(v.hargaNormal, 0);
          const aktif = safeNum(v.hargaJualAktif, 0) || srp;
          return {
            key: `vas-${sku}-${i}`,
            sku,
            brand: safeStr(v.provider, "-"),
            name: nama,
            subInfo:
              [safeStr(v.tipeLayananKuota), safeStr(v.benefitCakupan)]
                .filter((x) => x && x !== "-")
                .join(" • ") || undefined,
            category: safeStr(v.kategoriVas, "VAS"),
            srp: srp || aktif,
            promo: aktif,
            nominalDiskon: safeNum(
              v.nominalDiskon,
              Math.max(0, (srp || aktif) - aktif)
            ),
            tenor: safeStr(v.durasiTenor, "-"),
            benefit: safeStr(v.benefitCakupan, "-"),
            badge:
              safeStr(v.tierHargaVas) && safeStr(v.tierHargaVas) !== "-"
                ? safeStr(v.tierHargaVas)
                : undefined,
            vasItem: v,
            canAddToCart: aktif > 0 || srp > 0,
          };
        }),
      QOALA: (Array.isArray(customQoala) ? customQoala : [])
        .filter((x) => x && typeof x === "object")
        .map((x, i) => {
          const sku = safeStr(x.SKU_ETP);
          const srp = safeNum(x.SRP, 0);
          const premi = safeNum(x.Premi, 0);
          return {
            key: `qoa-${sku}-${i}`,
            sku,
            name: safeStr(x.Nama_Paket, sku || "Proteksi Qoala"),
            subInfo: safeStr(x.RangeHarga) || undefined,
            category: safeStr(x.Durasi, "24 Bulan"),
            srp: srp > 0 ? srp : premi,
            premi,
            badge: safeStr(x.Tier) || undefined,
            canAddToCart: true,
          };
        }),
      TRADEIN: (Array.isArray(customTradeIn) ? customTradeIn : [])
        .filter((t) => t && typeof t === "object")
        .map((t, i) => {
          const id = safeStr(t.ID, `TI-${i + 1}`);
          const model = safeStr(t.Model, "-");
          const storage = safeStr(t.Storage);
          const brand = safeStr(t.Brand, "");
          const meta = deriveTradeInCascadeMeta(
            {
              TradeIn_ID: id,
              Brand: brand,
              Kategori: safeStr(t.Kategori, ""),
              Tipe_Device_Lama:
                storage && storage !== "-" && !model.toUpperCase().includes(storage.toUpperCase())
                  ? `${model} ${storage}`
                  : model,
              Storage: storage,
              Harga_Grade_A: safeNum(t.Estimasi_Harga, 0),
              Harga_Grade_B: safeNum(t.Harga_Grade_B, 0),
              Harga_Grade_C: safeNum(t.Harga_Grade_C, 0),
            },
            i
          );
          return {
            key: `ti-${id}-${i}`,
            sku: id,
            brand: meta.brand,
            name: meta.cleanName,
            subInfo: undefined,
            category: meta.category,
            tiBrand: meta.brand,
            tiCategory: meta.category,
            tiStorage: meta.storage,
            gradeA: meta.gradeA,
            gradeB: meta.gradeB,
            gradeC: meta.gradeC,
            srp: meta.gradeA,
            canAddToCart: false,
          };
        }),
    }),
    [
      customDevices,
      customLegacyDevices,
      customAccessories,
      customMasterVas,
      customQoala,
      customTradeIn,
      activePromos,
    ]
  );

  const tabs: { id: Tab; label: string; hide?: boolean }[] = [
    { id: "DEVICES", label: "Master Devices" },
    { id: "LEGACY", label: "Legacy", hide: data.LEGACY.length === 0 },
    { id: "ACCESSORIES", label: "Master Accessories" },
    { id: "MASTER_VAS", label: "Master VAS" },
    { id: "QOALA", label: "Pricelist Qoala" },
    { id: "TRADEIN", label: "Trade-In", hide: data.TRADEIN.length === 0 },
  ];

  const list = useMemo(() => data[tab] || [], [data, tab]);
  const categories = useMemo(
    () => ["Semua", ...Array.from(new Set(list.map((r) => r.category).filter(Boolean))).sort()],
    [list]
  );

  const deviceCascadeOptions = useMemo(() => {
    const devMetaItems = data.DEVICES.map((r) => ({
      lob: (r.lobCat || r.category || "Lainnya") as any,
      deviceType: r.deviceType || r.name,
      variantLabel: r.variantLabel || "Standar",
    }));
    return getMasterDeviceFilterOptions(devMetaItems, devLob, devType);
  }, [data.DEVICES, devLob, devType]);

  const accCascadeOptions = useMemo(() => {
    const accMetaItems = data.ACCESSORIES.map((r) => ({
      accCategory: r.accCategory || r.category || "Aksesoris",
      accBrand: r.accBrand || r.brand || "-",
      accModel: r.accModel || r.name,
    }));
    return getMasterAccessoryFilterOptions(accMetaItems, accCategory, accBrand);
  }, [data.ACCESSORIES, accCategory, accBrand]);

  const vasCascadeOptions = useMemo(
    () => getMasterVasFilterOptions(customMasterVas, vasProvider, vasCategory),
    [customMasterVas, vasProvider, vasCategory]
  );

  const tradeInCascadeOptions = useMemo(() => {
    const tiMetaItems = data.TRADEIN.map((r) => ({
      id: r.sku,
      brand: r.tiBrand || r.brand || "Apple",
      category: r.tiCategory || r.category || "Smartphone / Gadget",
      storage: r.tiStorage || "Standar",
      cleanName: r.name,
      gradeA: r.gradeA || r.srp,
      gradeB: r.gradeB || 0,
      gradeC: r.gradeC || 0,
    }));
    return getTradeInFilterOptions(tiMetaItems, tiBrand, tiCategory);
  }, [data.TRADEIN, tiBrand, tiCategory]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter((r) => {
      if (tab === "DEVICES") {
        if (devLob !== "Semua" && r.lobCat !== devLob) return false;
        if (devType !== "Semua" && r.deviceType !== devType) return false;
        if (devVariant !== "Semua" && r.variantLabel !== devVariant) return false;
      } else if (tab === "ACCESSORIES") {
        if (accCategory !== "Semua" && r.accCategory !== accCategory) return false;
        if (accBrand !== "Semua" && r.accBrand !== accBrand) return false;
        if (accModel !== "Semua" && r.accModel !== accModel) return false;
      } else if (tab === "MASTER_VAS") {
        const v = r.vasItem;
        if (vasProvider !== "Semua" && String(v?.provider || "").trim() !== vasProvider) {
          return false;
        }
        if (vasCategory !== "Semua" && String(v?.kategoriVas || "").trim() !== vasCategory) {
          return false;
        }
        if (vasDuration !== "Semua" && String(v?.durasiTenor || "").trim() !== vasDuration) {
          return false;
        }
      } else if (tab === "TRADEIN") {
        if (tiBrand !== "Semua" && r.tiBrand !== tiBrand) return false;
        if (tiCategory !== "Semua" && r.tiCategory !== tiCategory) return false;
        if (tiStorage !== "Semua" && r.tiStorage !== tiStorage) return false;
      } else if (cat !== "Semua" && r.category !== cat) {
        return false;
      }

      if (!s) return true;
      if (tab === "MASTER_VAS" && r.vasItem) {
        const v = r.vasItem;
        return `${v.sku} ${v.articleMapemall} ${v.provider} ${v.kategoriVas} ${v.namaLayananVas} ${v.tipeLayananKuota} ${v.durasiTenor} ${v.kompatibilitasDevice} ${v.keteranganPromoBr} ${v.tierHargaVas} ${v.benefitCakupan} ${v.rekomendasiBundling}`
          .toLowerCase()
          .includes(s);
      }
      return `${r.sku} ${r.upc ?? ""} ${r.sn ?? ""} ${r.brand ?? ""} ${r.name} ${r.category ?? ""} ${r.subInfo ?? ""} ${r.benefit ?? ""} ${r.variantLabel ?? ""}`
        .toLowerCase()
        .includes(s);
    });
  }, [
    list,
    tab,
    q,
    cat,
    devLob,
    devType,
    devVariant,
    accCategory,
    accBrand,
    accModel,
    vasProvider,
    vasCategory,
    vasDuration,
    tiBrand,
    tiCategory,
    tiStorage,
  ]);

  useEffect(
    () => setLimit(PAGE),
    [
      tab,
      q,
      cat,
      devLob,
      devType,
      devVariant,
      accCategory,
      accBrand,
      accModel,
      vasProvider,
      vasCategory,
      vasDuration,
      tiBrand,
      tiCategory,
      tiStorage,
    ]
  );

  const quality = useMemo(() => {
    const seen = new Set<string>();
    let dup = 0;
    let noPrice = 0;
    let noSku = 0;
    for (const r of list) {
      if (!r.sku) noSku++;
      else if (seen.has(r.sku)) dup++;
      else seen.add(r.sku);
      if (tab !== "LEGACY" && (!r.srp || r.srp <= 0)) noPrice++;
    }
    return { dup, noPrice, noSku };
  }, [list, tab]);

  const resetAllFilters = () => {
    setQ("");
    setCat("Semua");
    setDevLob("Semua");
    setDevType("Semua");
    setDevVariant("Semua");
    setAccCategory("Semua");
    setAccBrand("Semua");
    setAccModel("Semua");
    setVasProvider("Semua");
    setVasCategory("Semua");
    setVasDuration("Semua");
    setTiBrand("Semua");
    setTiCategory("Semua");
    setTiStorage("Semua");
  };

  const switchTab = (t: Tab) => {
    setTab(t);
    resetAllFilters();
  };

  useEffect(() => {
    resetAllFilters();
  }, [controlledMasterTab]);

  const shown = filtered.slice(0, limit);
  const isQoala = tab === "QOALA";
  const isMasterVas = tab === "MASTER_VAS";
  const isAccessory = tab === "ACCESSORIES";
  const isDevice = tab === "DEVICES" || tab === "LEGACY";
  const isTradeIn = tab === "TRADEIN";
  const usesCascade =
    tab === "DEVICES" || tab === "ACCESSORIES" || tab === "MASTER_VAS" || tab === "TRADEIN";

  const hasActiveFilter =
    Boolean(q.trim()) ||
    (tab === "DEVICES" && (devLob !== "Semua" || devType !== "Semua" || devVariant !== "Semua")) ||
    (tab === "ACCESSORIES" &&
      (accCategory !== "Semua" || accBrand !== "Semua" || accModel !== "Semua")) ||
    (tab === "MASTER_VAS" &&
      (vasProvider !== "Semua" || vasCategory !== "Semua" || vasDuration !== "Semua")) ||
    (tab === "TRADEIN" &&
      (tiBrand !== "Semua" || tiCategory !== "Semua" || tiStorage !== "Semua")) ||
    (!usesCascade && cat !== "Semua");

  const totalAllItems =
    data.DEVICES.length +
    data.LEGACY.length +
    data.ACCESSORIES.length +
    data.MASTER_VAS.length +
    data.QOALA.length +
    data.TRADEIN.length;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 3 Sub-Menu Hub Navigation */}
      {!hideInternalTabs && (
        <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2 sm:p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSubMenu("SOH")}
              className={`rounded-xl px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold transition text-center ${
                subMenu === "SOH"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <span>Stock On Hand (SOH)</span>
              <span className="hidden sm:inline ml-1.5 text-[11px] opacity-80">
                ({sohItems.length.toLocaleString("id-ID")})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubMenu("PROMO")}
              className={`rounded-xl px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold transition text-center ${
                subMenu === "PROMO"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <span>Promo Berjalan</span>
              <span className="hidden sm:inline ml-1.5 text-[11px] opacity-80">
                ({activePromos.filter((p) => p.isActive).length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubMenu("MASTER")}
              className={`rounded-xl px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold transition text-center ${
                subMenu === "MASTER"
                  ? "bg-slate-900 text-white shadow-sm dark:bg-blue-600"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <span>Master Pricelist</span>
              <span className="hidden sm:inline ml-1.5 text-[11px] opacity-75">
                ({totalAllItems.toLocaleString("id-ID")})
              </span>
            </button>
          </div>
        </div>
      )}

      {subMenu === "SOH" ? (
        <SohStockView
          sohItems={sohItems}
          batches={batches}
          sohDeductionLogs={sohDeductionLogs}
          onOpenUploadSoh={() => onOpenUpload?.("SOH")}
          onClearSoh={() => onClearSoh?.()}
          onSeedDefaultSoh={onSeedDefaultSoh}
          masterPriceBySku={masterPriceBySku}
          isCartLocked={isCartLocked}
          subTab={sohSubTab}
          onSubTabChange={onSohSubTabChange}
          hideInternalTabs={hideInternalTabs}
          hideUploadButtons={hideUploadButtons}
          onAddToCart={
            onAddToCart
              ? (item) =>
                  onAddToCart({
                    name: item.name,
                    sku: item.sku,
                    price: item.price,
                    category: item.category,
                  })
              : undefined
          }
          onNavigateToComparison={onNavigateToComparison}
          onNavigateToCompatibleAccessories={onNavigateToCompatibleAccessories}
        />
      ) : subMenu === "PROMO" ? (
        <PromoBerjalanView
          activePromos={activePromos}
          ccBnplTable={ccBnplTable}
          devices={customDevices}
          accessories={customAccessories}
          onTogglePromo={(id) => onTogglePromo?.(id)}
          onOpenUploadPromo={(preset = "PROMO") => onOpenUpload?.(preset)}
          onClearPromos={() => onClearPromos?.()}
          selectedScope={promoScope}
          onSelectedScopeChange={onPromoScopeChange}
          hideInternalTabs={hideInternalTabs}
          hideUploadButtons={hideUploadButtons}
        />
      ) : (
        <>
          <div className="flex flex-col gap-2.5 sm:gap-3 rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-900/60 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                Master Price List
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                {isSyncing
                  ? "Menarik data Google Sheets..."
                  : `${totalAllItems.toLocaleString("id-ID")} SKU induk`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onSyncSheets && (
                <>
                  <button
                    type="button"
                    onClick={() => onSyncSheets("quick")}
                    disabled={isSyncing}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-1.5 sm:py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 shadow-sm transition hover:bg-amber-500/25 disabled:opacity-50"
                    title="Sync Cepat Promo, CC/BNPL, Produk Best Seller, Trade-In, & Staff"
                  >
                    {isSyncing ? "Syncing..." : "Sync Cepat"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSyncSheets("full")}
                    disabled={isSyncing}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                    title="Sync Penuh Seluruh Tab Master Database"
                  >
                    {isSyncing ? "Syncing..." : "Sync Penuh"}
                  </button>
                </>
              )}
              {!hideUploadButtons && onOpenUpload && (
                <button
                  type="button"
                  onClick={() => onOpenUpload("ALL_SHEETS")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  Upload Excel &amp; CSV
                </button>
              )}
            </div>
          </div>

          {sheetSyncStatuses.length > 0 && (
            <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/40 px-3 py-2 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Status Sinkronisasi Per-Tab ({sheetSyncStatuses.filter((s) => s.status === "ok" || s.status === "fallback_gid").length}/{sheetSyncStatuses.length} berhasil
                  {lastSyncAt ? ` • ${lastSyncAt} WIB` : ""}
                  {lastSyncMode ? ` • ${lastSyncMode === "quick" ? "Sync Cepat" : "Sync Penuh"}` : ""})
                </span>
                {sheetSyncStatuses.some((s) => s.status === "failed") && (
                  <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    {sheetSyncStatuses.filter((s) => s.status === "failed").length} tab gagal
                  </span>
                )}
              </summary>
              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
                {sheetSyncStatuses.map((tab) => (
                  <div
                    key={tab.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                      {tab.tabName}
                    </span>
                    <span
                      className={`font-bold shrink-0 ${
                        tab.status === "ok"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : tab.status === "fallback_gid"
                          ? "text-amber-600 dark:text-amber-400"
                          : tab.status === "skipped"
                          ? "text-slate-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {tab.status === "ok"
                        ? `${tab.rowCount} brs`
                        : tab.status === "fallback_gid"
                        ? `GID (${tab.rowCount})`
                        : tab.status === "skipped"
                        ? "Skip"
                        : tab.status === "empty"
                        ? "Kosong"
                        : "Gagal"}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {!hideInternalTabs && (
            <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
              {tabs
                .filter((t) => !t.hide)
                .map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => switchTab(t.id)}
                    className={`min-h-[44px] sm:min-h-0 rounded-xl border px-3 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition ${
                      tab === t.id
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    {t.label} <span className="opacity-70">({data[t.id].length.toLocaleString("id-ID")})</span>
                  </button>
                ))}
            </div>
          )}

          {/* Search & Filter Toolbar */}
          {usesCascade ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-2.5 sm:p-3 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={
                    isMasterVas
                      ? "Cari SKU / Nama Layanan VAS / Provider / Benefit…"
                      : isTradeIn
                      ? "Cari SKU / Merek / Produk..."
                      : "Cari cepat SKU / UPC / SN / Nama Produk…"
                  }
                  className="flex-1 min-w-0 sm:min-w-[200px] min-h-[44px] sm:min-h-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={resetAllFilters}
                  disabled={!hasActiveFilter}
                  className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Filter</span>
                </button>
              </div>

              {tab === "DEVICES" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="mp-dev-lob"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      1. Kategori LOB
                    </label>
                    <select
                      id="mp-dev-lob"
                      value={devLob}
                      onChange={(e) => {
                        setDevLob(e.target.value);
                        setDevType("Semua");
                        setDevVariant("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Kategori LOB</option>
                      {deviceCascadeOptions.lobs.map((lob) => (
                        <option key={lob} value={lob}>
                          {lob}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-dev-type"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      2. Tipe Device
                    </label>
                    <select
                      id="mp-dev-type"
                      value={devType}
                      onChange={(e) => {
                        setDevType(e.target.value);
                        setDevVariant("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Tipe Device</option>
                      {deviceCascadeOptions.deviceTypes.map((dt) => (
                        <option key={dt} value={dt}>
                          {dt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-dev-variant"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      3. Warna &amp; Penyimpanan
                    </label>
                    <select
                      id="mp-dev-variant"
                      value={devVariant}
                      onChange={(e) => setDevVariant(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Warna &amp; Penyimpanan</option>
                      {deviceCascadeOptions.variants.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {tab === "ACCESSORIES" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="mp-acc-cat"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      1. Kategori Accessories
                    </label>
                    <select
                      id="mp-acc-cat"
                      value={accCategory}
                      onChange={(e) => {
                        setAccCategory(e.target.value);
                        setAccBrand("Semua");
                        setAccModel("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Kategori Accessories</option>
                      {accCascadeOptions.categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-acc-brand"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      2. Merk / Brand
                    </label>
                    <select
                      id="mp-acc-brand"
                      value={accBrand}
                      onChange={(e) => {
                        setAccBrand(e.target.value);
                        setAccModel("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Merk / Brand</option>
                      {accCascadeOptions.brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-acc-model"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      3. Produk Akhir / Model
                    </label>
                    <select
                      id="mp-acc-model"
                      value={accModel}
                      onChange={(e) => setAccModel(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Produk Akhir / Model</option>
                      {accCascadeOptions.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {tab === "MASTER_VAS" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="mp-vas-provider"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      1. Provider / Brand
                    </label>
                    <select
                      id="mp-vas-provider"
                      value={vasProvider}
                      onChange={(e) => {
                        setVasProvider(e.target.value);
                        setVasCategory("Semua");
                        setVasDuration("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Provider / Brand</option>
                      {vasCascadeOptions.providers.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-vas-category"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      2. Kategori VAS
                    </label>
                    <select
                      id="mp-vas-category"
                      value={vasCategory}
                      onChange={(e) => {
                        setVasCategory(e.target.value);
                        setVasDuration("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Kategori VAS</option>
                      {vasCascadeOptions.categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-vas-duration"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      3. Durasi / Tenor Kontrak
                    </label>
                    <select
                      id="mp-vas-duration"
                      value={vasDuration}
                      onChange={(e) => setVasDuration(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua Durasi / Tenor</option>
                      {vasCascadeOptions.durations.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              {tab === "TRADEIN" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="mp-ti-brand"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      1. Merk
                    </label>
                    <select
                      id="mp-ti-brand"
                      value={tiBrand}
                      onChange={(e) => {
                        setTiBrand(e.target.value);
                        setTiCategory("Semua");
                        setTiStorage("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua</option>
                      {tradeInCascadeOptions.brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-ti-category"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      2. Kategori Device
                    </label>
                    <select
                      id="mp-ti-category"
                      value={tiCategory}
                      onChange={(e) => {
                        setTiCategory(e.target.value);
                        setTiStorage("Semua");
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua</option>
                      {tradeInCascadeOptions.categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mp-ti-storage"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      3. Penyimpanan
                    </label>
                    <select
                      id="mp-ti-storage"
                      value={tiStorage}
                      onChange={(e) => setTiStorage(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Semua">Semua</option>
                      {tradeInCascadeOptions.storages.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari SKU / UPC / SN / merek / produk…"
                className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-1.5 sm:py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <select
                aria-label="Filter kategori pricelist"
                value={cat}
                onChange={(e) => setCat(e.target.value)}
                className="w-28 sm:w-auto shrink-0 rounded-xl border border-slate-300 bg-white px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reset Filter</span>
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            <span>
              {shown.length.toLocaleString("id-ID")} / {filtered.length.toLocaleString("id-ID")} item (Tab:{" "}
              {list.length.toLocaleString("id-ID")})
            </span>
            {quality.noPrice > 0 && (
              <span className="text-amber-600 dark:text-amber-400">⚠ {quality.noPrice} harga 0</span>
            )}
            {quality.noSku > 0 && (
              <span className="text-amber-600 dark:text-amber-400">⚠ {quality.noSku} tanpa SKU</span>
            )}
            {quality.dup > 0 && (
              <span className="text-amber-600 dark:text-amber-400">⚠ {quality.dup} SKU ganda</span>
            )}
          </div>

          {list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 sm:p-8 text-center text-xs sm:text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {hideUploadButtons
                ? isMasterVas
                  ? 'Belum ada data Master VAS. Gunakan "Sync Google Sheets" atau menu "Upload Data" di sidebar.'
                  : 'Belum ada data. Gunakan "Sync Google Sheets" atau menu "Upload Data" di sidebar.'
                : isMasterVas
                ? 'Belum ada data Master VAS. Klik "Sync Sheets" atau "Upload Excel & CSV".'
                : 'Belum ada data. Klik "Sync Sheets" atau "Upload Excel".'}
            </div>
          ) : (
            <>
              {/* Compact Mobile List View (< md) */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
                {shown.map((r) => {
                  if (isMasterVas && r.vasItem) {
                    const v = r.vasItem;
                    const activeVasPrice = v.hargaJualAktif > 0 ? v.hargaJualAktif : v.hargaNormal;
                    const hasVasDiscount = v.hargaJualAktif > 0 && v.hargaJualAktif < v.hargaNormal;
                    return (
                      <div key={`mob-${r.key}`} className="p-3 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              <span className="font-bold text-blue-600 dark:text-blue-400">
                                {v.provider}
                              </span>
                              <span>•</span>
                              <span>{v.kategoriVas}</span>
                              <span>•</span>
                              <CopyableSku sku={v.sku} className="text-[10px]" />
                            </div>
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {v.namaLayananVas}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {v.tipeLayananKuota} • {v.durasiTenor} • Kompatibel: {v.kompatibilitasDevice}
                            </div>
                          </div>

                          <div className="shrink-0 flex flex-col items-end gap-1">
                            <div className="text-right">
                              <div className="text-xs font-extrabold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                {rupiah(activeVasPrice)}
                              </div>
                              {hasVasDiscount && (
                                <div className="text-[10px] text-slate-400 line-through whitespace-nowrap">
                                  {rupiah(v.hargaNormal)}
                                </div>
                              )}
                            </div>
                            {onAddToCart && activeVasPrice > 0 && (
                              <button
                                type="button"
                                disabled={isCartLocked}
                                onClick={() =>
                                  onAddToCart({
                                    name: v.namaLayananVas,
                                    sku: v.sku,
                                    price: activeVasPrice,
                                    category: "Manual",
                                  })
                                }
                                className="rounded-lg bg-blue-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-blue-700 disabled:bg-slate-300"
                              >
                                {isCartLocked ? "BOD Lock" : "+ Cart"}
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="text-[10px] text-slate-600 dark:text-slate-300 space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                          <div>
                            <span className="text-slate-400">Mapemall:</span> {v.articleMapemall} •{" "}
                            <span className="text-slate-400">Tier:</span> {v.tierHargaVas} •{" "}
                            <span className="text-slate-400">Status:</span> {v.statusLayanan}
                          </div>
                          {v.nominalDiskon > 0 && (
                            <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Diskon: {rupiah(v.nominalDiskon)}{" "}
                              {v.keteranganPromoBr !== "-" ? `• ${v.keteranganPromoBr}` : ""}
                            </div>
                          )}
                          <div>
                            <span className="text-slate-400">Benefit:</span> {v.benefitCakupan}
                          </div>
                          <div>
                            <span className="text-slate-400">Bundling Store:</span> {v.rekomendasiBundling}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const activePrice = r.promo && r.promo > 0 ? r.promo : r.srp;
                  const effectiveDiscount = Math.max(
                    r.nominalDiskon || 0,
                    activePrice < r.srp ? r.srp - activePrice : 0
                  );
                  const hasDiscount =
                    (isDevice || isAccessory) && (effectiveDiscount > 0 || activePrice < r.srp);
                  const displayPrice =
                    isQoala && r.premi ? rupiah(r.premi) : rupiah(activePrice);

                  return (
                    <div key={`mob-${r.key}`} className="p-2.5 flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          <span className="font-bold text-slate-700 dark:text-slate-300">{r.category}</span>
                          <span>•</span>
                          {r.sku ? (
                            <CopyableSku sku={r.sku} className="text-[10px]" />
                          ) : (
                            <span className="truncate">{r.sku || "—"}</span>
                          )}
                          {r.upc && isDevice && (
                            <span className="text-blue-600 dark:text-blue-400">• UPC: {r.upc}</span>
                          )}
                          {r.sn && isAccessory && (
                            <span className="text-amber-600 dark:text-amber-400">• SN: {r.sn}</span>
                          )}
                          {r.brand && (isAccessory || isTradeIn) && (
                            <>
                              <span>•</span>
                              <span className="truncate font-sans font-semibold">{r.brand}</span>
                            </>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {r.name}
                          {r.badge && (
                            <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                              {r.badge}
                            </span>
                          )}
                        </div>
                        {r.subInfo && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {r.subInfo}
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 flex flex-col items-end gap-1">
                        {isTradeIn ? (
                          <div className="text-right space-y-0.5 text-[10px] font-mono">
                            <div className="font-extrabold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                              Grade A: {rupiah(r.gradeA ?? r.srp)}
                            </div>
                            <div className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              Grade B: {rupiah(r.gradeB ?? 0)}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              Grade C: {rupiah(r.gradeC ?? 0)}
                            </div>
                          </div>
                        ) : (
                          <div className="text-right">
                            <div className="text-xs font-extrabold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                              {displayPrice}
                            </div>
                            {hasDiscount && (
                              <div className="text-[10px] text-slate-400 line-through whitespace-nowrap">
                                {rupiah(r.srp)}
                              </div>
                            )}
                            {hasDiscount && effectiveDiscount > 0 && (
                              <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                Hemat {rupiah(effectiveDiscount)}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {isDevice && onNavigateToComparison && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToComparison({
                                  lob: r.lobCat || r.category || "iPhone",
                                  model: r.name,
                                  sku: r.sku,
                                  price: activePrice > 0 ? activePrice : undefined,
                                })
                              }
                              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                              title="Komparasi Device"
                            >
                              <GitCompare className="w-3 h-3" />
                              <span>Bandingkan</span>
                            </button>
                          )}
                          {isDevice && onNavigateToCompatibleAccessories && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToCompatibleAccessories({
                                  lob: r.lobCat || r.category || "iPhone",
                                  model: r.name,
                                  sku: r.sku,
                                  price: activePrice > 0 ? activePrice : undefined,
                                })
                              }
                              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                              title="Aksesoris Kompatibel"
                            >
                              <Headphones className="w-3 h-3" />
                              <span>Aksesoris</span>
                            </button>
                          )}
                          {onAddToCart && !isTradeIn && r.canAddToCart && (
                            <button
                              type="button"
                              disabled={isCartLocked}
                              onClick={() =>
                                onAddToCart({
                                  name: r.name,
                                  sku: r.sku,
                                  price: isQoala && r.premi ? r.premi : activePrice,
                                  category: isQoala ? "Qoala" : isAccessory ? "Accessory" : "Device",
                                })
                              }
                              className="rounded-lg bg-blue-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-blue-700 disabled:bg-slate-300"
                            >
                              {isCartLocked ? "BOD Lock" : "+ Cart"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Full Desktop Table (>= md) */}
              {isMasterVas ? (
                <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-left text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      <tr>
                        <th className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-900 p-2.5 whitespace-nowrap shadow-[1px_0_0_rgba(148,163,184,0.25)]">1. SKU / Article Code</th>
                        <th className="p-2.5 whitespace-nowrap">2. Article Mapemall</th>
                        <th className="p-2.5 whitespace-nowrap">3. Provider / Brand</th>
                        <th className="p-2.5 whitespace-nowrap">4. Kategori VAS</th>
                        <th className="p-2.5 whitespace-nowrap">5. Nama Layanan VAS</th>
                        <th className="p-2.5 whitespace-nowrap">6. Tipe Layanan &amp; Kuota</th>
                        <th className="p-2.5 whitespace-nowrap">7. Durasi / Tenor Kontrak</th>
                        <th className="p-2.5 whitespace-nowrap">8. Kompatibilitas Device</th>
                        <th className="p-2.5 whitespace-nowrap text-right">9. Harga Normal (SRP)</th>
                        <th className="p-2.5 whitespace-nowrap text-right">10. Harga Jual Aktif</th>
                        <th className="p-2.5 whitespace-nowrap text-right">11. Nominal Diskon</th>
                        <th className="p-2.5 whitespace-nowrap">12. Keterangan Promo &amp; BR</th>
                        <th className="p-2.5 whitespace-nowrap">13. Status Layanan</th>
                        <th className="p-2.5 whitespace-nowrap">14. Tier Harga VAS</th>
                        <th className="p-2.5 whitespace-nowrap">15. Benefit &amp; Cakupan Layanan</th>
                        <th className="p-2.5 whitespace-nowrap">16. Rekomendasi Bundling Store</th>
                        {onAddToCart && <th className="p-2.5 whitespace-nowrap text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r) => {
                        const v = r.vasItem;
                        if (!v) return null;
                        const activeVasPrice = v.hargaJualAktif > 0 ? v.hargaJualAktif : v.hargaNormal;
                        const hasVasDiscount =
                          v.hargaJualAktif > 0 && v.hargaJualAktif < v.hargaNormal;

                        return (
                          <tr
                            key={r.key}
                            className="border-t border-slate-200 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-900/40"
                          >
                            <td className="sticky left-0 z-10 bg-white dark:bg-slate-950 p-2.5 whitespace-nowrap font-mono shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                              <CopyableSku sku={v.sku} className="text-xs" />
                            </td>
                            <td className="p-2.5 whitespace-nowrap font-mono text-slate-500 dark:text-slate-400">
                              {v.articleMapemall || "—"}
                            </td>
                            <td className="p-2.5 whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                              {v.provider || "—"}
                            </td>
                            <td className="p-2.5 whitespace-nowrap">{v.kategoriVas || "—"}</td>
                            <td className="p-2.5 min-w-[200px] font-semibold text-slate-900 dark:text-slate-100">
                              {v.namaLayananVas || "—"}
                            </td>
                            <td className="p-2.5 min-w-[150px] text-slate-600 dark:text-slate-300">
                              {v.tipeLayananKuota || "—"}
                            </td>
                            <td className="p-2.5 whitespace-nowrap">{v.durasiTenor || "—"}</td>
                            <td className="p-2.5 min-w-[140px] text-slate-600 dark:text-slate-300">
                              {v.kompatibilitasDevice || "—"}
                            </td>
                            <td className="p-2.5 whitespace-nowrap text-right">
                              {hasVasDiscount ? (
                                <span className="text-slate-400 line-through">
                                  {rupiah(v.hargaNormal)}
                                </span>
                              ) : (
                                rupiah(v.hargaNormal)
                              )}
                            </td>
                            <td className="p-2.5 whitespace-nowrap text-right font-bold text-blue-600 dark:text-blue-400">
                              {rupiah(activeVasPrice)}
                            </td>
                            <td className="p-2.5 whitespace-nowrap text-right font-semibold text-emerald-600 dark:text-emerald-400">
                              {v.nominalDiskon > 0 ? rupiah(v.nominalDiskon) : "—"}
                            </td>
                            <td className="p-2.5 min-w-[160px] text-slate-600 dark:text-slate-300">
                              {v.keteranganPromoBr || "—"}
                            </td>
                            <td className="p-2.5 whitespace-nowrap">
                              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                {v.statusLayanan || "Active"}
                              </span>
                            </td>
                            <td className="p-2.5 whitespace-nowrap">{v.tierHargaVas || "—"}</td>
                            <td className="p-2.5 min-w-[200px] text-slate-600 dark:text-slate-300">
                              {v.benefitCakupan || "—"}
                            </td>
                            <td className="p-2.5 min-w-[180px] text-slate-600 dark:text-slate-300">
                              {v.rekomendasiBundling || "—"}
                            </td>
                            {onAddToCart && (
                              <td className="p-2.5 whitespace-nowrap text-right">
                                {activeVasPrice > 0 && (
                                  <button
                                    type="button"
                                    disabled={isCartLocked}
                                    onClick={() =>
                                      onAddToCart({
                                        name: v.namaLayananVas,
                                        sku: v.sku,
                                        price: activeVasPrice,
                                        category: "Manual",
                                      })
                                    }
                                    className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                                  >
                                    {isCartLocked ? "Terkunci (BOD)" : "+ Keranjang"}
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-100 text-left text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      <tr>
                        <th className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-900 p-2.5 shadow-[1px_0_0_rgba(148,163,184,0.25)]">SKU</th>
                        {(isAccessory || isTradeIn) && <th className="p-2.5">Merek</th>}
                        <th className="p-2.5">Produk</th>
                        <th className="p-2.5">
                          {isQoala ? "Durasi" : isDevice ? "LOB" : "Kategori"}
                        </th>
                        <th className="p-2.5 text-right">
                          {isQoala
                            ? "SRP"
                            : isTradeIn
                            ? "Estimasi Trade-In"
                            : "Harga Normal (SRP)"}
                        </th>
                        {(isDevice || isAccessory) && (
                          <>
                            <th className="p-2.5 text-right">Harga Promo</th>
                            <th className="p-2.5 text-right">Nominal Diskon</th>
                          </>
                        )}
                        {isQoala && <th className="p-2.5 text-right">Premi</th>}
                        {onAddToCart && !isTradeIn && <th className="p-2.5" />}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r) => {
                        const activePrice = r.promo && r.promo > 0 ? r.promo : r.srp;
                        const effectiveDiscount = Math.max(
                          r.nominalDiskon || 0,
                          activePrice < r.srp ? r.srp - activePrice : 0
                        );
                        const hasDiscount =
                          (isDevice || isAccessory) &&
                          (effectiveDiscount > 0 || activePrice < r.srp);

                        return (
                          <tr
                            key={r.key}
                            className="border-t border-slate-200 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-900/40"
                          >
                            <td className="sticky left-0 z-10 bg-white dark:bg-slate-950 whitespace-nowrap p-2.5 font-mono text-xs shadow-[1px_0_0_rgba(148,163,184,0.2)]">
                              <div className="flex flex-col items-start gap-0.5">
                                {r.sku ? (
                                  <CopyableSku sku={r.sku} className="text-xs" />
                                ) : (
                                  <span>{r.sku || "—"}</span>
                                )}
                                {r.upc && isDevice && (
                                  <span className="text-[10px] text-blue-600 dark:text-blue-400">
                                    UPC: {r.upc}
                                  </span>
                                )}
                                {r.sn && isAccessory && (
                                  <span className="text-[10px] text-amber-600 dark:text-amber-400">
                                    SN: {r.sn}
                                  </span>
                                )}
                              </div>
                            </td>

                            {(isAccessory || isTradeIn) && (
                              <td className="whitespace-nowrap p-2.5 font-semibold">
                                {r.brand || "—"}
                              </td>
                            )}

                            <td className="p-2.5">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {r.name}
                                {r.badge && (
                                  <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    {r.badge}
                                  </span>
                                )}
                              </div>
                              {r.subInfo && (
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {r.subInfo}
                                </div>
                              )}
                            </td>

                            <td className="whitespace-nowrap p-2.5">{r.category}</td>

                            <td className="whitespace-nowrap p-2.5 text-right">
                              {isTradeIn ? (
                                <div className="inline-flex flex-col items-end gap-0.5 text-xs font-mono">
                                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                    Grade A: {rupiah(r.gradeA ?? r.srp)}
                                  </span>
                                  <span className="text-slate-600 dark:text-slate-300">
                                    Grade B: {rupiah(r.gradeB ?? 0)}
                                  </span>
                                  <span className="text-slate-500 dark:text-slate-400">
                                    Grade C: {rupiah(r.gradeC ?? 0)}
                                  </span>
                                </div>
                              ) : hasDiscount ? (
                                <span className="text-slate-400 line-through">{rupiah(r.srp)}</span>
                              ) : (
                                rupiah(r.srp)
                              )}
                            </td>

                            {(isDevice || isAccessory) && (
                              <>
                                <td className="whitespace-nowrap p-2.5 text-right font-semibold text-blue-600 dark:text-blue-400">
                                  {rupiah(activePrice)}
                                </td>
                                <td className="whitespace-nowrap p-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                                  {effectiveDiscount > 0 ? `-${rupiah(effectiveDiscount)}` : "—"}
                                </td>
                              </>
                            )}

                            {isQoala && (
                              <td className="whitespace-nowrap p-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                                {r.premi ? rupiah(r.premi) : "—"}
                              </td>
                            )}

                            {onAddToCart && !isTradeIn && (
                              <td className="whitespace-nowrap p-2 text-right">
                                <div className="inline-flex flex-col items-end gap-1">
                                  {r.canAddToCart && (
                                    <button
                                      type="button"
                                      disabled={isCartLocked}
                                      onClick={() =>
                                        onAddToCart({
                                          name: r.name,
                                          sku: r.sku,
                                          price: isQoala && r.premi ? r.premi : activePrice,
                                          category: isQoala
                                            ? "Qoala"
                                            : isAccessory
                                            ? "Accessory"
                                            : "Device",
                                        })
                                      }
                                      className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300 whitespace-nowrap"
                                    >
                                      {isCartLocked ? "Terkunci (BOD)" : "+ Keranjang"}
                                    </button>
                                  )}
                                  {isDevice && (onNavigateToComparison || onNavigateToCompatibleAccessories) && (
                                    <div className="inline-flex items-center gap-1">
                                      {onNavigateToComparison && (
                                        <button
                                          type="button"
                                          title="Bandingkan Device"
                                          onClick={() =>
                                            onNavigateToComparison({
                                              lob: r.lobCat || r.category || "iPhone",
                                              model: r.name,
                                              sku: r.sku,
                                              price: activePrice > 0 ? activePrice : undefined,
                                            })
                                          }
                                          className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                                        >
                                          <GitCompare className="w-2.5 h-2.5" />
                                          <span className="hidden xl:inline">Komparasi</span>
                                        </button>
                                      )}
                                      {onNavigateToCompatibleAccessories && (
                                        <button
                                          type="button"
                                          title="Lihat Aksesoris Kompatibel"
                                          onClick={() =>
                                            onNavigateToCompatibleAccessories({
                                              lob: r.lobCat || r.category || "iPhone",
                                              model: r.name,
                                              sku: r.sku,
                                              price: activePrice > 0 ? activePrice : undefined,
                                            })
                                          }
                                          className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                                        >
                                          <Headphones className="w-2.5 h-2.5" />
                                          <span className="hidden xl:inline">Aksesoris</span>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {filtered.length > shown.length && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setLimit((l) => l + PAGE)}
                className="flex-1 rounded-xl border border-slate-300 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Tampilkan {Math.min(PAGE, filtered.length - shown.length)} lagi (
                {filtered.length - shown.length} tersisa)
              </button>
              <button
                type="button"
                onClick={() => setLimit(filtered.length)}
                className="rounded-xl border border-blue-600/40 bg-blue-600/10 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-600/20 dark:text-blue-300"
              >
                Tampilkan Semua ({filtered.length.toLocaleString("id-ID")})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function MasterPricelistView(props: MasterPricelistViewProps) {
  return (
    <PricelistErrorBoundary>
      <MasterPricelistContent {...props} />
    </PricelistErrorBoundary>
  );
}
