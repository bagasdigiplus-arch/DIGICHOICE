"use client";

import React, { useEffect } from "react";
import {
  Calculator,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  Layers,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ScanBarcode,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Tag,
  X,
} from "lucide-react";
import type { StaffSessionUser } from "@/lib/staffAuth";
import type { SheetSyncMode, SheetTabSyncStatus } from "@/utils/csvParser";
import { getNavTabTitle, type AppNavTab } from "@/lib/uiShell";

interface SidebarNavItem {
  id: AppNavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  testId: string;
  staffOnly?: boolean;
  badgeCount?: number;
  badgeTone?: "blue" | "amber";
}

interface NewSidebarShellProps {
  activeTab: AppNavTab;
  onSelectTab: (tab: AppNavTab) => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
  isMobileDrawerOpen: boolean;
  onSetMobileDrawerOpen: (open: boolean) => void;
  customerMode: boolean;
  onToggleCustomerMode: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  authUser: StaffSessionUser;
  onLogout: () => void;
  activeBatchItemCount: number;
  activeBatchNumber: number | null;
  readyEtpCount: number;
  isCartLocked: boolean;
  onOpenBatchDrawer: () => void;
  isSyncingSheets: boolean;
  lastSyncAt: string;
  lastSyncMode: SheetSyncMode | null;
  sheetSyncStatuses: SheetTabSyncStatus[];
  onQuickSyncSheets: () => void;
  banners?: React.ReactNode;
  children: React.ReactNode;
}

export default function NewSidebarShell({
  activeTab,
  onSelectTab,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
  isMobileDrawerOpen,
  onSetMobileDrawerOpen,
  customerMode,
  onToggleCustomerMode,
  darkMode,
  onToggleDarkMode,
  authUser,
  onLogout,
  activeBatchItemCount,
  activeBatchNumber,
  readyEtpCount,
  isCartLocked,
  onOpenBatchDrawer,
  isSyncingSheets,
  lastSyncAt,
  lastSyncMode,
  sheetSyncStatuses,
  onQuickSyncSheets,
  banners,
  children,
}: NewSidebarShellProps) {
  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSetMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileDrawerOpen, onSetMobileDrawerOpen]);

  const allConsultItems: SidebarNavItem[] = [
    {
      id: "CHECK_PRICE",
      label: "Scan Barcode & SOH",
      icon: ScanBarcode,
      testId: "sidebar-nav-check-price",
    },
    {
      id: "COMPARISON",
      label: "Komparasi Device",
      icon: Layers,
      testId: "sidebar-nav-comparison",
    },
    {
      id: "ACCESSORIES",
      label: "Aksesoris & Bundling",
      icon: ShieldCheck,
      testId: "sidebar-nav-accessories",
    },
    {
      id: "PROMO",
      label: "Promo Berjalan",
      icon: Tag,
      testId: "sidebar-nav-promo",
      staffOnly: false,
    },
    {
      id: "PRICELIST",
      label: "Katalog & Pricelist",
      icon: FileSpreadsheet,
      testId: "sidebar-nav-pricelist",
      staffOnly: true,
    },
  ];
  const consultItems = allConsultItems.filter((item) => !customerMode || !item.staffOnly);

  const allTransactionItems: SidebarNavItem[] = [
    {
      id: "SIMULATOR",
      label: customerMode ? "Simulasi & Pilihan" : "Simulasi & Checkout",
      icon: Calculator,
      testId: "sidebar-nav-simulator",
      badgeCount: activeBatchItemCount,
      badgeTone: "blue",
    },
    {
      id: "READY_ETP",
      label: "Siap Input ETP",
      icon: ClipboardCheck,
      testId: "sidebar-nav-ready-etp",
      staffOnly: true,
      badgeCount: readyEtpCount,
      badgeTone: "amber",
    },
    {
      id: "HISTORY",
      label: "Riwayat Aktivitas",
      icon: History,
      testId: "sidebar-nav-history",
      staffOnly: true,
    },
  ];
  const transactionItems = allTransactionItems.filter((item) => !customerMode || !item.staffOnly);

  const hasSyncFailure = sheetSyncStatuses.some((s) => s.status === "failed");

  const handleSelectNav = (tab: AppNavTab) => {
    onSelectTab(tab);
    onSetMobileDrawerOpen(false);
  };

  const renderSidebarBody = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
      {/* Sidebar Brand Row */}
      <div className="flex h-[52px] md:h-14 shrink-0 items-center justify-between gap-2 px-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => handleSelectNav("CHECK_PRICE")}
          className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
        >
          <div className="w-8 h-8 shrink-0 rounded-lg bg-white border border-slate-200 dark:border-slate-700 flex items-center justify-center p-1">
            <img
              src="/assets/aistudio/Logo_DigiChoice_b10b7798.png"
              alt="Logo DigiChoice"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <span className="font-bold tracking-tight text-[15px] text-slate-900 dark:text-white whitespace-nowrap truncate">
            DIGI CHOICE
          </span>
        </button>

        {isMobile ? (
          <button
            type="button"
            onClick={() => onSetMobileDrawerOpen(false)}
            aria-label="Tutup menu navigasi"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            aria-label="Tutup sidebar"
            title="Tutup sidebar"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Navigation Groups */}
      <nav
        aria-label="Menu Utama DigiChoice"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-6"
      >
        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Konsultasi &amp; Produk
          </div>
          {consultItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelectNav(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      active ? "text-blue-600 dark:text-blue-400" : "text-slate-500 dark:text-slate-400"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Transaksi &amp; Kasir
          </div>
          {transactionItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const showBadge = typeof item.badgeCount === "number" && item.badgeCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelectNav(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? item.id === "READY_ETP"
                      ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-semibold"
                      : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      active
                        ? item.id === "READY_ETP"
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-blue-600 dark:text-blue-400"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {showBadge && (
                  <span
                    data-testid={`${item.testId}-badge`}
                    className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-bold tabular-nums inline-flex items-center justify-center shrink-0 ${
                      item.badgeTone === "amber"
                        ? "bg-amber-500 text-slate-950"
                        : "bg-blue-600 text-white"
                    }`}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Bottom Utility Section */}
      <div className="shrink-0 border-t border-slate-200/80 dark:border-slate-800/80 px-3 py-3 space-y-1">
        <button
          type="button"
          data-testid="sidebar-customer-mode-toggle"
          aria-pressed={customerMode}
          onClick={() => {
            onToggleCustomerMode();
            onSetMobileDrawerOpen(false);
          }}
          className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
            customerMode
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold"
              : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            {customerMode ? (
              <EyeOff className="w-[17px] h-[17px] shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Eye className="w-[17px] h-[17px] shrink-0 text-slate-500 dark:text-slate-400" />
            )}
            <span className="truncate">
              {customerMode ? "Mode Customer: Aktif" : "Mode Customer"}
            </span>
          </span>
        </button>

        <button
          type="button"
          data-testid="sidebar-theme-toggle"
          onClick={onToggleDarkMode}
          className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
        >
          <span className="flex items-center gap-3 min-w-0">
            {darkMode ? (
              <Sun className="w-[17px] h-[17px] shrink-0 text-amber-400" />
            ) : (
              <Moon className="w-[17px] h-[17px] shrink-0 text-slate-500" />
            )}
            <span className="truncate">{darkMode ? "Light Mode" : "Dark Mode"}</span>
          </span>
        </button>

        {!customerMode && (
          <button
            type="button"
            data-testid="sidebar-sync-btn"
            disabled={isSyncingSheets}
            onClick={onQuickSyncSheets}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-60 transition-colors whitespace-nowrap"
            title={
              lastSyncAt
                ? `Sync terakhir ${lastSyncAt} WIB (${lastSyncMode === "quick" ? "Cepat" : "Penuh"})`
                : "Klik untuk sinkronisasi ulang Google Sheets"
            }
          >
            <span className="flex items-center gap-3 min-w-0">
              <RefreshCw
                className={`w-[17px] h-[17px] shrink-0 ${
                  isSyncingSheets
                    ? "animate-spin text-blue-600 dark:text-blue-400"
                    : hasSyncFailure
                    ? "text-rose-500"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              />
              <span className="truncate">
                {isSyncingSheets
                  ? "Menyinkronkan..."
                  : hasSyncFailure
                  ? "Sync Gagal (Ulangi)"
                  : "Sync Google Sheets"}
              </span>
            </span>
            {lastSyncAt && !isSyncingSheets && (
              <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                {lastSyncAt.replace(/\s*WIB/i, "")}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          data-testid="sidebar-nav-settings"
          aria-current={activeTab === "SETTINGS" ? "page" : undefined}
          onClick={() => handleSelectNav("SETTINGS")}
          className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
            activeTab === "SETTINGS"
              ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold"
              : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <Settings
              className={`w-[17px] h-[17px] shrink-0 ${
                activeTab === "SETTINGS"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            />
            <span className="truncate">Pengaturan</span>
          </span>
        </button>

        {!customerMode && (
          <div className="mt-2 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 px-2">
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                {authUser.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {authUser.role} · {authUser.nik}
              </div>
            </div>
            <button
              type="button"
              data-testid="sidebar-logout-btn"
              onClick={onLogout}
              aria-label="Keluar dari akun staf"
              title="Keluar / Ganti Akun"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const activeTitle = getNavTabTitle(activeTab, customerMode);

  return (
    <div
      data-testid="new-sidebar-shell"
      className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors"
    >
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        aria-label="Sidebar navigasi"
        className={`hidden md:flex shrink-0 flex-col border-r border-slate-200/80 dark:border-slate-800/80 sticky top-0 h-screen overflow-hidden transition-[width] duration-200 ease-out z-30 ${
          isSidebarCollapsed ? "w-0 border-r-0" : "w-[268px]"
        }`}
      >
        <div className="w-[268px] h-full">{renderSidebarBody(false)}</div>
      </aside>

      {/* Mobile Slide-Over Drawer Overlay */}
      {isMobileDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi DigiChoice"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
            onClick={() => onSetMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-2xl border-r border-slate-200 dark:border-slate-800">
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Slim Sticky Header (52px on mobile, 56px on desktop) */}
        <header className="sticky top-0 z-40 h-[52px] md:h-14 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-5 lg:px-6 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-2 min-w-0">
            {/* Mobile drawer toggle */}
            <button
              type="button"
              data-testid="mobile-sidebar-toggle"
              onClick={() => onSetMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="md:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <PanelLeftOpen className="w-5 h-5" />
            </button>

            {/* Desktop expand toggle (shown only when collapsed) */}
            {isSidebarCollapsed && (
              <button
                type="button"
                data-testid="desktop-sidebar-expand"
                onClick={onToggleSidebarCollapse}
                aria-label="Buka sidebar"
                title="Buka sidebar"
                className="hidden md:inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            <h1 className="text-[15px] sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate whitespace-nowrap">
              {activeTitle}
            </h1>
          </div>

          {/* Right compact contextual controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!customerMode && readyEtpCount > 0 && activeTab !== "READY_ETP" && (
              <button
                type="button"
                data-testid="header-ready-etp-btn"
                onClick={() => onSelectTab("READY_ETP")}
                className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                title="Buka antrean Siap Input ETP"
              >
                <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">ETP</span>
                <span className="tabular-nums font-bold">{readyEtpCount}</span>
              </button>
            )}

            {!customerMode ? (
              <button
                type="button"
                data-testid="header-batch-drawer-btn"
                onClick={onOpenBatchDrawer}
                className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isCartLocked
                    ? "bg-rose-500/10 border-rose-400/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                    : "bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                }`}
                title="Kelola batch aktif, Member MAP, atau status BOD"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">
                  {isCartLocked
                    ? "BOD"
                    : activeBatchNumber
                    ? `#${activeBatchNumber} · ${activeBatchItemCount}`
                    : "Batch"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="header-customer-cart-btn"
                onClick={() => onSelectTab("SIMULATOR")}
                className="min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">{activeBatchItemCount} item</span>
              </button>
            )}
          </div>
        </header>

        {/* Optional global sync / notice banners */}
        {banners}

        {/* Active View Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
