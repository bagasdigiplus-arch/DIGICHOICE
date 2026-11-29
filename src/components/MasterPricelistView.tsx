"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildMasterCatalog,
  mapSheetName,
  type CatalogKey,
  type SheetData,
  type SheetOverrides,
  type NormalizedPricelistItem,
} from "../utils/pricelistParser";

// ✅ Props = interface biasa (perbaikan error build). sheetData OPSIONAL:
// bila page.tsx tidak mengirim data, komponen memuat sendiri dari upload / public/data.
export interface MasterPricelistViewProps {
  sheetData?: SheetData;
}

const AUTO_URLS = ["/data/master-pricelist.xlsx", "/data/master-pricelist.csv"];
const rupiah = (n: number) => "Rp " + n.toLocaleString("id-ID");

type Tab = "devices" | "legacy" | "accessories" | "qoala" | "audit";

async function parseWorkbook(buf: ArrayBuffer, fileName: string): Promise<SheetData> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buf, { type: "array" });
  const out: SheetData = {};
  const isCsv = /\.csv$/i.test(fileName);
  wb.SheetNames.forEach((n) => {
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[n], { defval: "" });
    out[isCsv ? fileName.replace(/\.[^.]+$/, "") : n] = rows;
  });
  return out;
}

export default function MasterPricelistView({ sheetData }: MasterPricelistViewProps) {
  const [loaded, setLoaded] = useState<SheetData>({});
  const [overrides, setOverrides] = useState<SheetOverrides>({});
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState<Tab>("devices");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Semua");

  const hasProp = Object.keys(sheetData ?? {}).length > 0;
  const effective: SheetData = hasProp ? (sheetData as SheetData) : loaded;
  const hasData = Object.keys(effective).length > 0;

  // Muat otomatis dari public/data/master-pricelist.xlsx (atau .csv) bila ada
  useEffect(() => {
    if (hasProp) return;
    let cancelled = false;
    (async () => {
      for (const url of AUTO_URLS) {
        try {
          const r = await fetch(url);
          if (!r.ok) continue;
          const d = await parseWorkbook(await r.arrayBuffer(), url.split("/").pop()!);
          if (!cancelled && Object.keys(d).length) {
            setLoaded(d);
            setStatus(`Dimuat otomatis dari ${url}`);
            return;
          }
        } catch {
          /* coba URL berikutnya */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasProp]);

  async function onUpload(files: FileList | null) {
    if (!files?.length) return;
    setStatus("Membaca file…");
    try {
      let merged: SheetData = { ...loaded };
      for (const f of Array.from(files)) {
        merged = { ...merged, ...(await parseWorkbook(await f.arrayBuffer(), f.name)) };
      }
      setLoaded(merged);
      setStatus(`Terbaca ${Object.keys(merged).length} sheet dari ${files.length} file`);
    } catch (e) {
      setStatus("Gagal membaca file: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  const catalog = useMemo(() => buildMasterCatalog(effective, overrides), [effective, overrides]);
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

  const setOverride = (sheet: string, v: string) =>
    setOverrides((o) => {
      const n = { ...o };
      if (v === "auto") delete n[sheet];
      else n[sheet] = v as CatalogKey | "ignore";
      return n;
    });

  return (
    <div className="space-y-4 text-slate-100">
      {/* Sumber data */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm">
        <label className="cursor-pointer rounded-lg bg-white px-3 py-1.5 font-medium text-slate-900">
          Upload master (.xlsx / .csv)
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              onUpload(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-slate-300">
          {status || (hasProp ? `Data dari halaman: ${Object.keys(effective).length} sheet` : "Belum ada data dimuat")}
        </span>
      </div>

      {!hasData && (
        <div className="rounded-lg border border-amber-400 bg-amber-950 p-3 text-sm text-amber-200">
          Belum ada sheet yang diterima. Upload file master di atas, atau letakkan file di{" "}
          <code className="font-mono">public/data/master-pricelist.xlsx</code> agar dimuat otomatis.
        </div>
      )}

      {/* Tab */}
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
              Data Qoala dari sheet tidak terbaca — yang tampil adalah data cadangan (DEFAULT_QOALA_MASTER). Cek tab Audit.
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
                      {it.badge && (
                        <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-100">{it.badge}</span>
                      )}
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
            {catalog.sheetReport.length === 0 && <p className="text-sm text-red-400">Tidak ada sheet diterima.</p>}
            <ul className="space-y-3 text-sm">
              {catalog.sheetReport.map((s) => (
                <li key={s.sheet} className="rounded border border-slate-800 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono">{s.sheet}</span>
                    <span>
                      → {s.mappedTo ? <b>{s.mappedTo}</b> : <span className="text-red-400">tidak dikenali</span>} · {s.parsed}/{s.rows} baris terbaca
                    </span>
                    <select
                      value={overrides[s.sheet] ?? "auto"}
                      onChange={(e) => setOverride(s.sheet, e.target.value)}
                      className="ml-auto rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-white"
                    >
                      <option value="auto">Otomatis{mapSheetName(s.sheet) ? ` (${mapSheetName(s.sheet)})` : ""}</option>
                      <option value="devices">Devices</option>
                      <option value="legacy">Legacy</option>
                      <option value="accessories">Accessories</option>
                      <option value="qoala">Qoala</option>
                      <option value="ignore">Abaikan</option>
                    </select>
                  </div>
                  {s.headers.length > 0 && (
                    <p className="mt-1 break-words text-xs text-slate-400">Kolom terdeteksi: {s.headers.join(" | ")}</p>
                  )}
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
