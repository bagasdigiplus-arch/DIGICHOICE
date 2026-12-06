"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  ActivePromoRule,
  CartBatch,
  SohDeductionLog,
  SohItem,
} from "@/types/ascg";
import { normalizeSkuKey } from "@/lib/storeOperations";
import SohStockView from "./SohStockView";
import PromoBerjalanView from "./PromoBerjalanView";
import CopyableSku from "./CopyableSku";

export interface MasterDeviceRow {
  SKU: string;
  UPC?: string;
  LOB: string;
  Model: string;
  Storage?: string;
  Segmen?: string;
  SRP: number;
  Promo?: number;
}

export interface MasterAccessoryRow {
  SKU: string;
  SN?: string;
  Tier?: string;
  Merk?: string;
  Nama_Produk: string;
  SRP: number;
  Promo?: number;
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

export interface MasterProviderRow {
  ID: string;
  Jenis: "Bank CC" | "BNPL";
  Nama_Provider: string;
  Program: string;
  Tenor: string;
  Benefit: string;
  Min_Transaksi?: number;
  Keterangan?: string;
}

export interface MasterTradeInRow {
  ID: string;
  Brand?: string;
  Model: string;
  Storage?: string;
  Estimasi_Harga: number;
  Kondisi?: string;
}

export interface MasterCartPayload {
  name: string;
  sku: string;
  price: number;
}

export interface MasterPricelistViewProps {
  customDevices?: MasterDeviceRow[];
  customLegacyDevices?: MasterDeviceRow[];
  customAccessories?: MasterAccessoryRow[];
  customQoala?: MasterQoalaRow[];
  customProviders?: MasterProviderRow[];
  customTradeIn?: MasterTradeInRow[];
  onAddToCart?: (item: MasterCartPayload & { category?: "Device" | "Accessory" | "Qoala" }) => void;
  onOpenUpload?: (presetDataset?: "ALL_SHEETS" | "SOH" | "PROMO" | "PROMO_VAS") => void;
  onSyncSheets?: () => void;
  isSyncing?: boolean;
  isCartLocked?: boolean;
  sohItems?: SohItem[];
  batches?: CartBatch[];
  sohDeductionLogs?: SohDeductionLog[];
  activePromos?: ActivePromoRule[];
  onClearSoh?: () => void;
  onSeedDefaultSoh?: () => void;
  onTogglePromo?: (id: string) => void;
  onClearPromos?: () => void;
}

type SubMenu = "MASTER" | "SOH" | "PROMO";
type Tab = "DEVICES" | "LEGACY" | "ACCESSORIES" | "QOALA" | "PROVIDERS" | "TRADEIN";

interface Row {
  key: string;
  sku: string;
  upc?: string;
  sn?: string;
  brand?: string;
  name: string;
  subInfo?: string;
  category: string;
  srp: number;
  promo?: number;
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
  customQoala = [],
  customProviders = [],
  customTradeIn = [],
  onAddToCart,
  onOpenUpload,
  onSyncSheets,
  isSyncing = false,
  isCartLocked = false,
  sohItems = [],
  batches = [],
  sohDeductionLogs = [],
  activePromos = [],
  onClearSoh,
  onSeedDefaultSoh,
  onTogglePromo,
  onClearPromos,
}: MasterPricelistViewProps) {
  const [subMenu, setSubMenu] = useState<SubMenu>("MASTER");
  const [tab, setTab] = useState<Tab>("DEVICES");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Semua");
  const [limit, setLimit] = useState(PAGE);

  const masterPriceBySku = useMemo(() => {
    const m = new Map<string, number>();
    customDevices.forEach((d) => {
      const sku = normalizeSkuKey(safeStr(d.SKU));
      const price = safeNum(d.Promo, 0) || safeNum(d.SRP, 0);
      if (sku && price > 0) m.set(sku, price);
    });
    customAccessories.forEach((a) => {
      const sku = normalizeSkuKey(safeStr(a.SKU));
      const price = safeNum(a.Promo, 0) || safeNum(a.SRP, 0);
      if (sku && price > 0) m.set(sku, price);
    });
    return m;
  }, [customDevices, customAccessories]);

  const toDevRows = (list: MasterDeviceRow[], prefix: string, requirePrice = true): Row[] =>
    (Array.isArray(list) ? list : [])
      .filter((d) => d && typeof d === "object")
      .map((d, i) => {
        const sku = safeStr(d.SKU).trim();
        const model = safeStr(d.Model, sku || "Produk Apple").trim();
        const storage = safeStr(d.Storage).trim();
        const srp = safeNum(d.SRP, 0);
        const promo = safeNum(d.Promo, 0);
        if (JUNK_ROW_RE.test(sku) || JUNK_ROW_RE.test(model)) return null;
        if (requirePrice && isJunkRow(sku, model, srp, promo)) return null;
        return {
          key: `${prefix}-${sku}-${i}`,
          sku,
          upc: safeStr(d.UPC).trim() || undefined,
          name: storage && storage !== "-" ? `${model} (${storage})` : model,
          subInfo: safeStr(d.Segmen) || undefined,
          category: safeStr(d.LOB, "Lainnya"),
          srp,
          promo: promo > 0 ? promo : srp,
          canAddToCart: srp > 0 || promo > 0,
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
          const promo = safeNum(a.Promo, 0);
          const badge = safeStr(a.Badge);
          const namaProduk = safeStr(a.Nama_Produk, sku || "Aksesoris").trim();
          if (isJunkRow(sku, namaProduk, srp, promo)) return null;
          return {
            key: `acc-${sku}-${i}`,
            sku,
            sn: safeStr(a.SN).trim() || undefined,
            brand: safeStr(a.Merk, "-"),
            name: namaProduk,
            category: safeStr(a.Tier, "Aksesoris"),
            srp,
            promo: promo > 0 ? promo : srp,
            badge: badge && badge !== "Regular" ? badge : undefined,
            canAddToCart: true,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null),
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
      PROVIDERS: (Array.isArray(customProviders) ? customProviders : [])
        .filter((p) => p && typeof p === "object")
        .map((p, i) => {
          const id = safeStr(p.ID, `PRV-${i + 1}`);
          const jenis = safeStr(p.Jenis) === "BNPL" ? "BNPL" : "Bank CC";
          return {
            key: `prv-${id}-${i}`,
            sku: id,
            brand: safeStr(p.Nama_Provider, "-"),
            name: safeStr(p.Program, "-"),
            subInfo: safeStr(p.Keterangan) || undefined,
            category: jenis,
            srp: safeNum(p.Min_Transaksi, 0),
            tenor: safeStr(p.Tenor, "—"),
            benefit: safeStr(p.Benefit, "—"),
            canAddToCart: false,
          };
        }),
      TRADEIN: (Array.isArray(customTradeIn) ? customTradeIn : [])
        .filter((t) => t && typeof t === "object")
        .map((t, i) => {
          const id = safeStr(t.ID, `TI-${i + 1}`);
          const model = safeStr(t.Model, "-");
          const storage = safeStr(t.Storage);
          const brand = safeStr(t.Brand, "Apple");
          return {
            key: `ti-${id}-${i}`,
            sku: id,
            brand,
            name: storage && storage !== "-" ? `${model} (${storage})` : model,
            subInfo: safeStr(t.Kondisi) || undefined,
            category: brand,
            srp: safeNum(t.Estimasi_Harga, 0),
            canAddToCart: false,
          };
        }),
    }),
    [customDevices, customLegacyDevices, customAccessories, customQoala, customProviders, customTradeIn]
  );

  const tabs: { id: Tab; label: string; hide?: boolean }[] = [
    { id: "DEVICES", label: "Master Devices" },
    { id: "LEGACY", label: "Legacy", hide: data.LEGACY.length === 0 },
    { id: "ACCESSORIES", label: "Master Accessories" },
    { id: "QOALA", label: "Pricelist Qoala" },
    { id: "PROVIDERS", label: "Provider (Bank & BNPL)" },
    { id: "TRADEIN", label: "Trade-In", hide: data.TRADEIN.length === 0 },
  ];

  const list = useMemo(() => data[tab] || [], [data, tab]);
  const categories = useMemo(
    () => ["Semua", ...Array.from(new Set(list.map((r) => r.category).filter(Boolean))).sort()],
    [list]
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter(
      (r) =>
        (cat === "Semua" || r.category === cat) &&
        (!s ||
          `${r.sku} ${r.upc ?? ""} ${r.sn ?? ""} ${r.brand ?? ""} ${r.name} ${r.subInfo ?? ""} ${r.benefit ?? ""}`
            .toLowerCase()
            .includes(s))
    );
  }, [list, q, cat]);

  useEffect(() => setLimit(PAGE), [tab, q, cat]);

  const quality = useMemo(() => {
    const seen = new Set<string>();
    let dup = 0;
    let noPrice = 0;
    let noSku = 0;
    for (const r of list) {
      if (!r.sku) noSku++;
      else if (seen.has(r.sku)) dup++;
      else seen.add(r.sku);
      if (tab !== "PROVIDERS" && tab !== "LEGACY" && (!r.srp || r.srp <= 0)) noPrice++;
    }
    return { dup, noPrice, noSku };
  }, [list, tab]);

  const switchTab = (t: Tab) => {
    setTab(t);
    setQ("");
    setCat("Semua");
  };

  const shown = filtered.slice(0, limit);
  const isQoala = tab === "QOALA";
  const isProvider = tab === "PROVIDERS";
  const isAccessory = tab === "ACCESSORIES";
  const isDevice = tab === "DEVICES" || tab === "LEGACY";
  const isTradeIn = tab === "TRADEIN";

  const totalAllItems =
    data.DEVICES.length +
    data.LEGACY.length +
    data.ACCESSORIES.length +
    data.QOALA.length +
    data.PROVIDERS.length +
    data.TRADEIN.length;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 3 Sub-Menu Hub Navigation */}
      <div className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-2 sm:p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setSubMenu("MASTER")}
            className={`rounded-xl px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold transition text-center ${
              subMenu === "MASTER"
                ? "bg-slate-900 text-white shadow-sm dark:bg-blue-600"
                : "bg-slate-50 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
            }`}
          >
            <span>1. Master Price List</span>
            <span className="hidden sm:inline ml-1.5 text-[11px] opacity-75">
              ({totalAllItems.toLocaleString("id-ID")})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubMenu("SOH")}
            className={`rounded-xl px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-extrabold transition text-center ${
              subMenu === "SOH"
                ? "bg-emerald-600 text-white shadow-sm"
                : "bg-slate-50 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
            }`}
          >
            <span>2. Stock On Hand (SOH)</span>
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
            <span>3. Promo Berjalan</span>
            <span className="hidden sm:inline ml-1.5 text-[11px] opacity-80">
              ({activePromos.filter((p) => p.isActive).length})
            </span>
          </button>
        </div>
      </div>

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
        />
      ) : subMenu === "PROMO" ? (
        <PromoBerjalanView
          activePromos={activePromos}
          onTogglePromo={(id) => onTogglePromo?.(id)}
          onOpenUploadPromo={(preset = "PROMO") => onOpenUpload?.(preset)}
          onClearPromos={() => onClearPromos?.()}
        />
      ) : (
        <>
          <div className="flex flex-col gap-2.5 sm:gap-3 rounded-xl sm:rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-900/60 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                Master Price List &amp; Database Lengkap
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                {isSyncing
                  ? "Sedang menarik seluruh data terbaru dari Google Sheets..."
                  : `Total ${totalAllItems.toLocaleString("id-ID")} item katalog induk (tidak dipotong SOH harian).`}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {onSyncSheets && (
                <button
                  type="button"
                  onClick={onSyncSheets}
                  disabled={isSyncing}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSyncing ? "Syncing..." : "Sync Sheets"}
                </button>
              )}
              {onOpenUpload && (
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

          <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
            {tabs
              .filter((t) => !t.hide)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => switchTab(t.id)}
                  className={`rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition ${
                    tab === t.id
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  {t.label} <span className="opacity-70">({data[t.id].length.toLocaleString("id-ID")})</span>
                </button>
              ))}
          </div>

      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={
            isProvider
              ? "Cari bank / BNPL / program…"
              : "Cari SKU / UPC / SN / merek / produk…"
          }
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
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
        <span>
          {shown.length.toLocaleString("id-ID")} / {filtered.length.toLocaleString("id-ID")} item (Tab: {list.length.toLocaleString("id-ID")})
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
          Belum ada data untuk tab ini. Klik “Sync Sheets” atau “Upload Excel”.
        </div>
      ) : (
        <>
          {/* Compact Mobile List View (< md) — full readability without horizontal scroll */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
            {shown.map((r) => {
              const activePrice = r.promo && r.promo > 0 ? r.promo : r.srp;
              const hasDiscount =
                (isDevice || isAccessory) && r.promo && r.promo > 0 && r.promo < r.srp;
              const displayPrice =
                isProvider && (!r.srp || r.srp <= 0)
                  ? "Tanpa Min."
                  : isQoala && r.premi
                  ? rupiah(r.premi)
                  : rupiah(activePrice);

              return (
                <div key={`mob-${r.key}`} className="p-2.5 flex items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="font-bold text-slate-700 dark:text-slate-300">{r.category}</span>
                      <span>•</span>
                      {r.sku && !isProvider ? (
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
                      {r.brand && (isAccessory || isProvider || isTradeIn) && (
                        <>
                          <span>•</span>
                          <span className="truncate font-sans font-semibold">{r.brand}</span>
                        </>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                      {r.name}
                      {r.badge && (
                        <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                          {r.badge}
                        </span>
                      )}
                    </div>
                    {(r.subInfo || (isProvider && r.tenor) || (isProvider && r.benefit)) && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {isProvider
                          ? `${r.tenor || "—"} • ${r.benefit || "—"}`
                          : r.subInfo}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <div className="text-right">
                      <div className="text-xs font-extrabold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        {displayPrice}
                      </div>
                      {hasDiscount && (
                        <div className="text-[10px] text-slate-400 line-through whitespace-nowrap">
                          {rupiah(r.srp)}
                        </div>
                      )}
                    </div>
                    {onAddToCart && !isProvider && !isTradeIn && r.canAddToCart && (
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
              );
            })}
          </div>

          {/* Full Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-left text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <tr>
                  <th className="p-2.5">{isProvider ? "Kode" : "SKU"}</th>
                {(isAccessory || isProvider || isTradeIn) && (
                  <th className="p-2.5">{isProvider ? "Provider" : "Merek"}</th>
                )}
                <th className="p-2.5">{isProvider ? "Program / Skema" : "Produk"}</th>
                <th className="p-2.5">
                  {isQoala ? "Durasi" : isProvider ? "Jenis" : isDevice ? "LOB" : "Kategori"}
                </th>
                {isProvider && <th className="p-2.5">Tenor</th>}
                {isProvider && <th className="p-2.5">Benefit / Promo</th>}
                <th className="p-2.5 text-right">
                  {isQoala
                    ? "SRP"
                    : isProvider
                    ? "Min. Transaksi"
                    : isTradeIn
                    ? "Estimasi Trade-In"
                    : "Harga Normal (SRP)"}
                </th>
                {(isDevice || isAccessory) && (
                  <th className="p-2.5 text-right">Harga Promo</th>
                )}
                {isQoala && <th className="p-2.5 text-right">Premi</th>}
                {onAddToCart && !isProvider && !isTradeIn && <th className="p-2.5" />}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const activePrice = r.promo && r.promo > 0 ? r.promo : r.srp;
                const hasDiscount =
                  (isDevice || isAccessory) && r.promo && r.promo > 0 && r.promo < r.srp;

                return (
                  <tr
                    key={r.key}
                    className="border-t border-slate-200 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-900/40"
                  >
                    <td className="whitespace-nowrap p-2.5 font-mono text-xs">
                      <div className="flex flex-col items-start gap-0.5">
                        {r.sku && !isProvider ? (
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

                    {(isAccessory || isProvider || isTradeIn) && (
                      <td className="whitespace-nowrap p-2.5 font-semibold">{r.brand || "—"}</td>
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
                        <div className="text-xs text-slate-500 dark:text-slate-400">{r.subInfo}</div>
                      )}
                    </td>

                    <td className="whitespace-nowrap p-2.5">{r.category}</td>

                    {isProvider && <td className="whitespace-nowrap p-2.5">{r.tenor || "—"}</td>}
                    {isProvider && <td className="p-2.5">{r.benefit || "—"}</td>}

                    <td className="whitespace-nowrap p-2.5 text-right">
                      {isProvider && (!r.srp || r.srp <= 0) ? (
                        "Tanpa Min."
                      ) : hasDiscount ? (
                        <span className="text-slate-400 line-through">{rupiah(r.srp)}</span>
                      ) : (
                        rupiah(r.srp)
                      )}
                    </td>

                    {(isDevice || isAccessory) && (
                      <td className="whitespace-nowrap p-2.5 text-right font-semibold text-blue-600 dark:text-blue-400">
                        {rupiah(activePrice)}
                      </td>
                    )}

                    {isQoala && (
                      <td className="whitespace-nowrap p-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                        {r.premi ? rupiah(r.premi) : "—"}
                      </td>
                    )}

                    {onAddToCart && !isProvider && !isTradeIn && (
                      <td className="whitespace-nowrap p-2.5 text-right">
                        {r.canAddToCart && (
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
