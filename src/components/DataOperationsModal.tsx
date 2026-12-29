"use client";

import React, { useEffect, useRef } from "react";
import { Database, RefreshCw, Upload, X, Zap } from "lucide-react";
import type { SheetSyncMode, SheetTabSyncStatus } from "@/utils/csvParser";

export interface DataOperationsProps {
  isSyncing: boolean;
  lastSyncAt: string;
  lastSyncMode: SheetSyncMode | null;
  statuses: SheetTabSyncStatus[];
  canUpload: boolean;
  onClose: () => void;
  onUpload: () => void;
  onSync: (mode: SheetSyncMode) => void;
}

export default function DataOperationsModal(p: DataOperationsProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  const failures = p.statuses.filter(s => s.status === "failed").length;
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 sm:p-4" onClick={p.onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="data-hub-title" data-testid="data-operations-menu"
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-4 shadow-xl"
        onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === "Escape") p.onClose(); }}>
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Database size={20} className="text-blue-600"/><h2 id="data-hub-title" className="font-bold">Upload &amp; Sync Data</h2></div>
          <button ref={closeRef} type="button" aria-label="Tutup Upload & Sync" onClick={p.onClose} className="rounded-lg min-h-11 min-w-11 grid place-items-center hover:bg-slate-100 dark:hover:bg-slate-800"><X size={19}/></button>
        </header>
        {p.canUpload && <button type="button" data-testid="data-hub-upload" onClick={p.onUpload} disabled={p.isSyncing} className="w-full min-h-14 rounded-xl bg-emerald-600 text-white text-left px-4 py-3 flex items-center gap-3 disabled:opacity-50"><Upload size={20}/><span><strong className="block text-sm">Upload Data</strong><small>SOH, pricelist, promo &amp; VAS</small></span></button>}
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
          <h3 className="font-bold text-sm">Sync Google Sheet</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">{p.lastSyncAt ? "Terakhir: " + p.lastSyncAt + " WIB · " + (p.lastSyncMode === "quick" ? "Cepat" : "Penuh") : "Belum ada sinkronisasi pada sesi ini"}{failures ? " · " + failures + " tab gagal" : ""}</p>
          {p.isSyncing && <p role="status" className="text-xs font-medium text-blue-600">Menyinkronkan data…</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" data-testid="sync-quick-btn" disabled={p.isSyncing} onClick={() => p.onSync("quick")} className="min-h-14 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 p-2 text-left disabled:opacity-50"><span className="flex items-center gap-1 text-sm font-bold"><Zap size={16}/>Sync Cepat</span><small className="block">Promo &amp; operasional</small></button>
            <button type="button" data-testid="sync-full-btn" disabled={p.isSyncing} onClick={() => p.onSync("full")} className="min-h-14 rounded-lg border border-blue-300 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 p-2 text-left disabled:opacity-50"><span className="flex items-center gap-1 text-sm font-bold"><RefreshCw size={16} className={p.isSyncing ? "animate-spin" : ""}/>Sync Penuh</span><small className="block">Seluruh Master Data</small></button>
          </div>
          {p.statuses.length > 0 && <details className="text-xs border-t border-slate-200 dark:border-slate-700 pt-2"><summary className="font-semibold cursor-pointer">Status tab ({p.statuses.length})</summary><ul className="mt-2 space-y-1">{p.statuses.map(s => <li key={s.key} className="flex justify-between gap-2"><span>{s.tabName}</span><span className={s.status === "failed" ? "text-rose-600" : "text-slate-500 dark:text-slate-400"}>{s.status === "ok" ? s.rowCount + " baris" : s.status === "fallback_gid" ? "GID ("+s.rowCount+")" : s.status === "skipped" ? "Dilewati" : s.status === "empty" ? "Kosong" : "Gagal"}</span></li>)}</ul></details>}
        </section>
      </section>
    </div>
  );
}
