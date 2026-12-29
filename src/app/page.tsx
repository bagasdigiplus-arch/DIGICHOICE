"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {qaUser,QA_STAFF,QA_MT_NAME,qaMaster,qaState} from "@/lib/qaDemo";
import {
  Layers,
  ShieldCheck,
  Calculator,
  FileSpreadsheet,
  Upload,
  ScanBarcode,
  Sun,
  Moon,
  ShoppingCart,
  RefreshCw,
  History,
  LogOut,
  ChevronDown,
  Zap,
  CheckCircle2,
  AlertTriangle,
  X,
  Eye,
  EyeOff,
  LayoutPanelLeft,
  MoreVertical,
  Settings,
} from "lucide-react";
import {blockedCatalogSku,blockedSaleItem,sellableAccessories,sellableDevices,sellableVas,sellableQoala,type CatalogQuarantine} from "@/lib/catalogQuarantine";
import type { UploadDatasetType } from "@/components/DataUploadModal";
import {UPLOAD_MODES,type SharedUploadMode} from "@/lib/sharedUploadModes";
import {uploadFailure,type UploadApplyResult} from "@/lib/uploadFeedback";
import {DEFAULT_POS_PAYMENT,normalizePosPayment,validatePosPaymentCatalog} from "@/lib/posPayment";
import {LOCAL_POS_DRAFT_ID,makeLocalPosDraft,nextPreviewBatchNumber,selectedPosHold,shouldDefaultToPosForAuthSession} from "@/lib/sharedPosDraft";
import type { StaffModalMode } from "@/components/StaffBatchModal";
import ActiveStaffBatchBar from "@/components/ActiveStaffBatchBar";
import QuickCartStrip from "@/components/QuickCartStrip";
import MobilePosPreview from "@/components/MobilePosPreview";
import NewSidebarShell from "@/components/NewSidebarShell";
import StaffLoginGate from "@/components/StaffLoginGate";
import {
  type AccessoriesSubTab,
  type AppNavTab,
  type MasterPricelistTab,
  type PricelistSubMenu,
  type PromoSubTab,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  type SohSubTab,
  UI_MODE_STORAGE_KEY,
  type UiMode,
  getCompletedEtpBatches,
  getEtpChecklistKey,
  getReadyEtpBatches,
  isBatchInEtpQueue,
  resolveInitialUiMode,
} from "@/lib/uiShell";
import {applyEtpCheckChanges,type EtpCheckChange} from "@/lib/etpCheckChanges";
import { getVasEffectivePricing } from "@/lib/vasProvider";

const TabViewFallback = () => (
  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-8 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
    Memuat tampilan...
  </div>
);

const ComparisonMatrixView = dynamic(() => import("@/components/ComparisonMatrixView"), {
  ssr: false,
  loading: TabViewFallback,
});
const AccessoriesCatalogView = dynamic(() => import("@/components/AccessoriesCatalogView"), {
  ssr: false,
  loading: TabViewFallback,
});
const PaymentSimulatorView = dynamic(() => import("@/components/PaymentSimulatorView"), {
  ssr: false,
  loading: TabViewFallback,
});
const MasterPricelistView = dynamic(() => import("@/components/MasterPricelistView"), {
  ssr: false,
  loading: TabViewFallback,
});
const ActivityHistoryView = dynamic(() => import("@/components/ActivityHistoryView"), {
  ssr: false,
  loading: TabViewFallback,
});
const UploadLoading = () => <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/60"><div role="status" className="rounded-2xl bg-white p-5 font-semibold text-slate-800">Membuka pusat upload…</div></div>;
const DataUploadModal = dynamic(() => import("@/components/DataUploadModal"), {
  ssr: false, loading: UploadLoading,
});
const SharedUploadHub = dynamic(() => import("@/components/SharedUploadHub"), {
  ssr: false, loading: UploadLoading,
});
const BarcodeModal = dynamic(() => import("@/components/BarcodeModal"), {
  ssr: false,
});
const StaffBatchModal = dynamic(() => import("@/components/StaffBatchModal"), {
  ssr: false,
});
const TargetCartModal = dynamic(() => import("@/components/TargetCartModal"), {
  ssr: false,
});
const ReadyEtpQueueView = dynamic(() => import("@/components/ReadyEtpQueueView"), {
  ssr: false,
  loading: TabViewFallback,
});
const CompletedEtpView = dynamic(() => import("@/components/CompletedEtpView"), {
  ssr: false,
  loading: TabViewFallback,
});
const SettingsView = dynamic(() => import("@/components/SettingsView"), {
  ssr: false,
  loading: TabViewFallback,
});
const PromoBerjalanView = dynamic(() => import("@/components/PromoBerjalanView"), {
  ssr: false,
  loading: TabViewFallback,
});
import {
  DEFAULT_STAFF_DIRECTORY,
  StaffDirectoryEntry,
  StaffSessionUser,
  isSessionInvalidatedByEod,
  staffRoleLabel,
  canUploadMaster,
  isSessionValidForDate,
  mergeStaffDirectory,
} from "@/lib/staffAuth";
import {
  MasterDevice,
  MasterVasItem,
  AccessoryItem,
  ActivePromoRule,
  ActivityHistoryEntry,
  LobDevice,
  QoalaTier,
  BankPromo,
  BnplProvider,
  PromoCcBnplTable,
  TradeInDevice,
  BatchCartState,
  BatchPaymentConfig,
  BatchStatus,
  DailyOpsState,
  SharedStoreOpsPayload,
  SohDeductionLog,
  SohItem,
} from "@/types/ascg";
import {
  normalizeAccessoryRows,
  normalizeBankPromoRows,
  normalizeBnplRows,
  normalizeDeviceRows,
  normalizeMasterBundle,
  normalizeMasterVasRows,
  normalizeTradeInRows,
} from "@/lib/dataNormalizer";
import {
  applyProdukFokusToAccessory,
  applyProdukFokusToDevice,
} from "@/lib/produkFokus";
import previewBestSeller from "@/data/bestSellerPreview.json";
import { fetchLiveQoalaTiers, LiveQoalaTier } from "@/lib/qoalaSheetSync";
import {
  MASTER_CACHE_SCHEMA_VERSION,
  clearMasterBundleIdb,
  isValidMasterBundleSchema,
  loadMasterBundleIdb,
  saveMasterBundleIdb,
} from "@/lib/masterStorage";
import { formatDeviceDisplayName } from "@/lib/barcodeDropdownFormat";
import type { ParsedWorkbookBundle } from "@/lib/uploadParser";
import {
  AddableCartItem,
  validateMemberMapPhone,
  EMPTY_BATCH_CART_STATE,
  STAFF_PRESETS,
  addItemsToBatch,
  clearBatchItems,
  collectKnownStaffNames,
  countTotalBatchItems,
  createBatch,
  deleteBatch,
  getActiveBatch,
  normalizeStoredBatchState,
  removeBatchItem,
  setBatchStatus,
  syncBatchesWithMasterData,
  updateBatchItemQty,
  updateBatchMetadata,
} from "@/lib/batchCart";
import {
  isSpreadsheetHeaderOrJunk,
  loadAllAscgSheetData,
  parseCurrency,
  type SheetSyncMode,
  type SheetTabSyncStatus,
} from "@/utils/csvParser";
import { normalizeAppleLob, type FocusedDeviceContext } from "@/lib/deviceCatalogRules";
import {
  type PersistedComparisonState,
  changeComparisonLob,
  createInitialComparisonState,
  isValidComparisonLob,
  readComparisonStateFromStorage,
  resetComparisonState,
  selectComparisonTargetModel,
  writeComparisonStateToStorage,
} from "@/lib/comparisonState";
import type { BackendAppLinksConfig } from "@/lib/backendAppLinks";
import {
  type SyncStatusInfo,
  applySohAndPromoUploadsSequentially,
  fetchStoreOpsSnapshotDetailed,
  fetchSyncedMasterBundle,
  knownSharedMasterBundleVersion,
  publishSyncedMasterBundle,
  setRealtimeUnauthorizedHandler,
  storeOpsApi,
  subscribeStoreOpsRealtime,
} from "@/lib/realtimeSyncClient";
import { shouldIgnoreLocalCacheDailyOps } from "@/lib/fetchWithRetry";
import { classifySessionVerification, confirmSessionVerification, type SessionVerificationResult } from "@/lib/sessionVerification";
import type { BodFeedback } from "@/components/PosBodControl";
import {
  INITIAL_DAILY_OPS,
  augmentAccessoriesFromSoh,
  augmentDevicesFromSoh,
  buildSeedSohItems,
  computeEffectiveSohList,
  buildPickerStockLookup,
  getOperationalDateParts,
  getRemainingSohAvailabilityForCartAction,
  getSkuLookupCandidates,
  isCartLockedByBod,
  normalizeSkuKey,
} from "@/lib/storeOperations";
import {
  BatchSyncGuardState,
  INITIAL_BATCH_SYNC_GUARD_STATE,
  StoreOpsVersionCursor,
  beginBatchSyncRequest,
  finishBatchSyncRequest,
  recordLocalBatchMutation,
  shouldApplyRemoteBatchState,
  shouldApplyRemoteStoreOpsVersion,
} from "@/lib/batchSyncGuard";

type NavTab = AppNavTab;

const STORAGE_KEY = "digi_choice_ascg_db_v1";
const MANUAL_OVERRIDE_KEY = "digi_choice_manual_upload_v1";
const BATCH_STORAGE_KEY = "digi_choice_batches_v1";
const ACTIVE_BATCH_SESSION_KEY = "digi_choice_active_batch_tab_v1";
const STORE_OPS_LOCAL_KEY = "digi_choice_store_ops_v1";
const STAFF_SESSION_STORAGE_KEY = "digi_choice_staff_session_v1";
const THEME_STORAGE_KEY = "digi_choice_theme_mode_v1";

function saveCachedStaffSession(user: StaffSessionUser | null): void {
  try {
    if (!user) {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(STAFF_SESSION_STORAGE_KEY, JSON.stringify(user));
    }
  } catch {
    // ignore storage quota errors
  }
}

function asText(val: unknown, fallback = ""): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) return val.map((v) => asText(v)).filter(Boolean).join(", ");
  return fallback;
}

function asNumber(val: unknown, fallback = 0): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string") {
    const parsed = parseCurrency(val);
    return parsed > 0 ? parsed : fallback;
  }
  return fallback;
}

function detectLob(model: unknown, rawCat: unknown = ""): string {
  const lob = normalizeAppleLob(asText(rawCat), asText(model));
  return lob === "Other" ? "Lainnya" : lob;
}

function pickMeaningfulMasterText(primary: unknown, fallback: unknown, defaultVal = ""): string {
  const p = asText(primary).trim();
  if (p && p !== "-" && p !== "--" && p !== "—") return p;
  const f = asText(fallback).trim();
  if (f && f !== "-" && f !== "--" && f !== "—") return f;
  return defaultVal;
}

function findMasterMatchBySku<T extends { SAP_Article: string; Barcode_EAN?: string }>(
  lookup: Map<string, T>,
  sku: string,
  barcode = ""
): T | undefined {
  for (const key of getSkuLookupCandidates(sku)) {
    const hit = lookup.get(key);
    if (hit) return hit;
  }
  if (barcode) {
    for (const key of getSkuLookupCandidates(barcode)) {
      const hit = lookup.get(key);
      if (hit) return hit;
    }
  }
  return undefined;
}

// Konversi fleksibel untuk baris upload Excel/CSV agar 100% kolom Master Google Sheets terbaca
function mapUploadedDevices(rawRows: any[], existingDevices: MasterDevice[] = []): MasterDevice[] {
  const existingLookup = new Map<string, MasterDevice>();
  existingDevices.forEach((d) => {
    getSkuLookupCandidates(d.SAP_Article).forEach((k) => {
      if (!existingLookup.has(k)) existingLookup.set(k, d);
    });
    if (d.Barcode_EAN) {
      getSkuLookupCandidates(d.Barcode_EAN).forEach((k) => {
        if (!existingLookup.has(k)) existingLookup.set(k, d);
      });
    }
  });

  const mergeWithExistingDevice = (item: MasterDevice): MasterDevice => {
    const existing = findMasterMatchBySku(existingLookup, item.SAP_Article, item.Barcode_EAN);
    if (!existing) return item;
    return {
      ...existing,
      ...item,
      Device_ID: existing.Device_ID || item.Device_ID,
      SAP_Article: existing.SAP_Article || item.SAP_Article,
      Barcode_EAN: pickMeaningfulMasterText(item.Barcode_EAN, existing.Barcode_EAN, item.SAP_Article),
      UPC: pickMeaningfulMasterText(item.UPC, existing.UPC) || undefined,
      Kategori: pickMeaningfulMasterText(existing.Kategori, item.Kategori, "Lainnya") as MasterDevice["Kategori"],
      Seri_Keluarga: pickMeaningfulMasterText(existing.Seri_Keluarga, item.Seri_Keluarga, item.Model_Varian),
      Model_Varian: pickMeaningfulMasterText(existing.Model_Varian, item.Model_Varian),
      Segmen_Target: pickMeaningfulMasterText(existing.Segmen_Target, item.Segmen_Target, "Base/Entry") as MasterDevice["Segmen_Target"],
      Storage: pickMeaningfulMasterText(item.Storage, existing.Storage, "-"),
      Warna: pickMeaningfulMasterText(item.Warna, existing.Warna) || undefined,
      Casing_Compatibility_Tier: pickMeaningfulMasterText(
        existing.Casing_Compatibility_Tier,
        item.Casing_Compatibility_Tier,
        "Base Series"
      ),
      Layar_Refresh_Rate: pickMeaningfulMasterText(item.Layar_Refresh_Rate, existing.Layar_Refresh_Rate, "-"),
      Chipset_AI: pickMeaningfulMasterText(item.Chipset_AI, existing.Chipset_AI, "-"),
      Kamera_Utama: pickMeaningfulMasterText(item.Kamera_Utama, existing.Kamera_Utama, "-"),
      Baterai_Port: pickMeaningfulMasterText(item.Baterai_Port, existing.Baterai_Port, "-"),
      Material: pickMeaningfulMasterText(item.Material, existing.Material, "-"),
      Key_Selling_Points:
        item.Key_Selling_Points && item.Key_Selling_Points.length > 0
          ? item.Key_Selling_Points
          : existing.Key_Selling_Points,
      Rekomendasi_Bundling:
        item.Rekomendasi_Bundling && item.Rekomendasi_Bundling.length > 0
          ? item.Rekomendasi_Bundling
          : existing.Rekomendasi_Bundling,
      Tahun_Rilis: item.Tahun_Rilis ?? existing.Tahun_Rilis,
    };
  };

  const fromNorm = (normalizeDeviceRows(rawRows) as MasterDevice[]).map(mergeWithExistingDevice);
  if (fromNorm.length >= rawRows.filter(Boolean).length * 0.8 && fromNorm.length > 0) {
    return fromNorm;
  }

  const out: MasterDevice[] = [];
  rawRows.forEach((r: any, i: number) => {
    if (!r || typeof r !== "object") return;
    const sku = asText(
      r.SAP_Article ?? r["SKU / Article Code"] ?? r["SAP Article"] ?? r.SKU ?? r.sku
    ).trim();
    const model = asText(
      r.Model_Varian ??
        r["Nama Produk Lengkap"] ??
        r.SAPDescription ??
        r["SAP Description"] ??
        r.Model ??
        r.fullName
    ).trim();
    if (!sku || !model || isSpreadsheetHeaderOrJunk(sku) || isSpreadsheetHeaderOrJunk(model)) {
      return;
    }

    const normal = asNumber(
      r.MSRP_Normal ??
        r["Harga Normal (SRP)"] ??
        r["Reference SRP"] ??
        r["Normal Price"] ??
        r.SRP ??
        r.srp
    );
    const promo =
      asNumber(
        r.Harga_SRP_Promo ??
          r["Harga Jual Aktif"] ??
          r["Repricing Cash"] ??
          r["Current SRP Cash"] ??
          r["Promotion Price"] ??
          r.Promo ??
          r.promoPrice
      ) || normal;
    if (normal <= 0 && promo <= 0) return;

    const existing = findMasterMatchBySku(
      existingLookup,
      sku,
      asText(r.Barcode_EAN ?? r["Article Mapemall"] ?? r.UPC)
    );
    const lob = (existing?.Kategori ||
      detectLob(model, r.Kategori ?? r["Kategori / LOB"] ?? r.Category)) as MasterDevice["Kategori"];

    out.push(
      mergeWithExistingDevice({
        Device_ID: existing?.Device_ID || asText(r.Device_ID, `UP-DEV-${i + 1}`),
        SAP_Article: existing?.SAP_Article || sku,
        Barcode_EAN: pickMeaningfulMasterText(
          r.Barcode_EAN ?? r["Article Mapemall"] ?? r["Clean SKU / MPN"] ?? r.UPC,
          existing?.Barcode_EAN,
          sku
        ),
        UPC: pickMeaningfulMasterText(r.UPC ?? r["S/N / UPC"] ?? r.EAN, existing?.UPC) || undefined,
        Kategori: lob,
        Seri_Keluarga: pickMeaningfulMasterText(
          r.Seri_Keluarga ?? r["Model Series"],
          existing?.Seri_Keluarga,
          model
        ),
        Model_Varian: existing?.Model_Varian || model,
        Segmen_Target:
          existing?.Segmen_Target ||
          (model.toUpperCase().includes("PRO") || model.toUpperCase().includes("MAX")
            ? "Pro/Flagship"
            : "Base/Entry"),
        Storage: pickMeaningfulMasterText(r.Storage ?? r["Kapasitas / Ukuran"], existing?.Storage, "-"),
        Warna: pickMeaningfulMasterText(r.Warna ?? r["Warna / Finish"], existing?.Warna) || undefined,
        MSRP_Normal: normal || promo,
        Harga_SRP_Promo: promo,
        Nominal_Diskon:
          asNumber(r.Nominal_Diskon ?? r["Nominal Diskon"] ?? r.Diskon ?? r.Discount ?? r.discount) ||
          Math.max(0, (normal || promo) - promo),
        Periode_Promo: pickMeaningfulMasterText(
          r.Periode_Promo ?? r["Periode & Kode Promo"],
          existing?.Periode_Promo
        ),
        Status_SKU: pickMeaningfulMasterText(r.Status_SKU ?? r["Status SKU"], existing?.Status_SKU, "Active"),
        Casing_Compatibility_Tier: existing?.Casing_Compatibility_Tier || "Base Series",
        Layar_Refresh_Rate: pickMeaningfulMasterText(
          r.Layar_Refresh_Rate ?? r["Layar & Refresh Rate"],
          existing?.Layar_Refresh_Rate,
          "-"
        ),
        Chipset_AI: pickMeaningfulMasterText(r.Chipset_AI, existing?.Chipset_AI, "-"),
        Kamera_Utama: pickMeaningfulMasterText(r.Kamera_Utama, existing?.Kamera_Utama, "-"),
        Baterai_Port: pickMeaningfulMasterText(r.Baterai_Port, existing?.Baterai_Port, "-"),
        Material: pickMeaningfulMasterText(r.Material, existing?.Material, "-"),
      })
    );
  });
  return out.length > fromNorm.length ? out : fromNorm;
}

function mapUploadedAccessories(
  rawRows: any[],
  existingAccessories: AccessoryItem[] = []
): AccessoryItem[] {
  const existingLookup = new Map<string, AccessoryItem>();
  existingAccessories.forEach((a) => {
    getSkuLookupCandidates(a.SAP_Article).forEach((k) => {
      if (!existingLookup.has(k)) existingLookup.set(k, a);
    });
    if (a.Barcode_EAN) {
      getSkuLookupCandidates(a.Barcode_EAN).forEach((k) => {
        if (!existingLookup.has(k)) existingLookup.set(k, a);
      });
    }
  });

  const mergeWithExistingAcc = (item: AccessoryItem): AccessoryItem => {
    const existing = findMasterMatchBySku(existingLookup, item.SAP_Article, item.Barcode_EAN);
    if (!existing) return item;
    return {
      ...existing,
      ...item,
      Acc_ID: existing.Acc_ID || item.Acc_ID,
      SAP_Article: existing.SAP_Article || item.SAP_Article,
      Barcode_EAN: pickMeaningfulMasterText(item.Barcode_EAN, existing.Barcode_EAN, item.SAP_Article),
      Serial_Number: pickMeaningfulMasterText(item.Serial_Number, existing.Serial_Number) || undefined,
      Kategori_Aksesoris: pickMeaningfulMasterText(
        existing.Kategori_Aksesoris,
        item.Kategori_Aksesoris,
        "Aksesoris"
      ),
      LOB_Target: existing.LOB_Target || item.LOB_Target || "iPhone",
      Tier_Casing: pickMeaningfulMasterText(item.Tier_Casing, existing.Tier_Casing, "Mid Protection Tier"),
      Merek: pickMeaningfulMasterText(existing.Merek, item.Merek, "APPLE"),
      Nama_Produk: pickMeaningfulMasterText(existing.Nama_Produk, item.Nama_Produk),
      Varian: pickMeaningfulMasterText(item.Varian, existing.Varian) || undefined,
      Label_Best_Seller: existing.Label_Best_Seller === "BEST SELLER" ? "BEST SELLER" : item.Label_Best_Seller,
      Tag_Value_Utama:
        existing.Tag_Value_Utama && existing.Tag_Value_Utama.length > 0
          ? existing.Tag_Value_Utama
          : item.Tag_Value_Utama,
      Kompatibilitas_Segmen: pickMeaningfulMasterText(
        existing.Kompatibilitas_Segmen,
        item.Kompatibilitas_Segmen,
        "Universal Apple"
      ),
      Material_Proteksi: pickMeaningfulMasterText(
        item.Material_Proteksi,
        existing.Material_Proteksi,
        "-"
      ),
      Profil_Customer: pickMeaningfulMasterText(item.Profil_Customer, existing.Profil_Customer) || undefined,
      Prioritas_Bundling:
        pickMeaningfulMasterText(item.Prioritas_Bundling, existing.Prioritas_Bundling) || undefined,
    };
  };

  const fromNorm = (normalizeAccessoryRows(rawRows) as AccessoryItem[]).map(mergeWithExistingAcc);
  if (fromNorm.length >= rawRows.filter(Boolean).length * 0.8 && fromNorm.length > 0) {
    return fromNorm;
  }

  const out: AccessoryItem[] = [];
  rawRows.forEach((r: any, i: number) => {
    if (!r || typeof r !== "object") return;
    const sku = asText(
      r.SAP_Article ?? r["SKU / Article Code"] ?? r["SAP Article"] ?? r.SKU ?? r.sku
    ).trim();
    const nama = asText(
      r.Nama_Produk ??
        r["Nama Produk Lengkap"] ??
        r.SAPDescription ??
        r["SAP Description"] ??
        r.fullName
    ).trim();
    if (!sku || !nama || isSpreadsheetHeaderOrJunk(sku) || isSpreadsheetHeaderOrJunk(nama)) {
      return;
    }

    const normal = asNumber(
      r.Harga_Normal ??
        r["Harga Normal (SRP)"] ??
        r.MSRP ??
        r["Reference SRP"] ??
        r.SRP ??
        r.srp
    );
    const promo =
      asNumber(
        r.Harga_Promo ??
          r["Harga Jual Aktif"] ??
          r["Harga Jual Promo"] ??
          r["Repricing Cash"] ??
          r["Current SRP Cash"] ??
          r.Promo ??
          r.promoPrice
      ) || normal;
    if (normal <= 0 && promo <= 0) return;

    const existing = findMasterMatchBySku(
      existingLookup,
      sku,
      asText(r.Barcode_EAN ?? r["Article Mapemall"] ?? r.UPC)
    );
    const merk = pickMeaningfulMasterText(
      existing?.Merek,
      r.Merek ?? r["Brand / Merek"] ?? r.Brand ?? r.brand,
      "APPLE"
    );
    const kat = pickMeaningfulMasterText(
      existing?.Kategori_Aksesoris,
      r.Kategori_Aksesoris ?? r["Kategori Aksesoris"] ?? r.Category ?? r.category,
      "Aksesoris"
    );

    out.push(
      mergeWithExistingAcc({
        Acc_ID: existing?.Acc_ID || asText(r.Acc_ID, `UP-ACC-${i + 1}`),
        SAP_Article: existing?.SAP_Article || sku,
        Barcode_EAN: pickMeaningfulMasterText(
          r.Barcode_EAN ?? r["Article Mapemall"] ?? r.UPC,
          existing?.Barcode_EAN,
          sku
        ),
        Serial_Number:
          pickMeaningfulMasterText(r.Serial_Number ?? r["S/N"] ?? r.SN, existing?.Serial_Number) ||
          undefined,
        Kategori_Aksesoris: kat,
        LOB_Target: existing?.LOB_Target || "iPhone",
        Tier_Casing: pickMeaningfulMasterText(
          r.Tier_Casing ?? r["Tier Harga"],
          existing?.Tier_Casing,
          "Mid Protection Tier"
        ),
        Merek: merk,
        Nama_Produk: existing?.Nama_Produk || nama,
        Varian: pickMeaningfulMasterText(r.Varian ?? r["Varian / Spesifikasi"], existing?.Varian) || undefined,
        Label_Best_Seller:
          existing?.Label_Best_Seller === "BEST SELLER" ||
          asText(r.Label_Best_Seller ?? r.Badge) === "BEST SELLER"
            ? "BEST SELLER"
            : "Regular",
        Tag_Value_Utama:
          existing?.Tag_Value_Utama && existing.Tag_Value_Utama.length > 0
            ? existing.Tag_Value_Utama
            : [kat, merk].filter(Boolean),
        Kompatibilitas_Segmen: pickMeaningfulMasterText(
          existing?.Kompatibilitas_Segmen,
          r.Kompatibilitas_Segmen ?? r["Kompatibilitas Device"],
          "Universal Apple"
        ),
        Harga_Normal: normal || promo,
        Harga_Promo: promo,
        Nominal_Diskon:
          asNumber(r.Nominal_Diskon ?? r["Nominal Diskon"] ?? r.Diskon ?? r.Discount ?? r.discount) ||
          Math.max(0, (normal || promo) - promo),
        Keterangan_Promo: pickMeaningfulMasterText(
          r.Keterangan_Promo ?? r["Keterangan Promo"],
          existing?.Keterangan_Promo
        ),
        Status_SKU: pickMeaningfulMasterText(r.Status_SKU ?? r["Status SKU"], existing?.Status_SKU, "Active"),
        Material_Proteksi: pickMeaningfulMasterText(
          r.Material_Proteksi ?? r["Material & Fitur Utama"],
          existing?.Material_Proteksi,
          "-"
        ),
      })
    );
  });
  return out.length > fromNorm.length ? out : fromNorm;
}

export default function DigiChoiceHomePage() {
  const demoMode = usePathname() === "/qa-demo";
  const posAvailable=demoMode||process.env.NEXT_PUBLIC_DIGICHOICE_POS_MOBILE==="1";
  const [activeTab, setActiveTab] = useState<NavTab>("CHECK_PRICE");
  const [mobilePos,setMobilePos]=useState(true);
  const [posCamera,setPosCamera]=useState(false);
  const layoutSessionRef=useRef("");
  const switchMobileLayout=(next:boolean)=>{
    // When a user is viewing a saved Hold in Workspace, POS continues that
    // exact server batch instead of starting an empty or duplicate cart.
    if(next&&activeTab==="SIMULATOR"&&!quickSimulation&&!quickItemsRef.current.length&&!quickIdRef.current){
      const selected=getActiveBatch(batchStateRef.current);
      if(selected?.status==="Hold"&&selected.items.length)setWorkspaceHoldId(selected.id);
    }
    setMobilePos(next);setPosCamera(false);
    try{if(layoutSessionRef.current)sessionStorage.setItem("digichoice-layout-session-v2-layout",next?"pos":"classic")}catch{}
    if(next&&!(["READY_ETP","COMPLETED_ETP"].includes(activeTab)))setActiveTab("CHECK_PRICE");
  };
  const [accessoriesSubTab, setAccessoriesSubTab] = useState<AccessoriesSubTab>("all");
  const [pricelistSubMenu, setPricelistSubMenu] = useState<PricelistSubMenu>("SOH");
  const [sohSubTab, setSohSubTab] = useState<SohSubTab>("STOCK");
  const [masterPricelistTab, setMasterPricelistTab] = useState<MasterPricelistTab>("DEVICES");
  const [promoScope, setPromoScope] = useState<PromoSubTab>("Device");
  const [uiMode, setUiMode] = useState<UiMode>("new");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isBatchDrawerOpen, setIsBatchDrawerOpen] = useState<boolean>(false);
  const [customerMode, setCustomerMode] = useState<boolean>(false);
  const posMode=posAvailable&&mobilePos&&!customerMode;
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(false);
  const [uploadInitialDataset, setUploadInitialDataset] =
    useState<UploadDatasetType>("ALL_SHEETS");
  const [targetCartModal, setTargetCartModal] = useState<{
    open: boolean;
    items: AddableCartItem[];
  }>({ open: false, items: [] });
  const [quickItems,setQuickItems]=useState<AddableCartItem[]>([]);
  const hasQuickItems=quickItems.length>0;
  useEffect(()=>{if(posMode&&hasQuickItems)void import("@/components/PaymentSimulatorView").catch(()=>{});},[posMode,hasQuickItems]);

  const quickItemsRef=useRef<AddableCartItem[]>([]);
  const [quickPayment,setQuickPayment]=useState<BatchPaymentConfig>({...DEFAULT_POS_PAYMENT});
  const quickPaymentRef=useRef<BatchPaymentConfig>({...DEFAULT_POS_PAYMENT});
  const quickPendingSendRef=useRef(true);
  const resetQuickPayment=()=>{quickPaymentRef.current={...DEFAULT_POS_PAYMENT};setQuickPayment(quickPaymentRef.current);quickPendingSendRef.current=true;};
  const updateQuickPayment=(patch:Partial<BatchPaymentConfig>)=>{
    if(quickBusyRef.current||quickIdRef.current)return;
    quickPaymentRef.current={...quickPaymentRef.current,...patch};setQuickPayment(quickPaymentRef.current);
  };
  const [quickOpen,setQuickOpen]=useState(false);
  const [quickSimulation,setQuickSimulation]=useState(false);
  const [workspaceHoldId,setWorkspaceHoldId]=useState<string|null>(null);
  const [savedHoldPendingId,setSavedHoldPendingId]=useState<string|null>(null);
  const [quickStaff,setQuickStaff]=useState("");
  const [quickMember,setQuickMember]=useState("");
  const [quickBusy,setQuickBusy]=useState(false);
  const quickBusyRef=useRef(false);
  const [quickPending,setQuickPending]=useState(false);
  const quickIdRef=useRef("");
  const [quickError,setQuickError]=useState("");
  const [quickReceipt,setQuickReceipt]=useState("");
  const [pendingRevertFinishBatch, setPendingRevertFinishBatch] = useState<{
    batchId: string;
    batchNumber: number;
  } | null>(null);
  const [isSyncingSheets, setIsSyncingSheets] = useState<boolean>(false);
  const [sheetSyncStatuses, setSheetSyncStatuses] = useState<SheetTabSyncStatus[]>([]);
  const [lastSyncMode, setLastSyncMode] = useState<SheetSyncMode | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string>("");
  const [isSyncMenuOpen, setIsSyncMenuOpen] = useState<boolean>(false);
  const [focusedDeviceContext, setFocusedDeviceContext] =
    useState<FocusedDeviceContext | null>(null);
  const [comparisonState, setComparisonState] = useState<PersistedComparisonState>(
    createInitialComparisonState
  );
  const [comparisonHydrated, setComparisonHydrated] = useState<boolean>(false);

  useEffect(() => {
    const saved = readComparisonStateFromStorage();
    setComparisonState(saved);
    setComparisonHydrated(true);
  }, []);

  useEffect(() => {
    if (!comparisonHydrated) return;
    writeComparisonStateToStorage(comparisonState);
  }, [comparisonState, comparisonHydrated]);

  const handleResetComparison = useCallback(() => {
    const next = resetComparisonState();
    setComparisonState(next);
    writeComparisonStateToStorage(next);
    setFocusedDeviceContext(null);
  }, []);

  useEffect(() => {
    try {
      const savedMode = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
      setUiMode(resolveInitialUiMode(savedMode));
      const savedCollapsed = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (savedCollapsed === "1") setIsSidebarCollapsed(true);
    } catch {
      setUiMode("new");
    }
  }, []);

  const handleChangeUiMode = useCallback((nextMode: UiMode) => {
    setUiMode(nextMode);
    setIsMoreMenuOpen(false);
    setIsMobileDrawerOpen(false);
    try {
      window.localStorage.setItem(UI_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const handleToggleSidebarCollapse = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleToggleCustomerMode = useCallback(() => {
    setIsMoreMenuOpen(false);
    setIsSyncMenuOpen(false);
    setIsMobileDrawerOpen(false);
    setCustomerMode((prev) => {
      const next = !prev;
      if (next) {
        setActiveTab((curr) =>
          curr === "PRICELIST" ||
          curr === "HISTORY" ||
          curr === "READY_ETP" ||
          curr === "COMPLETED_ETP"
            ? "CHECK_PRICE"
            : curr
        );
      }
      return next;
    });
  }, []);
  const handleFocusedDeviceChange = useCallback((ctx: FocusedDeviceContext | null) => {
    setFocusedDeviceContext((prev) => {
      if (!ctx && !prev) return prev;
      if (
        ctx &&
        prev &&
        prev.lob === ctx.lob &&
        prev.model === ctx.model &&
        prev.sku === ctx.sku
      ) {
        return prev;
      }
      return ctx;
    });
  }, []);
  const [notice, setNotice] = useState<{ type: "ok" | "warn" | "error"; text: string } | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>({
    connected: true,
    storageBackend: null,
    lastSyncError: null,
    lastSyncedAt: null,
  });
  const syncStatusRef = useRef<SyncStatusInfo>(syncStatus);
  useEffect(() => {
    syncStatusRef.current = syncStatus;
  }, [syncStatus]);
  const [storeOpsHydrated, setStoreOpsHydrated] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [hasStaleSheetsData, setHasStaleSheetsData] = useState<boolean>(false);
  const [isRetryingSync, setIsRetryingSync] = useState<boolean>(false);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [authRetrying, setAuthRetrying] = useState(false);
  const [authUser, setAuthUser] = useState<StaffSessionUser | null>(null);
  const requestSessionVerificationRef = useRef<(confirmEod?:boolean)=>void>(()=>{});
  const stopSessionVerificationRef = useRef<()=>void>(()=>{});
  // The first view of each authenticated session is POS on desktop and mobile.
  // Mode switches within that same session do not affect the cart.
  useEffect(()=>{
    if(!posAvailable||!authUser)return;
    const session=authUser.nik+":"+authUser.issuedAt;
    if(layoutSessionRef.current===session)return;
    const previous=layoutSessionRef.current;
    if(previous&&previous!==session){
      quickItemsRef.current=[];setQuickItems([]);quickIdRef.current="";setQuickPending(false);
      setQuickStaff("");setQuickMember("");setQuickOpen(false);setQuickSimulation(false);setWorkspaceHoldId(null);setSavedHoldPendingId(null);resetQuickPayment();setQuickError("");setQuickReceipt("");
    }
    layoutSessionRef.current=session;
    let storedSession:string|null=null,storedLayout:string|null=null;
    try{storedSession=sessionStorage.getItem("digichoice-layout-session-v2");storedLayout=sessionStorage.getItem("digichoice-layout-session-v2-layout");}catch{}
    const usePos=shouldDefaultToPosForAuthSession(storedSession,session,storedLayout);
    setMobilePos(usePos);
    try{sessionStorage.setItem("digichoice-layout-session-v2",session);sessionStorage.setItem("digichoice-layout-session-v2-layout",usePos?"pos":"classic")}catch{}
  },[posAvailable,authUser?.nik,authUser?.issuedAt]);

  const [authExpiredNotice, setAuthExpiredNotice] = useState<boolean>(false);
  const pendingPosKey = "digichoice-pos-pending-intent-v1";
  useEffect(()=>{
    if(demoMode||!posAvailable||!authUser)return;
    try{
      const raw=sessionStorage.getItem(pendingPosKey);
      if(!raw)return;
      const saved=JSON.parse(raw);
      if(saved.nik!==authUser.nik||saved.operationalDate!==getOperationalDateParts().dateKey){sessionStorage.removeItem(pendingPosKey);return;}
      if(!saved.id||!Array.isArray(saved.items)||!saved.items.length)return;
      const payment=normalizePosPayment(saved.paymentConfig);
      if("error" in payment)return;
      quickPaymentRef.current=payment.config;setQuickPayment(payment.config);quickPendingSendRef.current=saved.send!==false;
      quickIdRef.current=saved.id;quickItemsRef.current=saved.items;setQuickItems(saved.items);setQuickStaff(saved.staffName);setQuickMember(saved.memberMapPhone);setQuickPending(true);setQuickError("Ada transaksi yang belum dikonfirmasi. Cek & kirim ulang transaksi yang sama.");
    }catch{}
  },[demoMode,posAvailable,authUser?.nik]);

  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryEntry[]>([
    ...DEFAULT_STAFF_DIRECTORY,
  ]);

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === "dark") {
        setDarkMode(true);
      } else if (savedTheme === "light") {
        setDarkMode(false);
      }
    } catch {
      // default Light Mode
    }
  }, []);

  const handleToggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (demoMode) {setAuthChecked(true);return;}
    let active = true, checking = false, checkingEod = false, confirmNextEod = false;
    let currentUser:StaffSessionUser|null=null;
    let retryTimer:ReturnType<typeof setTimeout>|undefined;
    let controller:AbortController|undefined;
    let attempt=0, lastCheckedAt=0;
    // This hint only determines whether to double-check a missing cookie;
    // it never grants authentication or displays protected content.
    let hadSessionHint=false;
    try{hadSessionHint=Boolean(localStorage.getItem(STAFF_SESSION_STORAGE_KEY));}catch{}
    const verifySession=async(confirmEod=false)=>{
      if(!active)return;
      if(checking){if(confirmEod&&!checkingEod)confirmNextEod=true;return;}
      confirmNextEod ||= confirmEod;
      if(retryTimer)clearTimeout(retryTimer);
      checking=true;
      const checkEod=confirmNextEod; confirmNextEod=false;checkingEod=checkEod;
      const read=async(confirmation=false):Promise<SessionVerificationResult>=>{
        if(!active)return {kind:"unavailable"};
        const request=new AbortController();controller=request;
        const timeout=setTimeout(()=>request.abort(),checkEod?45_000:15_000);
        try {
          const params=new URLSearchParams();
          if(checkEod)params.set("confirmEod","1");
          if(confirmation)params.set("confirmRejection","1");
          const response=await fetch("/api/auth/session"+(params.toString()?"?"+params.toString():""),{cache:"no-store",credentials:"same-origin",signal:request.signal});
          return classifySessionVerification(response.status,await response.json());
        }catch{return {kind:"unavailable"};}
        finally{clearTimeout(timeout);}
      };
      const result=await confirmSessionVerification(read,!!currentUser||hadSessionHint);
      checking=false;checkingEod=false;
      if(!active)return;
      lastCheckedAt=Date.now();
      if(result.kind==="unavailable"){
        setAuthRetrying(true);
        // Preserve already verified UI/cart. The server still rejects protected
        // writes if it cannot authenticate; never trust cached identity on a fresh page.
        retryTimer=setTimeout(()=>void verifySession(checkEod),Math.min(30_000,2_000*2**Math.min(attempt++,4)));
        return;
      }
      attempt=0;setAuthRetrying(false);
      if(result.kind==="authenticated"){
        if(currentUser&&currentUser.nik!==result.user.nik){
          // A different account in this browser profile must not inherit a cart.
          // Never erase a newer cookie from another tab.
          active=false;currentUser=null;saveCachedStaffSession(null);setAuthUser(null);setAuthExpiredNotice(true);return;
        }
        if(!currentUser||JSON.stringify(currentUser)!==JSON.stringify(result.user)){
          currentUser=result.user;setAuthUser(result.user);saveCachedStaffSession(result.user);
        }
        hadSessionHint=true;setAuthExpiredNotice(false);
      }else{
        active=false;currentUser=null;saveCachedStaffSession(null);setAuthUser(null);setAuthExpiredNotice(result.expired);
      }
      setAuthChecked(true);
      if(active&&confirmNextEod)void verifySession(true);
    };
    requestSessionVerificationRef.current=(confirmEod=false)=>void verifySession(confirmEod);
    const stop=()=>{active=false;controller?.abort();if(retryTimer)clearTimeout(retryTimer);};
    stopSessionVerificationRef.current=stop;
    const onVisible=()=>{
      if(active&&currentUser&&document.visibilityState!=="hidden"&&Date.now()-lastCheckedAt>=15_000)void verifySession();
    };
    const timer=setInterval(()=>{if(active&&currentUser&&document.visibilityState!=="hidden")void verifySession();},300_000);
    window.addEventListener("focus",onVisible);
    window.addEventListener("online",onVisible);
    document.addEventListener("visibilitychange",onVisible);
    void verifySession();
    return ()=>{
      stop();clearInterval(timer);
      window.removeEventListener("focus",onVisible);
      window.removeEventListener("online",onVisible);
      document.removeEventListener("visibilitychange",onVisible);
      requestSessionVerificationRef.current=()=>{};
      stopSessionVerificationRef.current=()=>{};
    };
  },[demoMode]);

  useEffect(() => {
    if (!pendingRevertFinishBatch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPendingRevertFinishBatch(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingRevertFinishBatch]);

  const handleLogout = useCallback(async () => {
    if(quickIdRef.current||quickItemsRef.current.length||savedHoldPendingId){setQuickError("Keranjang masih aktif. Selesaikan atau kosongkan keranjang sebelum keluar.");return;}
    try {
      if (!demoMode) {
        const response=await fetch("/api/auth/logout",{method:"POST",cache:"no-store",credentials:"same-origin"});
        if(!response.ok || (await response.json()).authenticated!==false)throw new Error("Logout unavailable");
      }
    } catch {
      setNotice({type:"warn",text:"Belum berhasil keluar dari akun. Coba lagi setelah koneksi pulih."});return;
    }
    stopSessionVerificationRef.current();saveCachedStaffSession(null);
    try{sessionStorage.removeItem("digichoice-layout-session-v2");sessionStorage.removeItem("digichoice-layout-session-v2-layout")}catch{}
    layoutSessionRef.current="";setWorkspaceHoldId(null);setQuickSimulation(false);setQuickStaff("");setQuickMember("");resetQuickPayment();setMobilePos(true);
    setAuthUser(null);
    setAuthExpiredNotice(false);
  }, [demoMode,savedHoldPendingId]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(t);
  }, [notice]);

  const report = (label: string, input: number, output: number): boolean => {
    if (output === 0) {
      setNotice({
        type: "warn",
        text: `${label}: 0 dari ${input} baris valid. Upload DIBATALKAN, data sebelumnya dipertahankan. Cek nama kolom dan format harga.`,
      });
      return false;
    }
    setNotice({
      type: output < input ? "warn" : "ok",
      text: `${label}: ${output} dari ${input} baris diterapkan.${
        output < input ? ` ${input - output} baris dilewati (SKU/harga tidak valid).` : ""
      }`,
    });
    return true;
  };

  // Master Data States (live from server/Sheets only — no silent seed fallbacks)
  const [devices, setDevices] = useState<MasterDevice[]>([]);
  const [accessories, setAccessories] = useState<AccessoryItem[]>([]);
  const [masterVas, setMasterVas] = useState<MasterVasItem[]>([]);
  const [catalogQuarantine,setCatalogQuarantine]=useState<CatalogQuarantine|undefined>();
  const quarantineRef=useRef<CatalogQuarantine|undefined>(undefined);
  const [catalogVerified,setCatalogVerified]=useState(false);
  const applyCatalogQuarantine=(q:CatalogQuarantine|undefined)=>{quarantineRef.current=q;setCatalogQuarantine(q);};
  const [ccBnplTable, setCcBnplTable] = useState<PromoCcBnplTable | undefined>(undefined);
  const [produkFokus, setProdukFokus] = useState<string[]>([]);

  const [verifiedBestSeller, setVerifiedBestSeller] = useState<string[] | null>(null);
  const effectiveBestSeller = process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT !== "production"
    ? previewBestSeller : verifiedBestSeller ?? produkFokus;
  useEffect(() => {
    setVerifiedBestSeller(null);
    if (!authUser || demoMode || process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT !== "production") return;
    let cancelled=false, inflight=false, lastAttempt=0;
    const refresh=async()=>{
      if(cancelled||inflight||Date.now()-lastAttempt<5*60_000)return;
      if(document.visibilityState==="hidden"||!navigator.onLine)return;
      lastAttempt=Date.now();inflight=true;
      try {
        const res=await fetch("/api/best-seller",{cache:"no-store",signal:AbortSignal.timeout(15000)});
        const payload=await res.json();
        if(!cancelled&&res.ok&&payload.ok&&Array.isArray(payload.entries)
          &&payload.entries.every((v:unknown)=>typeof v==="string"&&v.startsWith("ACCESSORY_BRAND:")))
          setVerifiedBestSeller(payload.entries);
      }catch{}finally{inflight=false;}
    };
    void refresh();
    const timer=setInterval(refresh,5*60_000);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return()=>{cancelled=true;clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
  }, [authUser?.nik, demoMode]);

  const [qoalaTiers, setQoalaTiers] = useState<LiveQoalaTier[]>([]);
  const [bankPromos, setBankPromos] = useState<BankPromo[]>([]);
  const [bnplProviders, setBnplProviders] = useState<BnplProvider[]>([]);
  const [tradeInDevices, setTradeInDevices] = useState<TradeInDevice[]>([]);
  const [lobDevices, setLobDevices] = useState<LobDevice[]>([]);

  const latestMasterRef = useRef<{
    devices: MasterDevice[];
    accessories: AccessoryItem[];
    masterVas: MasterVasItem[];
    catalogQuarantine?:CatalogQuarantine;
    ccBnplTable: PromoCcBnplTable | undefined;
    produkFokus: string[];
    qoalaTiers: LiveQoalaTier[];
    bankPromos: BankPromo[];
    bnplProviders: BnplProvider[];
    tradeInDevices: TradeInDevice[];
    lobDevices: LobDevice[];
  }>({
    devices: [],
    accessories: [],
    masterVas: [],
    ccBnplTable: undefined,
    produkFokus: [],
    qoalaTiers: [],
    bankPromos: [],
    bnplProviders: [],
    tradeInDevices: [],
    lobDevices: [],
  });

  useEffect(() => {
    latestMasterRef.current = {
      devices,
      accessories,
      masterVas,
      catalogQuarantine,
      ccBnplTable,
      produkFokus,
      qoalaTiers,
      bankPromos,
      bnplProviders,
      tradeInDevices,
      lobDevices,
    };
  }, [
    devices,
    accessories,
    masterVas,
    catalogQuarantine,
    ccBnplTable,
    produkFokus,
    qoalaTiers,
    bankPromos,
    bnplProviders,
    tradeInDevices,
    lobDevices,
  ]);

  // Shared Store Operational States (Real-time synced across devices via /ws/sync + /api/store-ops)
  const [dailyOps, setDailyOps] = useState<DailyOpsState>(INITIAL_DAILY_OPS);
  const [sohItems, setSohItems] = useState<SohItem[]>([]);
  const [sohExplicitlyCleared, setSohExplicitlyCleared] = useState<boolean>(false);
  const [sohDeductionLogs, setSohDeductionLogs] = useState<SohDeductionLog[]>([]);
  const [activePromos, setActivePromos] = useState<ActivePromoRule[]>([]);
  const [activityHistory, setActivityHistory] = useState<ActivityHistoryEntry[]>([]);
  const [staffPresets, setStaffPresets] = useState<string[]>([...STAFF_PRESETS]);
  const [wibMinuteTick, setWibMinuteTick] = useState<number>(() => Date.now());

  const [isExecutingBod, setIsExecutingBod] = useState<boolean>(false);
  const [bodFeedback,setBodFeedback]=useState<BodFeedback|null>(null);
  const bodInFlightRef=useRef(false);
  const bodNeedsVerificationRef=useRef(false);

  const dailyOpsRef = useRef<DailyOpsState>(INITIAL_DAILY_OPS);

  useEffect(()=>{
    if(!authUser||demoMode)return;
    // Local clock or cached EOD is a signal, never authority to clear a cookie.
    // Keep checkout state until a fresh server read confirms revocation.
    const check=()=>{
      if(!isSessionValidForDate(authUser,new Date())||isSessionInvalidatedByEod(authUser,dailyOpsRef.current,new Date())){
        requestSessionVerificationRef.current(true);
      }
    };
    check();
    const timer=setInterval(check,30_000);
    return ()=>clearInterval(timer);
  },[authUser,dailyOps.lastEodDate,dailyOps.lastEodAt,demoMode]);
  const sohStateRef = useRef<{
    items: SohItem[];
    explicitlyCleared: boolean;
    deductionLogs: SohDeductionLog[];
  }>({
    items: [],
    explicitlyCleared: false,
    deductionLogs: [],
  });
  const activePromosRef = useRef<{
    items: ActivePromoRule[];
    explicitlyCleared: boolean;
  }>({
    items: [],
    explicitlyCleared: false,
  });
  const activityHistoryRef = useRef<ActivityHistoryEntry[]>([]);
  const staffPresetsRef = useRef<string[]>([...STAFF_PRESETS]);
  const hasHydratedStoreOpsRef = useRef<boolean>(false);
  const lastMasterRevisionRef = useRef<number>(0);
  const syncFromGoogleSheetsRef = useRef<
    ((showFeedback?: boolean, mode?: SheetSyncMode) => Promise<void>) | null
  >(null);
  const storeOpsCursorRef = useRef<StoreOpsVersionCursor | null>(null);

  // Multi-Staff Batch Cart State
  const [batchState, setBatchState] = useState<BatchCartState>(EMPTY_BATCH_CART_STATE);
  const batchStateRef = useRef<BatchCartState>(EMPTY_BATCH_CART_STATE);
  const savedPosHold=selectedPosHold(batchState.batches,workspaceHoldId,quickItems.length>0||quickPending);
  const savedHoldPending=Boolean(savedPosHold&&savedHoldPendingId===savedPosHold.id);
  useEffect(()=>{
    if(!savedHoldPendingId)return;
    const confirmed=batchState.batches.find(b=>b.id===savedHoldPendingId);
    if(confirmed&&(isBatchInEtpQueue(confirmed.status)||confirmed.status==="etp_completed")){
      setSavedHoldPendingId(null);setWorkspaceHoldId(null);setQuickSimulation(false);setActiveTab("CHECK_PRICE");setQuickError("");setQuickReceipt(`Antrean #${confirmed.batchNumber} sudah masuk ke kasir.`);
    }
  },[batchState.batches,savedHoldPendingId]);
  const nextPosBatchNumber=nextPreviewBatchNumber(batchState);
  const displayedPosBatchNumber=savedPosHold?.batchNumber??((storeOpsHydrated||demoMode)?nextPosBatchNumber:null);

  const batchSyncGuardRef = useRef<BatchSyncGuardState>(INITIAL_BATCH_SYNC_GUARD_STATE);
  const batchSyncDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyBatchIdsRef = useRef<Set<string>>(new Set());
  const etpRequestRef = useRef(false);
  const etpCompletingRef = useRef(false);
  const etpTimerRef = useRef<ReturnType<typeof setTimeout>|null>(null);
  type PendingCheck = EtpCheckChange & {seq:number};
  const etpPendingRef = useRef(new Map<string, Map<string,PendingCheck>>());
  const etpSeqRef=useRef(0);
  const etpSessionRef=useRef("");
  const etpSession=authUser?authUser.nik+":"+authUser.issuedAt:"";
  const [etpOverlay,setEtpOverlay]=useState(new Map<string,PendingCheck[]>());
  const [etpBusy, setEtpBusy] = useState(false);
  const [etpCompleting,setEtpCompleting]=useState(false);
  const [etpError, setEtpError] = useState("");
  const refreshEtpOverlay=()=>{
    setEtpOverlay(new Map([...etpPendingRef.current].map(([id,items])=>[id,[...items.values()]])));
    setEtpBusy(etpRequestRef.current||etpPendingRef.current.size>0||etpCompletingRef.current);
  };
  useEffect(()=>{
    etpSessionRef.current=etpSession;
    etpPendingRef.current.clear();etpRequestRef.current=false;etpCompletingRef.current=false;
    setEtpOverlay(new Map());setEtpBusy(false);setEtpCompleting(false);setEtpError("");
    return ()=>{etpSessionRef.current="";if(etpTimerRef.current){clearTimeout(etpTimerRef.current);etpTimerRef.current=null;}etpPendingRef.current.clear();};
  },[etpSession]);
  useEffect(()=>{
    if(!etpBusy)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[etpBusy]);
  // Presentation only: pending checkmarks never reach the canonical cache or stock state.
  const visibleEtpBatches=useMemo(()=>batchState.batches.map(batch=>{
    const changes=etpOverlay.get(batch.id);
    return changes?applyEtpCheckChanges(batch,changes)?.batch??batch:batch;
  }),[batchState.batches,etpOverlay]);

  const [staffModal, setStaffModal] = useState<{
    open: boolean;
    mode: StaffModalMode;
  }>({ open: false, mode: "new_batch" });
  const pendingItemsRef = useRef<AddableCartItem[]>([]);
  const [pendingQueue, setPendingQueue] = useState<AddableCartItem[]>([]);

  const persistStoreOpsLocalCache = useCallback((snapshot: SharedStoreOpsPayload) => {
    try {
      window.localStorage.setItem(STORE_OPS_LOCAL_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore quota errors
    }
  }, []);

  const buildLocalSnapshotPayload = useCallback(
    (overrides?: Partial<SharedStoreOpsPayload>): SharedStoreOpsPayload => ({
      version: Math.max(1, overrides?.version ?? storeOpsCursorRef.current?.version ?? 1),
      revisionEpoch: overrides?.revisionEpoch ?? storeOpsCursorRef.current?.revisionEpoch,
      batches: overrides?.batches ?? batchStateRef.current.batches,
      nextBatchNumber: overrides?.nextBatchNumber ?? batchStateRef.current.nextBatchNumber,
      dailyOps: overrides?.dailyOps ?? dailyOpsRef.current,
      activityHistory: overrides?.activityHistory ?? activityHistoryRef.current,
      sohItems: overrides?.sohItems ?? sohStateRef.current.items,
      sohDeductionLogs: overrides?.sohDeductionLogs ?? sohStateRef.current.deductionLogs,
      activePromos: overrides?.activePromos ?? activePromosRef.current.items,
      staffPresets: overrides?.staffPresets ?? staffPresetsRef.current,
      sohExplicitlyCleared:
        overrides?.sohExplicitlyCleared ?? sohStateRef.current.explicitlyCleared,
      promoExplicitlyCleared:
        overrides?.promoExplicitlyCleared ?? activePromosRef.current.explicitlyCleared,
      masterRevision: overrides?.masterRevision ?? lastMasterRevisionRef.current,
      updatedAt: new Date().toISOString(),
    }),
    []
  );

  const applyServerStoreOpsState = useCallback(
    (
      state: SharedStoreOpsPayload,
      options?: {
        fromRemoteSync?: boolean;
        skipBatches?: boolean;
        isLocalCache?: boolean;
        onlyActivePromos?: boolean;
        allowEmptyBatches?: boolean;
      }
    ) => {
      if (options?.onlyActivePromos) {
        const nextPromos = Array.isArray(state.activePromos) ? state.activePromos : [];
        activePromosRef.current = {
          items: nextPromos,
          explicitlyCleared: Boolean(state.promoExplicitlyCleared),
        };
        setActivePromos(nextPromos);
        persistStoreOpsLocalCache(
          buildLocalSnapshotPayload({
            activePromos: nextPromos,
            promoExplicitlyCleared: Boolean(state.promoExplicitlyCleared),
          })
        );
        return;
      }

      const prevCursor = storeOpsCursorRef.current;
      const incomingCursor: StoreOpsVersionCursor = {
        version: Number(state.version || 0),
        updatedAt: String(state.updatedAt || ""),
        revisionEpoch: state.revisionEpoch,
      };

      // Monotonicity guard for ALL non-cache updates (remote polls, WS frames, and API responses)
      if (
        !options?.isLocalCache &&
        !shouldApplyRemoteStoreOpsVersion(prevCursor, incomingCursor)
      ) {
        return;
      }

      if (!options?.isLocalCache) {
        hasHydratedStoreOpsRef.current = true;
        setStoreOpsHydrated(true);
      }

      if (options?.isLocalCache && hasHydratedStoreOpsRef.current) {
        return;
      }

      storeOpsCursorRef.current = incomingCursor;

      if (!options?.fromRemoteSync) {
        lastMasterRevisionRef.current = Math.max(
          lastMasterRevisionRef.current,
          Number(state.masterRevision || 0)
        );
      }

      const incomingDailyOps = state.dailyOps || INITIAL_DAILY_OPS;
      const prevDailyOps = dailyOpsRef.current;
      const blockDailyOpsCacheOverwrite = shouldIgnoreLocalCacheDailyOps({
        isLocalCache: options?.isLocalCache,
        serverHasHydrated: hasHydratedStoreOpsRef.current,
        currentBodCompletedDate: prevDailyOps.bodCompletedDate,
        incomingBodCompletedDate: incomingDailyOps.bodCompletedDate,
      });
      const resolvedDailyOps = blockDailyOpsCacheOverwrite ? prevDailyOps : incomingDailyOps;
      const hasNewerEod = Boolean(
        !blockDailyOpsCacheOverwrite &&
          resolvedDailyOps.lastEodAt &&
          (!prevDailyOps.lastEodAt || resolvedDailyOps.lastEodAt > prevDailyOps.lastEodAt) &&
          (!resolvedDailyOps.bodStartedAt ||
            resolvedDailyOps.lastEodAt >= resolvedDailyOps.bodStartedAt)
      );
      dailyOpsRef.current = resolvedDailyOps;

      // Protect populated SOH against accidental empty overwrite unless explicitly cleared
      const incomingSoh = Array.isArray(state.sohItems) ? state.sohItems : [];
      const preserveExistingSoh =
        incomingSoh.length === 0 &&
        sohStateRef.current.items.length > 0 &&
        !state.sohExplicitlyCleared;

      sohStateRef.current = preserveExistingSoh
        ? {
            items: sohStateRef.current.items,
            explicitlyCleared: false,
            deductionLogs: sohStateRef.current.deductionLogs,
          }
        : {
            items: incomingSoh,
            explicitlyCleared: Boolean(state.sohExplicitlyCleared),
            deductionLogs: Array.isArray(state.sohDeductionLogs)
              ? state.sohDeductionLogs
              : [],
          };

      activePromosRef.current = {
        items: Array.isArray(state.activePromos) ? state.activePromos : [],
        explicitlyCleared: Boolean(state.promoExplicitlyCleared),
      };

      // Activity history is append-only; never wipe populated history with empty []
      const incomingHistory = Array.isArray(state.activityHistory)
        ? state.activityHistory
        : [];
      if (incomingHistory.length > 0 || activityHistoryRef.current.length === 0) {
        activityHistoryRef.current = incomingHistory;
      }

      if (Array.isArray(state.staffPresets) && state.staffPresets.length > 0) {
        staffPresetsRef.current = state.staffPresets;
        setStaffPresets(state.staffPresets);
      }

      setDailyOps(dailyOpsRef.current);
      setSohItems(sohStateRef.current.items);
      setSohExplicitlyCleared(sohStateRef.current.explicitlyCleared);
      setSohDeductionLogs(sohStateRef.current.deductionLogs);
      setActivePromos(activePromosRef.current.items);
      setActivityHistory(activityHistoryRef.current);

      const incomingBatches = Array.isArray(state.batches) ? state.batches : [];
      const prevVersion = prevCursor?.version ?? 0;
      const blockEmptyBatchWipe =
        incomingBatches.length === 0 &&
        batchStateRef.current.batches.length > 0 &&
        !hasNewerEod &&
        !options?.allowEmptyBatches &&
        (!options?.fromRemoteSync ||
          incomingCursor.version <= prevVersion ||
          !resolvedDailyOps.bodCompletedDate);

      const shouldApplyBatches =
        !options?.skipBatches &&
        !blockEmptyBatchWipe &&
        (!options?.fromRemoteSync ||
          shouldApplyRemoteBatchState(batchSyncGuardRef.current, Date.now()));

      let activeBatches = batchStateRef.current.batches;
      let activeNextBatchNumber = batchStateRef.current.nextBatchNumber;

      if (shouldApplyBatches) {
        let sessionActive: string | null = null;
        try {
          sessionActive =
            batchStateRef.current.activeBatchId ||
            window.sessionStorage.getItem(ACTIVE_BATCH_SESSION_KEY);
        } catch {}

        const normalized = normalizeStoredBatchState({
          batches: incomingBatches,
          nextBatchNumber: state.nextBatchNumber || 1,
          activeBatchId: sessionActive,
        });
        batchStateRef.current = normalized;
        setBatchState(normalized);
        activeBatches = normalized.batches;
        activeNextBatchNumber = normalized.nextBatchNumber;

        try {
          window.localStorage.setItem(
            BATCH_STORAGE_KEY,
            JSON.stringify({
              batches: normalized.batches,
              nextBatchNumber: normalized.nextBatchNumber,
            })
          );
          if (normalized.activeBatchId) {
            window.sessionStorage.setItem(ACTIVE_BATCH_SESSION_KEY, normalized.activeBatchId);
          } else {
            window.sessionStorage.removeItem(ACTIVE_BATCH_SESSION_KEY);
          }
        } catch {}
      }

      persistStoreOpsLocalCache({
        ...state,
        sohItems: sohStateRef.current.items,
        sohDeductionLogs: sohStateRef.current.deductionLogs,
        sohExplicitlyCleared: sohStateRef.current.explicitlyCleared,
        activityHistory: activityHistoryRef.current,
        batches: activeBatches,
        nextBatchNumber: activeNextBatchNumber,
      });
    },
    [buildLocalSnapshotPayload, persistStoreOpsLocalCache]
  );

  const persistMaster = useCallback(
    async (
      next: {
        devices?: MasterDevice[];
        accessories?: AccessoryItem[];
        masterVas?: MasterVasItem[];
        catalogQuarantine?:CatalogQuarantine;
        ccBnplTable?: PromoCcBnplTable;
        produkFokus?: string[];
        qoalaTiers?: LiveQoalaTier[];
        bankPromos?: BankPromo[];
        bnplProviders?: BnplProvider[];
        tradeInDevices?: TradeInDevice[];
        lobDevices?: LobDevice[];
      },
      publishToServer = true
    ) => {
      const merged = {
        ...latestMasterRef.current,
        ...next,
        schemaVersion: MASTER_CACHE_SCHEMA_VERSION,
      };
      if (publishToServer) {
        const res = await publishSyncedMasterBundle(merged);
          if (res.ok && res.state && !res.syncError) {
            lastMasterRevisionRef.current = Math.max(
              lastMasterRevisionRef.current,
              Number(res.state.masterRevision || 0)
            );
            applyServerStoreOpsState(res.state, { skipBatches: true });
            setSyncStatus((prev) => ({
              ...prev,
              connected: true,
              storageBackend: res.storageBackend ?? prev.storageBackend,
              lastSyncError: null,
              lastSyncedAt: res.serverNowIso || new Date().toISOString(),
            }));
          } else {
            const errMsg = res.error || "Gagal menyimpan Master Database ke server.";
            setSyncStatus((prev) => ({
              ...prev,
              connected: false,
              storageBackend: res.storageBackend ?? prev.storageBackend,
              lastSyncError: errMsg,
            }));
            setNotice({
              type: "error",
              text: `Sinkronisasi Master Database ke server gagal: ${errMsg}`,
            });
            return false;
          }
      }
      latestMasterRef.current = merged;
      void saveMasterBundleIdb(merged);
      try {window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));} catch {}
      return true;
    },
    [applyServerStoreOpsState]
  );

  const flushBatchSyncToServer = useCallback(
    (explicitAction?: () => Promise<import("@/lib/realtimeSyncClient").SyncActionResponse>) => {
      if (batchSyncDebounceTimerRef.current) {
        clearTimeout(batchSyncDebounceTimerRef.current);
        batchSyncDebounceTimerRef.current = null;
      }
      const snapshot = batchStateRef.current;
      const dirtyIds = Array.from(dirtyBatchIdsRef.current);
      dirtyBatchIdsRef.current.clear();

      if (!explicitAction && dirtyIds.length === 0) {
        return;
      }

      const begun = beginBatchSyncRequest(batchSyncGuardRef.current);
      batchSyncGuardRef.current = begun.nextState;
      const reqSeq = begun.requestSeq;

      persistStoreOpsLocalCache(
        buildLocalSnapshotPayload({
          batches: snapshot.batches,
          nextBatchNumber: snapshot.nextBatchNumber,
        })
      );

      const runner = async () => {
        if (explicitAction) {
          return explicitAction();
        }
        let lastRes: import("@/lib/realtimeSyncClient").SyncActionResponse = {
          ok: true,
        };
        for (const id of dirtyIds) {
          const batchToSync = snapshot.batches.find((b) => b.id === id);
          if (!batchToSync) continue;
          lastRes = await storeOpsApi.upsertBatch(batchToSync, snapshot.nextBatchNumber);
          if (!lastRes.ok || lastRes.syncError) {
            return lastRes;
          }
        }
        return lastRes;
      };

      void runner().then((res) => {
        const finished = finishBatchSyncRequest(batchSyncGuardRef.current, reqSeq);
        batchSyncGuardRef.current = finished.nextState;

        if (res.ok && res.state && !res.syncError) {
          applyServerStoreOpsState(res.state, {
            skipBatches: !finished.shouldApplyResponse,
            allowEmptyBatches: finished.shouldApplyResponse,
          });
          setSyncStatus((prev) => ({
            ...prev,
            connected: true,
            storageBackend: res.storageBackend ?? prev.storageBackend,
            lastSyncError: null,
            lastSyncedAt: res.serverNowIso || new Date().toISOString(),
          }));
          return;
        }
        if (!res.ok) {
          const errMsg = res.error || "Gagal menyinkronkan keranjang ke server.";
          setSyncStatus((prev) => ({
            ...prev,
            connected: res.statusCode === 409 ? prev.connected : false,
            storageBackend: res.storageBackend ?? prev.storageBackend,
            lastSyncError: res.statusCode === 409 ? prev.lastSyncError : errMsg,
          }));
          setNotice({ type: "error", text: errMsg });
        }
      });
    },
    [applyServerStoreOpsState, buildLocalSnapshotPayload, persistStoreOpsLocalCache]
  );

  const updateBatchState = useCallback(
    (
      updater: (prev: BatchCartState) => BatchCartState,
      syncToServer = true,
      debounceMs = 0,
      customServerAction?: () => Promise<import("@/lib/realtimeSyncClient").SyncActionResponse>
    ) => {
      const prev = batchStateRef.current;
      const next = updater(prev);
      batchStateRef.current = next;
      setBatchState(next);
      try {
        window.localStorage.setItem(
          BATCH_STORAGE_KEY,
          JSON.stringify({
            batches: next.batches,
            nextBatchNumber: next.nextBatchNumber,
          })
        );
        if (next.activeBatchId) {
          window.sessionStorage.setItem(ACTIVE_BATCH_SESSION_KEY, next.activeBatchId);
        } else {
          window.sessionStorage.removeItem(ACTIVE_BATCH_SESSION_KEY);
        }
      } catch {}

      if (!syncToServer) return;

      if (!customServerAction) {
        const prevById = new Map(prev.batches.map((b) => [b.id, b]));
        for (const batch of next.batches) {
          if (prevById.get(batch.id) !== batch) {
            dirtyBatchIdsRef.current.add(batch.id);
          }
        }
      }

      batchSyncGuardRef.current = recordLocalBatchMutation(
        batchSyncGuardRef.current,
        Date.now(),
        { debounced: debounceMs > 0 }
      );

      if (batchSyncDebounceTimerRef.current) {
        clearTimeout(batchSyncDebounceTimerRef.current);
        batchSyncDebounceTimerRef.current = null;
      }

      if (debounceMs > 0) {
        batchSyncDebounceTimerRef.current = setTimeout(() => {
          flushBatchSyncToServer(customServerAction);
        }, debounceMs);
      } else {
        flushBatchSyncToServer(customServerAction);
      }
    },
    [flushBatchSyncToServer]
  );

  // Real-Time Store Ops Subscription (/ws/sync + HTTP snapshot fallback + localStorage cache)
  useEffect(() => {
    try {
      const cachedRaw = demoMode ? null : window.localStorage.getItem(STORE_OPS_LOCAL_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as SharedStoreOpsPayload;
        if (cached && typeof cached === "object") {
          applyServerStoreOpsState(cached, { isLocalCache: true });
        }
      }
    } catch {
      // ignore corrupted local cache
    }

    if (!authUser) {
      setRealtimeUnauthorizedHandler(null);
      return;
    }

    const updateOnlineState = () => {
      setIsOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    };
    updateOnlineState();
    window.addEventListener("online", updateOnlineState);
    window.addEventListener("offline", updateOnlineState);

    // A 401 from any sync request, especially a delayed response from an old
    // request, is not authority to clear the current browser session.
    const handleUnauthorized = () => requestSessionVerificationRef.current(true);

    setRealtimeUnauthorizedHandler(handleUnauthorized);

    // Revision push is fast, while periodic version checks recover a missed notification
    // or a transient failed catalog fetch. They never publish browser-local data.
    let masterPulling=false,disposed=false,appliedSharedVersion=0,lastMasterPollAt=0;
    const pullSharedMaster=(incomingRevision:number,force=false)=>{
      if(masterPulling||disposed||(!force&&incomingRevision<=lastMasterRevisionRef.current))return;
      masterPulling=true;
      void fetchSyncedMasterBundle(force&&appliedSharedVersion>0?appliedSharedVersion:undefined).then(remoteBundle=>{
        if(disposed||!remoteBundle||typeof remoteBundle!=="object")return;
        const sharedVersion=Number(remoteBundle.sharedMasterVersion||0);
        if(sharedVersion>0&&sharedVersion<appliedSharedVersion)return;
        if(!force&&incomingRevision<lastMasterRevisionRef.current&&sharedVersion<=appliedSharedVersion)return;
        if(sharedVersion>0)appliedSharedVersion=sharedVersion;
        lastMasterRevisionRef.current=Math.max(lastMasterRevisionRef.current,incomingRevision);
            const rawObj = remoteBundle as Record<string, unknown>;
            const parsed = normalizeMasterBundle(remoteBundle);
            const appliedPatch: Parameters<typeof persistMaster>[0] = {catalogQuarantine:parsed.catalogQuarantine};
            applyCatalogQuarantine(parsed.catalogQuarantine);setCatalogVerified(true);

            if (Array.isArray(parsed.devices) && parsed.devices.length > 0) {
              setDevices(parsed.devices);
              appliedPatch.devices = parsed.devices;
            }
            if (Array.isArray(parsed.accessories) && parsed.accessories.length > 0) {
              setAccessories(parsed.accessories);
              appliedPatch.accessories = parsed.accessories;
            }
            if ("masterVas" in rawObj && Array.isArray(parsed.masterVas)) {
              setMasterVas(parsed.masterVas);
              appliedPatch.masterVas = parsed.masterVas;
            }
            if (parsed.ccBnplTable && parsed.ccBnplTable.headers.length > 0) {
              setCcBnplTable(parsed.ccBnplTable);
              appliedPatch.ccBnplTable = parsed.ccBnplTable;
            }
            if ("produkFokus" in rawObj && Array.isArray(parsed.produkFokus)) {
              setProdukFokus(parsed.produkFokus);
              appliedPatch.produkFokus = parsed.produkFokus;
            }
            if (Array.isArray(parsed.qoalaTiers) && parsed.qoalaTiers.length > 0) {
              setQoalaTiers(parsed.qoalaTiers as LiveQoalaTier[]);
              appliedPatch.qoalaTiers = parsed.qoalaTiers as LiveQoalaTier[];
            }
            if ("bankPromos" in rawObj && Array.isArray(parsed.bankPromos)) {
              setBankPromos(parsed.bankPromos);
              appliedPatch.bankPromos = parsed.bankPromos;
            }
            if ("bnplProviders" in rawObj && Array.isArray(parsed.bnplProviders)) {
              setBnplProviders(parsed.bnplProviders);
              appliedPatch.bnplProviders = parsed.bnplProviders;
            }
            if (Array.isArray(parsed.tradeInDevices) && parsed.tradeInDevices.length > 0) {
              setTradeInDevices(parsed.tradeInDevices);
              appliedPatch.tradeInDevices = parsed.tradeInDevices;
            }
            if (Array.isArray(parsed.lobDevices) && parsed.lobDevices.length > 0) {
              setLobDevices(parsed.lobDevices);
              appliedPatch.lobDevices = parsed.lobDevices;
            }
            if (Object.keys(appliedPatch).length > 0) {
              // Refresh catalog/cache only; never reprice already submitted or cashier/ETP batches.
              void persistMaster(appliedPatch, false);
            }
      }).catch(()=>{}).finally(()=>{masterPulling=false;});
    };
    const unsubscribe = subscribeStoreOpsRealtime({
      onUnauthorized:handleUnauthorized,
      onSyncStatus:(status)=>{syncStatusRef.current=status;setSyncStatus(status);},
      onMasterRevision:(revision)=>{if(revision>lastMasterRevisionRef.current)pullSharedMaster(revision);},
      onState:(serverState,meta)=>{if(meta)syncStatusRef.current=meta;const revision=Number(serverState.masterRevision||0);applyServerStoreOpsState(serverState,{fromRemoteSync:true});pullSharedMaster(revision);},
    });
    const refreshCatalogWhenVisible=()=>{if(!demoMode&&document.visibilityState==='visible'&&navigator.onLine&&Date.now()-lastMasterPollAt>=15_000){lastMasterPollAt=Date.now();pullSharedMaster(lastMasterRevisionRef.current,true);}};
    const masterVersionTimer=setInterval(refreshCatalogWhenVisible,120_000);
    window.addEventListener('focus',refreshCatalogWhenVisible);
    document.addEventListener('visibilitychange',refreshCatalogWhenVisible);

    // Server GET polling already runs authoritative auto-EOD. Sending a
    // second EOD POST from a stale SPV device can close a new operational day.
    const timer = setInterval(() => setWibMinuteTick(Date.now()),30_000);

    return () => {
      window.removeEventListener("online", updateOnlineState);
      window.removeEventListener("offline", updateOnlineState);
      setRealtimeUnauthorizedHandler(null);
      disposed=true;
      unsubscribe();
      clearInterval(timer);
      clearInterval(masterVersionTimer);
      window.removeEventListener("focus",refreshCatalogWhenVisible);
      document.removeEventListener("visibilitychange",refreshCatalogWhenVisible);
    };
  }, [applyServerStoreOpsState, authUser, demoMode, persistMaster, updateBatchState]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [darkMode]);

  // Fungsi tarik data Google Sheets mendukung Sync Cepat (Operasional) & Sync Penuh (Full Master)
  const syncFromGoogleSheets = useCallback(
    async (showFeedback = false, mode: SheetSyncMode = "full") => {
      if (!authUser) return;
      if (demoMode) {
        const b=normalizeMasterBundle(qaMaster());
        applyCatalogQuarantine(b.catalogQuarantine);setCatalogVerified(true);
        setDevices(b.devices||[]);setAccessories(b.accessories||[]);setQoalaTiers((b.qoalaTiers||[]) as LiveQoalaTier[]);setBankPromos(b.bankPromos||[]);setBnplProviders(b.bnplProviders||[]);setTradeInDevices(b.tradeInDevices||[]);setMasterVas(b.masterVas||[]);
        applyServerStoreOpsState(qaState(),{allowEmptyBatches:true});
        setNotice({type:"ok",text:"Data preview lokal dimuat. Database production tidak disentuh."});return;
      }
      setIsSyncingSheets(true);
      setIsSyncMenuOpen(false);
      setIsMoreMenuOpen(false);
      try {
        if (process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production") {
          const remote = await fetchSyncedMasterBundle();
          if (remote) {
            const parsed=normalizeMasterBundle(remote);
            applyCatalogQuarantine(parsed.catalogQuarantine);setCatalogVerified(true);
            setDevices(parsed.devices);setAccessories(parsed.accessories);setMasterVas(parsed.masterVas);
            setQoalaTiers(parsed.qoalaTiers as LiveQoalaTier[]);setBankPromos(parsed.bankPromos);
            setBnplProviders(parsed.bnplProviders);setTradeInDevices(parsed.tradeInDevices);
            setLobDevices(parsed.lobDevices);setProdukFokus(parsed.produkFokus);
            if(parsed.ccBnplTable)setCcBnplTable(parsed.ccBnplTable);
            await persistMaster(parsed,false);
            if(showFeedback)setNotice({type:"ok",text:"Master bersama terbaru berhasil dimuat."});
            return;
          }
          if (knownSharedMasterBundleVersion() !== 0 || !showFeedback || authUser.role !== "SPV") {
            if(showFeedback)setNotice({type:"warn",text:"Master bersama belum siap. Hubungi SPV; data lama tidak diganti."});
            return;
          }
          // Only a confirmed empty server may be seeded by an explicit SPV full sync.
        }
        let backendLinks: Partial<BackendAppLinksConfig> | null = null;
        try {
          const res = await fetch("/api/app-links", { cache: "no-store" });
          if (res.ok) {
            const payload = (await res.json()) as { ok?: boolean; links?: BackendAppLinksConfig };
            if (payload?.ok && payload.links) {
              backendLinks = payload.links;
            }
          }
        } catch {
          // fallback to static config defaults inside loadAllAscgSheetData
        }
        const sheetData = await loadAllAscgSheetData({
          mode,
          ...(backendLinks?.promoBankSheetUrl !== undefined
            ? { promoBankUrl: backendLinks.promoBankSheetUrl }
            : {}),
          ...(backendLinks?.bnplUsingCustomSheet && backendLinks?.bnplSheetUrl
            ? { bnplUrl: backendLinks.bnplSheetUrl }
            : {}),
        });
        const failedTabCount = (sheetData.tabStatuses || []).filter(
          (s) => s.status === "failed"
        ).length;
        setHasStaleSheetsData(failedTabCount > 0);
        setSheetSyncStatuses(sheetData.tabStatuses || []);
        setLastSyncMode(mode);
        setLastSyncAt(
          new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
        );

        const isFullSync = mode === "full";
        let manualOverrideLocked = false;
        try {
          manualOverrideLocked =
            !showFeedback && window.localStorage.getItem(MANUAL_OVERRIDE_KEY) === "1";
        } catch {}

        const masterUpdates: Parameters<typeof persistMaster>[0] = {};

        if (
          !manualOverrideLocked &&
          isFullSync &&
          Array.isArray(sheetData.masterDevices) &&
          sheetData.masterDevices.length > 0
        ) {
          setDevices(sheetData.masterDevices);
          masterUpdates.devices = sheetData.masterDevices;
        }
        if (
          !manualOverrideLocked &&
          isFullSync &&
          Array.isArray(sheetData.masterAccessories) &&
          sheetData.masterAccessories.length > 0
        ) {
          setAccessories(sheetData.masterAccessories);
          masterUpdates.accessories = sheetData.masterAccessories;
        }
        if (!manualOverrideLocked && isFullSync && Array.isArray(sheetData.masterVas)) {
          setMasterVas(sheetData.masterVas);
          masterUpdates.masterVas = sheetData.masterVas;
        }
        if (sheetData.ccBnplTable && sheetData.ccBnplTable.headers.length > 0) {
          setCcBnplTable(sheetData.ccBnplTable);
          masterUpdates.ccBnplTable = sheetData.ccBnplTable;
        }
        if (Array.isArray(sheetData.produkFokus) && (sheetData.tabStatuses || []).some(t=>t.key==="PRODUK_FOKUS"&&(t.status==="ok"||t.status==="fallback_gid"))) {
          setProdukFokus(sheetData.produkFokus);
          masterUpdates.produkFokus = sheetData.produkFokus;

          // Dalam Sync Cepat, perbarui badge BEST SELLER pada katalog existing tanpa menarik sheet katalog besar
          if (!manualOverrideLocked && !isFullSync) {
            const reflaggedDevices = latestMasterRef.current.devices.map((d) =>
              applyProdukFokusToDevice(d, sheetData.produkFokus)
            );
            const reflaggedAcc = latestMasterRef.current.accessories.map((a) =>
              applyProdukFokusToAccessory(a, sheetData.produkFokus)
            );
            setDevices(reflaggedDevices);
            setAccessories(reflaggedAcc);
            masterUpdates.devices = reflaggedDevices;
            masterUpdates.accessories = reflaggedAcc;
          }
        }
        // Revisi 3: Jika Google Spreadsheet Promo Bank kosong / 0 promo, timpa agar tidak ada promo bank bawaan
        if (!manualOverrideLocked && Array.isArray(sheetData.bankPromos)) {
          setBankPromos(sheetData.bankPromos);
          masterUpdates.bankPromos = sheetData.bankPromos;
        }
        if (!manualOverrideLocked && Array.isArray(sheetData.bnplProviders)) {
          setBnplProviders(sheetData.bnplProviders);
          masterUpdates.bnplProviders = sheetData.bnplProviders;
        }
        if (
          !manualOverrideLocked &&
          Array.isArray(sheetData.tradeInDevices) &&
          sheetData.tradeInDevices.length > 0
        ) {
          setTradeInDevices(sheetData.tradeInDevices);
          masterUpdates.tradeInDevices = sheetData.tradeInDevices;
        }
        if (Array.isArray(sheetData.lobDevices) && sheetData.lobDevices.length > 0) {
          setLobDevices(sheetData.lobDevices);
          masterUpdates.lobDevices = sheetData.lobDevices;
        }
        if (Array.isArray(sheetData.staffNames) && sheetData.staffNames.length > 0) {
          setStaffPresets(sheetData.staffNames);
          if (authUser.role === "SPV") void storeOpsApi.updateStaffPresets(sheetData.staffNames);
        }
        if (Array.isArray(sheetData.staffDirectory) && sheetData.staffDirectory.length > 0) {
          setStaffDirectory(
            mergeStaffDirectory(sheetData.staffDirectory, DEFAULT_STAFF_DIRECTORY)
          );
        }

        let resolvedQoala: LiveQoalaTier[] = latestMasterRef.current.qoalaTiers;
        if (!manualOverrideLocked && isFullSync) {
          resolvedQoala = [];
          try {
            const liveTiers = process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production" ? [] : await fetchLiveQoalaTiers();
            if (Array.isArray(liveTiers) && liveTiers.length > 0) {
              resolvedQoala = liveTiers;
            }
          } catch {
            // handled below without silent seed injection
          }

          if (resolvedQoala.length === 0 && Array.isArray(sheetData.qoalaTiers)) {
            resolvedQoala = sheetData.qoalaTiers as LiveQoalaTier[];
          }
          setQoalaTiers(resolvedQoala);
          masterUpdates.qoalaTiers = resolvedQoala;
        }

        if (Object.keys(masterUpdates).length > 0) {
          const saved=await persistMaster(masterUpdates, showFeedback && authUser.role === "SPV");
          if(!saved) return;
        }

        updateBatchState(
          (prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, {
              devices: masterUpdates.devices ?? latestMasterRef.current.devices,
              accessories: masterUpdates.accessories ?? latestMasterRef.current.accessories,
              qoalaTiers: resolvedQoala,
            }),
          }),
          false
        );

        let syncedPromosCount = 0;
        if (
          Array.isArray(sheetData.masterPromoAccMatrix) &&
          sheetData.masterPromoAccMatrix.length > 1
        ) {
          const { matrixToObjects, parseActivePromoObjects } = await import(
            "@/lib/uploadParser"
          );
          const promoObjRows = matrixToObjects(sheetData.masterPromoAccMatrix);
          const parsedPromos = parseActivePromoObjects(promoObjRows, [], "replace");
          if (parsedPromos.list.length > 0) {
            syncedPromosCount = parsedPromos.list.length;
            const canPersistPromo =
              !syncStatusRef.current.lastSyncError &&
              syncStatusRef.current.storageBackend !== "sync_error" &&
              (showFeedback || hasHydratedStoreOpsRef.current);

            if (canPersistPromo && (showFeedback || !activePromosRef.current.explicitlyCleared)) {
              const promoRes = await storeOpsApi.uploadPromo(parsedPromos.list);
              if (promoRes.ok && promoRes.state && !promoRes.syncError) {
                applyServerStoreOpsState(promoRes.state, {
                  onlyActivePromos: true,
                  skipBatches: true,
                });
              } else {
                const errMsg =
                  promoRes.syncError ||
                  promoRes.error ||
                  "Koneksi/penyimpanan server bermasalah";
                setSyncStatus((prev) => ({
                  ...prev,
                  connected: false,
                  storageBackend: promoRes.storageBackend ?? "sync_error",
                  lastSyncError: errMsg,
                }));
                setNotice({
                  type: "error",
                  text: `Gagal menyimpan Promo Berjalan ke server: ${errMsg}`,
                });
              }
            } else if (showFeedback && syncStatusRef.current.lastSyncError) {
              setNotice({
                type: "error",
                text: `Promo Berjalan belum diunggah karena sinkronisasi server bermasalah: ${syncStatusRef.current.lastSyncError}`,
              });
            }
          }
        }

        const syncedDevices = masterUpdates.devices ?? latestMasterRef.current.devices;
        const syncedAccessories = masterUpdates.accessories ?? latestMasterRef.current.accessories;
        console.debug("[DigiChoice Promo Audit — Sync State]", {
          mode: isFullSync ? "full" : "quick",
          promoBerjalanCount: syncedPromosCount,
          deviceWithExplicitDiscount: syncedDevices.filter((d) => Number(d.Nominal_Diskon || 0) > 0).length,
          accWithExplicitDiscount: syncedAccessories.filter((a) => Number(a.Nominal_Diskon || 0) > 0).length,
          samplePromoSkus: [
            ...syncedDevices
              .filter((d) => Number(d.Nominal_Diskon || 0) > 0 || (d.MSRP_Normal || 0) > (d.Harga_SRP_Promo || 0))
              .slice(0, 2)
              .map((d) => ({
                sku: d.SAP_Article,
                name: d.Model_Varian,
                normal: d.MSRP_Normal,
                promo: d.Harga_SRP_Promo,
                nominalDiskon: d.Nominal_Diskon,
              })),
            ...syncedAccessories
              .filter((a) => Number(a.Nominal_Diskon || 0) > 0 || (a.Harga_Normal || 0) > (a.Harga_Promo || 0))
              .slice(0, 2)
              .map((a) => ({
                sku: a.SAP_Article,
                name: a.Nama_Produk,
                normal: a.Harga_Normal,
                promo: a.Harga_Promo,
                nominalDiskon: a.Nominal_Diskon,
              })),
          ].slice(0, 3),
        });

        if (showFeedback) {
          const failedCount = (sheetData.tabStatuses || []).filter(
            (s) => s.status === "failed"
          ).length;
          const fallbackCount = (sheetData.tabStatuses || []).filter(
            (s) => s.status === "fallback_gid"
          ).length;
          const modeLabel = isFullSync ? "Sync Penuh" : "Sync Cepat (Operasional)";
          setNotice({
            type: failedCount > 0 ? "warn" : "ok",
            text: `${modeLabel} selesai: ${
              isFullSync
                ? `${sheetData.masterDevices.length} Devices, ${sheetData.masterAccessories.length} Accessories${
                    sheetData.masterVas.length > 0 ? `, ${sheetData.masterVas.length} Master VAS` : ""
                  }, ${resolvedQoala.length} Tier Qoala`
                : `${sheetData.produkFokus.length} Produk Best Seller, ${sheetData.tradeInDevices.length} Trade-In`
            }${syncedPromosCount > 0 ? `, ${syncedPromosCount} Promo Aktif` : ""}${
              fallbackCount > 0 ? ` (${fallbackCount} tab via fallback GID)` : ""
            }${failedCount > 0 ? ` • ${failedCount} tab gagal dimuat` : ""}.`,
          });
        }
      } catch {
        setHasStaleSheetsData(true);
        if (showFeedback) {
          setNotice({
            type: "warn",
            text: "Daftar harga belum bisa diperbarui saat ini. Data tersimpan tetap ditampilkan — periksa koneksi lalu tekan Coba Lagi.",
          });
        }
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [
      applyServerStoreOpsState,
      authUser,
      demoMode,
      persistMaster,
      updateBatchState,
    ]
  );

  useEffect(() => {
    syncFromGoogleSheetsRef.current = syncFromGoogleSheets;
  }, [syncFromGoogleSheets]);

  // Do not load store master data before a verified login.
  useEffect(() => {
    if (!authUser) return;
    if (demoMode) { const b = normalizeMasterBundle(qaMaster()); applyCatalogQuarantine(b.catalogQuarantine);setCatalogVerified(true);setDevices(b.devices || []);setAccessories(b.accessories || []);setQoalaTiers((b.qoalaTiers || []) as LiveQoalaTier[]);setBankPromos(b.bankPromos || []);setBnplProviders(b.bnplProviders||[]);setTradeInDevices(b.tradeInDevices||[]);setMasterVas(b.masterVas || []);setStaffPresets(QA_STAFF);setStaffDirectory(QA_STAFF.map((name,i)=>({name,nik:"9999990"+(i+1),role:name===QA_MT_NAME?"MT":"STAFF",status:"Active"})));return;}
    let cancelled = false;
    (async () => {
      let hasManualUpload = false;
      let loadedAny = false;
      let loadedLobDevices = false;
      let verifiedRemote = false;
      try {
        hasManualUpload = window.localStorage.getItem(MANUAL_OVERRIDE_KEY) === "1";
      } catch {}

      const applyParsedBundle = (parsed: ReturnType<typeof normalizeMasterBundle>) => {
        if (cancelled) return;
        applyCatalogQuarantine(parsed.catalogQuarantine);
        if (Array.isArray(parsed.devices) && parsed.devices.length > 0) {
          setDevices(parsed.devices);
          loadedAny = true;
        }
        if (Array.isArray(parsed.accessories) && parsed.accessories.length > 0) {
          setAccessories(parsed.accessories);
          loadedAny = true;
        }
        if (Array.isArray(parsed.masterVas) && parsed.masterVas.length > 0) {
          setMasterVas(parsed.masterVas);
          loadedAny = true;
        }
        if (parsed.ccBnplTable && parsed.ccBnplTable.headers.length > 0) {
          setCcBnplTable(parsed.ccBnplTable);
        }
        if (Array.isArray(parsed.produkFokus) && parsed.produkFokus.length > 0) {
          setProdukFokus(parsed.produkFokus);
        }
        if (Array.isArray(parsed.qoalaTiers) && parsed.qoalaTiers.length > 0) {
          setQoalaTiers(parsed.qoalaTiers as LiveQoalaTier[]);
          loadedAny = true;
        }
        if (Array.isArray(parsed.bankPromos)) {
          setBankPromos(parsed.bankPromos);
        }
        if (Array.isArray(parsed.bnplProviders)) {
          setBnplProviders(parsed.bnplProviders);
          if (parsed.bnplProviders.length > 0) loadedAny = true;
        }
        if (Array.isArray(parsed.tradeInDevices) && parsed.tradeInDevices.length > 0) {
          setTradeInDevices(parsed.tradeInDevices);
          loadedAny = true;
        }
        if (Array.isArray(parsed.lobDevices) && parsed.lobDevices.length > 0) {
          setLobDevices(parsed.lobDevices);
          loadedLobDevices = true;
        }
      };

      try {
        const remoteBundle = await fetchSyncedMasterBundle();
        if (remoteBundle) {
          const parsed = normalizeMasterBundle(remoteBundle);
          applyParsedBundle(parsed);setCatalogVerified(true);verifiedRemote=true;void persistMaster(parsed,false);
        } else {
          setCatalogVerified(false);
          const idbData = await loadMasterBundleIdb();
          if (idbData && isValidMasterBundleSchema(idbData)) {
            const parsed = normalizeMasterBundle(idbData);
            applyParsedBundle(parsed);
          } else {
            if (idbData) {
              void clearMasterBundleIdb();
            }
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (raw) {
              const localParsed = JSON.parse(raw);
              if (isValidMasterBundleSchema(localParsed)) {
                const parsed = normalizeMasterBundle(localParsed);
                applyParsedBundle(parsed);
              } else {
                window.localStorage.removeItem(STORAGE_KEY);
              }
            }
          }
        }
      } catch {
        // Ignore storage errors
      }

      if (!cancelled) {
        // A successful production master-bundle read already returns every section.
        // Do not immediately download and normalize the identical workbook again.
        if (verifiedRemote&&process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT==="production") return;
        if (!hasManualUpload || !loadedAny) {
          syncFromGoogleSheets(false);
        } else if (!loadedLobDevices) {
          syncFromGoogleSheets(false, "quick");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authUser, demoMode, syncFromGoogleSheets]);

  // Derived BOD Lock & SOH Inventory Availability (Enforced simultaneously on all 5 store features)
  const isCartLocked = useMemo(
    () => isCartLockedByBod(dailyOps, new Date(wibMinuteTick)),
    [dailyOps, wibMinuteTick]
  );

  useEffect(()=>{
    if(!isCartLocked&&storeOpsHydrated&&bodFeedback?.kind==="uncertain"&&(syncStatus.storageBackend==="apps_script"||demoMode)){
      bodNeedsVerificationRef.current=false;
      setBodFeedback({kind:"success",text:demoMode?"BOD simulasi aktif. Keranjang siap digunakan.":"BOD terkonfirmasi melalui sinkronisasi server. Keranjang siap digunakan."});
    }
  },[isCartLocked,storeOpsHydrated,bodFeedback?.kind,syncStatus.storageBackend,demoMode]);

  const effectiveSohList = useMemo(
    () => computeEffectiveSohList(sohItems, batchState.batches),
    [sohItems, batchState.batches]
  );

  const sohQtyBySku = useMemo(() => {
    const map = new Map<string, number>();
    effectiveSohList.forEach((entry) => {
      const key = normalizeSkuKey(entry.sku);
      if (key) {
        map.set(key, (map.get(key) || 0) + entry.availableQty);
      }
    });
    effectiveSohList.forEach((entry) => {
      const bcKey = normalizeSkuKey(entry.barcode);
      if (bcKey && !map.has(bcKey)) {
        map.set(bcKey, entry.availableQty);
      }
      const upcKey = normalizeSkuKey(entry.upc);
      if (upcKey && !map.has(upcKey)) {
        map.set(upcKey, entry.availableQty);
      }
    });
    return map;
  }, [effectiveSohList]);

  const catalogReady=demoMode||process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT!=="production"||catalogVerified;
  const safeDevices = useMemo<MasterDevice[]>(() => {
    const base = catalogReady&&Array.isArray(devices) ? sellableDevices(devices.filter(Boolean),catalogQuarantine) : [];
    return base.map((d) => applyProdukFokusToDevice(d, effectiveBestSeller));
  }, [devices, effectiveBestSeller,catalogQuarantine,catalogReady]);

  const safeAccessories = useMemo(() => {
    const base = catalogReady&&Array.isArray(accessories) ? sellableAccessories(accessories.filter(Boolean),catalogQuarantine) : [];
    return base.map((a) => applyProdukFokusToAccessory(a, effectiveBestSeller));
  }, [accessories, effectiveBestSeller,catalogQuarantine,catalogReady]);
  const safeQoala = useMemo(
    () => (catalogReady&&Array.isArray(qoalaTiers) ? sellableQoala(qoalaTiers.filter(Boolean),catalogQuarantine) : []),
    [qoalaTiers,catalogQuarantine,catalogReady]
  );
  const safeBanks = useMemo(
    () => (Array.isArray(bankPromos) ? bankPromos.filter(Boolean) : []),
    [bankPromos]
  );
  const safeBnpl = useMemo(
    () => (Array.isArray(bnplProviders) ? bnplProviders.filter(Boolean) : []),
    [bnplProviders]
  );
  const safeTradeIn = useMemo(
    () => (Array.isArray(tradeInDevices) ? tradeInDevices.filter(Boolean) : []),
    [tradeInDevices]
  );

  const safeVas=useMemo(()=>catalogReady?sellableVas(masterVas,catalogQuarantine):[],[masterVas,catalogQuarantine,catalogReady]);
  const sellableSohItems=useMemo(()=>catalogReady?sohItems.filter(x=>!blockedCatalogSku(catalogQuarantine,x.sku,x.barcode,x.upc)):[],[sohItems,catalogQuarantine,catalogReady]);
  const sellablePromos=useMemo(()=>catalogReady?activePromos.flatMap(p=>{const targetSkus=(p.targetSkus||[]).filter(s=>!blockedSaleItem(catalogQuarantine,s,{devices,accessories,masterVas,qoalaTiers,sohItems}));if((p.targetSkus||[]).length&&!targetSkus.length||p.requiredDeviceSkus?.some(s=>blockedCatalogSku(catalogQuarantine,s)))return [];return [{...p,targetSkus}];}):[],[activePromos,catalogQuarantine,catalogReady,devices,accessories,masterVas,qoalaTiers,sohItems]);
  const sohAvailableDevices = useMemo(
    () => sellableDevices(augmentDevicesFromSoh(safeDevices, sellableSohItems, batchState.batches),catalogQuarantine),
    [safeDevices, sellableSohItems, batchState.batches,catalogQuarantine]
  );
  const comparisonDevices = useMemo(() => {
    const merged = [...safeDevices];
    const seenKeys = new Set(
      merged.map((d) => normalizeSkuKey(d?.SAP_Article || d?.Device_ID)).filter(Boolean)
    );
    sohAvailableDevices.forEach((d) => {
      const key = normalizeSkuKey(d?.SAP_Article || d?.Device_ID);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        merged.push(d);
      }
    });
    return merged;
  }, [safeDevices, sohAvailableDevices]);
  const sohAvailableAccessories = useMemo(
    () => sellableAccessories(augmentAccessoriesFromSoh(safeAccessories, sellableSohItems, batchState.batches),catalogQuarantine).map(a=>applyProdukFokusToAccessory(a,effectiveBestSeller)),
    [safeAccessories, sellableSohItems, batchState.batches,catalogQuarantine,effectiveBestSeller]
  );

  // Index aliases once per catalog change, then stock once per SOH/draft change.
  // Sale mutations continue to revalidate against the current server-backed state.
  const pickerAliases = useMemo(() => {
    const deviceAliases = new Map<string,string[]>(), accAliases = new Map<string,string[]>();
    for (const d of devices) for (const id of [d.SAP_Article,d.Device_ID]) {
      const key=normalizeSkuKey(id);
      if(key&&!deviceAliases.has(key)) deviceAliases.set(key,[d.Barcode_EAN,d.UPC||""].filter(Boolean));
    }
    for (const a of accessories) for (const id of [a.SAP_Article,a.Acc_ID]) {
      const key=normalizeSkuKey(id);
      if(key&&!accAliases.has(key)) accAliases.set(key,[a.Barcode_EAN,a.Serial_Number||""].filter(Boolean));
    }
    return {deviceAliases,accAliases};
  }, [devices,accessories]);
  const pickerStock = useMemo(() => {
    const lookup=buildPickerStockLookup(effectiveSohList,quickItems);
    return (item: AddableCartItem) => {
      const key=normalizeSkuKey(item.sku);
      return lookup(item.sku,[...(pickerAliases.deviceAliases.get(key)||[]),...(pickerAliases.accAliases.get(key)||[])]);
    };
  },[effectiveSohList,quickItems,pickerAliases]);

  // Operational Handlers (BOD, EOD, Clear SOH / Promo) — strict server confirmation, zero silent local fallback
  const handleExecuteBod = useCallback(
    async (selectedStaffName?: string) => {
      if (bodInFlightRef.current) return;
      bodInFlightRef.current=true;
      setIsExecutingBod(true);
      const verifying=bodNeedsVerificationRef.current;
      if(!verifying)setBodFeedback(null);
      const starter = String(selectedStaffName ?? "").trim();
      const todayKey = getOperationalDateParts().dateKey;
      const publishFeedback=(feedback:BodFeedback)=>{
        setBodFeedback(feedback);
        setNotice({type:feedback.kind==="success"?"ok":feedback.kind==="error"?"error":"warn",text:feedback.text});
      };
      try {
        // A request whose response was lost might have committed. The retry
        // control performs only a GET until the shared state is verified.
        const res = verifying ? await fetchStoreOpsSnapshotDetailed() : await storeOpsApi.startBod(starter);
        const durable=res.storageBackend==="apps_script";
        const localPreview=demoMode&&res.storageBackend==="memory";
        const backendValid=durable||localPreview||(!verifying&&process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT!=="production"&&(res.storageBackend==="disk"||res.storageBackend==="memory"));
        if(res.ok&&!res.syncError&&res.state&&backendValid){
          applyServerStoreOpsState(res.state);
          setWibMinuteTick(Date.now());
          const confirmed=res.state.dailyOps?.bodCompletedDate===todayKey&&dailyOpsRef.current.bodCompletedDate===todayKey;
          if(confirmed){
            bodNeedsVerificationRef.current=false;
            setSyncStatus(prev=>({...prev,connected:true,storageBackend:res.storageBackend??prev.storageBackend,lastSyncError:null,lastSyncedAt:res.serverNowIso||new Date().toISOString()}));
            publishFeedback({kind:durable||localPreview?"success":"warning",text:durable?"BOD berhasil tersimpan. Keranjang siap digunakan.":localPreview?"BOD simulasi aktif. Keranjang siap digunakan.":"BOD aktif di penyimpanan sementara; hubungi SPV untuk sinkronisasi pusat."});
            return;
          }
          if(verifying && res.state.dailyOps?.bodCompletedDate!==todayKey && dailyOpsRef.current.bodCompletedDate!==todayKey){
            bodNeedsVerificationRef.current=false;
            publishFeedback({kind:"warning",text:"Status server: BOD hari ini belum aktif. Tekan Mulai Hari (BOD) untuk mencoba lagi."});
            return;
          }
        }
        const details=res.syncError||res.error||"Server belum mengonfirmasi status BOD.";
        const uncertain=verifying||Boolean("bodConfirmationPending" in res&&res.bodConfirmationPending)||!res.statusCode||res.statusCode>=500||res.ok;
        bodNeedsVerificationRef.current=uncertain;
        setSyncStatus(prev=>({...prev,connected:false,storageBackend:res.storageBackend??"sync_error",lastSyncError:details}));
        publishFeedback({kind:uncertain?"uncertain":"error",text:uncertain?"BOD belum terkonfirmasi. Tekan Cek status BOD untuk memeriksa server tanpa mengulang proses.":`BOD ditolak: ${details}`});
      } catch {
        bodNeedsVerificationRef.current=true;
        publishFeedback({kind:"uncertain",text:"Koneksi server belum pulih. Tekan Cek status BOD untuk memeriksa hasil tanpa mengulang proses."});
      } finally {
        bodInFlightRef.current=false;
        setIsExecutingBod(false);
      }
    },
    [applyServerStoreOpsState,demoMode]
  );

  const handleRunManualEod = useCallback(() => {
    void storeOpsApi.runEod(true).then((res) => {
      if (res.ok && res.state && !res.syncError) {
        applyServerStoreOpsState(res.state, { allowEmptyBatches: true });
        setNotice({
          type: "ok",
          text: "End of Day (EOD) selesai & tersimpan di server: Batch hari ini diarsipkan ke Riwayat Aktivitas dan keranjang direset kembali ke 0.",
        });
      } else {
        const errText =
          res.syncError || res.error || "Koneksi atau penyimpanan server gagal.";
        setSyncStatus((prev) => ({
          ...prev,
          connected: false,
          storageBackend: res.storageBackend ?? prev.storageBackend,
          lastSyncError: errText,
        }));
        setNotice({
          type: "error",
          text: `End of Day (EOD) gagal dijalankan di server: ${errText}`,
        });
      }
    });
  }, [applyServerStoreOpsState]);

  const handleClearSoh = useCallback(() => {
    void storeOpsApi.clearSoh().then((res) => {
      if (res.ok && res.state) {
        applyServerStoreOpsState(res.state);
        setNotice({
          type: "warn",
          text: "Data SOH dikosongkan di server. Seluruh katalog jual aktif (Komparasi, Aksesoris, Barcode, Bundling, Simulasi) disaring menjadi 0 hingga file SOH baru diunggah.",
        });
      } else {
        setNotice({
          type: "error",
          text: `Gagal mengosongkan data SOH di server: ${
            res.error || "Koneksi atau penyimpanan server bermasalah."
          }`,
        });
      }
    });
  }, [applyServerStoreOpsState]);

  const handleSeedDefaultSoh = useCallback(() => {
    const seeded = buildSeedSohItems(safeDevices, safeAccessories);
    if (seeded.length === 0) {
      setNotice({
        type: "warn",
        text: "Master Catalog belum tersedia untuk mengisi SOH awal. Sinkronkan Google Sheets atau upload file SOH terlebih dahulu.",
      });
      return;
    }
    void storeOpsApi.seedDefaultSoh(seeded).then((res) => {
      if (res.ok && res.state && res.state.sohItems.length === seeded.length) {
        applyServerStoreOpsState(res.state);
        setNotice({
          type: "ok",
          text: `SOH awal diisi dari Master Catalog & tersimpan di server (${res.state.sohItems.length.toLocaleString("id-ID")} SKU).`,
        });
      } else {
        setNotice({
          type: "error",
          text: `Gagal menyimpan SOH awal ke server: ${
            res.error || "Jumlah SKU tersimpan tidak sesuai dengan unggahan."
          }`,
        });
      }
    });
  }, [applyServerStoreOpsState, safeAccessories, safeDevices]);

  const handleClearPromos = useCallback(() => {
    void storeOpsApi.clearPromo().then((res) => {
      if (res.ok && res.state) {
        applyServerStoreOpsState(res.state);
        setNotice({
          type: "warn",
          text: "Semua data Promo Berjalan dikosongkan di server.",
        });
      } else {
        setNotice({
          type: "error",
          text: `Gagal mengosongkan Promo Berjalan di server: ${
            res.error || "Koneksi atau penyimpanan server bermasalah."
          }`,
        });
      }
    });
  }, [applyServerStoreOpsState]);

  const guardCartLock = useCallback((): boolean => {
    if (!isCartLocked) return false;
    setNotice({
      type: "warn",
      text: "Keranjang terkunci sebelum Begin of Day (BOD). Tekan 'Mulai Hari (BOD)' pada bar atas untuk membuka input keranjang.",
    });
    return true;
  }, [isCartLocked]);

  const resolveCatalogAltSkus = useCallback((sku: string): string[] => {
    const key = normalizeSkuKey(sku);
    if (!key) return [];
    const alts: string[] = [];
    for (const d of latestMasterRef.current.devices || []) {
      if (
        normalizeSkuKey(d?.SAP_Article) === key ||
        normalizeSkuKey(d?.Device_ID) === key
      ) {
        if (d.Barcode_EAN) alts.push(d.Barcode_EAN);
        if (d.UPC) alts.push(d.UPC);
        break;
      }
    }
    for (const a of latestMasterRef.current.accessories || []) {
      if (
        normalizeSkuKey(a?.SAP_Article) === key ||
        normalizeSkuKey(a?.Acc_ID) === key
      ) {
        if (a.Barcode_EAN) alts.push(a.Barcode_EAN);
        if (a.Serial_Number) alts.push(a.Serial_Number);
        break;
      }
    }
    return alts;
  }, []);

  // Fast consultation draft: preserve current product screens, no per-item modal.
  const useQuickDraft = posAvailable && !customerMode && !savedPosHold && (activeTab!=="SIMULATOR"||quickSimulation||quickItems.length>0||posMode);
  const denyCatalogItem=(sku:unknown)=>!catalogReady||blockedSaleItem(quarantineRef.current,sku,{...latestMasterRef.current,sohItems:sohStateRef.current.items});
  const warnQuarantine=()=>setNotice({type:"warn",text:"Master belum terverifikasi atau SKU dalam karantina. Hapus item dan perbarui pricelist."});
  const addQuickItems = (raw: AddableCartItem[]) => {
    if (guardCartLock() || quickBusyRef.current || quickIdRef.current) return;
    const next=quickItemsRef.current.map(i=>({...i}));
    const warnings:string[]=[];
    for(const item of raw){
      if(denyCatalogItem(item.sku)){warnings.push("SKU dalam karantina atau master belum terverifikasi.");continue;}
      const qty=Math.max(1,Math.floor(Number(item.qty||1)));
      if(!item.sku || !Number.isFinite(item.price) || item.price<=0){warnings.push("Harga atau artikel belum valid. Cek pricelist.");continue;}
      const check=getRemainingSohAvailabilityForCartAction({sku:item.sku,altSkus:resolveCatalogAltSkus(item.sku),category:item.category,sohItems:sohStateRef.current.items,batches:batchStateRef.current.batches,pendingItems:next,sohExplicitlyCleared:sohStateRef.current.explicitlyCleared});
      const physical=item.category==="Device"||item.category==="Accessory";
      if(physical&&(!check.tracked||check.availableQty<qty)){warnings.push("Stok "+item.name+" tidak mencukupi.");continue;}
      const key=normalizeSkuKey(item.sku);const found=next.find(i=>normalizeSkuKey(i.sku)===key&&i.category===item.category);
      if(found) found.qty=Number(found.qty||1)+qty;
      else next.push({...item,qty});
    }
    quickItemsRef.current=next;setQuickItems(next);setQuickReceipt("");setQuickError(warnings.join(" "));
  };
  const changeQuickQty=(sku:string,delta:number)=>{
    if(quickBusyRef.current||quickIdRef.current)return;
    const item=quickItemsRef.current.find(i=>i.sku===sku);if(!item)return;
    if(delta>0){addQuickItems([{...item,qty:1}]);return;}
    const next=quickItemsRef.current.map(i=>i.sku===sku?{...i,qty:Number(i.qty||1)-1}:i).filter(i=>Number(i.qty||0)>0);
    quickItemsRef.current=next;setQuickItems(next);setQuickError("");if(!next.length)resetQuickPayment();
  };
  const openQuickSimulation=()=>{
    if(quickBusyRef.current||quickIdRef.current||(!quickItemsRef.current.length&&!savedPosHold?.items.length))return;
    setQuickSimulation(true);setQuickOpen(true);setActiveTab("SIMULATOR");
  };
  const clearQuickDraft=()=>{
    if(quickBusyRef.current||quickIdRef.current)return;
    quickItemsRef.current=[];setQuickItems([]);setQuickError("");resetQuickPayment();
  };
  const quickChangeById=(id:string,delta:number)=>{
    const item=quickItemsRef.current.find(i=>i.id===id);
    if(item)changeQuickQty(item.sku,delta);
  };
  const quickRemoveById=(id:string)=>{
    if(quickBusyRef.current||quickIdRef.current)return;
    const next=quickItemsRef.current.filter(i=>i.id!==id);quickItemsRef.current=next;setQuickItems(next);
    if(!next.length)resetQuickPayment();
  };
  const commitQuickDraft=async (send:boolean)=>{
    if(!send&&!quickIdRef.current){openQuickSimulation();return;}
    if(!posAvailable||customerMode||quickBusyRef.current||guardCartLock()||!quickItemsRef.current.length)return;
    if(!quickIdRef.current&&quickItemsRef.current.some(i=>denyCatalogItem(i.sku))){setQuickError("Hapus SKU karantina dan muat ulang pricelist.");return;}
    if(quickIdRef.current)send=quickPendingSendRef.current;
    const payment=normalizePosPayment(quickPaymentRef.current);
    if("error" in payment){setQuickError(payment.error);return;}
    if(send&&!quickIdRef.current){
      const paymentError=validatePosPaymentCatalog(payment.config,{bankPromos:safeBanks,bnplProviders:safeBnpl,tradeInDevices:safeTradeIn});
      if(paymentError){setQuickError(paymentError);return;}
    }
    const phone=validateMemberMapPhone(quickMember);if(!phone.valid){setQuickError(phone.message||"Nomor MAP tidak valid.");return;}
    quickBusyRef.current=true;setQuickBusy(true);setQuickError("");
    try{
      if(!quickIdRef.current){quickIdRef.current="FAST-"+crypto.randomUUID();quickPendingSendRef.current=send;}
      const id=quickIdRef.current;const before=batchStateRef.current;
      if(!demoMode){
        if(syncStatusRef.current.storageBackend!=="apps_script"||syncStatusRef.current.lastSyncError){
          setQuickPending(true);setQuickError("Sinkronisasi pusat belum siap. ID transaksi dipertahankan sampai hasil bisa dicek.");return;
        }
        const operationalDate=getOperationalDateParts().dateKey;
        let intent={id,nik:authUser?.nik,staffName:quickStaff||authUser?.name||"",memberMapPhone:phone.normalized,items:quickItemsRef.current.map(i=>({...i,qty:Number(i.qty||1)})),operationalDate,send,...(send?{paymentConfig:payment.config}:{})};
        try{
          const previous=sessionStorage.getItem(pendingPosKey);
          if(previous){const old=JSON.parse(previous);if(old.id===id){if(old.send!==send||old.nik!==authUser?.nik||old.operationalDate!==operationalDate){setQuickPending(true);setQuickError("Selesaikan pengiriman sebelumnya dengan pilihan yang sama.");return;}intent=old;}}
          sessionStorage.setItem(pendingPosKey,JSON.stringify(intent));
        }catch{setQuickError("Penyimpanan sesi tidak tersedia. Transaksi belum dikirim.");return;}
        const result=await storeOpsApi.submitPosCart({...intent,requestId:id});
        const saved=result.state?.batches.find(b=>b.id===id);
        if(!result.ok||result.syncError||result.storageBackend!=="apps_script"||!saved||(send&&!isBatchInEtpQueue(saved.status)&&saved.status!=="etp_completed")){
          if(result.statusCode===409&&result.storageBackend==="apps_script"&&result.state&&!saved){quickIdRef.current="";setQuickPending(false);try{sessionStorage.removeItem(pendingPosKey)}catch{}}else setQuickPending(true);
          setQuickError(result.error||"Penyimpanan pusat belum mengonfirmasi. Coba kirim ulang.");return;
        }
        applyServerStoreOpsState(result.state!);try{sessionStorage.removeItem(pendingPosKey)}catch{}quickIdRef.current="";setQuickPending(false);quickItemsRef.current=[];setQuickItems([]);setQuickMember("");setQuickOpen(false);resetQuickPayment();
        if(send){setQuickReceipt(`Antrean #${saved.batchNumber} sudah masuk ke kasir. Siap customer berikutnya.`);setQuickSimulation(false);setActiveTab("CHECK_PRICE");}
        else{setWorkspaceHoldId(id);setQuickSimulation(false);updateBatchState(prev=>({...prev,activeBatchId:id}),false);setActiveTab("SIMULATOR");if(posMode)switchMobileLayout(false);setQuickReceipt("");}
        return;
      }
      let saved=before.batches.find(b=>b.id===id);
      if(!saved){
        const created=createBatch(before,{staffName:quickStaff||authUser?.name||"Staf",memberMapPhone:phone.normalized,items:quickItemsRef.current.map(i=>({...i,qty:Number(i.qty||1)})),status:"Hold"});
        const batch={...created.batch,id,...(send?{paymentConfig:payment.config}:{})};
        const hold=await storeOpsApi.upsertBatch(batch,created.state.nextBatchNumber);
        saved=hold.state?.batches.find(b=>b.id===id);
        if(!hold.ok||hold.syncError||!saved){
          if(hold.statusCode===409&&!saved){quickIdRef.current="";setQuickPending(false);}else setQuickPending(true);
          setQuickError(hold.error||"Keranjang belum dikonfirmasi. Coba lagi.");return;
        }
        applyServerStoreOpsState(hold.state!);
      }
      if(send && !isBatchInEtpQueue(saved.status) && saved.status!=="etp_completed"){
        const fin=await storeOpsApi.setBatchStatus(id,"finished_etp");
        const queued=fin.state?.batches.find(b=>b.id===id);
        if(!fin.ok||fin.syncError||!queued||!isBatchInEtpQueue(queued.status)){
          setQuickPending(true);setQuickError(fin.error||"Keranjang tersimpan, pengiriman belum dikonfirmasi. Coba kirim ulang.");return;
        }
        applyServerStoreOpsState(fin.state!);saved=queued;
      }
      quickIdRef.current="";setQuickPending(false);quickItemsRef.current=[];setQuickItems([]);setQuickMember("");setQuickOpen(false);resetQuickPayment();
      if(send){setQuickReceipt(`Antrean #${saved.batchNumber} sudah masuk ke kasir. Siap customer berikutnya.`);setQuickSimulation(false);setActiveTab("CHECK_PRICE");}
      else{setWorkspaceHoldId(id);setQuickSimulation(false);updateBatchState(prev=>({...prev,activeBatchId:id}),false);setActiveTab("SIMULATOR");if(posMode)switchMobileLayout(false);setQuickReceipt("");}
    }catch{setQuickPending(true);setQuickError("Koneksi belum dikonfirmasi. Coba kirim ulang transaksi yang sama.");}
    finally{quickBusyRef.current=false;setQuickBusy(false);}
  };

  // Batch & Cart Actions (All additions route through TargetCartModal)
  const openTargetCartModal = (rawItems: AddableCartItem[]) => {
    if (guardCartLock()) return;
    if (!Array.isArray(rawItems) || rawItems.length === 0) return;
    if(useQuickDraft){addQuickItems(rawItems);return;}
    if(savedPosHold){addSavedPosItems(rawItems);return;}

    const validatedItems: AddableCartItem[] = [];
    const accumulatedPending: AddableCartItem[] = [];
    const warnings: string[] = [];

    for (const rawItem of rawItems) {
      if(denyCatalogItem(rawItem.sku)){warnings.push("SKU dalam karantina atau master belum terverifikasi.");continue;}
      const requestedQty = Math.max(1, Number(rawItem.qty || 1));
      const sohCheck = getRemainingSohAvailabilityForCartAction({
        sku: rawItem.sku,
        altSkus: resolveCatalogAltSkus(rawItem.sku),
        category: rawItem.category,
        sohItems: sohStateRef.current.items,
        batches: batchStateRef.current.batches,
        pendingItems: accumulatedPending,
        sohExplicitlyCleared: sohStateRef.current.explicitlyCleared,
      });
      if (sohCheck.tracked && sohCheck.availableQty < requestedQty) {
        if (sohCheck.availableQty <= 0) {
          warnings.push(
            `Stok SOH "${rawItem.name}" habis atau sedang di-Hold (tersedia 0 unit).`
          );
          continue;
        }
        const adjusted = { ...rawItem, qty: sohCheck.availableQty };
        validatedItems.push(adjusted);
        accumulatedPending.push(adjusted);
        warnings.push(
          `Jumlah "${rawItem.name}" disesuaikan menjadi ${sohCheck.availableQty} unit sesuai sisa stok SOH.`
        );
        continue;
      }
      const validItem = { ...rawItem, qty: requestedQty };
      validatedItems.push(validItem);
      accumulatedPending.push(validItem);
    }

    if (validatedItems.length === 0) {
      setNotice({
        type: "warn",
        text: warnings[0] || "Stok SOH item yang dipilih tidak mencukupi.",
      });
      return;
    }

    if (warnings.length > 0) {
      setNotice({ type: "warn", text: warnings[0] });
    }

    setTargetCartModal({ open: true, items: validatedItems });
  };

  const enqueueCartItem = (newItem: AddableCartItem) => {
    openTargetCartModal([newItem]);
  };

  const handleSelectExistingTargetBatch = (batchId: string) => {
    if (guardCartLock()) return;
    const itemsToAdd = targetCartModal.items;
    if(itemsToAdd.some(i=>denyCatalogItem(i.sku))){warnQuarantine();setTargetCartModal({open:false,items:[]});return;}
    if (itemsToAdd.length === 0) {
      setTargetCartModal({ open: false, items: [] });
      return;
    }
    const chosenBatch = batchStateRef.current.batches.find((b) => b.id === batchId);
    setWorkspaceHoldId(batchId);setQuickSimulation(false);
    updateBatchState((prev) => {
      const base =
        chosenBatch && chosenBatch.status !== "Hold"
          ? setBatchStatus(prev, batchId, "Hold")
          : prev;
      const added = addItemsToBatch(base, batchId, itemsToAdd);
      return { ...added, activeBatchId: batchId };
    });
    setTargetCartModal({ open: false, items: [] });
    const qtyAdded = itemsToAdd.reduce((s, it) => s + Math.max(1, Number(it.qty || 1)), 0);
    setNotice({
      type: "ok",
      text: `${qtyAdded} item masuk ke Batch #${chosenBatch?.batchNumber ?? ""} (${chosenBatch?.staffName ?? "Staf"}).`,
    });
  };

  const handleCreateNewTargetBatch = (input: {
    staffName: string;
    memberMapPhone: string;
  }) => {
    if (guardCartLock()) return;
    const itemsToAdd = targetCartModal.items;
    if(itemsToAdd.some(i=>denyCatalogItem(i.sku))){warnQuarantine();setTargetCartModal({open:false,items:[]});return;}
    let createdNumber = batchStateRef.current.nextBatchNumber;
    updateBatchState((prev) => {
      const created = createBatch(prev, {
        staffName: input.staffName,
        memberMapPhone: input.memberMapPhone,
        status: "Hold",
      });
      createdNumber = created.batch.batchNumber;setWorkspaceHoldId(created.batch.id);setQuickSimulation(false);
      return itemsToAdd.length > 0
        ? addItemsToBatch(created.state, created.batch.id, itemsToAdd)
        : created.state;
    });
    setTargetCartModal({ open: false, items: [] });
    const qtyAdded = itemsToAdd.reduce((s, it) => s + Math.max(1, Number(it.qty || 1)), 0);
    setNotice({
      type: "ok",
      text:
        qtyAdded > 0
          ? `Batch #${createdNumber} (${input.staffName}) dibuat & ${qtyAdded} item ditambahkan.`
          : `Batch #${createdNumber} (${input.staffName}) siap digunakan.`,
    });
  };

  const handleCreateBatchFromModal = (input: {
    staffName: string;
    memberMapPhone: string;
    status: BatchStatus;
    includePending: boolean;
  }) => {
    if (guardCartLock()) return;
    const isStartingNewSession =
      staffModal.mode === "new_batch" && !input.includePending;
    const itemsToInsert = input.includePending ? [...pendingItemsRef.current] : [];
    if(itemsToInsert.some(i=>denyCatalogItem(i.sku))){warnQuarantine();return;}
    pendingItemsRef.current = [];
    setPendingQueue([]);
    setStaffModal({ open: false, mode: "new_batch" });

    updateBatchState((prev) => {
      const created = createBatch(prev, {
        staffName: input.staffName,
        memberMapPhone: input.memberMapPhone,
        status: input.status,
      });
      if(created.batch.status==="Hold"){setWorkspaceHoldId(created.batch.id);setQuickSimulation(false);}
      return itemsToInsert.length > 0
        ? addItemsToBatch(created.state, created.batch.id, itemsToInsert)
        : created.state;
    });

    if (isStartingNewSession) {
      handleResetComparison();
    }
  };

  const handleStartQuickBatch = (staffName: string, memberMapPhone: string) => {
    if (guardCartLock()) return;
    if(posAvailable&&!customerMode){
      if(quickItemsRef.current.length||quickIdRef.current){setQuickError("Selesaikan keranjang aktif terlebih dulu.");return;}
      setWorkspaceHoldId(null);setQuickStaff(staffName);setQuickMember(memberMapPhone);setQuickSimulation(true);setActiveTab("SIMULATOR");return;
    }
    updateBatchState((prev) =>
      createBatch(prev, { staffName, memberMapPhone, status: "Hold" }).state
    );
  };

  const handleReopenFinishedAndAddPending = () => {
    if (guardCartLock()) return;
    const active = getActiveBatch(batchStateRef.current);
    const itemsToInsert = [...pendingItemsRef.current];
    if(itemsToInsert.some(i=>denyCatalogItem(i.sku))){warnQuarantine();return;}
    pendingItemsRef.current = [];
    setPendingQueue([]);
    setStaffModal({ open: false, mode: "new_batch" });
    if (!active) return;

    updateBatchState((prev) => {
      const reopened = setBatchStatus(prev, active.id, "Hold");
      return itemsToInsert.length > 0
        ? addItemsToBatch(reopened, active.id, itemsToInsert)
        : reopened;
    });
  };

  const handleSelectBatch = (batchId: string) => {
    if(quickItemsRef.current.length||quickIdRef.current||savedHoldPendingId){setQuickError("Selesaikan keranjang aktif sebelum memilih batch lain.");return;}
    setWorkspaceHoldId(batchStateRef.current.batches.find(b=>b.id===batchId&&b.status==="Hold")?.id??null);setQuickSimulation(false);
    updateBatchState((prev) => ({ ...prev, activeBatchId: batchId }), false);
  };

  const handleSetBatchStatus = (batchId: string, status: BatchStatus) => {
    if (guardCartLock()) return;
    const targetBatch =
      batchStateRef.current.batches.find((b) => b.id === batchId) ||
      batchState.batches.find((b) => b.id === batchId);
    if(targetBatch&&targetBatch.status!==status&&(status==="Finish"||status==="finished_etp")&&targetBatch.items.some(i=>denyCatalogItem(i.sku))){warnQuarantine();return;}
    if (targetBatch && (status === "Finish" || status === "finished_etp") && targetBatch.items.length === 0) {
      setNotice({ type: "warn", text: "Keranjang masih kosong. Tambahkan item sebelum kirim ke ETP." });
      return;
    }
    if (targetBatch && isBatchInEtpQueue(targetBatch.status) && status === "Hold") {
      setPendingRevertFinishBatch({
        batchId: targetBatch.id,
        batchNumber: targetBatch.batchNumber,
      });
      return;
    }
    if (
      targetBatch &&
      targetBatch.status === "Hold" &&
      (status === "Finish" || status === "finished_etp")
    ) {
      const followUpStaffName = targetBatch.staffName || authUser?.name || "Staf";
      updateBatchState(
        (prev) => {
          const updated = setBatchStatus(prev, batchId, "finished_etp");
          const nextOpenHold = updated.batches.find(
            (b) => b.id !== batchId && b.status === "Hold"
          );
          if (nextOpenHold) {
            return { ...updated, activeBatchId: nextOpenHold.id };
          }
          const created = createBatch(updated, {
            staffName: followUpStaffName,
            status: "Hold",
          });
          return created.state;
        },
        true,
        0,
        () =>
          storeOpsApi.setBatchStatus(batchId, "finished_etp", {
            createFollowUpHold: true,
            followUpStaffName,
          })
      );
      setNotice({
        type: "ok",
        text: `Batch #${targetBatch.batchNumber} sedang dikirim ke ETP. Tunggu konfirmasi sinkronisasi.`,
      });
      return;
    }
    updateBatchState(
      (prev) => setBatchStatus(prev, batchId, status),
      true,
      0,
      () => storeOpsApi.setBatchStatus(batchId, status)
    );
  };

  const handleConfirmRevertFinishToHold = () => {
    const pending = pendingRevertFinishBatch;
    setPendingRevertFinishBatch(null);
    if (!pending) return;
    if (guardCartLock()) return;
    updateBatchState(
      (prev) => ({
        ...setBatchStatus(prev, pending.batchId, "Hold"),
        activeBatchId: pending.batchId,
      }),
      true,
      0,
      () => storeOpsApi.setBatchStatus(pending.batchId, "Hold")
    );
    setWorkspaceHoldId(pending.batchId);setQuickSimulation(false);setActiveTab("SIMULATOR");
    setNotice({
      type: "warn",
      text: `Batch #${pending.batchNumber} dikembalikan ke Simulasi dengan status Hold.`,
    });
  };

  // Coalesce rapid check/uncheck gestures into one explicit, idempotent central write.
  // Keep optimistic presentation separate; completion stays locked until confirmed.
  const flushEtpChecks=async(session:string)=>{
    if(!session||etpSessionRef.current!==session||etpRequestRef.current||etpCompletingRef.current)return;
    const first=etpPendingRef.current.entries().next().value as [string,Map<string,PendingCheck>]|undefined;
    if(!first)return;
    const [batchId,items]=first;
    const sent=[...items.values()];
    etpRequestRef.current=true;refreshEtpOverlay();
    try {
      const changes=sent.map(({itemKey,checked})=>({itemKey,checked}));
      const res=await storeOpsApi.setEtpChecks(batchId,changes);
      if(!res.ok||!res.state||res.syncError||(!demoMode&&res.storageBackend!=="apps_script"))throw new Error(res.error||res.syncError||"Checklist belum terkonfirmasi. Muat ulang data pusat.");
      const confirmed=res.state.batches.find(b=>b.id===batchId);
      if(!confirmed||!changes.every(c=>Boolean(confirmed.etpCheckedItemIds?.includes(c.itemKey))===c.checked))throw new Error("Checklist belum sesuai di server. Periksa ulang.");
      if(etpSessionRef.current!==session)return;
      applyServerStoreOpsState(res.state,{allowEmptyBatches:true});
      setSyncStatus(prev=>({...prev,connected:true,storageBackend:res.storageBackend??prev.storageBackend,lastSyncError:null,lastSyncedAt:res.serverNowIso||new Date().toISOString()}));
      const latest=etpPendingRef.current.get(batchId);
      for(const change of sent)if(latest?.get(change.itemKey)?.seq===change.seq)latest.delete(change.itemKey);
      if(!latest?.size)etpPendingRef.current.delete(batchId);
    } catch(err){
      if(etpSessionRef.current!==session)return;
      // Do not replay newer gestures blindly after an ambiguous write. Show the last
      // confirmed state and require the cashier to recheck; other devices stay authoritative.
      etpPendingRef.current.clear();
      const message=(err instanceof Error?err.message:"Checklist belum terkonfirmasi.")+" Periksa data pusat sebelum menyelesaikan.";
      setEtpError(message);setNotice({type:"error",text:message});
      const snapshot=await fetchStoreOpsSnapshotDetailed();
      if(etpSessionRef.current===session&&snapshot.ok&&snapshot.state&&(demoMode||snapshot.storageBackend==="apps_script"))applyServerStoreOpsState(snapshot.state,{allowEmptyBatches:true});
    } finally {
      if(etpSessionRef.current===session){
        etpRequestRef.current=false;refreshEtpOverlay();
        if(etpPendingRef.current.size){etpTimerRef.current=setTimeout(()=>{etpTimerRef.current=null;void flushEtpChecks(session)},100);}
      }
    }
  };
  const handleToggleEtpItemCheck=async(batchId:string,itemKey:string):Promise<boolean>=>{
    if(etpCompletingRef.current||guardCartLock()||!etpSessionRef.current)return false;
    const batch=batchStateRef.current.batches.find(b=>b.id===batchId);
    if(!batch||!isBatchInEtpQueue(batch.status)||!batch.items.some((item,index)=>getEtpChecklistKey(item,index)===itemKey))return false;
    const items=etpPendingRef.current.get(batchId)??new Map<string,PendingCheck>();
    const old=items.get(itemKey);
    items.set(itemKey,{itemKey,checked:!(old?.checked??Boolean(batch.etpCheckedItemIds?.includes(itemKey))),seq:++etpSeqRef.current});
    etpPendingRef.current.set(batchId,items);setEtpError("");refreshEtpOverlay();
    if(!etpRequestRef.current&&!etpTimerRef.current){
      const session=etpSessionRef.current;
      etpTimerRef.current=setTimeout(()=>{etpTimerRef.current=null;void flushEtpChecks(session)},180);
    }
    return true;
  };
  const handleCompleteEtpBatch=async(batchId:string):Promise<boolean>=>{
    if(etpRequestRef.current||etpCompletingRef.current||etpPendingRef.current.size||guardCartLock())return false;
    const batch=batchStateRef.current.batches.find(b=>b.id===batchId);
    if(!batch)return false;
    const session=etpSessionRef.current;
    etpCompletingRef.current=true;setEtpCompleting(true);setEtpError("");refreshEtpOverlay();
    try{
      const res=await storeOpsApi.completeEtp(batchId);
      if(!res.ok||!res.state||res.syncError||(!demoMode&&res.storageBackend!=="apps_script")||res.state.batches.find(b=>b.id===batchId)?.status!=="etp_completed")throw new Error(res.error||res.syncError||"Status selesai belum terkonfirmasi di server.");
      if(etpSessionRef.current!==session)return false;
      applyServerStoreOpsState(res.state,{allowEmptyBatches:true});
      setSyncStatus(prev=>({...prev,connected:true,storageBackend:res.storageBackend??prev.storageBackend,lastSyncError:null,lastSyncedAt:res.serverNowIso||new Date().toISOString()}));
      setNotice({type:"ok",text:`Batch #${batch.batchNumber} sudah terkonfirmasi selesai di server.`});return true;
    }catch(err){
      if(etpSessionRef.current===session){const message=err instanceof Error?err.message:"Server belum mengonfirmasi perubahan.";setEtpError(message);setNotice({type:"error",text:message});}
      return false;
    }finally {if(etpSessionRef.current===session){etpCompletingRef.current=false;setEtpCompleting(false);refreshEtpOverlay();}}
  };

  const handleToggleBatchPromoDisabled = (batchId: string, disabled: boolean) => {
    handleUpdateBatchMeta(batchId, { paymentConfig: { promoDisabled: disabled } });
  };

  const handleUpdateBatchMeta = (
    batchId: string,
    patch: {
      staffName?: string;
      memberMapPhone?: string;
      paymentConfig?: Partial<BatchPaymentConfig>;
    }
  ) => {
    updateBatchState((prev) => updateBatchMetadata(prev, batchId, patch), true, 0);
  };

  const handleDeleteBatch = (batchId: string) => {
    updateBatchState(
      (prev) => deleteBatch(prev, batchId),
      true,
      0,
      () => storeOpsApi.deleteBatch(batchId)
    );
  };

  const addSavedPosItems=(items:AddableCartItem[])=>{
    const id=savedPosHold?.id;
    if(!id||guardCartLock()||quickBusyRef.current||quickIdRef.current||savedHoldPendingId)return;
    const batch=batchStateRef.current.batches.find(b=>b.id===id&&b.status==="Hold");
    if(!batch)return;
    const valid:AddableCartItem[]=[];const warnings:string[]=[];
    for(const item of items){
      const qty=Math.max(1,Math.floor(Number(item.qty||1)));
      if(denyCatalogItem(item.sku)||!item.sku||!Number.isFinite(item.price)||item.price<=0){warnings.push("Harga atau SKU belum valid.");continue;}
      const avail=getRemainingSohAvailabilityForCartAction({sku:item.sku,altSkus:resolveCatalogAltSkus(item.sku),category:item.category,sohItems:sohStateRef.current.items,batches:batchStateRef.current.batches,pendingItems:valid,sohExplicitlyCleared:sohStateRef.current.explicitlyCleared});
      if((item.category==="Device"||item.category==="Accessory")&&(!avail.tracked||avail.availableQty<qty)){warnings.push("Stok "+item.name+" tidak mencukupi.");continue;}
      valid.push({...item,qty});
    }
    if(valid.length)updateBatchState(prev=>prev.batches.some(b=>b.id===id&&b.status==="Hold")?{...addItemsToBatch(prev,id,valid),activeBatchId:id}:prev);
    setQuickError(warnings.join(" "));
  };
  const addUnifiedPosItems=(items:AddableCartItem[])=>savedPosHold?addSavedPosItems(items):addQuickItems(items);
  const changeUnifiedPosQty=(sku:string,delta:number)=>{
    if(!savedPosHold){changeQuickQty(sku,delta);return;}
    const item=savedPosHold.items.find(i=>i.sku===sku);
    if(!item||quickBusyRef.current||quickPending||savedHoldPendingId)return;
    if(delta>0){addSavedPosItems([{...item,qty:1}]);return;}
    updateBatchState(prev=>prev.batches.some(b=>b.id===savedPosHold.id&&b.status==="Hold")?updateBatchItemQty(prev,savedPosHold.id,item.id,-1):prev);
  };
  const sendSavedPosHold=async()=>{
    const id=savedPosHold?.id;
    if(!id||quickBusyRef.current||guardCartLock())return;
    quickBusyRef.current=true;setQuickBusy(true);setQuickError("");
    try{
      // Finish already-requested edits before sending an existing Hold.
      // This does not rewrite a server batch or invent a new transaction.
      if(batchSyncGuardRef.current.hasPendingDebounce)flushBatchSyncToServer();
      const deadline=Date.now()+7000;
      while((batchSyncGuardRef.current.inFlightCount>0||batchSyncGuardRef.current.hasPendingDebounce||dirtyBatchIdsRef.current.size>0)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
      if(batchSyncGuardRef.current.inFlightCount>0||batchSyncGuardRef.current.hasPendingDebounce||dirtyBatchIdsRef.current.size>0||(!demoMode&&syncStatusRef.current.lastSyncError)){
        setQuickError("Perubahan batch belum terkonfirmasi. Tunggu sinkronisasi sebelum mengirim.");return;
      }
      const batch=batchStateRef.current.batches.find(b=>b.id===id&&b.status==="Hold");
      if(!batch||!batch.items.length||batch.items.some(i=>denyCatalogItem(i.sku))){setQuickError("Periksa kembali isi batch sebelum dikirim.");return;}
      const payment=normalizePosPayment(batch.paymentConfig);
      if("error" in payment){setQuickError(payment.error);return;}
      const paymentError=validatePosPaymentCatalog(payment.config,{bankPromos:safeBanks,bnplProviders:safeBnpl,tradeInDevices:safeTradeIn});
      if(paymentError){setQuickError(paymentError);return;}
      if(!validateMemberMapPhone(batch.memberMapPhone).valid){setQuickError("Nomor MAP tidak valid.");return;}
      setSavedHoldPendingId(id);setQuickSimulation(true);
      const response=await storeOpsApi.setBatchStatus(id,"finished_etp");
      const saved=response.state?.batches.find(b=>b.id===id);
      if(!response.ok||response.syncError||(!demoMode&&response.storageBackend!=="apps_script")||!saved||(!isBatchInEtpQueue(saved.status)&&saved.status!=="etp_completed")){
        if(response.statusCode===409&&response.state&&saved?.status==="Hold"&&(demoMode||response.storageBackend==="apps_script"))setSavedHoldPendingId(null);
        setQuickError(response.error||"Pengiriman belum terkonfirmasi. Periksa antrean sebelum mengulang.");return;
      }
      applyServerStoreOpsState(response.state!);setSavedHoldPendingId(null);setWorkspaceHoldId(null);setQuickSimulation(false);setActiveTab("CHECK_PRICE");setQuickReceipt(`Antrean #${saved.batchNumber} sudah masuk ke kasir.`);
    }catch{setQuickError("Pengiriman belum terkonfirmasi. Periksa antrean sebelum mengulang.");}
    finally{quickBusyRef.current=false;setQuickBusy(false);}
  };

  const handleAddDeviceToCart = (device: MasterDevice) => {
    enqueueCartItem({
      id: device.Device_ID,
      sku: device.SAP_Article,
      name: `${device.Model_Varian}${
        device.Storage && device.Storage !== "-" ? ` (${device.Storage})` : ""
      }`,
      category: "Device",
      segmen: device.Segmen_Target,
      brand: "Apple",
      price: device.Harga_SRP_Promo,
    });
  };

  const handleAddAccToCart = (acc: AccessoryItem | Record<string, any>) => {
    const raw = acc as Record<string, any>;
    const sku = asText(raw.SAP_Article ?? raw.sku, "-");
    const brand = asText(raw.Merek ?? raw.brand, "Apple");
    const name = asText(raw.Nama_Produk ?? raw.namaProduk, sku);
    const price = asNumber(
      raw.Harga_Promo ?? raw.hargaAktif ?? raw.Harga_Normal ?? raw.hargaNormal,
      0
    );
    const isBest =
      raw.Label_Best_Seller === "BEST SELLER" ||
      raw.isBestSeller === true ||
      asText(raw.Label_Best_Seller ?? raw.labelBestSeller).toUpperCase().includes("BEST");

    enqueueCartItem({
      id: asText(raw.Acc_ID, `ACC-${sku}`),
      sku,
      name: brand ? `${brand} - ${name}` : name,
      category: "Accessory",
      brand,
      bestSeller: isBest,
      price,
    });
  };

  const handleAddQoalaToCart = (tier: QoalaTier, duration: 12 | 18 | 24) => {
    const sku =
      duration === 12
        ? tier.SKU_12_Bln
        : duration === 18
        ? tier.SKU_18_Bln || `${tier.Kode_Tier}-18M`
        : tier.SKU_24_Bln;
    const price =
      duration === 12
        ? tier.Premi_12_Bln
        : duration === 18
        ? tier.Premi_18_Bln || Math.round((tier.Premi_24_Bln || 0) * 0.89)
        : tier.Premi_24_Bln;
    enqueueCartItem({
      id: `${tier.Tier_ID}-${duration}M`,
      sku,
      name: `Proteksi Qoala ${tier.Kode_Tier} (${duration} Bulan)`,
      category: "Qoala",
      brand: "Qoala",
      price,
    });
  };

  const handleAddVasToCart = (vas: MasterVasItem) => {
    const pricing = getVasEffectivePricing(vas);
    const label = `${vas.provider ? `${vas.provider} - ` : ""}${vas.namaLayananVas}`;
    enqueueCartItem({
      id: `VAS-${vas.sku || `${vas.provider}-${vas.namaLayananVas}`}`,
      sku: vas.sku || vas.articleMapemall || "VAS",
      name: label,
      category: "VAS",
      brand: vas.provider,
      price: pricing.activePrice,
    });
  };

  const handleAddManualItem = (name: string, sku: string, price: number) => {
    enqueueCartItem({
      id: `MANUAL-${sku}-${Date.now()}`,
      sku,
      name,
      category: "Manual",
      price,
    });
  };

  const handleUpdateQty = (id: string, delta: number) => {
    const active = getActiveBatch(batchStateRef.current);
    if (!active) return;
    if (delta > 0) {
      const targetItem = active.items.find((it) => it.id === id);
      if (targetItem) {
        if(denyCatalogItem(targetItem.sku)){warnQuarantine();return;}
        const sohCheck = getRemainingSohAvailabilityForCartAction({
          sku: targetItem.sku,
          altSkus: resolveCatalogAltSkus(targetItem.sku),
          category: targetItem.category,
          sohItems: sohStateRef.current.items,
          batches: batchStateRef.current.batches,
          sohExplicitlyCleared: sohStateRef.current.explicitlyCleared,
        });
        if (sohCheck.tracked && sohCheck.availableQty < delta) {
          if (sohCheck.availableQty <= 0) {
            setNotice({
              type: "warn",
              text: `Stok SOH "${targetItem.name}" mencapai batas maksimal (${sohCheck.onHandQty} unit tersedia / di-Hold).`,
            });
            return;
          }
          delta = sohCheck.availableQty;
        }
      }
    }
    updateBatchState((prev) => updateBatchItemQty(prev, active.id, id, delta));
  };

  const handleRemoveItem = (id: string) => {
    const active = getActiveBatch(batchStateRef.current);
    if (!active) return;
    updateBatchState((prev) => removeBatchItem(prev, active.id, id));
  };

  const handleClearCart = () => {
    const active = getActiveBatch(batchStateRef.current);
    if (!active) return;
    updateBatchState((prev) => clearBatchItems(prev, active.id));
  };

  const handleResetAllToDefault = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(MANUAL_OVERRIDE_KEY);
    } catch {}
    void clearMasterBundleIdb();
    setDevices([]);
    setAccessories([]);
    setMasterVas([]);
    setCcBnplTable(undefined);
    setProdukFokus([]);
    setQoalaTiers([]);
    setBankPromos([]);
    setBnplProviders([]);
    setTradeInDevices([]);
    setLobDevices([]);
    syncFromGoogleSheets(true);
  };

  const activeBatch = getActiveBatch(batchState);
  const totalCartQty = countTotalBatchItems(batchState.batches);
  const knownStaffNames = collectKnownStaffNames(batchState.batches);
  const todayWib = getOperationalDateParts(new Date(wibMinuteTick));

  const mappedPricelistDevices = useMemo(()=>safeDevices.map((d: any) => ({
    SKU: asText(d.SAP_Article),
    UPC: asText(d.UPC || d.Barcode_EAN),
    LOB: detectLob(d.Model_Varian, d.Kategori),
    Model: asText(d.Model_Varian),
    Storage: asText(d.Storage),
    Warna: asText(d.Warna),
    Segmen: asText(d.Segmen_Target),
    SRP: asNumber(d.MSRP_Normal ?? d.Harga_Normal ?? d.Harga_SRP_Promo),
    Promo: asNumber(d.Harga_SRP_Promo),
    Nominal_Diskon: asNumber(d.Nominal_Diskon),
    Badge: asText(d.Label_Best_Seller),
  })),[safeDevices]);

  const mappedPricelistAccessories = useMemo(()=>safeAccessories.map((a: any) => ({
    SKU: asText(a.SAP_Article),
    SN: asText(a.Serial_Number),
    Tier: asText(
      a.Kategori_Aksesoris || a.Kategori || a.Tier_Casing || a.Segmen,
      "Aksesoris"
    ),
    Merk: asText(a.Merek, "-"),
    Nama_Produk: asText(a.Nama_Produk),
    SRP: asNumber(a.Harga_Normal ?? a.Harga_Promo),
    Promo: asNumber(a.Harga_Promo),
    Nominal_Diskon: asNumber(a.Nominal_Diskon),
    Badge: asText(a.Label_Best_Seller),
  })),[safeAccessories]);

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 px-4">
        <div className="min-h-[44px] flex items-center gap-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
          <div className="relative w-9 h-9 flex items-center justify-center shrink-0">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-blue-200 dark:border-blue-900 border-t-blue-600 dark:border-t-blue-400 animate-spin"
            />
            <div className="w-6 h-6 rounded-lg bg-white p-0.5 border border-slate-200/90 dark:border-slate-700 flex items-center justify-center shadow-xs">
              <img
                src="/assets/digichoice-logo-256.png"
                alt="Logo DigiChoice"
                width={20}
                height={20}
                className="w-5 h-5 object-contain"
              />
            </div>
          </div>
          <span role="status">{authRetrying ? "Koneksi server sedang terganggu. Memverifikasi sesi kembali otomatis, tidak perlu login ulang." : "Memverifikasi sesi harian toko..."}</span>
        </div>
      </div>
    );
  }

  if (!authUser && demoMode) return (<main className="min-h-screen flex items-center justify-center bg-slate-950 p-6"><section className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-xl text-center"><p className="text-xs font-bold text-blue-600">DIGICHOICE • PREVIEW</p><h1 className="text-2xl font-bold mt-3">Masuk ke mode uji</h1><p className="text-sm text-slate-600 mt-3">Masuk dengan perspektif Bagas (MT) termasuk akses upload. Tanpa NIK/password asli; seluruh perubahan disimpan lokal di preview, bukan database toko.</p><button className="mt-6 w-full rounded-xl bg-blue-600 px-4 py-3 font-bold text-white" onClick={()=>{setAuthUser(qaUser());switchMobileLayout(true);setActiveTab("CHECK_PRICE");}}>Masuk sebagai Bagas (MT Preview)</button></section></main>);
  if (authUser&&layoutSessionRef.current&&layoutSessionRef.current!==authUser.nik+":"+authUser.issuedAt) {
    return <main className="min-h-screen grid place-items-center text-sm text-slate-500">Menyiapkan sesi POS...</main>;
  }
  if (!authUser) {
    return (
      <StaffLoginGate
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        expiredNotice={authExpiredNotice}
        onDismissExpiredNotice={() => setAuthExpiredNotice(false)}
      />
    );
  }

  const activeBatchItemCount = activeBatch
    ? activeBatch.items.reduce((sum, item) => sum + Math.max(0, Number(item.qty || 0)), 0)
    : 0;
  const readyEtpCount = getReadyEtpBatches(batchState.batches).length;
  const completedEtpCount = getCompletedEtpBatches(batchState.batches).length;

  const handleNavigateToComparisonCtx = (ctx: FocusedDeviceContext & { deviceId?: string }) => {
    const targetLob = isValidComparisonLob(ctx.lob) ? ctx.lob : "iPhone";
    setComparisonState((prev) => ({
      ...selectComparisonTargetModel(changeComparisonLob(prev, targetLob), ctx.model),
      ...(ctx.deviceId ? { selectedTargetVariantId: ctx.deviceId } : {}),
    }));
    handleFocusedDeviceChange(ctx);
    setActiveTab("COMPARISON");
  };

  const handleNavigateToCompatibleAccessoriesCtx = (ctx: FocusedDeviceContext) => {
    handleFocusedDeviceChange(ctx);
    setAccessoriesSubTab("all");
    setActiveTab("ACCESSORIES");
  };


  const showStaleBanner =
    isOffline || hasStaleSheetsData || Boolean(syncStatus.lastSyncError);

  const handleRetryGlobalSync = async () => {
    if (isRetryingSync) return;
    setIsRetryingSync(true);
    try {
      const snap = await fetchStoreOpsSnapshotDetailed();
      if (snap.ok && snap.state) {
        applyServerStoreOpsState(snap.state, { fromRemoteSync: true });
        const nextStatus: SyncStatusInfo = {
          connected: true,
          storageBackend: snap.storageBackend ?? syncStatusRef.current.storageBackend,
          lastSyncError: null,
          lastSyncedAt: snap.serverNowIso || new Date().toISOString(),
        };
        syncStatusRef.current = nextStatus;
        setSyncStatus(nextStatus);
        setIsOffline(false);
      } else if (snap.error) {
        const nextStatus: SyncStatusInfo = {
          connected: false,
          storageBackend: snap.storageBackend ?? syncStatusRef.current.storageBackend,
          lastSyncError: snap.error,
          lastSyncedAt: syncStatusRef.current.lastSyncedAt,
        };
        syncStatusRef.current = nextStatus;
        setSyncStatus(nextStatus);
      }
      await syncFromGoogleSheets(true, "quick");
    } finally {
      setIsRetryingSync(false);
    }
  };

  const sharedBanners = (
    <>
      {/* 1-Line Offline / Stale Cache Banner */}
      {showStaleBanner && (
        <div
          data-testid="sync-warning-banner"
          role="status"
          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200 px-3 py-1.5 sm:px-4 text-xs font-semibold"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate">Menampilkan data tersimpan</span>
          </div>
          <button
            type="button"
            data-testid="retry-stale-sync-btn"
            onClick={() => void handleRetryGlobalSync()}
            disabled={isRetryingSync || isSyncingSheets}
            className="min-h-[44px] sm:min-h-[32px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRetryingSync || isSyncingSheets ? "animate-spin" : ""}`} />
            <span>Coba Lagi</span>
          </button>
        </div>
      )}

      {/* Temporary Storage Warning Banner when backend falls back to memory/disk */}
      {!customerMode &&
        storeOpsHydrated &&
        !showStaleBanner &&
        !demoMode && (syncStatus.storageBackend === "memory" || syncStatus.storageBackend === "disk") && (
          <div
            data-testid="temp-storage-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200 px-3 py-2 text-xs font-medium"
          >
            <span>
              Mode penyimpanan sementara aktif — hubungi SPV/admin toko agar koneksi pusat terhubung supaya stok &amp; keranjang tersimpan antar perangkat.
            </span>
          </div>
        )}

      {/* Honest Empty SOH Banner (only when connected to Google Apps Script) */}
      {!customerMode &&
        storeOpsHydrated &&
        sohItems.length === 0 &&
        !showStaleBanner &&
        syncStatus.storageBackend === "apps_script" && (
          <div
            data-testid="empty-soh-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 px-3 py-2 text-xs"
          >
            <span>
              {uiMode === "new"
                ? 'Belum ada data stok toko tersimpan. Gunakan menu "Upload Data" di sidebar untuk mengunggah file stok terbaru.'
                : "Belum ada data stok toko tersimpan. Silakan unggah file stok terbaru untuk menampilkan stok aktif."}
            </span>
            {uiMode !== "new" && (
              <button
                type="button"
                onClick={() => setIsUploadOpen(true)}
                className="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
              >
                Upload Stok
              </button>
            )}
          </div>
        )}

      {/* Main Notice Toast */}
      {notice && (
        <div
          data-testid="app-notice-banner"
          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 sm:px-4 sm:py-3 text-xs sm:text-sm ${
            notice.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : notice.type === "error"
              ? "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold shrink-0">
            ✕
          </button>
        </div>
      )}
    </>
  );

  const currentUnifiedDraft=savedPosHold??makeLocalPosDraft(displayedPosBatchNumber??0,quickItems,quickStaff||authUser.name,quickMember,quickPayment);
  const unifiedDraftSimulator=(compact:boolean)=><PaymentSimulatorView
    posCompact={compact} draftOnly posBusy={quickBusy} posPending={quickPending||savedHoldPending} posError={quickError} hasBottomNav={!compact&&uiMode==="legacy"}
    batches={[]} activeBatch={currentUnifiedDraft}
    devices={sohAvailableDevices} accessories={sohAvailableAccessories} allDevices={safeDevices} allAccessories={safeAccessories} sohItems={sellableSohItems}
    qoalaTiers={safeQoala} bankPromos={safeBanks} bnplProviders={safeBnpl} tradeInDevices={safeTradeIn} activePromos={sellablePromos}
    staffPresets={staffPresets} sohQtyBySku={sohQtyBySku} isCartLocked={isCartLocked||quickBusy}
    onSelectBatch={()=>{}} onOpenNewBatchModal={()=>{}} onDeleteBatch={()=>{}}
    onSetBatchStatus={(_id,status)=>{if(status==="finished_etp"){if(savedPosHold)void sendSavedPosHold();else void commitQuickDraft(true);}}}
    onUpdateBatchMeta={(_id,patch)=>{if(quickBusyRef.current||quickIdRef.current||savedHoldPendingId)return;if(savedPosHold)handleUpdateBatchMeta(savedPosHold.id,patch);else{if(patch.paymentConfig)updateQuickPayment(patch.paymentConfig);if(patch.staffName!==undefined)setQuickStaff(patch.staffName);if(patch.memberMapPhone!==undefined)setQuickMember(patch.memberMapPhone);}}}
    onUpdateQty={savedPosHold?(id,delta)=>{if(!savedHoldPendingId&&!quickBusyRef.current)handleUpdateQty(id,delta)}:quickChangeById} onRemoveItem={savedPosHold?id=>{if(!savedHoldPendingId&&!quickBusyRef.current)handleRemoveItem(id)}:quickRemoveById}
    onClearCart={savedPosHold?()=>{if(!savedHoldPendingId&&!quickBusyRef.current)handleClearCart()}:clearQuickDraft}
    onAddDeviceToCart={handleAddDeviceToCart} onAddAccToCart={handleAddAccToCart} onAddQoalaToCart={handleAddQoalaToCart} onAddManualItem={handleAddManualItem}
    onOpenBarcodeModal={()=>setActiveTab("CHECK_PRICE")}
  />;
  const sharedMainViews = (
    <>
      {posAvailable && !customerMode && !posMode && activeTab!=="SIMULATOR" && (["CHECK_PRICE","COMPARISON","ACCESSORIES","PRICELIST"].includes(activeTab)||quickItems.length>0) && (
        <QuickCartStrip batchNumber={displayedPosBatchNumber} items={currentUnifiedDraft.items} staff={currentUnifiedDraft.staffName} staffName={authUser.name} staffOptions={staffPresets}
          member={currentUnifiedDraft.memberMapPhone} isOpen={quickOpen} busy={quickBusy} pending={quickPending||savedHoldPending} receipt={quickReceipt} error={quickError}
          onOpen={setQuickOpen} onStaff={name=>savedPosHold?(!savedHoldPending&&handleUpdateBatchMeta(savedPosHold.id,{staffName:name})):setQuickStaff(name)} onMember={phone=>savedPosHold?(!savedHoldPending&&handleUpdateBatchMeta(savedPosHold.id,{memberMapPhone:phone})):setQuickMember(phone)} onQty={changeUnifiedPosQty}
          onSend={()=>{if(savedHoldPending)void sendSavedPosHold();else if(quickPending)void commitQuickDraft(true);else openQuickSimulation();}} onSimulation={openQuickSimulation} />
      )}
      {activeTab === "CHECK_PRICE" && !posMode && (
        <BarcodeModal
          mode="page"
          directCart={useQuickDraft}
          isOpen={true}
          onClose={() => {}}
          devices={sohAvailableDevices}
          accessories={sohAvailableAccessories}
          qoalaTiers={safeQoala}
          masterVas={safeVas}
          activePromos={sellablePromos}
          isCartLocked={isCartLocked}
          sohQtyBySku={sohQtyBySku}
          onAddDeviceToCart={handleAddDeviceToCart}
          onAddAccToCart={handleAddAccToCart}
          onAddVasToCart={handleAddVasToCart}
          onAddBundleToCart={openTargetCartModal}
          onNavigateToCompatibleAccessories={handleNavigateToCompatibleAccessoriesCtx}
          onNavigateToComparison={handleNavigateToComparisonCtx}
        />
      )}

      {activeTab === "COMPARISON" && (
        <ComparisonMatrixView
          customDevices={comparisonDevices.map((d: any) => ({
            id: asText(d.Device_ID),
            SKU: asText(d.SAP_Article),
            UPC: asText(d.UPC),
            Barcode: asText(d.Barcode_EAN),
            LOB: detectLob(d.Model_Varian, d.Kategori),
            Model: asText(d.Model_Varian),
            Series: asText(d.Seri_Keluarga),
            Storage: asText(d.Storage),
            Color: asText(d.Warna),
            Segment: asText(d.Segmen_Target),
            Chip: asText(d.Chipset_AI),
            Display: asText(d.Layar_Refresh_Rate),
            Camera: asText(d.Kamera_Utama),
            Battery: asText(d.Baterai_Port),
            Year: asText(d.Tahun_Rilis),
            Status: asText(d.Status_SKU, "Active"),
            SRP: asNumber(d.MSRP_Normal ?? d.Harga_Normal ?? d.Harga_SRP_Promo),
            Promo: asNumber(d.Harga_SRP_Promo),
            Nominal_Diskon: asNumber(d.Nominal_Diskon),
          }))}
          lobDevices={lobDevices}
          accessories={sohAvailableAccessories}
          qoalaTiers={safeQoala}
          activePromos={sellablePromos}
          isCartLocked={isCartLocked}
          sohQtyBySku={sohQtyBySku}
          customerMode={customerMode}
          comparisonState={comparisonState}
          onComparisonStateChange={setComparisonState}
          onResetComparison={handleResetComparison}
          onAddToCart={(item) =>
            enqueueCartItem({
              id: `${item.sku}-${item.category}`,
              sku: item.sku,
              name: item.name,
              category:
                item.category.includes("Qoala") || item.name.toLowerCase().includes("qoala")
                  ? "Qoala"
                  : item.category.includes("Bundle") || item.category.includes("Accessory")
                  ? "Accessory"
                  : "Device",
              price: item.price,
            })
          }
          onAddBundleToCart={openTargetCartModal}
          onFocusedDeviceChange={handleFocusedDeviceChange}
          onNavigateToCompatibleAccessories={handleNavigateToCompatibleAccessoriesCtx}
        />
      )}

      {activeTab === "ACCESSORIES" && (
        <AccessoriesCatalogView
          accessories={sohAvailableAccessories}
          qoalaTiers={safeQoala}
          masterVas={safeVas}
          isCartLocked={isCartLocked}
          sohQtyBySku={sohQtyBySku}
          customerMode={customerMode}
          focusedDeviceContext={focusedDeviceContext}
          onClearFocusedDeviceContext={() => setFocusedDeviceContext(null)}
          onAddAccToCart={handleAddAccToCart}
          onAddQoalaToCart={handleAddQoalaToCart}
          onAddVasToCart={handleAddVasToCart}
          activeTab={uiMode === "new" ? accessoriesSubTab : undefined}
          onActiveTabChange={setAccessoriesSubTab}
          hideInternalTabs={uiMode === "new"}
        />
      )}

      {activeTab === "PROMO" && (
        <PromoBerjalanView
          activePromos={sellablePromos}
          ccBnplTable={ccBnplTable}
          devices={mappedPricelistDevices}
          accessories={mappedPricelistAccessories}
          selectedScope={uiMode === "new" ? promoScope : undefined}
          onSelectedScopeChange={setPromoScope}
          hideInternalTabs={uiMode === "new"}
          hideUploadButtons={uiMode === "new"}
          onTogglePromo={(id) => {
            if (authUser.role !== "SPV") { setNotice({type:"warn",text:"Perubahan status promo hanya tersedia untuk SPV."}); return; }
            void storeOpsApi.togglePromo(id).then((res) => {
              if (res.ok && res.state) applyServerStoreOpsState(res.state);
            });
          }}
          onOpenUploadPromo={(preset = "PROMO") => {
            setUploadInitialDataset(preset);
            setIsUploadOpen(true);
          }}
          onClearPromos={handleClearPromos}
        />
      )}

      {activeTab === "SIMULATOR" && (quickSimulation||quickItems.length>0) && posAvailable && !customerMode && (
        <><div className="flex items-center justify-between gap-2 mb-3"><span className="text-xs text-slate-500">Keranjang masih aktif · belum dikirim</span><button type="button" disabled={quickBusy||quickPending||savedHoldPending} onClick={()=>setActiveTab("CHECK_PRICE")} className="min-h-10 px-3 rounded-xl bg-blue-600 text-white font-bold text-xs">+ Tambah produk</button></div>{unifiedDraftSimulator(false)}</>
      )}
      {activeTab === "SIMULATOR" && !((quickSimulation||quickItems.length>0)&&posAvailable&&!customerMode) && (
        <PaymentSimulatorView
          batches={batchState.batches}
          activeBatch={activeBatch}
          devices={sohAvailableDevices}
          accessories={sohAvailableAccessories}
          allDevices={safeDevices}
          allAccessories={safeAccessories}
          sohItems={sellableSohItems}
          qoalaTiers={safeQoala}
          bankPromos={safeBanks}
          bnplProviders={safeBnpl}
          tradeInDevices={safeTradeIn}
          activePromos={sellablePromos}
          staffPresets={staffPresets}
          isCartLocked={isCartLocked}
          sohQtyBySku={sohQtyBySku}
          customerMode={customerMode}
          hasBottomNav={uiMode === "legacy"}
          onSelectBatch={handleSelectBatch}
          onOpenNewBatchModal={() => {
            if (guardCartLock()) return;
            pendingItemsRef.current = [];
            setPendingQueue([]);
            setStaffModal({ open: true, mode: "new_batch" });
          }}
          onDeleteBatch={handleDeleteBatch}
          onSetBatchStatus={handleSetBatchStatus}
          onUpdateBatchMeta={handleUpdateBatchMeta}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveItem}
          onClearCart={handleClearCart}
          onAddDeviceToCart={handleAddDeviceToCart}
          onAddAccToCart={handleAddAccToCart}
          onAddQoalaToCart={handleAddQoalaToCart}
          onAddManualItem={handleAddManualItem}
          onOpenBarcodeModal={() => setActiveTab("CHECK_PRICE")}
          onOpenReadyEtp={() => setActiveTab("READY_ETP")}
        />
      )}

      {activeTab === "READY_ETP" && (
        <ReadyEtpQueueView
          batches={visibleEtpBatches} pending={etpBusy} completing={etpCompleting} error={etpError}
          devices={safeDevices}
          accessories={safeAccessories}
          sohItems={sohItems}
          bankPromos={safeBanks}
          bnplProviders={safeBnpl}
          tradeInDevices={safeTradeIn}
          activePromos={activePromos}
          onToggleItemCheck={handleToggleEtpItemCheck}
          onCompleteBatchEtp={handleCompleteEtpBatch}
          onRevertBatchToHold={(batchId) => {if(!etpBusy)handleSetBatchStatus(batchId, "Hold")}}
          onToggleBatchPromoDisabled={handleToggleBatchPromoDisabled}
          onGoToSimulator={() => setActiveTab("SIMULATOR")}
        />
      )}

      {activeTab === "COMPLETED_ETP" && (
        <CompletedEtpView
          batches={batchState.batches}
          devices={safeDevices}
          accessories={safeAccessories}
          sohItems={sohItems}
          bankPromos={safeBanks}
          bnplProviders={safeBnpl}
          tradeInDevices={safeTradeIn}
          activePromos={activePromos}
          onOpenReadyEtp={() => setActiveTab("READY_ETP")}
        />
      )}

      {activeTab === "PRICELIST" && (
        <MasterPricelistView
          customDevices={mappedPricelistDevices}
          customAccessories={mappedPricelistAccessories}
          customMasterVas={safeVas}
          ccBnplTable={ccBnplTable}
          customQoala={safeQoala.flatMap((q: any) => {
            const kodeTier = asText(q.Kode_Tier, "QOALA");
            const minH = asNumber(q.Min_Harga, -1);
            const maxH = asNumber(q.Max_Harga, -1);
            const rangeLabel =
              minH >= 0 && maxH > 0
                ? `Harga Device: Rp ${minH.toLocaleString("id-ID")} – Rp ${maxH.toLocaleString("id-ID")}`
                : undefined;

            const premi12 = asNumber(q.Premi_12_Bln);
            const premi18 = asNumber(q.Premi_18_Bln);
            const premi24 = asNumber(q.Premi_24_Bln);

            const items = [
              {
                SKU_ETP: asText(q.SKU_12_Bln, `${kodeTier}-12M`),
                Durasi: "12 Bulan",
                Tier: kodeTier,
                RangeHarga: rangeLabel,
                Nama_Paket: `Proteksi Qoala ${kodeTier} (12 Bulan)`,
                SRP: asNumber(q.SRP_12_Bln, Math.round(premi12 * 1.25)),
                Premi: premi12,
              },
            ];

            if (premi18 > 0) {
              items.push({
                SKU_ETP: asText(q.SKU_18_Bln, `${kodeTier}-18M`),
                Durasi: "18 Bulan",
                Tier: kodeTier,
                RangeHarga: rangeLabel,
                Nama_Paket: `Proteksi Qoala ${kodeTier} (18 Bulan)`,
                SRP: asNumber(q.SRP_18_Bln, Math.round(premi18 * 1.2)),
                Premi: premi18,
              });
            }

            if (premi24 > 0) {
              items.push({
                SKU_ETP: asText(q.SKU_24_Bln, `${kodeTier}-24M`),
                Durasi: "24 Bulan",
                Tier: kodeTier,
                RangeHarga: rangeLabel,
                Nama_Paket: `Proteksi Qoala ${kodeTier} (24 Bulan)`,
                SRP: asNumber(q.SRP_24_Bln, Math.round(premi24 * 1.2)),
                Premi: premi24,
              });
            }

            return items;
          })}
          customTradeIn={safeTradeIn.map((t: any, i: number) => ({
            ID: asText(t.TradeIn_ID || t.Device_ID, `TI-${i + 1}`),
            Brand: asText(t.Brand || t.Merek, ""),
            Kategori: asText(t.Kategori, ""),
            Model: asText(t.Tipe_Device_Lama || t.Model || t.Model_Varian, "-"),
            Storage: asText(t.Storage),
            Estimasi_Harga: asNumber(
              t.Harga_Grade_A || t.Harga_TradeIn || t.Estimasi_Harga || t.Harga
            ),
            Harga_Grade_B: asNumber(t.Harga_Grade_B),
            Harga_Grade_C: asNumber(t.Harga_Grade_C),
          }))}
          isCartLocked={isCartLocked}
          sohItems={sohItems}
          batches={batchState.batches}
          sohDeductionLogs={sohDeductionLogs}
          activePromos={sellablePromos}
          onSeedDefaultSoh={handleSeedDefaultSoh}
          onTogglePromo={(id) => {
            if (authUser.role !== "SPV") { setNotice({type:"warn",text:"Perubahan status promo hanya tersedia untuk SPV."}); return; }
            void storeOpsApi.togglePromo(id).then((res) => {
              if (res.ok && res.state) applyServerStoreOpsState(res.state);
            });
          }}
          onClearPromos={handleClearPromos}
          onAddToCart={(item) =>
            enqueueCartItem({
              id: `${item.sku}-${item.category || "Master"}`,
              sku: item.sku,
              name: item.name,
              category: item.category || "Device",
              price: item.price,
            })
          }
          onOpenUpload={(preset = "ALL_SHEETS") => {
            setUploadInitialDataset(preset);
            setIsUploadOpen(true);
          }}
          onSyncSheets={(mode = "full") => syncFromGoogleSheets(true, mode)}
          isSyncing={isSyncingSheets}
          sheetSyncStatuses={sheetSyncStatuses}
          lastSyncMode={lastSyncMode}
          lastSyncAt={lastSyncAt}
          onNavigateToComparison={handleNavigateToComparisonCtx}
          onNavigateToCompatibleAccessories={handleNavigateToCompatibleAccessoriesCtx}
          subMenu={uiMode === "new" ? pricelistSubMenu : undefined}
          onSubMenuChange={setPricelistSubMenu}
          activeMasterTab={uiMode === "new" ? masterPricelistTab : undefined}
          onActiveMasterTabChange={setMasterPricelistTab}
          sohSubTab={uiMode === "new" ? sohSubTab : undefined}
          onSohSubTabChange={setSohSubTab}
          promoScope={uiMode === "new" ? promoScope : undefined}
          onPromoScopeChange={setPromoScope}
          hideInternalTabs={uiMode === "new"}
          hideUploadButtons={uiMode === "new"}
        />
      )}

      {activeTab === "HISTORY" && (
        <ActivityHistoryView
          activityHistory={activityHistory}
          dailyOps={dailyOps}
          activeBatches={batchState.batches}
          staffPresets={staffPresets}
          isCartLocked={isCartLocked}
          isExecutingBod={isExecutingBod}
          bodNeedsVerification={bodFeedback?.kind==="uncertain"}
          onExecuteBod={handleExecuteBod}
          onRunManualEod={handleRunManualEod}
        />
      )}

      {activeTab === "SETTINGS" && (
        <SettingsView
          uiMode={uiMode}
          onChangeUiMode={handleChangeUiMode}
          darkMode={darkMode}
          onToggleDarkMode={handleToggleDarkMode}
          customerMode={customerMode}
          onToggleCustomerMode={handleToggleCustomerMode}
          authUser={authUser}
          onLogout={handleLogout}
          isSyncingSheets={isSyncingSheets}
          lastSyncAt={lastSyncAt}
          lastSyncMode={lastSyncMode}
          sheetSyncStatuses={sheetSyncStatuses}
          onSyncSheets={(mode) => syncFromGoogleSheets(true, mode)}
          onOpenUpload={() => {
            setUploadInitialDataset("ALL_SHEETS");
            setIsUploadOpen(true);
          }}
          onOpenHistory={() => setActiveTab("HISTORY")}
          isCartLocked={isCartLocked}
        />
      )}
    </>
  );

  const batchDrawerModal =
    uiMode === "new" && isBatchDrawerOpen && !customerMode ? (
      <div
        className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 pt-14 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label="Manajemen Batch Aktif"
        onClick={() => setIsBatchDrawerOpen(false)}
      >
        <div
          className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
              Manajemen Batch
            </div>
            <button
              type="button"
              onClick={() => setIsBatchDrawerOpen(false)}
              aria-label="Tutup panel batch"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <ActiveStaffBatchBar
            layout="vertical"
            batches={batchState.batches}
            activeBatch={activeBatch}
            nextBatchNumber={batchState.nextBatchNumber}
            knownStaffNames={knownStaffNames}
            staffPresets={staffPresets}
            isCartLocked={isCartLocked}
            isExecutingBod={isExecutingBod}
            bodNeedsVerification={bodFeedback?.kind==="uncertain"}
            onExecuteBod={handleExecuteBod}
            onSelectBatch={handleSelectBatch}
            onStartQuickBatch={handleStartQuickBatch}
            onOpenNewBatchModal={() => {
              setIsBatchDrawerOpen(false);
              if (guardCartLock()) return;
              pendingItemsRef.current = [];
              setPendingQueue([]);
              setStaffModal({ open: true, mode: "new_batch" });
            }}
            onToggleStatus={handleSetBatchStatus}
            onUpdateMemberPhone={(batchId, phone) =>
              handleUpdateBatchMeta(batchId, { memberMapPhone: phone })
            }
            onOpenSimulator={() => {
              setIsBatchDrawerOpen(false);
              setActiveTab("SIMULATOR");
            }}
          />
        </div>
      </div>
    ) : null;

  return (
    <div className="min-h-screen max-w-full overflow-x-clip flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {authRetrying&&!customerMode&&<div role="status" data-testid="auth-rechecking-banner" className="relative z-50 bg-amber-50 text-amber-900 px-3 py-2 text-center text-xs font-semibold">Sesi sedang diverifikasi ulang. Keranjang tetap tersedia.</div>}
      {demoMode && !posMode && <div role="status" className="relative z-50 bg-amber-100 px-4 py-2 text-center text-xs font-bold text-amber-900">PREVIEW MT BAGAS · DATA LOKAL BROWSER · BUKAN PRODUCTION</div>}
      {posMode ? <>
        <MobilePosPreview demo={demoMode} devices={sohAvailableDevices} accessories={sohAvailableAccessories} vas={safeVas} qoala={safeQoala} sohQtyBySku={sohQtyBySku}
          tab={activeTab==="READY_ETP"||activeTab==="COMPLETED_ETP"?activeTab:"CHECK_PRICE"} ready={getReadyEtpBatches(visibleEtpBatches)} completed={getCompletedEtpBatches(batchState.batches)}
          onTab={setActiveTab} onClassic={()=>switchMobileLayout(false)} onCheck={handleToggleEtpItemCheck} onComplete={handleCompleteEtpBatch} etpBusy={etpBusy} etpCompleting={etpCompleting} etpError={etpError}
          stock={pickerStock}
          batchNumber={displayedPosBatchNumber} batchNumberProvisional={!savedPosHold}
          items={currentUnifiedDraft.items} staff={currentUnifiedDraft.staffName} staffOptions={staffPresets} member={currentUnifiedDraft.memberMapPhone} locked={isCartLocked} busy={quickBusy} pending={quickPending||savedHoldPending} error={quickError} receipt={quickReceipt}
          onAdd={addUnifiedPosItems} onQty={changeUnifiedPosQty}
          onStaff={name=>savedPosHold?(!savedHoldPending&&handleUpdateBatchMeta(savedPosHold.id,{staffName:name})):setQuickStaff(name)}
          onMember={phone=>savedPosHold?(!savedHoldPending&&handleUpdateBatchMeta(savedPosHold.id,{memberMapPhone:phone})):setQuickMember(phone)}
          onSend={()=>{if(savedPosHold)void sendSavedPosHold();else void commitQuickDraft(true);}}
          simulation={unifiedDraftSimulator(true)}
          onCamera={()=>setPosCamera(true)} bodBusy={isExecutingBod} bodFeedback={bodFeedback} onStartBod={()=>void handleExecuteBod(authUser.name)}/>
        {posCamera&&<BarcodeModal mode="modal" directCart isOpen onClose={()=>setPosCamera(false)} devices={sohAvailableDevices} accessories={sohAvailableAccessories} qoalaTiers={safeQoala} masterVas={safeVas} activePromos={sellablePromos} isCartLocked={isCartLocked} sohQtyBySku={sohQtyBySku} onAddDeviceToCart={(d)=>{handleAddDeviceToCart(d);setPosCamera(false)}} onAddAccToCart={(a)=>{handleAddAccToCart(a);setPosCamera(false)}} onAddVasToCart={(v)=>{handleAddVasToCart(v);setPosCamera(false)}} onAddBundleToCart={(items)=>{addUnifiedPosItems(items);setPosCamera(false)}}/>}
      </> : uiMode === "new" ? (
        <NewSidebarShell
          layoutToggle={posAvailable&&!customerMode?<button type="button" data-testid="layout-pos" title="Tampilan POS" aria-label="Ganti ke Tampilan POS" onClick={()=>switchMobileLayout(true)} className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-200"><LayoutPanelLeft size={18}/><span className="text-[10px] font-bold">POS</span></button>:null}
          activeTab={activeTab}
          onSelectTab={(tab) => setActiveTab(tab)}
          accessoriesSubTab={accessoriesSubTab}
          onSelectAccessoriesSubTab={setAccessoriesSubTab}
          pricelistSubMenu={pricelistSubMenu}
          onSelectPricelistSubMenu={setPricelistSubMenu}
          sohSubTab={sohSubTab}
          onSelectSohSubTab={setSohSubTab}
          masterPricelistTab={masterPricelistTab}
          onSelectMasterPricelistTab={setMasterPricelistTab}
          promoScope={promoScope}
          onSelectPromoScope={setPromoScope}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebarCollapse={handleToggleSidebarCollapse}
          isMobileDrawerOpen={isMobileDrawerOpen}
          onSetMobileDrawerOpen={setIsMobileDrawerOpen}
          customerMode={customerMode}
          onToggleCustomerMode={handleToggleCustomerMode}
          darkMode={darkMode}
          onToggleDarkMode={handleToggleDarkMode}
          authUser={authUser}
          onLogout={handleLogout}
          activeBatchItemCount={posAvailable && !customerMode && quickItems.length ? quickItems.reduce((s,i)=>s+Number(i.qty||1),0):activeBatchItemCount}
          activeBatchNumber={posAvailable&&!customerMode&&quickItems.length?displayedPosBatchNumber:activeBatch?.batchNumber??null}
          readyEtpCount={readyEtpCount}
          completedEtpCount={completedEtpCount}
          isCartLocked={isCartLocked}
          onOpenBatchDrawer={() => {
            if (customerMode) {
              setActiveTab("SIMULATOR");
            } else if(posAvailable && (quickItems.length || savedPosHold || ["CHECK_PRICE","COMPARISON","ACCESSORIES","PRICELIST"].includes(activeTab))){
              setQuickOpen(true);if(!["CHECK_PRICE","COMPARISON","ACCESSORIES","PRICELIST"].includes(activeTab))setActiveTab("CHECK_PRICE");
              window.setTimeout(()=>document.getElementById("quick-cart")?.scrollIntoView({behavior:"smooth",block:"start"}),60);
            } else {
              setIsBatchDrawerOpen(true);
            }
          }}
          isSyncingSheets={isSyncingSheets}
          lastSyncAt={lastSyncAt}
          lastSyncMode={lastSyncMode}
          sheetSyncStatuses={sheetSyncStatuses}
          onQuickSyncSheets={() => syncFromGoogleSheets(true, "quick")}
          onOpenUploadModal={() => {
            setUploadInitialDataset("ALL_SHEETS");
            setIsUploadOpen(true);
          }}
          banners={sharedBanners}
        >
          {sharedMainViews}
          <footer className="mt-8 border-t border-slate-200/70 dark:border-slate-800/70 pt-4 pb-4 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-1.5 text-center sm:text-left">
              <div>
                <strong>DIGI CHOICE</strong> • Digimap Store M238
              </div>
              <div>
                {customerMode
                  ? "Official Apple Retail Advisor"
                  : "Auto-EOD Aktif 23:59 WIB • Master Pricelist November 2026"}
              </div>
            </div>
          </footer>
        </NewSidebarShell>
      ) : (
        <>
      {/* Top Sticky Glass Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/85 dark:bg-slate-950/85 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 h-12 sm:h-16 flex items-center justify-between gap-1.5 sm:gap-3">
          {/* Brand Identity */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl bg-white p-1 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center shadow-md shadow-cyan-500/15">
              <img
                src="/assets/digichoice-logo-256.png"
                alt="Logo DigiChoice"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-[13px] sm:text-lg whitespace-nowrap">
                  DIGI CHOICE
                </span>
                <span className="hidden lg:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 whitespace-nowrap">
                  Sales Workspace
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden lg:block truncate">
                {customerMode
                  ? `${todayWib.dayName}, ${todayWib.dateLabel} · Konsultasi Produk Resmi`
                  : `${todayWib.dayName}, ${todayWib.dateLabel} · ${authUser.name} (${staffRoleLabel(authUser.role)})`}
              </p>
            </div>
          </div>

          {/* Right Action Controls — Customer Mode, Keranjang ETP & ⋮ Lainnya (Staff Only) */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">

            <button
              type="button"
              data-testid="customer-mode-toggle"
              aria-pressed={customerMode}
              onClick={handleToggleCustomerMode}
              className={`inline-flex items-center gap-1.5 p-1.5 sm:p-2 md:px-3 md:py-2 rounded-lg sm:rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                customerMode
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-sm hover:bg-emerald-700"
                  : "bg-slate-200/70 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300/60 dark:border-slate-800 hover:border-emerald-500"
              }`}
              title={
                customerMode
                  ? "Kembali ke Tampilan Staf"
                  : "Aktifkan Tampilan Bersih untuk Customer"
              }
            >
              {customerMode ? (
                <EyeOff className="w-4 h-4 shrink-0" />
              ) : (
                <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span className="hidden md:inline">
                {customerMode ? "Mode Customer Aktif" : "Mode Customer"}
              </span>
            </button>

            <button
              type="button"
              data-testid="header-cart-btn"
              onClick={() => setActiveTab("SIMULATOR")}
              className="relative inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 shadow-sm transition whitespace-nowrap"
              title={
                customerMode
                  ? "Lihat Ringkasan Pilihan & Simulasi Cicilan"
                  : "Buka Keranjang ETP & Simulasi Cicilan"
              }
            >
              <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden md:inline">
                {customerMode ? "Simulasi & Pilihan" : "Keranjang ETP"}
              </span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-white text-blue-700 font-extrabold whitespace-nowrap leading-none tabular-nums">
                {customerMode
                  ? totalCartQty
                  : batchState.batches.length > 0
                  ? `${batchState.batches.length}B • ${totalCartQty}`
                  : "0"}
              </span>
            </button>

            {!customerMode && (
              <div className="relative">
                <button
                  type="button"
                  data-testid="more-menu-btn"
                  aria-expanded={isMoreMenuOpen}
                  aria-label="Menu Lainnya"
                  onClick={() => setIsMoreMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold bg-slate-200/70 dark:bg-slate-900 hover:bg-slate-300/70 dark:hover:bg-slate-800 border border-slate-300/60 dark:border-slate-800 transition"
                  title="Sync Sheets, Upload Excel, Dark Mode, & Keluar"
                >
                  <MoreVertical className="w-4 h-4 text-slate-700 dark:text-slate-200" />
                  <span className="hidden lg:inline">Lainnya</span>
                  {sheetSyncStatuses.some((s) => s.status === "failed") && (
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                  )}
                </button>

                {isMoreMenuOpen && (
                  <div
                    data-testid="more-menu-popover"
                    className="absolute right-0 top-full mt-2 w-80 sm:w-96 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3.5 z-50 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          Menu Operasional Toko
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {authUser.name} ({staffRoleLabel(authUser.role)})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsMoreMenuOpen(false)}
                        aria-label="Tutup menu lainnya"
                        className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Sinkronisasi Google Sheets */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Sinkronisasi Google Sheets
                        </span>
                        <button
                          type="button"
                          data-testid="sync-status-menu-btn"
                          onClick={() => setIsSyncMenuOpen((prev) => !prev)}
                          aria-expanded={isSyncMenuOpen}
                          className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>Status Tab</span>
                          <ChevronDown className="w-3 h-3" />
                        </button>
                      </div>
                      {lastSyncAt && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Terakhir: {lastSyncAt} WIB (
                          {lastSyncMode === "quick" ? "Sync Cepat" : "Sync Penuh"})
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="sync-quick-btn"
                          disabled={isSyncingSheets}
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            syncFromGoogleSheets(true, "quick");
                          }}
                          className="flex flex-col items-start gap-0.5 p-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-left transition disabled:opacity-50"
                        >
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                            <Zap className="w-3.5 h-3.5" />
                            Sync Cepat
                          </span>
                          <span className="text-[10px] text-slate-600 dark:text-slate-400 leading-tight">
                            Promo, BNPL, Trade-In
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="sync-full-btn"
                          disabled={isSyncingSheets}
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            syncFromGoogleSheets(true, "full");
                          }}
                          className="flex flex-col items-start gap-0.5 p-2.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-left transition disabled:opacity-50"
                        >
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-indigo-700 dark:text-indigo-300">
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isSyncingSheets ? "animate-spin" : ""}`}
                            />
                            {isSyncingSheets ? "Syncing..." : "Sync Penuh"}
                          </span>
                          <span className="text-[10px] text-slate-600 dark:text-slate-400 leading-tight">
                            Master Katalog &amp; Qoala
                          </span>
                        </button>
                      </div>

                      {isSyncMenuOpen && sheetSyncStatuses.length > 0 && (
                        <div
                          data-testid="sync-status-popover"
                          className="max-h-44 overflow-y-auto space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800 pr-1"
                        >
                          {sheetSyncStatuses.map((tab) => (
                            <div
                              key={tab.key}
                              className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70"
                            >
                              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                                {tab.tabName}
                              </span>
                              {tab.status === "ok" && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                  <CheckCircle2 className="w-3 h-3" />
                                  {tab.rowCount} brs
                                </span>
                              )}
                              {tab.status === "fallback_gid" && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400 shrink-0">
                                  <AlertTriangle className="w-3 h-3" />
                                  GID ({tab.rowCount})
                                </span>
                              )}
                              {tab.status === "skipped" && (
                                <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                                  Dilewati
                                </span>
                              )}
                              {(tab.status === "failed" || tab.status === "empty") && (
                                <span
                                  className="text-[10px] font-bold text-rose-600 dark:text-rose-400 shrink-0"
                                  title={tab.error || "Gagal dimuat"}
                                >
                                  {tab.status === "empty" ? "Kosong" : "Gagal"}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Aksi Sekunder Lainnya */}
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        data-testid="legacy-switch-to-new-ui-btn"
                        onClick={() => handleChangeUiMode("new")}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition"
                      >
                        <span className="inline-flex items-center gap-2">
                          <LayoutPanelLeft className="w-4 h-4" />
                          <span>Beralih ke Sales Workspace (Sidebar)</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="legacy-open-settings-btn"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          setActiveTab("SETTINGS");
                        }}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Settings className="w-4 h-4" />
                          <span>Pengaturan Tampilan &amp; Aplikasi</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="more-upload-excel-btn"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          setUploadInitialDataset("ALL_SHEETS");
                          setIsUploadOpen(true);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/25 transition"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Upload className="w-4 h-4" />
                          <span>Upload Excel / SOH / Pricelist</span>
                        </span>
                      </button>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            handleToggleDarkMode();
                            setIsMoreMenuOpen(false);
                          }}
                          className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                        >
                          {darkMode ? (
                            <>
                              <Sun className="w-3.5 h-3.5 text-amber-400" />
                              <span>Light Mode</span>
                            </>
                          ) : (
                            <>
                              <Moon className="w-3.5 h-3.5 text-slate-700" />
                              <span>Dark Mode</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            handleLogout();
                          }}
                          className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-600 text-rose-700 dark:text-rose-300 hover:text-white border border-rose-500/25 transition"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Keluar</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Navigation Pill Bar (Desktop & Tablet >= md) */}
        <div className="hidden md:block border-t border-slate-200/60 dark:border-slate-800/60 bg-slate-100/50 dark:bg-slate-900/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              data-testid="nav-tab-check-price"
              onClick={() => setActiveTab("CHECK_PRICE")}
              className={`px-3 py-1.5 rounded-xl text-xs lg:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                activeTab === "CHECK_PRICE"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              Cek Harga
            </button>

            <button
              type="button"
              data-testid="nav-tab-accessories"
              onClick={() => setActiveTab("ACCESSORIES")}
              className={`px-3 py-1.5 rounded-xl text-xs lg:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                activeTab === "ACCESSORIES"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Aksesoris
            </button>

            <button
              type="button"
              data-testid="nav-tab-comparison"
              onClick={() => setActiveTab("COMPARISON")}
              className={`px-3 py-1.5 rounded-xl text-xs lg:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                activeTab === "COMPARISON"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Komparasi
            </button>

            {!customerMode && (
              <button
                type="button"
                data-testid="nav-tab-pricelist"
                onClick={() => setActiveTab("PRICELIST")}
                className={`px-3 py-1.5 rounded-xl text-xs lg:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                  activeTab === "PRICELIST"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Price List (
                {(safeDevices.length + safeAccessories.length).toLocaleString("id-ID")})
              </button>
            )}

            <button
              type="button"
              data-testid="nav-tab-simulator"
              onClick={() => setActiveTab("SIMULATOR")}
              className={`px-3 py-1.5 rounded-xl text-xs lg:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                activeTab === "SIMULATOR"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              Simulasi
            </button>

            {!customerMode && (
              <button
                type="button"
                data-testid="nav-tab-history"
                onClick={() => setActiveTab("HISTORY")}
                className={`px-3 py-1.5 rounded-xl text-xs lg:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                  activeTab === "HISTORY"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Riwayat
              </button>
            )}
            {posAvailable&&!customerMode&&<button type="button" data-testid="layout-pos" title="Tampilan POS" aria-label="Ganti ke Tampilan POS" onClick={()=>switchMobileLayout(true)} className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-200"><LayoutPanelLeft size={18}/><span className="text-[10px] font-bold">POS</span></button>}
          </div>
        </div>
      </header>

      {/* Active Staff & Batch Bar (hidden in Customer Mode) */}
      {!customerMode && (
        <ActiveStaffBatchBar
          batches={batchState.batches}
          activeBatch={activeBatch}
          nextBatchNumber={batchState.nextBatchNumber}
          knownStaffNames={knownStaffNames}
          staffPresets={staffPresets}
          isCartLocked={isCartLocked}
          isExecutingBod={isExecutingBod}
          bodNeedsVerification={bodFeedback?.kind==="uncertain"}
          onExecuteBod={handleExecuteBod}
          onSelectBatch={handleSelectBatch}
          onStartQuickBatch={handleStartQuickBatch}
          onOpenNewBatchModal={() => {
            if (guardCartLock()) return;
            pendingItemsRef.current = [];
            setPendingQueue([]);
            setStaffModal({ open: true, mode: "new_batch" });
          }}
          onToggleStatus={handleSetBatchStatus}
          onUpdateMemberPhone={(batchId, phone) =>
            handleUpdateBatchMeta(batchId, { memberMapPhone: phone })
          }
          onOpenSimulator={() => setActiveTab("SIMULATOR")}
        />
      )}

      <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 lg:px-8 pt-2.5 sm:pt-3 space-y-2">
        {sharedBanners}
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-7">
        {sharedMainViews}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 dark:border-slate-800/70 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:py-5 px-3 sm:px-6 lg:px-8 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5 text-center sm:text-left">
          <div>
            <strong>DIGI CHOICE</strong> • Digimap Retail Consultation
          </div>
          <div>
            {customerMode
              ? "Official Apple Retail Advisor"
              : "Auto-EOD Aktif 23:59 WIB • Master Pricelist November 2026"}
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Navigasi Utama Smartphone"
        data-testid="mobile-bottom-nav"
        className={`md:hidden fixed bottom-0 inset-x-0 z-40 min-h-[3.5rem] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl bg-white/95 dark:bg-slate-950/95 border-t border-slate-200/90 dark:border-slate-800/90 grid ${
          customerMode ? "grid-cols-4" : "grid-cols-6"
        } px-0.5`}
      >
        <button
          type="button"
          data-testid="mobile-nav-check-price"
          onClick={() => setActiveTab("CHECK_PRICE")}
          aria-current={activeTab === "CHECK_PRICE" ? "page" : undefined}
          className={`min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[9.5px] leading-tight font-bold whitespace-nowrap transition ${
            activeTab === "CHECK_PRICE"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <ScanBarcode className="w-4 h-4 shrink-0" />
          <span>Cek Harga</span>
        </button>

        <button
          type="button"
          data-testid="mobile-nav-accessories"
          onClick={() => setActiveTab("ACCESSORIES")}
          aria-current={activeTab === "ACCESSORIES" ? "page" : undefined}
          className={`min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[9.5px] leading-tight font-bold whitespace-nowrap transition ${
            activeTab === "ACCESSORIES"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Aksesoris</span>
        </button>

        <button
          type="button"
          data-testid="mobile-nav-comparison"
          onClick={() => setActiveTab("COMPARISON")}
          aria-current={activeTab === "COMPARISON" ? "page" : undefined}
          className={`min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[9.5px] leading-tight font-bold whitespace-nowrap transition ${
            activeTab === "COMPARISON"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span>Komparasi</span>
        </button>

        {!customerMode && (
          <button
            type="button"
            data-testid="mobile-nav-pricelist"
            onClick={() => setActiveTab("PRICELIST")}
            aria-current={activeTab === "PRICELIST" ? "page" : undefined}
            className={`min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[9.5px] leading-tight font-bold whitespace-nowrap transition ${
              activeTab === "PRICELIST"
                ? "text-blue-600 dark:text-blue-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>Pricelist</span>
          </button>
        )}

        <button
          type="button"
          data-testid="mobile-nav-simulator"
          onClick={() => setActiveTab("SIMULATOR")}
          aria-current={activeTab === "SIMULATOR" ? "page" : undefined}
          className={`relative min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[9.5px] leading-tight font-bold whitespace-nowrap transition ${
            activeTab === "SIMULATOR"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <div className="relative">
            <Calculator className="w-4 h-4 shrink-0" />
            {totalCartQty > 0 && (
              <span className="absolute -top-1.5 -right-2.5 px-1 min-w-[14px] h-3.5 rounded-full bg-blue-600 text-white text-[9px] font-extrabold flex items-center justify-center">
                {totalCartQty}
              </span>
            )}
          </div>
          <span>Simulasi</span>
        </button>

        {!customerMode && (
          <button
            type="button"
            data-testid="mobile-nav-history"
            onClick={() => setActiveTab("HISTORY")}
            aria-current={activeTab === "HISTORY" ? "page" : undefined}
            className={`min-h-[44px] px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[9.5px] leading-tight font-bold whitespace-nowrap transition ${
              activeTab === "HISTORY"
                ? "text-blue-600 dark:text-blue-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            <span>Riwayat</span>
          </button>
        )}
      </nav>
        </>
      )}

      {batchDrawerModal}

      {/* Excel / CSV Upload Modal */}
      {isUploadOpen && (canUploadMaster(authUser.role)&&UPLOAD_MODES.includes(uploadInitialDataset as SharedUploadMode)
        ? <SharedUploadHub demo={demoMode} initialMode={uploadInitialDataset as SharedUploadMode}
            allowQuarantineRelease={authUser.role==="SPV"} onClose={()=>setIsUploadOpen(false)}
            onOther={setUploadInitialDataset} onCommitted={async()=>{await syncFromGoogleSheets(true,"full");}}/>
        : <DataUploadModal
        demo={demoMode}
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        initialDataset={uploadInitialDataset}
        userRole={authUser.role}
        devices={safeDevices}
        accessories={safeAccessories}
        masterVas={safeVas}
        bankPromos={safeBanks}
        bnplProviders={safeBnpl}
        tradeInDevices={safeTradeIn}
        qoalaTiers={safeQoala}
        sohItems={sohItems}
        activePromos={activePromos}
        onClearSoh={handleClearSoh}
        onClearPromos={handleClearPromos}
        onSyncSheets={(mode = "full") => syncFromGoogleSheets(true, mode)}
        isSyncingSheets={isSyncingSheets}
        sheetSyncStatuses={sheetSyncStatuses}
        onApplyBundle={async (
          bundle: ParsedWorkbookBundle,
          options?: { fromMasterDbReplace?: boolean; targetSheetName?: string }
        ) => {
          if (!canUploadMaster(authUser.role)) {
            const message="Upload hanya untuk SPV, MT, Store Trainer, dan Kasir.";
            setNotice({type:"warn",text:message});return {status:"rejected",message} as UploadApplyResult;
          }
          const nextPersist: Parameters<typeof persistMaster>[0] = {};
          const summaryParts: string[] = [];

          if (bundle.devices && bundle.devices.length > 0) {
            const normalized = mapUploadedDevices(
              bundle.devices,
              latestMasterRef.current.devices
            );
            if (normalized.length > 0) {

              nextPersist.devices = normalized;
              summaryParts.push(`${normalized.length.toLocaleString("id-ID")} Devices`);
            }
          }
          if (bundle.accessories && bundle.accessories.length > 0) {
            const normalized = mapUploadedAccessories(
              bundle.accessories,
              latestMasterRef.current.accessories
            );
            if (normalized.length > 0) {

              nextPersist.accessories = normalized;
              summaryParts.push(`${normalized.length.toLocaleString("id-ID")} Accessories`);
            }
          }
          if (bundle.qoala && bundle.qoala.length > 0) {
            const enriched = bundle.qoala.map((q: any) => ({
              ...q,
              SRP_12_Bln:
                q.SRP_12_Bln ?? Math.round((asNumber(q.Premi_12_Bln) || 0) * 1.25),
              SRP_18_Bln:
                q.SRP_18_Bln ?? Math.round((asNumber(q.Premi_18_Bln) || 0) * 1.25),
              SRP_24_Bln:
                q.SRP_24_Bln ?? Math.round((asNumber(q.Premi_24_Bln) || 0) * 1.25),
            }));

            nextPersist.qoalaTiers = enriched;
            summaryParts.push(
              `${enriched.length.toLocaleString("id-ID")} Tier Qoala (${(
                enriched.length * 3
              ).toLocaleString("id-ID")} paket)`
            );
          }
          if (bundle.masterVas && bundle.masterVas.length > 0) {
            const normalized = normalizeMasterVasRows(bundle.masterVas);
            if (normalized.length > 0) {

              nextPersist.masterVas = normalized;
              summaryParts.push(`${normalized.length.toLocaleString("id-ID")} Master VAS`);
            }
          }
          if (bundle.bankPromos && bundle.bankPromos.length > 0) {
            const normalized = normalizeBankPromoRows(bundle.bankPromos) as BankPromo[];
            if (normalized.length > 0) {

              nextPersist.bankPromos = normalized;
              summaryParts.push(`${normalized.length} Promo Bank`);
            }
          }
          if (bundle.bnpl && bundle.bnpl.length > 0) {
            const normalized = normalizeBnplRows(bundle.bnpl) as BnplProvider[];
            if (normalized.length > 0) {

              nextPersist.bnplProviders = normalized;
              summaryParts.push(`${normalized.length} BNPL`);
            }
          }
          if (bundle.tradeIn && bundle.tradeIn.length > 0) {
            const normalized = normalizeTradeInRows(bundle.tradeIn) as TradeInDevice[];
            if (normalized.length > 0) {

              nextPersist.tradeInDevices = normalized;
              summaryParts.push(`${normalized.length} Trade-In`);
            }
          }

          if (summaryParts.length === 0 && bundle.sohItems === undefined && bundle.activePromos === undefined) {
            const message="Tidak ada baris valid dari file upload. Data sebelumnya dipertahankan.";
            setNotice({type:"warn",text:message});
            return {status:"rejected",message} as UploadApplyResult;
          }

          // Strictly sequential SOH -> Promo uploads; wait for server confirmation before showing green notice
          if (bundle.sohItems !== undefined || bundle.activePromos !== undefined) {
            const seqRes = await applySohAndPromoUploadsSequentially({
              sohItems: bundle.sohItems,
              activePromos: bundle.activePromos,
              uploadSoh: storeOpsApi.uploadSoh,
              uploadPromo: storeOpsApi.uploadPromo,
            });

            if (seqRes.sohResult?.ok && seqRes.sohResult.state && !seqRes.sohResult.syncError) {
              applyServerStoreOpsState(seqRes.sohResult.state, { skipBatches: true });
            }
            if (seqRes.promoResult?.ok && seqRes.promoResult.state && !seqRes.promoResult.syncError) {
              applyServerStoreOpsState(seqRes.promoResult.state, {
                onlyActivePromos: true,
                skipBatches: true,
              });
            }

            if (!seqRes.ok) {
              const stepLabel = seqRes.failedStep === "soh" ? "SOH" : "Promo Berjalan";
              const failedRes =
                seqRes.failedStep === "soh" ? seqRes.sohResult : seqRes.promoResult;
              const errMsg =
                seqRes.error || "Koneksi atau penyimpanan server bermasalah.";
              setSyncStatus((prev) => ({
                ...prev,
                connected: false,
                storageBackend: failedRes?.storageBackend ?? "sync_error",
                lastSyncError: errMsg,
              }));
              const confirmedPart=seqRes.sohCount!==undefined?`SOH ${seqRes.sohCount.toLocaleString("id-ID")} SKU sudah terkonfirmasi. `:"";
              const outcome=uploadFailure(failedRes?.statusCode,`${confirmedPart}${stepLabel}: ${errMsg}`);
              setNotice({type:outcome.status==="rejected"?"error":"warn",text:outcome.message});
              return outcome;
            }

            if (seqRes.sohCount !== undefined) {
              summaryParts.push(`${seqRes.sohCount.toLocaleString("id-ID")} SKU SOH`);
            }
            if (seqRes.promoCount !== undefined) {
              summaryParts.push(`${seqRes.promoCount} aturan Promo Berjalan`);
            }

            const lastRes = seqRes.promoResult || seqRes.sohResult;
            if (lastRes) {
              setSyncStatus((prev) => ({
                ...prev,
                connected: true,
                storageBackend: lastRes.storageBackend ?? prev.storageBackend,
                lastSyncError: null,
                lastSyncedAt: lastRes.serverNowIso || new Date().toISOString(),
              }));
            }
          }

          if (Object.keys(nextPersist).length > 0) {
            const saved = await persistMaster(nextPersist, true);
            if (!saved) return {status:"unconfirmed",message:"Status simpan Master Database belum terkonfirmasi. Periksa data pusat sebelum mengulangi."} as UploadApplyResult;
            if(nextPersist.devices)setDevices(nextPersist.devices);
            if(nextPersist.accessories)setAccessories(nextPersist.accessories);
            if(nextPersist.masterVas)setMasterVas(nextPersist.masterVas);
            if(nextPersist.qoalaTiers)setQoalaTiers(nextPersist.qoalaTiers);
            if(nextPersist.bankPromos)setBankPromos(nextPersist.bankPromos);
            if(nextPersist.bnplProviders)setBnplProviders(nextPersist.bnplProviders);
            if(nextPersist.tradeInDevices)setTradeInDevices(nextPersist.tradeInDevices);
            try {
              if (options?.fromMasterDbReplace) {
                window.localStorage.removeItem(MANUAL_OVERRIDE_KEY);
              } else {
                window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
              }
            } catch {}
            updateBatchState((prev) => ({
              ...prev,
              batches: syncBatchesWithMasterData(prev.batches, {
                devices: nextPersist.devices ?? latestMasterRef.current.devices,
                accessories:
                  nextPersist.accessories ?? latestMasterRef.current.accessories,
                qoalaTiers:
                  nextPersist.qoalaTiers ?? latestMasterRef.current.qoalaTiers,
              }),
            }));
          }

          const message=demoMode?`Tersimpan di preview lokal: ${summaryParts.join(", ")}. Data toko tidak berubah.`:options?.fromMasterDbReplace
              ? `Tab "${options.targetSheetName || "Master Database"}" terkonfirmasi di server (${summaryParts.join(", ")}).`
              : `Data terkonfirmasi tersimpan di server: ${summaryParts.join(", ")}.`;
          setNotice({type:"ok",text:message});
          return {status:"saved",message} as UploadApplyResult;
        }}
        onApplyDevices={(updated) => {
          const normalized = mapUploadedDevices(updated, latestMasterRef.current.devices);
          if (!report("Devices", updated.length, normalized.length)) return;
          setDevices(normalized);
          persistMaster({ devices: normalized }, true);
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, { devices: normalized }),
          }));
        }}
        onApplyAccessories={(updated) => {
          const normalized = mapUploadedAccessories(updated, latestMasterRef.current.accessories);
          if (!report("Accessories", updated.length, normalized.length)) return;
          setAccessories(normalized);
          persistMaster({ accessories: normalized }, true);
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, { accessories: normalized }),
          }));
        }}
        onApplyMasterVas={(updated) => {
          const normalized = normalizeMasterVasRows(updated);
          if (!report("Master VAS", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setMasterVas(normalized);
          persistMaster({ masterVas: normalized }, true);
        }}
        onApplyBankPromos={(updated) => {
          const normalized = normalizeBankPromoRows(updated) as BankPromo[];
          if (!report("Promo CC", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setBankPromos(normalized);
          persistMaster({ bankPromos: normalized }, true);
        }}
        onApplyBnpl={(updated) => {
          const normalized = normalizeBnplRows(updated) as BnplProvider[];
          if (!report("BNPL", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setBnplProviders(normalized);
          persistMaster({ bnplProviders: normalized }, true);
        }}
        onApplyTradeIn={(updated) => {
          const normalized = normalizeTradeInRows(updated) as TradeInDevice[];
          if (!report("Trade In", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setTradeInDevices(normalized);
          persistMaster({ tradeInDevices: normalized }, true);
        }}
        onApplyQoala={(updated) => {
          if (!report("Qoala", updated.length, updated.length)) return;
          const enriched = updated.map((q: any) => ({
            ...q,
            SRP_12_Bln: q.SRP_12_Bln ?? Math.round((asNumber(q.Premi_12_Bln) || 0) * 1.25),
            SRP_18_Bln: q.SRP_18_Bln ?? Math.round((asNumber(q.Premi_18_Bln) || 0) * 1.25),
            SRP_24_Bln: q.SRP_24_Bln ?? Math.round((asNumber(q.Premi_24_Bln) || 0) * 1.25),
          }));
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setQoalaTiers(enriched);
          persistMaster({ qoalaTiers: enriched }, true);
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, { qoalaTiers: enriched }),
          }));
        }}
        onResetAllToDefault={handleResetAllToDefault}
      />)}

      {/* Pop-up Pilih Keranjang Tujuan (HOLD vs Keranjang Baru) */}
      <TargetCartModal
        isOpen={targetCartModal.open}
        pendingItems={targetCartModal.items}
        batches={batchState.batches}
        activeBatchId={batchState.activeBatchId}
        currentStaffName={authUser.name}
        staffPresets={staffPresets}
        knownStaffNames={knownStaffNames}
        isCartLocked={isCartLocked}
        onClose={() => setTargetCartModal({ open: false, items: [] })}
        onSelectExistingBatch={handleSelectExistingTargetBatch}
        onCreateNewBatch={handleCreateNewTargetBatch}
      />

      {/* Staff Identity & Batch Creation Modal */}
      <StaffBatchModal
        isOpen={staffModal.open}
        mode={staffModal.mode}
        nextBatchNumber={batchState.nextBatchNumber}
        knownStaffNames={knownStaffNames}
        staffPresets={staffPresets}
        isCartLocked={isCartLocked}
        activeBatch={activeBatch}
        pendingItems={pendingQueue}
        onClose={() => {
          pendingItemsRef.current = [];
          setPendingQueue([]);
          setStaffModal({ open: false, mode: "new_batch" });
        }}
        onCreateBatch={handleCreateBatchFromModal}
        onReopenActiveBatchAndAdd={handleReopenFinishedAndAddPending}
      />

      {pendingRevertFinishBatch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-revert-finish-title"
          data-testid="confirm-revert-finish-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setPendingRevertFinishBatch(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3
                id="confirm-revert-finish-title"
                className="text-base font-extrabold text-slate-900 dark:text-slate-100"
              >
                Yakin ingin membatalkan transaksi?
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Status Batch #{pendingRevertFinishBatch.batchNumber} akan dikembalikan dari{" "}
                <span className="font-bold text-emerald-600 dark:text-emerald-400">Finish</span>{" "}
                ke{" "}
                <span className="font-bold text-amber-600 dark:text-amber-400">Hold</span>.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="cancel-revert-finish-btn"
                onClick={() => setPendingRevertFinishBatch(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition"
              >
                Tidak
              </button>
              <button
                type="button"
                data-testid="confirm-revert-finish-btn"
                onClick={handleConfirmRevertFinishToHold}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold transition"
              >
                Ya, Batalkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
