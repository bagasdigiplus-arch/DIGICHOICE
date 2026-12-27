"use client";
import {InstallDigiChoice} from "./PwaInstall";

import React from "react";
import {
  CheckCircle2,
  Eye,
  History,
  LayoutPanelLeft,
  LayoutTemplate,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  Upload,
  Zap,
} from "lucide-react";
import { staffRoleLabel, type StaffSessionUser } from "@/lib/staffAuth";
import type { UiMode } from "@/lib/uiShell";
import type { SheetSyncMode, SheetTabSyncStatus } from "@/utils/csvParser";

interface SettingsViewProps {
  uiMode: UiMode;
  onChangeUiMode: (mode: UiMode) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  customerMode: boolean;
  onToggleCustomerMode: () => void;
  authUser: StaffSessionUser;
  onLogout: () => void;
  isSyncingSheets: boolean;
  lastSyncAt: string;
  lastSyncMode: SheetSyncMode | null;
  sheetSyncStatuses: SheetTabSyncStatus[];
  onSyncSheets: (mode: SheetSyncMode) => void;
  onOpenUpload: () => void;
  onOpenHistory: () => void;
  isCartLocked: boolean;
}

export default function SettingsView({
  uiMode,
  onChangeUiMode,
  darkMode,
  onToggleDarkMode,
  customerMode,
  onToggleCustomerMode,
  authUser,
  onLogout,
  isSyncingSheets,
  lastSyncAt,
  lastSyncMode,
  sheetSyncStatuses,
  onSyncSheets,
  onOpenUpload,
  onOpenHistory,
  isCartLocked,
}: SettingsViewProps) {
  const failedCount = sheetSyncStatuses.filter((s) => s.status === "failed").length;

  return (
    <div data-testid="settings-view" className="max-w-3xl space-y-6">
      {/* Mode Tampilan UI */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Mode Tampilan UI
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Perpindahan langsung aktif tanpa logout dan tanpa menghapus batch, filter, atau data sinkronisasi yang sedang berjalan.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="ui-mode-new-btn"
            aria-pressed={uiMode === "new"}
            onClick={() => onChangeUiMode("new")}
            className={`min-h-[96px] p-4 rounded-xl border text-left transition-colors space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              uiMode === "new"
                ? "border-blue-600 bg-blue-50/70 dark:bg-blue-500/10"
                : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <LayoutPanelLeft className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Sales Workspace (Sidebar)
              </span>
              {uiMode === "new" && (
                <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Sidebar kiri ringkas yang bisa dibuka tutup, fokus satu menu aktif, dan folder khusus Siap Input ETP.
            </p>
          </button>

          <button
            type="button"
            data-testid="ui-mode-legacy-btn"
            aria-pressed={uiMode === "legacy"}
            onClick={() => onChangeUiMode("legacy")}
            className={`min-h-[96px] p-4 rounded-xl border text-left transition-colors space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              uiMode === "legacy"
                ? "border-blue-600 bg-blue-50/70 dark:bg-blue-500/10"
                : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <LayoutTemplate className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                Sales Workspace (Klasik)
              </span>
              {uiMode === "legacy" && (
                <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Navigasi atas, bar batch di bawah header, dan menu tab bawah di HP seperti versi sebelumnya.
            </p>
          </button>
        </div>
      </section>

      <InstallDigiChoice/>
      {/* Preferensi Tampilan */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Preferensi Tampilan
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 inline-flex items-center justify-between gap-2 transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600" />
              )}
              Tema Layar
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {darkMode ? "Dark Mode" : "Light Mode"}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleCustomerMode}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 inline-flex items-center justify-between gap-2 transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Mode Customer
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {customerMode ? "Aktif" : "Nonaktif"}
            </span>
          </button>
        </div>
      </section>

      {/* Data & Operasional SPV/Admin */}
      {!customerMode && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Data &amp; Operasional Toko
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {lastSyncAt
                ? `Sync terakhir ${lastSyncAt} WIB (${lastSyncMode === "quick" ? "Sync Cepat" : "Sync Penuh"})`
                : "Belum ada sinkronisasi pada sesi ini"}
              {failedCount > 0 ? ` · ${failedCount} tab gagal` : ""}
              {isCartLocked ? " · Menunggu BOD" : ""}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              data-testid="settings-upload-btn"
              onClick={onOpenUpload}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              Upload Excel / SOH / Pricelist
            </button>

            <button
              type="button"
              onClick={onOpenHistory}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 transition-colors"
            >
              <History className="w-4 h-4" />
              Kelola BOD / EOD &amp; Riwayat
            </button>

            <button
              type="button"
              disabled={isSyncingSheets}
              onClick={() => onSyncSheets("quick")}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/10 dark:hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
            >
              <Zap className="w-4 h-4" />
              Sync Cepat (Promo &amp; BNPL)
            </button>

            <button
              type="button"
              disabled={isSyncingSheets}
              onClick={() => onSyncSheets("full")}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-blue-300 dark:border-blue-700/60 bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/10 dark:hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingSheets ? "animate-spin" : ""}`} />
              {isSyncingSheets ? "Menyinkronkan..." : "Sync Penuh (Master Data)"}
            </button>
          </div>

          {sheetSyncStatuses.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
              {sheetSyncStatuses.map((tab) => (
                <div
                  key={tab.key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60"
                >
                  <span className="truncate text-slate-700 dark:text-slate-200">
                    {tab.tabName}
                  </span>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      tab.status === "ok"
                        ? "text-emerald-700 dark:text-emerald-400"
                        : tab.status === "fallback_gid"
                        ? "text-amber-700 dark:text-amber-400"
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
                      ? "Dilewati"
                      : tab.status === "empty"
                      ? "Kosong"
                      : "Gagal"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Akun Staf Aktif */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            {authUser.name}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {staffRoleLabel(authUser.role)} · NIK {authUser.nik}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-sm font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Keluar / Ganti Akun
        </button>
      </section>
    </div>
  );
}
