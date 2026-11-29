"use client";

import { useMemo, useState } from "react";
import { buildCatalog, type SheetData, type PriceItem } from "../utils/pricelistParser";

// ✅ PERBAIKAN ERROR BUILD:
// Sebelumnya: `interface <MasterPricelistView customDevices={...} ... />`  → syntax error (JSX nyasar ke dalam interface).
// Props harus didefinisikan sebagai interface biasa. Pemanggilan JSX pindah ke page.tsx.
export interface MasterPricelistViewProps {
  sheetData: SheetData; // seluruh sheet hasil baca Excel/master DB: { "NamaSheet": rows[] }
}

const rupiah = (n: number) => "Rp " + n.toLocaleString("id-ID");

type Tab = "devices" | "legacy" | "accessories" | "qoala" | "audit";

export default function MasterPricelistView({ sheetData }: MasterPricelistViewProps) {
  const catalog = useMemo(() => buildCatalog(sheetData ?? {}), [sheetData]);
  const [tab, setTab] = useState<Tab>("devices");
  const [q, setQ] = useState("");

  const errors = catalog.issues.filter((i) => i.level === "error").length;
  const warns = catalog.issues.filter((i) => i.level === "warn").length;

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "devices", label: "Devices", count: catalog.devices.length },
    { id: "legacy", label: "Legacy Devices", count: catalog.legacy.length },
    { id: "accessories", label: "Accessories", count: catalog.accessories.length },
    { id: "qoala", label: "Proteksi Qoala", count: catalog.qoala.length },
    { id: "audit", label: `Audit (${errors} err / ${warns} warn)`, count: -1 },
  ];

  const filterItems = (list: PriceItem[]) => {
    const s = q.trim().toLowerCase();
    return s ? list.filter((x) => x.name.toLowerCase().includes(s) || x.sku.toLowerCase().includes(s)) : list;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${tab === t.id ? "bg-black text-white" : "bg-white"}`}
          >
            {t.label}
            {t.count >= 0 && <span className="ml-1 opacity-60">({t.count})</span>}
          </button>
        ))}
      </div>

      {tab !== "audit" && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari SKU / nama produk…"
          className="w-full rounded-lg border px-3 py-2 text-sm"
        />
      )}

      {(tab === "devices" || tab === "legacy" || tab === "accessories") && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr><th className="p-2">SKU</th><th className="p-2">Produk</th><th className="p-2">Kategori</th><th className="p-2 text-right">Harga</th></tr>
            </thead>
            <tbody>
              {filterItems(catalog[tab]).map((it) => (
                <tr key={`${it.sheet}-${it.row}`} className="border-t">
                  <td className="p-2 font-mono text-xs">{it.sku || "—"}</td>
                  <td className="p-2">{it.name}</td>
                  <td className="p-2">{it.category}</td>
                  <td className="p-2 text-right">{rupiah(it.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "qoala" && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr><th className="p-2">SKU</th><th className="p-2">Plan</th><th className="p-2">Durasi</th><th className="p-2">Rentang Harga Device</th><th className="p-2 text-right">Premi</th></tr>
            </thead>
            <tbody>
              {catalog.qoala
                .filter((p) => !q || `${p.sku} ${p.plan}`.toLowerCase().includes(q.toLowerCase()))
                .map((p) => (
                  <tr key={`${p.sheet}-${p.row}`} className="border-t">
                    <td className="p-2 font-mono text-xs">{p.sku || "—"}</td>
                    <td className="p-2">{p.plan}</td>
                    <td className="p-2">{p.months ? `${p.months} bln` : "?"}</td>
                    <td className="p-2">{rupiah(p.minDevicePrice)} – {Number.isFinite(p.maxDevicePrice) ? rupiah(p.maxDevicePrice) : "∞"}</td>
                    <td className="p-2 text-right">{rupiah(p.premium)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "audit" && (
        <div className="space-y-4">
          <div className="rounded-lg border p-3">
            <h3 className="mb-2 font-semibold">Pemetaan sheet</h3>
            <ul className="space-y-1 text-sm">
              {catalog.sheetReport.map((s) => (
                <li key={s.sheet}>
                  <span className="font-mono">{s.sheet}</span> → {s.mappedTo ? <b>{s.mappedTo}</b> : <span className="text-red-600">TIDAK DIKENALI (diabaikan)</span>} · {s.rows} baris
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
                  [{i.level.toUpperCase()}] {i.sheet}{i.row ? ` baris ${i.row}` : ""}: {i.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
