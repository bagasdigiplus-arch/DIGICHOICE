"use client";

import React, { useEffect, useMemo, useState } from "react";

export interface MasterDeviceRow {
  SKU: string;
  LOB: string;
  Model: string;
  Storage?: string;
  Segmen?: string;
  SRP: number;
  Promo?: number;
}

export interface MasterAccessoryRow {
  SKU: string;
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
  onAddToCart?: (item: MasterCartPayload) => void;
  onOpenUpload?: () => void;
}

type Tab = "DEVICES" | "LEGACY" | "ACCESSORIES" | "QOALA" | "PROVIDERS" | "TRADEIN";

interface Row {
  key: string;
  sku: string;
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

const rupiah = (n: number) => "Rp " + (Number.isFinite(n) ? n : 0).toLocaleString("id-ID");
const PAGE = 200;

export default function MasterPricelistView({
  customDevices = [],
  customLegacyDevices = [],
  customAccessories = [],
  customQoala = [],
  customProviders = [],
  customTradeIn = [],
  onAddToCart,
  onOpenUpload,
}: MasterPricelistViewProps) {
  const [tab, setTab] = useState<Tab>("DEVICES");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Semua");
  const [limit, setLimit] = useState(PAGE);

  const toDevRows = (list: MasterDeviceRow[], prefix: string): Row[] =>
    list.map((d, i) => ({
      key: `${prefix}-${d.SKU}-${i}`,
      sku: d.SKU,
      name: d.Storage ? `${d.Model} (${d.Storage})` : d.Model,
      subInfo: d.Segmen || undefined,
      category: d.LOB || "Lainnya",
      srp: d.SRP,
      promo: d.Promo && d.Promo > 0 ? d.Promo : d.SRP,
      canAddToCart: true,
    }));

  const data = useMemo<Record<Tab, Row[]>>(
    () => ({
      DEVICES: toDevRows(customDevices, "dev"),
      LEGACY: toDevRows(customLegacyDevices, "leg"),
      ACCESSORIES: customAccessories.map((a, i) => ({
        key: `acc-${a.SKU}-${i}`,
        sku: a.SKU,
        brand: a.Merk || "-",
        name: a.Nama_Produk,
        category: a.Tier || "Aksesoris",
        srp: a.SRP,
        promo: a.Promo && a.Promo > 0 ? a.Promo : a.SRP,
        badge: a.Badge || undefined,
        canAddToCart: true,
      })),
      QOALA: customQoala.map((x, i) => ({
        key: `qoa-${x.SKU_ETP}-${i}`,
        sku: x.SKU_ETP,
        name: x.Nama_Paket,
        subInfo: x.RangeHarga || undefined,
        category: x.Durasi,
        srp: x.SRP && x.SRP > 0 ? x.SRP : x.Premi || 0,
        premi: x.Premi,
        badge: x.Tier || undefined,
        canAddToCart: true,
      })),
      PROVIDERS: customProviders.map((p, i) => ({
        key: `prv-${p.ID}-${i}`,
        sku: p.ID,
        brand: p.Nama_Provider,
        name: p.Program,
        subInfo: p.Keterangan || undefined,
        category: p.Jenis,
        srp: p.Min_Transaksi ?? 0,
        tenor: p.Tenor,
        benefit: p.Benefit,
        canAddToCart: false,
      })),
      TRADEIN: customTradeIn.map((t, i) => ({
        key: `ti-${t.ID}-${i}`,
        sku: t.ID,
        brand: t.Brand || "Apple",
        name: t.Storage ? `${t.Model} (${t.Storage})` : t.Model,
        subInfo: t.Kondisi || undefined,
        category: t.Brand || "Trade-In",
        srp: t.Estimasi_Harga,
        canAddToCart: false,
      })),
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

  const list = data[tab];
  const categories = useMemo(
    () => ["Semua", ...Array.from(new Set(list.map((r) => r.category))).sort()],
    [list]
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter(
      (r) =>
        (cat === "Semua" || r.category === cat) &&
        (!s || `${r.sku} ${r.brand ?? ""} ${r.name} ${r.subInfo ?? ""} ${r.benefit ?? ""}`.toLowerCase().includes(s))
    );
  }, [list, q, cat]);

  useEffect(() => setLimit(PAGE), [tab, q, cat]);

  // Cek kualitas data: harga 0, SKU kosong, SKU ganda
  const quality = useMemo(() => {
    const seen = new Set<string>();
    let dup = 0;
    let noPrice = 0;
    let noSku = 0;
    for (const r of list) {
      if (!r.sku) noSku++;
      else if (seen.has(r.sku)) dup++;
      else seen.add(r.sku);
      if (tab !== "PROVIDERS" && (!r.srp || r.srp <= 0)) noPrice++;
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
    <div className="space-y-4">
      {/* Header Bar & Sync Shortcut */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Master Pricelist &amp; Database Lengkap
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Total {totalAllItems.toLocaleString("id-ID")} item aktif tersinkronisasi di seluruh sistem.
          </p>
        </div>
        {onOpenUpload && (
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
          >
            Sync / Upload Excel &amp; CSV
          </button>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs
          .filter((t) => !t.hide)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`rounded-xl border px-3 py-1.5 text-sm font-semibold transition ${
                tab === t.id
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              {t.label} <span className="opacity-70">({data[t.id].length})</span>
            </button>
          ))}
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={
            isProvider
              ? "Cari nama bank / BNPL / program cicilan / cashback…"
              : "Cari SKU / merek / nama produk…"
          }
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {/* Data Quality & Counter */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <span>
          Menampilkan {shown.length} dari {filtered.length} item (Total tab: {list.length})
        </span>
        {quality.noPrice > 0 && (
          <span className="text-amber-600 dark:text-amber-400">⚠ {quality.noPrice} item harga 0</span>
        )}
        {quality.noSku > 0 && (
          <span className="text-amber-600 dark:text-amber-400">⚠ {quality.noSku} item tanpa SKU</span>
        )}
        {quality.dup > 0 && (
          <span className="text-amber-600 dark:text-amber-400">⚠ {quality.dup} SKU ganda</span>
        )}
      </div>

      {/* Table Content */}
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          Belum ada data untuk tab ini. Gunakan tombol “Upload Excel” untuk sinkronisasi data.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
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
                const hasDiscount = (isDevice || isAccessory) && r.promo && r.promo > 0 && r.promo < r.srp;

                return (
                  <tr
                    key={r.key}
                    className="border-t border-slate-200 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-900/40"
                  >
                    <td className="p-2.5 font-mono text-xs whitespace-nowrap">{r.sku || "—"}</td>

                    {(isAccessory || isProvider || isTradeIn) && (
                      <td className="p-2.5 font-semibold whitespace-nowrap">{r.brand || "—"}</td>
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

                    <td className="p-2.5 whitespace-nowrap">{r.category}</td>

                    {isProvider && <td className="p-2.5 whitespace-nowrap">{r.tenor || "—"}</td>}
                    {isProvider && <td className="p-2.5">{r.benefit || "—"}</td>}

                    <td className="p-2.5 text-right whitespace-nowrap">
                      {isProvider && (!r.srp || r.srp <= 0) ? (
                        "Tanpa Min."
                      ) : hasDiscount ? (
                        <span className="text-slate-400 line-through">{rupiah(r.srp)}</span>
                      ) : (
                        rupiah(r.srp)
                      )}
                    </td>

                    {(isDevice || isAccessory) && (
                      <td className="p-2.5 text-right font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        {rupiah(activePrice)}
                      </td>
                    )}

                    {isQoala && (
                      <td className="p-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {r.premi ? rupiah(r.premi) : "—"}
                      </td>
                    )}

                    {onAddToCart && !isProvider && !isTradeIn && (
                      <td className="p-2.5 text-right whitespace-nowrap">
                        {r.canAddToCart && (
                          <button
                            type="button"
                            onClick={() =>
                              onAddToCart({
                                name: r.name,
                                sku: r.sku,
                                price: isQoala && r.premi ? r.premi : activePrice,
                              })
                            }
                            className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            + Keranjang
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
      )}

      {/* Pagination Controls */}
      {filtered.length > shown.length && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE)}
            className="flex-1 rounded-xl border border-slate-300 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Tampilkan {Math.min(PAGE, filtered.length - shown.length)} lagi ({filtered.length - shown.length} tersisa)
          </button>
          <button
            type="button"
            onClick={() => setLimit(filtered.length)}
            className="rounded-xl border border-blue-600/40 bg-blue-600/10 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-600/20 dark:text-blue-300"
          >
            Tampilkan Semua ({filtered.length})
          </button>
        </div>
      )}
    </div>
  );
}
