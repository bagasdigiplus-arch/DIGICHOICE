"use client";

import { useRef } from "react";
import { usePricelist } from "../context/PricelistContext";

/** Satu-satunya tombol upload — taruh di header, di samping "Keranjang ETP". */
export default function UploadExcelButton({ className = "" }: { className?: string }) {
  const { uploadFiles, loading, fileNames, status } = usePricelist();
  const ref = useRef<HTMLInputElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={loading}
        title={
          status ||
          (fileNames.length ? `Data aktif: ${fileNames.join(", ")}` : "Upload master pricelist (.xlsx / .csv) — mengganti seluruh data")
        }
        className={`inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-60 ${className}`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
        {loading ? "Membaca…" : "Upload Excel"}
      </button>
      <input
        ref={ref}
        type="file"
        accept=".xlsx,.xls,.csv"
        multiple
        className="hidden"
        onChange={(e) => {
          void uploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}
