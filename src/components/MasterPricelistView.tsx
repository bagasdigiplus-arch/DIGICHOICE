"use client";

import React, { useEffect, useMemo, useState } from "react";

export interface MasterDeviceRow {
  SKU: string;
  LOB: string;
  Model: string;
  Storage?: string;
  SRP: number;
}
export interface MasterAccessoryRow {
  SKU: string;
  Tier?: string;
  Nama_Produk: string;
  SRP: number;
  Badge?: string;
}
export interface MasterQoalaRow {
  SKU_ETP: string;
  Durasi: string;
  Nama_Paket: string;
  SRP: number;
  Premi?: number;
}
export interface MasterCartPayload {
  name: string;
  sku: string;
  price: number;
}

// Props = yang sudah dikirim page.tsx. Semua opsional supaya tidak crash bila data belum ada.
export interface MasterPricelistViewProps {
  customDevices?: MasterDeviceRow[];
  customLegacyDevices?: MasterDeviceRow[];
  customAccessories?: MasterAccessoryRow[];
  customQoala?: MasterQoalaRow[];
  onAddToCart?: (item: MasterCartPayload) => void;
}

type Tab = "DEVICES" | "LEGACY" | "ACCESSORIES" | "QOALA";

interface Row {
  key: string;
  sku: string;
  name: string;
  category: string;
  srp: number;
  premi?: number;
  badge?: string;
}

const rupiah = (n: number) => "Rp " + (Number.isFinite(n) ? n : 0).toLocaleString("id-ID");
const PAGE = 200;

export default function MasterPricelistView({
  customDevices = [],
  customLegacyDevices = [],
  customAccessories = [],
  customQoala = [],
  onAddToCart,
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
      category: d.LOB,
      srp: d.SRP,
    }));

  const data = useMemo<Record<Tab, Row[]>>(
    () => ({
      DEVICES: toDevRows(customDevices, "dev"),
      LEGACY: toDevRows(customLegacyDevices, "leg"),
      ACCESSORIES: customAccessories.map((a, i) => ({
        key: `acc-${a.SKU}-${i}`,
        sku: a.SKU,
        name: a.Nama_Produk,
        category: a.Tier || "Aksesoris",
        srp: a.SRP,
        badge: a.Badge || undefined,
      })),
      QOALA: customQoala.map((x, i) => ({
        key: `qoa-${x.SKU_ETP}-${i}`,
        sku: x.SKU_ETP,
        name: x.Nama_Paket,
        category: x.Durasi,
        srp: x.SRP,
        premi: x.Premi,
      })),
    }),
    [customDevices, customLegacyDevices, customAccessories, customQoala]
  );

  const tabs: { id: Tab; label: string; hide?: boolean }[] = [
    { id: "DEVICES", label: "Devices" },
    { id: "LEGACY", label: "Legacy", hide: data.LEGACY.length === 0 },
    { id: "ACCESSORIES", label: "Accessories" },
    { id: "QOALA", label: "Proteksi Qoala" },
  ];

  const list = data[tab];
  const categories = useMemo(() => ["Semua", ...Array.from(new Set(list.map((r) => r.category))).sort()], [list]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter((r) => (cat === "Semua" || r.category === cat) && (!s || `${r.sku} ${r.name}`.toLowerCase().includes(s)));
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
      if (!r.srp || r.srp <= 0) noPrice++;
    }
    return { dup, noPrice, noSku };
  }, [list]);

  const switchTab = (t: Tab) => {
    setTab(t);
    setQ("");
    setCat("Semua");
  };

  const shown = filtered.slice(0, limit);
  const isQoala = tab === "QOALA";

  return (
    <div className="space-y-4">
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

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari SKU / nama produk…"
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

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <span>
          {filtered.length} dari {list.length} item
        </span>
        {quality.noPrice > 0 && <span className="text-amber-600 dark:text-amber-400">⚠ {quality.noPrice} item harga 0</span>}
        {quality.noSku > 0 && <span className="text-amber-600 dark:text-amber-400">⚠ {quality.noSku} item tanpa SKU</span>}
        {quality.dup > 0 && <span className="text-amber-600 dark:text-amber-400">⚠ {quality.dup} SKU ganda</span>}
      </div>

      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          Belum ada data untuk tab ini. Gunakan “Upload Excel” di kanan atas.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left text-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <tr>
                <th className="p-2.5">SKU</th>
                <th className="p-2.5">Produk</th>
                <th className="p-2.5">{isQoala ? "Durasi" : "Kategori"}</th>
                <th className="p-2.5 text-right">{isQoala ? "SRP" : "Harga"}</th>
                {isQoala && <th className="p-2.5 text-right">Premi</th>}
                {onAddToCart && <th className="p-2.5" />}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.key} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="p-2.5 font-mono text-xs">{r.sku || "—"}</td>
                  <td className="p-2.5">
                    {r.name}
                    {r.badge && (
                      <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        {r.badge}
                      </span>
                    )}
                  </td>
                  <td className="p-2.5">{r.category}</td>
                  <td className="p-2.5 text-right">{rupiah(r.srp)}</td>
                  {isQoala && <td className="p-2.5 text-right">{r.premi ? rupiah(r.premi) : "—"}</td>}
                  {onAddToCart && (
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onAddToCart({ name: r.name, sku: r.sku, price: isQoala && r.premi ? r.premi : r.srp })}
                        className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        + Keranjang
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > shown.length && (
        <button
          type="button"
          onClick={() => setLimit((l) => l + PAGE)}
          className="w-full rounded-xl border border-slate-300 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Tampilkan {Math.min(PAGE, filtered.length - shown.length)} lagi ({filtered.length - shown.length} tersisa)
        </button>
      )}
    </div>
  );
}
