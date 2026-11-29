"use client";

import { useMemo, useState } from "react";
import {
  buildMasterCatalog,
  type SheetData,
  type NormalizedPricelistItem,
} from "../utils/pricelistParser";

// ✅ PERBAIKAN ERROR BUILD: props didefinisikan sebagai interface biasa.
// Pemanggilan JSX (<MasterPricelistView ... />) ada di page.tsx, bukan di sini.
export interface MasterPricelistViewProps {
  sheetData: SheetData; // { "NamaSheet": rows[] } dari file Excel / master database
}

const rupiah = (n: number) => "Rp " + n.toLocaleString("id-ID");

type Tab = "devices" | "legacy" | "accessories" | "qoala" | "audit";

export default function MasterPricelistView({ sheetData }: MasterPricelistViewProps) {
  const catalog = useMemo(() => buildMasterCatalog(sheetData ?? {}), [sheetData]);
  const [tab, setTab] = useState<Tab>("devices");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Semua");

  const errors = catalog.issues.filter((i) => i.level === "error").length;
  const warns = catalog.issues.filter((i) => i.level === "warn").length;

  const tabs: { id: Tab; label: string }[] = [
    { id: "devices", label: `Devices (${catalog.devices.length})` },
    { id: "legacy", label: `Legacy (${catalog.legacy.length})` },
    { id: "accessories", label: `Accessories (${catalog.accessories.length})` },
    { id: "qoala", label: `Qoala (${catalog.qoala.length})${catalog.qoalaSource === "fallback" ? " ⚠️" : ""}` },
    { id: "audit", label: `Audit (${errors} err / ${warns} warn)` },
  ];

  const list: NormalizedPricelistItem[] = tab === "audit" ? [] : catalog[tab];
  const categories = useMemo(() => ["Semua", ...Array.from(new Set(list.map((i) => i.category))).sort()], [list]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter(
      (i) =>
        (cat === "Semua" || i.category === cat) &&
        (!s || `${i.sku} ${i.fullName} ${i.upcEan ?? ""} ${i.brand}`.toLowerCase().includes(s))
    );
  }, [list, q, cat]);

  const switchTab = (t: Tab) => {
    setTab(t);
    setCat("Semua");
    setQ("");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${tab === t.id ? "bg-black text-white" : "bg-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== "audit" && (
        <>
          {tab === "qoala" && catalog.qoalaSource === "fallback" && (
            <div className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              Data Qoala dari sheet tidak terbaca — yang tampil adalah data cadangan (DEFAULT_QOALA_MASTER). Cek tab Audit.
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari SKU / barcode / nama produk / brand…"
              className="w-full rounded-lg border px-3 py-2 text-sm"
            />
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-lg border px-3 py-2 text-sm">
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <p className="text-xs opacity-60">{rows.length} item ditampilkan</p>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left">
                <tr>
                  <th className="p-2">SKU</th>
                  <th className="p-2">Produk</th>
                  <th className="p-2">Kategori</th>
                  <th className="p-2">Brand</th>
                  <th className="p-2 text-right">SRP</th>
                  <th className="p-2 text-right">Promo</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((it) => (
                  <tr key={it.id} className="border-t">
                    <td className="p-2 font-mono text-xs">{it.sku}</td>
                    <td className="p-2">
                      {it.fullName}
                      {it.badge && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px]">{it.badge}</span>}
                    </td>
                    <td className="p-2">{it.category}</td>
                    <td className="p-2">{it.brand}</td>
                    <td className="p-2 text-right">{rupiah(it.srp)}</td>
                    <td className="p-2 text-right">{it.promoPrice ? rupiah(it.promoPrice) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "audit" && (
        <div className="space-y-4">
          <div className="rounded-lg border p-3">
            <h3 className="mb-2 font-semibold">Pemetaan sheet</h3>
            <ul className="space-y-1 text-sm">
              {catalog.sheetReport.map((s) => (
                <li key={s.sheet}>
                  <span className="font-mono">{s.sheet}</span> →{" "}
                  {s.mappedTo ? <b>{s.mappedTo}</b> : <span className="text-red-600">TIDAK DIKENALI (diabaikan)</span>} ·{" "}
                  {s.parsed}/{s.rows} baris terbaca
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border p-3">
            <h3 className="mb-2 font-semibold">Temuan ({catalog.issues.length})</h3>
            {catalog.issues.length === 0 && <p className="text-sm text-green-700">Semua baris terbaca dengan benar ✅</p>}
            <ul className="max-h-96 space-y-1 overflow-auto text-sm">
              {catalog.issues.map((i, n) => (
                <li key={n} className={i.level === "error" ? "text-red-700" : "text-amber-700"}>
                  [{i.level.toUpperCase()}] {i.sheet}
                  {i.row ? ` baris ${i.row}` : ""}: {i.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
