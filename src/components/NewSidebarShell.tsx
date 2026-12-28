"use client";

import React, { useEffect, useState } from "react";
import {
  Calculator,
  ChevronDown,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderCheck,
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
  Upload,
  X,
} from "lucide-react";
import { staffRoleLabel, type StaffSessionUser } from "@/lib/staffAuth";
import type { SheetSyncMode, SheetTabSyncStatus } from "@/utils/csvParser";
import {
  getNavTabTitle,
  type AccessoriesSubTab,
  type AppNavTab,
  type MasterPricelistTab,
  type PricelistSubMenu,
  type PromoSubTab,
  type SohSubTab,
} from "@/lib/uiShell";

interface NewSidebarShellProps {
  activeTab: AppNavTab;
  onSelectTab: (tab: AppNavTab) => void;
  accessoriesSubTab: AccessoriesSubTab;
  onSelectAccessoriesSubTab: (sub: AccessoriesSubTab) => void;
  pricelistSubMenu: PricelistSubMenu;
  onSelectPricelistSubMenu: (sub: PricelistSubMenu) => void;
  sohSubTab: SohSubTab;
  onSelectSohSubTab: (sub: SohSubTab) => void;
  masterPricelistTab: MasterPricelistTab;
  onSelectMasterPricelistTab: (sub: MasterPricelistTab) => void;
  promoScope: PromoSubTab;
  onSelectPromoScope: (sub: PromoSubTab) => void;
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
  activeBatchNumberProvisional?: boolean;
  readyEtpCount: number;
  completedEtpCount?: number;
  isCartLocked: boolean;
  onOpenBatchDrawer: () => void;
  isSyncingSheets: boolean;
  lastSyncAt: string;
  lastSyncMode: SheetSyncMode | null;
  sheetSyncStatuses: SheetTabSyncStatus[];
  onQuickSyncSheets: () => void;
  onOpenUploadModal: () => void;
  banners?: React.ReactNode;
  layoutToggle?: React.ReactNode;
  children: React.ReactNode;
}

const ACCESSORIES_SUB_ITEMS: { id: AccessoriesSubTab; label: string; testId: string }[] = [
  { id: "all", label: "Semua Aksesoris", testId: "sidebar-sub-acc-all" },
  { id: "compare", label: "Bandingkan", testId: "sidebar-sub-acc-compare" },
  { id: "bundles", label: "Essential Bundling", testId: "sidebar-sub-acc-bundles" },
];

const SOH_SUB_ITEMS: { id: SohSubTab; label: string; testId: string }[] = [
  { id: "STOCK", label: "Daftar Stok", testId: "sidebar-sub-soh-stock" },
  { id: "LOG", label: "Riwayat Potong Stok", testId: "sidebar-sub-soh-log" },
];

const PROMO_SUB_ITEMS: { id: PromoSubTab; label: string; testId: string }[] = [
  { id: "Device", label: "Promo Device / Unit", testId: "sidebar-sub-promo-device" },
  { id: "Accessory", label: "Promo Aksesoris & PWP", testId: "sidebar-sub-promo-accessory" },
  { id: "VAS", label: "Promo VAS", testId: "sidebar-sub-promo-vas" },
  { id: "CC_BNPL", label: "CC & BNPL", testId: "sidebar-sub-promo-cc-bnpl" },
];

const MASTER_SUB_ITEMS: { id: MasterPricelistTab; label: string; testId: string }[] = [
  { id: "DEVICES", label: "Apple Device", testId: "sidebar-sub-master-devices" },
  { id: "LEGACY", label: "Legacy Apple Device", testId: "sidebar-sub-master-legacy" },
  { id: "ACCESSORIES", label: "Accessories", testId: "sidebar-sub-master-accessories" },
  { id: "MASTER_VAS", label: "Master VAS", testId: "sidebar-sub-master-vas" },
  { id: "QOALA", label: "Proteksi Qoala", testId: "sidebar-sub-master-qoala" },
  { id: "TRADEIN", label: "Trade-In Laku6", testId: "sidebar-sub-master-tradein" },
];

export default function NewSidebarShell({
  activeTab,
  onSelectTab,
  accessoriesSubTab,
  onSelectAccessoriesSubTab,
  pricelistSubMenu,
  onSelectPricelistSubMenu,
  sohSubTab,
  onSelectSohSubTab,
  masterPricelistTab,
  onSelectMasterPricelistTab,
  promoScope,
  onSelectPromoScope,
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
  activeBatchNumberProvisional = false,
  readyEtpCount,
  completedEtpCount = 0,
  isCartLocked,
  onOpenBatchDrawer,
  isSyncingSheets,
  lastSyncAt,
  lastSyncMode,
  sheetSyncStatuses,
  onQuickSyncSheets,
  onOpenUploadModal,
  banners,
  layoutToggle,
  children,
}: NewSidebarShellProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => ({
    ACCESSORIES: activeTab === "ACCESSORIES",
    PRICELIST: activeTab === "PRICELIST",
    PROMO_STANDALONE: activeTab === "PROMO",
    PRICELIST_SOH: activeTab === "PRICELIST" && pricelistSubMenu === "SOH",
    PRICELIST_PROMO: activeTab === "PRICELIST" && pricelistSubMenu === "PROMO",
    PRICELIST_MASTER: activeTab === "PRICELIST" && pricelistSubMenu === "MASTER",
  }));

  // Auto-expand active parent groups whenever navigation changes programmatically
  useEffect(() => {
    setExpandedGroups((prev) => {
      const next = { ...prev };
      let changed = false;
      if (activeTab === "ACCESSORIES" && !prev.ACCESSORIES) {
        next.ACCESSORIES = true;
        changed = true;
      }
      if (activeTab === "PROMO" && !prev.PROMO_STANDALONE) {
        next.PROMO_STANDALONE = true;
        changed = true;
      }
      if (activeTab === "PRICELIST") {
        if (!prev.PRICELIST) {
          next.PRICELIST = true;
          changed = true;
        }
        const childKey =
          pricelistSubMenu === "SOH"
            ? "PRICELIST_SOH"
            : pricelistSubMenu === "PROMO"
            ? "PRICELIST_PROMO"
            : "PRICELIST_MASTER";
        if (!prev[childKey]) {
          next[childKey] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeTab, pricelistSubMenu]);

  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSetMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileDrawerOpen, onSetMobileDrawerOpen]);

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasSyncFailure = sheetSyncStatuses.some((s) => s.status === "failed");

  const handleSelectLeafTab = (tab: AppNavTab) => {
    onSelectTab(tab);
    onSetMobileDrawerOpen(false);
  };

  const handleSelectAccessoriesSub = (sub: AccessoriesSubTab) => {
    onSelectAccessoriesSubTab(sub);
    onSelectTab("ACCESSORIES");
    onSetMobileDrawerOpen(false);
  };

  const handleSelectSohSub = (sub: SohSubTab) => {
    onSelectPricelistSubMenu("SOH");
    onSelectSohSubTab(sub);
    onSelectTab("PRICELIST");
    onSetMobileDrawerOpen(false);
  };

  const handleSelectPromoSub = (sub: PromoSubTab, standalone: boolean) => {
    onSelectPromoScope(sub);
    if (standalone) {
      onSelectTab("PROMO");
    } else {
      onSelectPricelistSubMenu("PROMO");
      onSelectTab("PRICELIST");
    }
    onSetMobileDrawerOpen(false);
  };

  const handleSelectMasterSub = (sub: MasterPricelistTab) => {
    onSelectPricelistSubMenu("MASTER");
    onSelectMasterPricelistTab(sub);
    onSelectTab("PRICELIST");
    onSetMobileDrawerOpen(false);
  };

  const transactionItems: {
    id: AppNavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    testId: string;
    staffOnly?: boolean;
    badgeCount?: number;
    badgeTone?: "blue" | "amber" | "emerald";
  }[] = [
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
      id: "COMPLETED_ETP",
      label: "Sudah Diinput ETP",
      icon: FolderCheck,
      testId: "sidebar-nav-completed-etp",
      staffOnly: true,
      badgeCount: completedEtpCount,
      badgeTone: "emerald",
    },
    {
      id: "HISTORY",
      label: "Riwayat Aktivitas",
      icon: History,
      testId: "sidebar-nav-history",
      staffOnly: true,
    },
  ];
  const visibleTransactionItems = transactionItems.filter(
    (item) => !customerMode || !item.staffOnly
  );

  const renderSidebarBody = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
      {/* Sidebar Brand Row */}
      <div className="flex h-[52px] md:h-14 shrink-0 items-center justify-between gap-2 px-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => handleSelectLeafTab("CHECK_PRICE")}
          className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
        >
          <div className="w-8 h-8 shrink-0 rounded-lg bg-white border border-slate-200 dark:border-slate-700 flex items-center justify-center p-1">
            <img
              src="/assets/digichoice-logo-256.png"
              alt="Logo DigiChoice"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <span className="min-w-0"><span className="block font-bold tracking-tight text-[15px] text-slate-900 dark:text-white whitespace-nowrap truncate">DigiChoice</span>{!customerMode&&<span className="block text-[10px] text-slate-500 truncate">Sales Workspace</span>}</span>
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
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
      >
        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Konsultasi &amp; Produk
          </div>

          {/* 1. Scan Barcode (Leaf) */}
          <button
            type="button"
            data-testid="sidebar-nav-check-price"
            aria-current={activeTab === "CHECK_PRICE" ? "page" : undefined}
            onClick={() => handleSelectLeafTab("CHECK_PRICE")}
            className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-3 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              activeTab === "CHECK_PRICE"
                ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold"
                : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
            }`}
          >
            <ScanBarcode
              className={`w-[18px] h-[18px] shrink-0 ${
                activeTab === "CHECK_PRICE"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            />
            <span className="truncate">Scan Barcode</span>
          </button>

          {/* 2. Komparasi Device (Leaf) */}
          <button
            type="button"
            data-testid="sidebar-nav-comparison"
            aria-current={activeTab === "COMPARISON" ? "page" : undefined}
            onClick={() => handleSelectLeafTab("COMPARISON")}
            className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-3 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              activeTab === "COMPARISON"
                ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold"
                : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
            }`}
          >
            <Layers
              className={`w-[18px] h-[18px] shrink-0 ${
                activeTab === "COMPARISON"
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            />
            <span className="truncate">Komparasi Device</span>
          </button>

          {/* 3. Aksesoris & Bundling (Accordion) */}
          <div>
            <button
              type="button"
              data-testid="sidebar-nav-accessories"
              aria-expanded={Boolean(expandedGroups.ACCESSORIES)}
              onClick={() => toggleGroup("ACCESSORIES")}
              className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                activeTab === "ACCESSORIES"
                  ? "bg-blue-50/70 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300 font-semibold"
                  : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <ShieldCheck
                  className={`w-[18px] h-[18px] shrink-0 ${
                    activeTab === "ACCESSORIES"
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                />
                <span className="truncate">Aksesoris &amp; Bundling</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                  expandedGroups.ACCESSORIES ? "rotate-180" : ""
                }`}
              />
            </button>

            {expandedGroups.ACCESSORIES && (
              <div className="mt-0.5 ml-5 pl-3 border-l border-slate-200 dark:border-slate-700/80 space-y-0.5">
                {ACCESSORIES_SUB_ITEMS.map((sub) => {
                  const subActive = activeTab === "ACCESSORIES" && accessoriesSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      data-testid={sub.testId}
                      aria-current={subActive ? "page" : undefined}
                      onClick={() => handleSelectAccessoriesSub(sub.id)}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center text-left text-[13px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        subActive
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 font-semibold"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <span className="truncate">{sub.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4a. Customer Mode ONLY: standalone Promo Berjalan accordion */}
          {customerMode && (
            <div>
              <button
                type="button"
                data-testid="sidebar-nav-promo"
                aria-expanded={Boolean(expandedGroups.PROMO_STANDALONE)}
                onClick={() => toggleGroup("PROMO_STANDALONE")}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === "PROMO"
                    ? "bg-blue-50/70 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300 font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Tag
                    className={`w-[18px] h-[18px] shrink-0 ${
                      activeTab === "PROMO"
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  />
                  <span className="truncate">Promo Berjalan</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                    expandedGroups.PROMO_STANDALONE ? "rotate-180" : ""
                  }`}
                />
              </button>

              {expandedGroups.PROMO_STANDALONE && (
                <div className="mt-0.5 ml-5 pl-3 border-l border-slate-200 dark:border-slate-700/80 space-y-0.5">
                  {PROMO_SUB_ITEMS.map((sub) => {
                    const subActive = activeTab === "PROMO" && promoScope === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        data-testid={`${sub.testId}-customer`}
                        aria-current={subActive ? "page" : undefined}
                        onClick={() => handleSelectPromoSub(sub.id, true)}
                        className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center text-left text-[13px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                          subActive
                            ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 font-semibold"
                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800/60"
                        }`}
                      >
                        <span className="truncate">{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4b. Staff Mode ONLY: Katalog & Pricelist nested accordion (single home for Promo Berjalan) */}
          {!customerMode && (
            <div>
              <button
                type="button"
                data-testid="sidebar-nav-pricelist"
                aria-expanded={Boolean(expandedGroups.PRICELIST)}
                onClick={() => toggleGroup("PRICELIST")}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  activeTab === "PRICELIST"
                    ? "bg-blue-50/70 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300 font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <FileSpreadsheet
                    className={`w-[18px] h-[18px] shrink-0 ${
                      activeTab === "PRICELIST"
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  />
                  <span className="truncate">Katalog &amp; Pricelist</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                    expandedGroups.PRICELIST ? "rotate-180" : ""
                  }`}
                />
              </button>

              {expandedGroups.PRICELIST && (
                <div className="mt-0.5 ml-5 pl-3 border-l border-slate-200 dark:border-slate-700/80 space-y-0.5">
                  {/* Stock on Hand nested group */}
                  <div>
                    <button
                      type="button"
                      data-testid="sidebar-sub-soh"
                      aria-expanded={Boolean(expandedGroups.PRICELIST_SOH)}
                      onClick={() => toggleGroup("PRICELIST_SOH")}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[13px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        activeTab === "PRICELIST" && pricelistSubMenu === "SOH"
                          ? "text-emerald-700 dark:text-emerald-300 font-semibold bg-emerald-50/70 dark:bg-emerald-500/10"
                          : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium"
                      }`}
                    >
                      <span className="truncate">Stock on Hand</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
                          expandedGroups.PRICELIST_SOH ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {expandedGroups.PRICELIST_SOH && (
                      <div className="mt-0.5 ml-3 pl-2.5 border-l border-slate-200/80 dark:border-slate-700/60 space-y-0.5">
                        {SOH_SUB_ITEMS.map((leaf) => {
                          const leafActive =
                            activeTab === "PRICELIST" &&
                            pricelistSubMenu === "SOH" &&
                            sohSubTab === leaf.id;
                          return (
                            <button
                              key={leaf.id}
                              type="button"
                              data-testid={leaf.testId}
                              aria-current={leafActive ? "page" : undefined}
                              onClick={() => handleSelectSohSub(leaf.id)}
                              className={`w-full min-h-[34px] px-2 py-1 rounded-lg flex items-center text-left text-[12.5px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                leafActive
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 font-semibold"
                                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800/60"
                              }`}
                            >
                              <span className="truncate">{leaf.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Promo Berjalan nested group */}
                  <div>
                    <button
                      type="button"
                      data-testid="sidebar-sub-promo"
                      aria-expanded={Boolean(expandedGroups.PRICELIST_PROMO)}
                      onClick={() => toggleGroup("PRICELIST_PROMO")}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[13px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        activeTab === "PRICELIST" && pricelistSubMenu === "PROMO"
                          ? "text-blue-700 dark:text-blue-300 font-semibold bg-blue-50/70 dark:bg-blue-500/10"
                          : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium"
                      }`}
                    >
                      <span className="truncate">Promo Berjalan</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
                          expandedGroups.PRICELIST_PROMO ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {expandedGroups.PRICELIST_PROMO && (
                      <div className="mt-0.5 ml-3 pl-2.5 border-l border-slate-200/80 dark:border-slate-700/60 space-y-0.5">
                        {PROMO_SUB_ITEMS.map((leaf) => {
                          const leafActive =
                            activeTab === "PRICELIST" &&
                            pricelistSubMenu === "PROMO" &&
                            promoScope === leaf.id;
                          return (
                            <button
                              key={leaf.id}
                              type="button"
                              data-testid={leaf.testId}
                              aria-current={leafActive ? "page" : undefined}
                              onClick={() => handleSelectPromoSub(leaf.id, false)}
                              className={`w-full min-h-[34px] px-2 py-1 rounded-lg flex items-center text-left text-[12.5px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                leafActive
                                  ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 font-semibold"
                                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800/60"
                              }`}
                            >
                              <span className="truncate">{leaf.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Master Pricelist nested group */}
                  <div>
                    <button
                      type="button"
                      data-testid="sidebar-sub-master"
                      aria-expanded={Boolean(expandedGroups.PRICELIST_MASTER)}
                      onClick={() => toggleGroup("PRICELIST_MASTER")}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[13px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        activeTab === "PRICELIST" && pricelistSubMenu === "MASTER"
                          ? "text-blue-700 dark:text-blue-300 font-semibold bg-blue-50/70 dark:bg-blue-500/10"
                          : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium"
                      }`}
                    >
                      <span className="truncate">Master Pricelist</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
                          expandedGroups.PRICELIST_MASTER ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {expandedGroups.PRICELIST_MASTER && (
                      <div className="mt-0.5 ml-3 pl-2.5 border-l border-slate-200/80 dark:border-slate-700/60 space-y-0.5">
                        {MASTER_SUB_ITEMS.map((leaf) => {
                          const leafActive =
                            activeTab === "PRICELIST" &&
                            pricelistSubMenu === "MASTER" &&
                            masterPricelistTab === leaf.id;
                          return (
                            <button
                              key={leaf.id}
                              type="button"
                              data-testid={leaf.testId}
                              aria-current={leafActive ? "page" : undefined}
                              onClick={() => handleSelectMasterSub(leaf.id)}
                              className={`w-full min-h-[34px] px-2 py-1 rounded-lg flex items-center text-left text-[12.5px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                leafActive
                                  ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 font-semibold"
                                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800/60"
                              }`}
                            >
                              <span className="truncate">{leaf.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Transaksi &amp; Kasir
          </div>
          {visibleTransactionItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const showBadge = typeof item.badgeCount === "number" && item.badgeCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelectLeafTab(item.id)}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? item.id === "READY_ETP"
                      ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-semibold"
                      : item.id === "COMPLETED_ETP"
                      ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold"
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
                          : item.id === "COMPLETED_ETP"
                          ? "text-emerald-600 dark:text-emerald-400"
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
                        : item.badgeTone === "emerald"
                        ? "bg-emerald-600 text-white"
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
          className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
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
          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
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
          <>
            <button
              type="button"
              data-testid="sidebar-sync-btn"
              disabled={isSyncingSheets}
              onClick={onQuickSyncSheets}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-60 transition-colors whitespace-nowrap"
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

            <button
              type="button"
              data-testid="sidebar-upload-btn"
              onClick={() => {
                onOpenUploadModal();
                onSetMobileDrawerOpen(false);
              }}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 transition-colors whitespace-nowrap"
              title="Buka pusat upload Excel / CSV (SOH, Promo, Master Pricelist, VAS, Trade-In, BNPL)"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Upload className="w-[17px] h-[17px] shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="truncate">Upload Data</span>
              </span>
            </button>
          </>
        )}

        <button
          type="button"
          data-testid="sidebar-nav-settings"
          aria-current={activeTab === "SETTINGS" ? "page" : undefined}
          onClick={() => handleSelectLeafTab("SETTINGS")}
          className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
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
                {staffRoleLabel(authUser.role)} · {authUser.nik}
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
      className="min-h-screen max-w-full overflow-x-clip flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors"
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
              className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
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

            <div className="min-w-0">{!customerMode&&<div className="text-[9px] text-slate-500 leading-tight truncate">Sales Workspace</div>}<h1 className="text-[15px] sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate whitespace-nowrap">{activeTitle}</h1></div>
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
                    ? `${activeBatchNumberProvisional?"Sementara ":""}#${activeBatchNumber} · ${activeBatchItemCount}`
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
            {layoutToggle}
          </div>
        </header>

        {/* Optional global sync / notice banners */}
        {banners}

        {/* Active View Content */}
        <main className="flex-1 w-full max-w-[1440px] min-w-0 mx-auto px-3 sm:px-5 lg:px-6 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
