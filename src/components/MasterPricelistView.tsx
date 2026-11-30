"use client";

import { useMemo, useState } from "react";
import { usePricelist } from "../context/PricelistContext";
import {
  MODULE_LABEL,
  mapSheetName,
  type ModuleKey,
  type NormalizedPricelistItem,
} from "../utils/pricelistParser";

// Props lama dari page.tsx (sheetData, customDevices, dst.) diabaikan: data berasal dari PricelistProvider.
export type MasterPricelistViewProps = Record<string, unknown>;

const rupiah = (n: number) => "Rp " + n.toLocaleString("id-ID");
type Tab = "devices" | "legacy" | "accessories" | "qoala" | "audit";
const MODULE_ORDER: ModuleKey[] = ["devices", "accessories", "promoCC", "bnpl", "tradeIn", "qoala"];

export default function MasterPricelistView(_props: MasterPricelistViewProps) {
  const { catalog, modules, overrides, setOverride } = usePricelist();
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
    <div className="space-y-4 text-slate-100">
      {/* Status modul — upload dilakukan lewat tombol "Upload Excel" (Sync Hub) di header */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs">
        {MODULE_ORDER.map((m) => {
          const d = modules[m];
          return (
            <span
              key={m}
              title={d ? `${d.fileNames.join(", ")} · ${new Date(d.updatedAt).toLocaleString("id-ID")}` : "Belum ada upload"}
              className={`rounded-full border px-2.5 py-1 ${
                d ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" : "border-slate-700 text-slate-400"
              }`}
            >
              {MODULE_LABEL[m]} {d ? "✓" : "—"}
            </span>
          );
        })}
        <span className="ml-auto text-slate-400">Perbarui lewat “Upload Excel” di kanan atas</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${
              tab === t.id
                ? "border-white bg-white font-semibold text-slate-900"
                : "border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== "audit" && (
        <>
          {tab === "qoala" && catalog.qoalaSource === "fallback" && (
            <div className="rounded-lg border border-amber-400 bg-amber-950 p-3 text-sm text-amber-200">
              Belum ada data Qoala dari upload — yang tampil adalah data cadangan (DEFAULT_QOALA_MASTER). Upload lewat modul QOALA.
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari SKU / barcode / nama produk / brand…"
              className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-400"
            />
            <select
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <p className="text-xs text-slate-400">{rows.length} item ditampilkan</p>

          <div className="overflow-x-auto rounded-lg border border-slate-700">
            <table className="w-full text-sm">
              <thead className="bg-slate-800 text-left text-slate-200">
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
                  <tr key={it.id} className="border-t border-slate-700">
                    <td className="p-2 font-mono text-xs">{it.sku}</td>
                    <td className="p-2">
                      {it.fullName}
                      {it.badge && <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-100">{it.badge}</span>}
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
          <div className="rounded-lg border border-slate-700 p-3">
            <h3 className="mb-2 font-semibold">Pemetaan sheet</h3>
            {catalog.sheetReport.length === 0 && <p className="text-sm text-red-400">Belum ada sheet diterima.</p>}
            <ul className="space-y-3 text-sm">
              {catalog.sheetReport.map((s) => (
                <li key={s.sheet} className="rounded border border-slate-800 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono">{s.sheet}</span>
                    <span>
                      → {s.mappedTo ? <b>{s.mappedTo}</b> : <span className="text-red-400">diabaikan</span>} · {s.parsed}/{s.rows} baris terbaca
                    </span>
                    <select
                      value={overrides[s.sheet] ?? "auto"}
                      onChange={(e) => setOverride(s.sheet, e.target.value as any)}
                      className="ml-auto rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-white"
                    >
                      <option value="auto">Sesuai modul{mapSheetName(s.sheet) ? "" : ""}</option>
                      <option value="devices">Devices</option>
                      <option value="legacy">Legacy</option>
                      <option value="accessories">Accessories</option>
                      <option value="qoala">Qoala</option>
                      <option value="ignore">Abaikan</option>
                    </select>
                  </div>
                  {s.headers.length > 0 && <p className="mt-1 break-words text-xs text-slate-400">Kolom terdeteksi: {s.headers.join(" | ")}</p>}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-700 p-3">
            <h3 className="mb-2 font-semibold">Temuan ({catalog.issues.length})</h3>
            {catalog.issues.length === 0 && <p className="text-sm text-green-400">Semua baris terbaca dengan benar ✅</p>}
            <ul className="max-h-96 space-y-1 overflow-auto text-sm">
              {catalog.issues.map((i, n) => (
                <li key={n} className={i.level === "error" ? "text-red-400" : "text-amber-300"}>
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
