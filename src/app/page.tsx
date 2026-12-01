"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  Sparkles,
  RefreshCw,
} from "lucide-react";
import ComparisonMatrixView from "@/components/ComparisonMatrixView";
import AccessoriesCatalogView from "@/components/AccessoriesCatalogView";
import PaymentSimulatorView from "@/components/PaymentSimulatorView";
import MasterPricelistView, { MasterProviderRow } from "@/components/MasterPricelistView";
import DataUploadModal from "@/components/DataUploadModal";
import BarcodeModal from "@/components/BarcodeModal";
import StaffBatchModal, { StaffModalMode } from "@/components/StaffBatchModal";
import ActiveStaffBatchBar from "@/components/ActiveStaffBatchBar";
import {
  SEED_MASTER_DEVICES,
  SEED_ACCESSORIES,
  SEED_QOALA_TIERS,
  SEED_BANK_PROMOS,
  SEED_BNPL_PROVIDERS,
  SEED_TRADEIN_DEVICES,
} from "@/data/seedData";
import {
  MasterDevice,
  AccessoryItem,
  QoalaTier,
  BankPromo,
  BnplProvider,
  TradeInDevice,
  BatchCartState,
  BatchPaymentConfig,
  BatchStatus,
} from "@/types/ascg";
import {
  normalizeAccessoryRows,
  normalizeBankPromoRows,
  normalizeBnplRows,
  normalizeDeviceRows,
  normalizeMasterBundle,
  normalizeTradeInRows,
} from "@/lib/dataNormalizer";
import { fetchLiveQoalaTiers, LiveQoalaTier } from "@/lib/qoalaSheetSync";
import {
  clearMasterBundleIdb,
  loadMasterBundleIdb,
  saveMasterBundleIdb,
} from "@/lib/masterStorage";
import { type ParsedWorkbookBundle } from "@/lib/uploadParser";
import {
  AddableCartItem,
  EMPTY_BATCH_CART_STATE,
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
  DEFAULT_QOALA_TIERS,
  isSpreadsheetHeaderOrJunk,
  loadAllAscgSheetData,
  parseCurrency,
} from "@/utils/csvParser";
import { normalizeAppleLob } from "@/lib/deviceCatalogRules";

type NavTab = "COMPARISON" | "ACCESSORIES" | "SIMULATOR" | "PRICELIST";

const STORAGE_KEY = "digi_choice_ascg_db_v1";
const MANUAL_OVERRIDE_KEY = "digi_choice_manual_upload_v1";
const BATCH_STORAGE_KEY = "digi_choice_batches_v1";
const ACTIVE_BATCH_SESSION_KEY = "digi_choice_active_batch_tab_v1";
const BATCH_CHANNEL_NAME = "digi_choice_batches_channel_v1";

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

function getInitialQoala(): LiveQoalaTier[] {
  const seed = Array.isArray(SEED_QOALA_TIERS) && SEED_QOALA_TIERS.length > 0
    ? SEED_QOALA_TIERS
    : DEFAULT_QOALA_TIERS;
  return seed as LiveQoalaTier[];
}

// Konversi fleksibel untuk baris upload Excel/CSV agar 100% kolom Master Google Sheets terbaca
function mapUploadedDevices(rawRows: any[]): MasterDevice[] {
  const fromNorm = normalizeDeviceRows(rawRows) as MasterDevice[];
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
      r.Model_Varian ?? r["Nama Produk Lengkap"] ?? r.SAPDescription ?? r["SAP Description"] ?? r.Model ?? r.fullName
    ).trim();
    if (!sku || !model || isSpreadsheetHeaderOrJunk(sku) || isSpreadsheetHeaderOrJunk(model)) return;

    const normal = asNumber(
      r.MSRP_Normal ?? r["Harga Normal (SRP)"] ?? r["Normal Price"] ?? r.SRP ?? r.srp
    );
    const promo =
      asNumber(
        r.Harga_SRP_Promo ?? r["Harga Jual Aktif"] ?? r["Promotion Price"] ?? r.Promo ?? r.promoPrice
      ) || normal;
    if (normal <= 0 && promo <= 0) return;

    const lob = detectLob(model, r.Kategori ?? r["Kategori / LOB"] ?? r.Category) as any;
    out.push({
      Device_ID: asText(r.Device_ID, `UP-DEV-${i + 1}`),
      SAP_Article: sku,
      Barcode_EAN: asText(r.Barcode_EAN ?? r["Clean SKU / MPN"] ?? r.UPC, sku),
      Kategori: lob,
      Seri_Keluarga: asText(r.Seri_Keluarga ?? r["Model Series"], model),
      Model_Varian: model,
      Segmen_Target: model.toUpperCase().includes("PRO") || model.toUpperCase().includes("MAX")
        ? "Pro/Flagship"
        : "Base/Entry",
      Storage: asText(r.Storage ?? r["Kapasitas / Ukuran"], "-"),
      Warna: asText(r.Warna ?? r["Warna / Finish"]),
      MSRP_Normal: normal || promo,
      Harga_SRP_Promo: promo,
      Nominal_Diskon: Math.max(0, (normal || promo) - promo),
      Periode_Promo: asText(r.Periode_Promo ?? r["Periode & Kode Promo"]),
      Status_SKU: asText(r.Status_SKU ?? r["Status SKU"], "Active"),
      Casing_Compatibility_Tier: "Base Series",
      Layar_Refresh_Rate: asText(r.Layar_Refresh_Rate ?? r["Layar & Refresh Rate"], "-"),
      Chipset_AI: asText(r.Chipset_AI, "-"),
      Kamera_Utama: asText(r.Kamera_Utama, "-"),
      Baterai_Port: asText(r.Baterai_Port, "-"),
      Material: asText(r.Material, "-"),
    });
  });
  return out.length > fromNorm.length ? out : fromNorm;
}

function mapUploadedAccessories(rawRows: any[]): AccessoryItem[] {
  const fromNorm = normalizeAccessoryRows(rawRows) as AccessoryItem[];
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
      r.Nama_Produk ?? r["Nama Produk Lengkap"] ?? r.SAPDescription ?? r["SAP Description"] ?? r.fullName
    ).trim();
    if (!sku || !nama || isSpreadsheetHeaderOrJunk(sku) || isSpreadsheetHeaderOrJunk(nama)) return;

    const normal = asNumber(
      r.Harga_Normal ?? r["Harga Normal (SRP)"] ?? r.MSRP ?? r["Reference SRP"] ?? r.SRP ?? r.srp
    );
    const promo =
      asNumber(
        r.Harga_Promo ?? r["Harga Jual Aktif"] ?? r["Harga Jual Promo"] ?? r["Repricing Cash"] ?? r.Promo ?? r.promoPrice
      ) || normal;
    if (normal <= 0 && promo <= 0) return;

    const merk = asText(r.Merek ?? r["Brand / Merek"] ?? r.Brand ?? r.brand, "APPLE");
    const kat = asText(r.Kategori_Aksesoris ?? r["Kategori Aksesoris"] ?? r.Category ?? r.category, "Aksesoris");

    out.push({
      Acc_ID: asText(r.Acc_ID, `UP-ACC-${i + 1}`),
      SAP_Article: sku,
      Barcode_EAN: asText(r.Barcode_EAN ?? r.UPC, sku),
      Kategori_Aksesoris: kat,
      LOB_Target: "iPhone",
      Tier_Casing: asText(r.Tier_Casing ?? r["Tier Harga"], "Mid Protection Tier"),
      Merek: merk,
      Nama_Produk: nama,
      Varian: asText(r.Varian ?? r["Varian / Spesifikasi"]),
      Label_Best_Seller: asText(r.Label_Best_Seller ?? r.Badge) === "BEST SELLER" ? "BEST SELLER" : "Regular",
      Tag_Value_Utama: [kat, merk].filter(Boolean),
      Kompatibilitas_Segmen: asText(r.Kompatibilitas_Segmen ?? r["Kompatibilitas Device"], "Universal Apple"),
      Harga_Normal: normal || promo,
      Harga_Promo: promo,
      Nominal_Diskon: Math.max(0, (normal || promo) - promo),
      Keterangan_Promo: asText(r.Keterangan_Promo ?? r["Keterangan Promo"]),
      Status_SKU: asText(r.Status_SKU ?? r["Status SKU"], "Active"),
      Material_Proteksi: asText(r.Material_Proteksi ?? r["Material & Fitur Utama"], "-"),
    });
  });
  return out.length > fromNorm.length ? out : fromNorm;
}

export default function DigiChoiceHomePage() {
  const [activeTab, setActiveTab] = useState<NavTab>("COMPARISON");
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(false);
  const [isBarcodeOpen, setIsBarcodeOpen] = useState<boolean>(false);
  const [isSyncingSheets, setIsSyncingSheets] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: "ok" | "warn"; text: string } | null>(null);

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

  // Master Data States
  const [devices, setDevices] = useState<MasterDevice[]>(SEED_MASTER_DEVICES);
  const [accessories, setAccessories] = useState<AccessoryItem[]>(SEED_ACCESSORIES);
  const [qoalaTiers, setQoalaTiers] = useState<LiveQoalaTier[]>(getInitialQoala);
  const [bankPromos, setBankPromos] = useState<BankPromo[]>(SEED_BANK_PROMOS);
  const [bnplProviders, setBnplProviders] = useState<BnplProvider[]>(SEED_BNPL_PROVIDERS);
  const [tradeInDevices, setTradeInDevices] = useState<TradeInDevice[]>(SEED_TRADEIN_DEVICES);

  const latestMasterRef = useRef({
    devices: SEED_MASTER_DEVICES,
    accessories: SEED_ACCESSORIES,
    qoalaTiers: getInitialQoala(),
    bankPromos: SEED_BANK_PROMOS,
    bnplProviders: SEED_BNPL_PROVIDERS,
    tradeInDevices: SEED_TRADEIN_DEVICES,
  });

  useEffect(() => {
    latestMasterRef.current = {
      devices,
      accessories,
      qoalaTiers,
      bankPromos,
      bnplProviders,
      tradeInDevices,
    };
  }, [devices, accessories, qoalaTiers, bankPromos, bnplProviders, tradeInDevices]);

  // Multi-Staff Batch Cart State + Cross-Tab Broadcast Sync
  const [batchState, setBatchState] = useState<BatchCartState>(EMPTY_BATCH_CART_STATE);
  const batchStateRef = useRef<BatchCartState>(EMPTY_BATCH_CART_STATE);
  const broadcastRef = useRef<BroadcastChannel | null>(null);

  const [staffModal, setStaffModal] = useState<{
    open: boolean;
    mode: StaffModalMode;
  }>({ open: false, mode: "new_batch" });
  const pendingItemsRef = useRef<AddableCartItem[]>([]);
  const [pendingQueue, setPendingQueue] = useState<AddableCartItem[]>([]);

  const updateBatchState = useCallback(
    (updater: (prev: BatchCartState) => BatchCartState, broadcastChange = true) => {
      const next = updater(batchStateRef.current);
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
        if (broadcastChange && broadcastRef.current) {
          broadcastRef.current.postMessage({
            type: "SYNC_BATCHES",
            batches: next.batches,
            nextBatchNumber: next.nextBatchNumber,
          });
        }
      } catch {
        // Ignore storage / channel errors
      }
    },
    []
  );

  useEffect(() => {
    try {
      const rawBatches = window.localStorage.getItem(BATCH_STORAGE_KEY);
      const sessionActive = window.sessionStorage.getItem(ACTIVE_BATCH_SESSION_KEY);
      if (rawBatches) {
        const parsed = normalizeStoredBatchState({
          ...JSON.parse(rawBatches),
          activeBatchId: sessionActive,
        });
        batchStateRef.current = parsed;
        setBatchState(parsed);
      }
    } catch {
      // Ignore hydration storage errors
    }

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(BATCH_CHANNEL_NAME);
        broadcastRef.current = channel;
        channel.onmessage = (ev) => {
          if (!ev?.data || ev.data.type !== "SYNC_BATCHES") return;
          const currentActive =
            batchStateRef.current.activeBatchId ||
            window.sessionStorage.getItem(ACTIVE_BATCH_SESSION_KEY);
          const merged = normalizeStoredBatchState({
            batches: ev.data.batches,
            nextBatchNumber: ev.data.nextBatchNumber,
            activeBatchId: currentActive,
          });
          batchStateRef.current = merged;
          setBatchState(merged);
        };
      }
    } catch {}

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== BATCH_STORAGE_KEY || !e.newValue) return;
      try {
        const currentActive =
          batchStateRef.current.activeBatchId ||
          window.sessionStorage.getItem(ACTIVE_BATCH_SESSION_KEY);
        const merged = normalizeStoredBatchState({
          ...JSON.parse(e.newValue),
          activeBatchId: currentActive,
        });
        batchStateRef.current = merged;
        setBatchState(merged);
      } catch {}
    };
    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener("storage", handleStorage);
      if (channel) channel.close();
      broadcastRef.current = null;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [darkMode]);

  const persistMaster = (next: {
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoalaTiers?: LiveQoalaTier[];
    bankPromos?: BankPromo[];
    bnplProviders?: BnplProvider[];
    tradeInDevices?: TradeInDevice[];
  }) => {
    const merged = {
      ...latestMasterRef.current,
      ...next,
    };
    latestMasterRef.current = merged;
    void saveMasterBundleIdb(merged);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Jika melebihi kuota localStorage 5MB, data tetap tersimpan penuh di IndexedDB
    }
  };

  // Fungsi tarik seluruh data lengkap dari Google Sheets (1.127+ Devices, 4.204+ Accessories, Qoala, Promo, Trade-In)
  const syncFromGoogleSheets = useCallback(async (showFeedback = false) => {
    setIsSyncingSheets(true);
    try {
      const sheetData = await loadAllAscgSheetData();

      if (Array.isArray(sheetData.masterDevices) && sheetData.masterDevices.length > 0) {
        setDevices(sheetData.masterDevices);
      }
      if (Array.isArray(sheetData.masterAccessories) && sheetData.masterAccessories.length > 0) {
        setAccessories(sheetData.masterAccessories);
      }
      if (Array.isArray(sheetData.bankPromos) && sheetData.bankPromos.length > 0) {
        setBankPromos(sheetData.bankPromos);
      }
      if (Array.isArray(sheetData.bnplProviders) && sheetData.bnplProviders.length > 0) {
        setBnplProviders(sheetData.bnplProviders);
      }
      if (Array.isArray(sheetData.tradeInDevices) && sheetData.tradeInDevices.length > 0) {
        setTradeInDevices(sheetData.tradeInDevices);
      }

      // Qoala: coba fetchLiveQoalaTiers dulu, jika kosong gunakan hasil loadAllAscgSheetData / DEFAULT_QOALA_TIERS
      let resolvedQoala: LiveQoalaTier[] = [];
      try {
        const liveTiers = await fetchLiveQoalaTiers();
        if (Array.isArray(liveTiers) && liveTiers.length > 0) {
          resolvedQoala = liveTiers;
        }
      } catch {}

      if (resolvedQoala.length === 0) {
        const tiersSource =
          Array.isArray(sheetData.qoalaTiers) && sheetData.qoalaTiers.length > 0
            ? sheetData.qoalaTiers
            : DEFAULT_QOALA_TIERS;
        resolvedQoala = tiersSource as LiveQoalaTier[];
      }
      setQoalaTiers(resolvedQoala);

      updateBatchState((prev) => ({
        ...prev,
        batches: syncBatchesWithMasterData(prev.batches, {
          devices:
            Array.isArray(sheetData.masterDevices) && sheetData.masterDevices.length > 0
              ? sheetData.masterDevices
              : latestMasterRef.current.devices,
          accessories:
            Array.isArray(sheetData.masterAccessories) && sheetData.masterAccessories.length > 0
              ? sheetData.masterAccessories
              : latestMasterRef.current.accessories,
          qoalaTiers: resolvedQoala,
        }),
      }));

      if (showFeedback) {
        setNotice({
          type: "ok",
          text: `Sinkronisasi Google Sheets berhasil: ${sheetData.masterDevices.length} Devices, ${sheetData.masterAccessories.length} Accessories, ${resolvedQoala.length} Tier Qoala diterapkan.`,
        });
      }
    } catch {
      if (showFeedback) {
        setNotice({
          type: "warn",
          text: "Gagal memuat Google Sheets secara langsung. Pastikan koneksi internet aktif atau gunakan Upload Excel.",
        });
      }
    } finally {
      setIsSyncingSheets(false);
    }
  }, []);

  // Load dari IndexedDB/localStorage jika pernah upload manual, jika tidak tarik langsung seluruh Google Sheets
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let hasManualUpload = false;
      let loadedAny = false;
      try {
        hasManualUpload = window.localStorage.getItem(MANUAL_OVERRIDE_KEY) === "1";
      } catch {}

      const applyParsedBundle = (parsed: ReturnType<typeof normalizeMasterBundle>) => {
        if (cancelled) return;
        if (Array.isArray(parsed.devices) && parsed.devices.length > 0) {
          setDevices(parsed.devices);
          loadedAny = true;
        }
        if (Array.isArray(parsed.accessories) && parsed.accessories.length > 0) {
          setAccessories(parsed.accessories);
          loadedAny = true;
        }
        if (Array.isArray(parsed.qoalaTiers) && parsed.qoalaTiers.length > 0) {
          setQoalaTiers(parsed.qoalaTiers as LiveQoalaTier[]);
          loadedAny = true;
        }
        if (Array.isArray(parsed.bankPromos) && parsed.bankPromos.length > 0) {
          setBankPromos(parsed.bankPromos);
          loadedAny = true;
        }
        if (Array.isArray(parsed.bnplProviders) && parsed.bnplProviders.length > 0) {
          setBnplProviders(parsed.bnplProviders);
          loadedAny = true;
        }
        if (Array.isArray(parsed.tradeInDevices) && parsed.tradeInDevices.length > 0) {
          setTradeInDevices(parsed.tradeInDevices);
          loadedAny = true;
        }
      };

      try {
        const idbData = await loadMasterBundleIdb();
        if (idbData) {
          const parsed = normalizeMasterBundle(idbData);
          applyParsedBundle(parsed);
          if (!cancelled) {
            updateBatchState(
              (prev) => ({
                ...prev,
                batches: syncBatchesWithMasterData(prev.batches, parsed),
              }),
              false
            );
          }
        } else {
          const raw = window.localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = normalizeMasterBundle(JSON.parse(raw));
            applyParsedBundle(parsed);
            if (!cancelled) {
              updateBatchState(
                (prev) => ({
                  ...prev,
                  batches: syncBatchesWithMasterData(prev.batches, parsed),
                }),
                false
              );
            }
          }
        }
      } catch {
        // Ignore storage error
      }

      if (!cancelled && (!hasManualUpload || !loadedAny)) {
        syncFromGoogleSheets(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [syncFromGoogleSheets, updateBatchState]);

  // Batch & Cart Actions
  const enqueueCartItem = (newItem: AddableCartItem) => {
    const active = getActiveBatch(batchStateRef.current);
    if (!active) {
      pendingItemsRef.current = [...pendingItemsRef.current, newItem];
      setPendingQueue([...pendingItemsRef.current]);
      setStaffModal({ open: true, mode: "onboarding_add" });
      return;
    }
    if (active.status === "Finish") {
      pendingItemsRef.current = [...pendingItemsRef.current, newItem];
      setPendingQueue([...pendingItemsRef.current]);
      setStaffModal({ open: true, mode: "finished_guard" });
      return;
    }
    updateBatchState((prev) => addItemsToBatch(prev, active.id, [newItem]));
  };

  const handleCreateBatchFromModal = (input: {
    staffName: string;
    memberMapPhone: string;
    status: BatchStatus;
    includePending: boolean;
  }) => {
    const itemsToInsert = input.includePending ? [...pendingItemsRef.current] : [];
    pendingItemsRef.current = [];
    setPendingQueue([]);
    setStaffModal({ open: false, mode: "new_batch" });

    updateBatchState((prev) => {
      const created = createBatch(prev, {
        staffName: input.staffName,
        memberMapPhone: input.memberMapPhone,
        status: input.status,
      });
      return itemsToInsert.length > 0
        ? addItemsToBatch(created.state, created.batch.id, itemsToInsert)
        : created.state;
    });
  };

  const handleStartQuickBatch = (staffName: string, memberMapPhone: string) => {
    updateBatchState((prev) =>
      createBatch(prev, { staffName, memberMapPhone, status: "Hold" }).state
    );
  };

  const handleReopenFinishedAndAddPending = () => {
    const active = getActiveBatch(batchStateRef.current);
    const itemsToInsert = [...pendingItemsRef.current];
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
    updateBatchState((prev) => ({ ...prev, activeBatchId: batchId }), false);
  };

  const handleSetBatchStatus = (batchId: string, status: BatchStatus) => {
    updateBatchState((prev) => setBatchStatus(prev, batchId, status));
  };

  const handleUpdateBatchMeta = (
    batchId: string,
    patch: {
      staffName?: string;
      memberMapPhone?: string;
      paymentConfig?: Partial<BatchPaymentConfig>;
    }
  ) => {
    updateBatchState((prev) => updateBatchMetadata(prev, batchId, patch));
  };

  const handleDeleteBatch = (batchId: string) => {
    updateBatchState((prev) => deleteBatch(prev, batchId));
  };

  const handleAddDeviceToCart = (device: MasterDevice) => {
    enqueueCartItem({
      id: device.Device_ID,
      sku: device.SAP_Article,
      name: `${device.Model_Varian} (${device.Storage})`,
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
    const price = asNumber(raw.Harga_Promo ?? raw.hargaAktif ?? raw.Harga_Normal ?? raw.hargaNormal, 0);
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

  const handleAddQoalaToCart = (tier: QoalaTier, duration: 12 | 24) => {
    const sku = duration === 12 ? tier.SKU_12_Bln : tier.SKU_24_Bln;
    const price = duration === 12 ? tier.Premi_12_Bln : tier.Premi_24_Bln;
    enqueueCartItem({
      id: `${tier.Tier_ID}-${duration}M`,
      sku,
      name: `Proteksi Qoala ${tier.Kode_Tier} (${duration} Bulan)`,
      category: "Qoala",
      brand: "Qoala",
      price,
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
    setDevices(SEED_MASTER_DEVICES);
    setAccessories(SEED_ACCESSORIES);
    setQoalaTiers(getInitialQoala());
    setBankPromos(SEED_BANK_PROMOS);
    setBnplProviders(SEED_BNPL_PROVIDERS);
    setTradeInDevices(SEED_TRADEIN_DEVICES);
    syncFromGoogleSheets(true);
  };

  const activeBatch = getActiveBatch(batchState);
  const totalCartQty = countTotalBatchItems(batchState.batches);
  const knownStaffNames = collectKnownStaffNames(batchState.batches);

  const safeDevices = Array.isArray(devices) && devices.length > 0 ? devices.filter(Boolean) : SEED_MASTER_DEVICES;
  const safeAccessories = Array.isArray(accessories) && accessories.length > 0 ? accessories.filter(Boolean) : SEED_ACCESSORIES;
  const safeQoala = Array.isArray(qoalaTiers) && qoalaTiers.length > 0 ? qoalaTiers.filter(Boolean) : getInitialQoala();
  const safeBanks = Array.isArray(bankPromos) ? bankPromos.filter(Boolean) : [];
  const safeBnpl = Array.isArray(bnplProviders) ? bnplProviders.filter(Boolean) : [];
  const safeTradeIn = Array.isArray(tradeInDevices) ? tradeInDevices.filter(Boolean) : [];

  const masterProviders: MasterProviderRow[] = [
    ...safeBanks.map((b: any, i: number) => ({
      ID: asText(b.Promo_ID || b.Bank_ID, `BANK-${i + 1}`),
      Jenis: "Bank CC" as const,
      Nama_Provider: asText(b.Nama_Bank || b.Bank || b.Provider, "-"),
      Program: asText(
        b.Kode_Voucher
          ? `Voucher ${b.Kode_Voucher}`
          : b.Nama_Program || b.Program || b.Jenis_Kartu,
        "Cicilan 0% & Cashback Bank"
      ),
      Tenor: Array.isArray(b.Tenor_Tersedia)
        ? b.Tenor_Tersedia.map((t: any) => `${asText(t)} Bln`).join(", ")
        : asText(b.Tenor || b.Tenor_Bulan, "3, 6, 12, 24 Bln"),
      Benefit:
        asNumber(b.Nominal_Diskon ?? b.Cashback) > 0 && !asText(b.Catatan_Promo).includes("Cashback")
          ? `Cashback Rp ${asNumber(b.Nominal_Diskon ?? b.Cashback).toLocaleString("id-ID")}`
          : asText(b.Benefit || b.Catatan_Promo || b.Promo, "Cicilan 0%"),
      Min_Transaksi: asNumber(b.Min_Transaksi || b.Minimum_Transaksi, 0),
      Keterangan: asText(b.Syarat_Ketentuan || b.Catatan),
    })),
    ...safeBnpl.map((p: any, i: number) => ({
      ID: asText(p.Provider_ID || p.BNPL_ID || p.Bnpl_ID, `BNPL-${i + 1}`),
      Jenis: "BNPL" as const,
      Nama_Provider: asText(p.Nama_Provider || p.Provider, "-"),
      Program: asText(
        p.Kode_Voucher ? `Voucher ${p.Kode_Voucher}` : p.Nama_Program || p.Program,
        "PayLater / Cicilan Tanpa Kartu"
      ),
      Tenor: Array.isArray(p.Tenor_Tersedia)
        ? p.Tenor_Tersedia.map((t: any) => `${asText(t)} Bln`).join(", ")
        : asText(p.Tenor || p.Tenor_Bulan, "1 - 12 Bln"),
      Benefit:
        p.Bunga_Bulanan_Pct !== undefined || p.Bunga_Persen !== undefined
          ? `${
              asNumber(p.Nominal_Diskon) > 0
                ? `Cashback Rp ${asNumber(p.Nominal_Diskon).toLocaleString("id-ID")} • `
                : ""
            }Bunga ${asNumber(p.Bunga_Bulanan_Pct ?? p.Bunga_Persen)}%${
              asNumber(p.Biaya_Admin ?? p.Admin_Fee) > 0
                ? ` • Admin Rp ${asNumber(p.Biaya_Admin ?? p.Admin_Fee).toLocaleString("id-ID")}`
                : ""
            }`
          : asText(p.Benefit || p.Promo, "Instan Approval"),
      Min_Transaksi: asNumber(p.Min_Transaksi || p.Minimum_Transaksi, 0),
      Keterangan: asText(p.Syarat_Ketentuan || p.Catatan),
    })),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Top Sticky Glass Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/85 dark:bg-slate-950/85 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-12 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Brand Identity */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="w-7 h-7 sm:w-9 sm:h-9 shrink-0 rounded-lg sm:rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold shadow-md shadow-blue-500/20">
              <Sparkles className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-sm sm:text-lg whitespace-nowrap">
                  DIGI CHOICE
                </span>
                <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 whitespace-nowrap">
                  Digimap Retail Suite
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:block">
                Compare Smart, Bundle Right, Checkout Fast
              </p>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsBarcodeOpen(true)}
              className="inline-flex items-center gap-1.5 p-1.5 sm:px-3 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold bg-slate-200/70 dark:bg-slate-900 hover:bg-blue-500/15 border border-slate-300/60 dark:border-slate-800 transition"
              title="Scan Barcode / Cari SAP Article"
            >
              <ScanBarcode className="w-4 h-4 text-blue-500" />
              <span className="hidden sm:inline">Scan Barcode</span>
            </button>

            <button
              type="button"
              onClick={() => syncFromGoogleSheets(true)}
              disabled={isSyncingSheets}
              className="inline-flex items-center gap-1.5 p-1.5 sm:px-3 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold bg-indigo-600/10 hover:bg-indigo-600 text-indigo-700 dark:text-indigo-300 hover:text-white border border-indigo-500/30 transition disabled:opacity-50"
              title="Tarik Ulang Seluruh Data dari Google Sheets"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingSheets ? "animate-spin" : ""}`} />
              <span className="hidden lg:inline">
                {isSyncingSheets ? "Syncing..." : "Sync Sheets"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsUploadOpen(true)}
              className="inline-flex items-center gap-1.5 p-1.5 sm:px-3 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/30 transition"
              title="Upload Excel / CSV Pricelist Digimap"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Upload Excel</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("SIMULATOR")}
              className="relative inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 shadow-sm transition whitespace-nowrap"
              title="Buka Keranjang ETP & Simulasi Cicilan"
            >
              <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden md:inline">Keranjang ETP</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-white text-blue-700 font-extrabold whitespace-nowrap leading-none">
                {batchState.batches.length > 0
                  ? `${batchState.batches.length}B • ${totalCartQty}`
                  : "0"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Toggle Dark/Light Mode"
              className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-800 hover:border-blue-500 transition"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>

        {/* Navigation Pill Bar (Desktop & Tablet >= md) */}
        <div className="hidden md:block border-t border-slate-200/60 dark:border-slate-800/60 bg-slate-100/50 dark:bg-slate-900/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab("COMPARISON")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "COMPARISON"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <Layers className="w-4 h-4" />
              1. Komparasi &amp; Upgrade LOB
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("ACCESSORIES")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "ACCESSORIES"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              2. Aksesoris &amp; Proteksi Qoala
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("SIMULATOR")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "SIMULATOR"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <Calculator className="w-4 h-4" />
              3. Simulasi Trade-In, Cicilan &amp; ETP
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("PRICELIST")}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === "PRICELIST"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70"
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              4. Master Pricelist SAP ({safeDevices.length + safeAccessories.length})
            </button>
          </div>
        </div>
      </header>

      {/* Active Staff & Batch Bar */}
      <ActiveStaffBatchBar
        batches={batchState.batches}
        activeBatch={activeBatch}
        nextBatchNumber={batchState.nextBatchNumber}
        knownStaffNames={knownStaffNames}
        onSelectBatch={handleSelectBatch}
        onStartQuickBatch={handleStartQuickBatch}
        onOpenNewBatchModal={() => {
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

      {/* Main Content Container */}
      {notice && (
        <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 lg:px-8 pt-2.5 sm:pt-4">
          <div
            className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 sm:px-4 sm:py-3 text-xs sm:text-sm ${
              notice.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="font-semibold shrink-0">
              ✕
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-7">
        {activeTab === "COMPARISON" && (
          <ComparisonMatrixView
            customDevices={safeDevices.map((d: any) => ({
              id: asText(d.Device_ID),
              SKU: asText(d.SAP_Article),
              LOB: detectLob(d.Model_Varian, d.Kategori),
              Model: asText(d.Model_Varian),
              Series: asText(d.Seri_Keluarga),
              Storage: asText(d.Storage),
              Segment: asText(d.Segmen_Target),
              Chip: asText(d.Chipset_AI),
              Display: asText(d.Layar_Refresh_Rate),
              Camera: asText(d.Kamera_Utama),
              Battery: asText(d.Baterai_Port),
              Year: asText(d.Tahun_Rilis),
              SRP: asNumber(d.MSRP_Normal ?? d.Harga_Normal ?? d.Harga_SRP_Promo),
              Promo: asNumber(d.Harga_SRP_Promo),
            }))}
            accessories={safeAccessories}
            qoalaTiers={safeQoala}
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
          />
        )}

        {activeTab === "ACCESSORIES" && (
          <AccessoriesCatalogView
            accessories={safeAccessories}
            qoalaTiers={safeQoala}
            onAddAccToCart={handleAddAccToCart}
            onAddQoalaToCart={handleAddQoalaToCart}
          />
        )}

        {activeTab === "SIMULATOR" && (
          <PaymentSimulatorView
            batches={batchState.batches}
            activeBatch={activeBatch}
            devices={safeDevices}
            accessories={safeAccessories}
            qoalaTiers={safeQoala}
            bankPromos={safeBanks}
            bnplProviders={safeBnpl}
            tradeInDevices={safeTradeIn}
            onSelectBatch={handleSelectBatch}
            onOpenNewBatchModal={() => {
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
            onOpenBarcodeModal={() => setIsBarcodeOpen(true)}
          />
        )}

        {activeTab === "PRICELIST" && (
          <MasterPricelistView
            customDevices={safeDevices.map((d: any) => ({
              SKU: asText(d.SAP_Article),
              LOB: detectLob(d.Model_Varian, d.Kategori),
              Model: asText(d.Model_Varian),
              Storage: asText(d.Storage),
              Segmen: asText(d.Segmen_Target),
              SRP: asNumber(d.MSRP_Normal ?? d.Harga_Normal ?? d.Harga_SRP_Promo),
              Promo: asNumber(d.Harga_SRP_Promo),
            }))}
            customAccessories={safeAccessories.map((a: any) => ({
              SKU: asText(a.SAP_Article),
              Tier: asText(a.Kategori_Aksesoris || a.Kategori || a.Tier_Casing || a.Segmen, "Aksesoris"),
              Merk: asText(a.Merek, "-"),
              Nama_Produk: asText(a.Nama_Produk),
              SRP: asNumber(a.Harga_Normal ?? a.Harga_Promo),
              Promo: asNumber(a.Harga_Promo),
              Badge: asText(a.Label_Best_Seller),
            }))}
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
                  SRP: asNumber(q.SRP_18_Bln, Math.round(premi18 * 1.25)),
                  Premi: premi18,
                });
              }

              items.push({
                SKU_ETP: asText(q.SKU_24_Bln, `${kodeTier}-24M`),
                Durasi: "24 Bulan",
                Tier: kodeTier,
                RangeHarga: rangeLabel,
                Nama_Paket: `Proteksi Qoala ${kodeTier} (24 Bulan)`,
                SRP: asNumber(q.SRP_24_Bln, Math.round(premi24 * 1.25)),
                Premi: premi24,
              });

              return items;
            })}
            customProviders={masterProviders}
            customTradeIn={safeTradeIn.map((t: any, i: number) => ({
              ID: asText(t.TradeIn_ID || t.Device_ID, `TI-${i + 1}`),
              Brand: asText(t.Brand || t.Merek, "Apple"),
              Model: asText(t.Tipe_Device_Lama || t.Model || t.Model_Varian, "-"),
              Storage: asText(t.Storage),
              Estimasi_Harga: asNumber(t.Harga_Grade_A || t.Harga_TradeIn || t.Estimasi_Harga || t.Harga),
              Kondisi:
                asNumber(t.Bonus_TopUp) > 0
                  ? `Bonus Top-Up: Rp ${asNumber(t.Bonus_TopUp).toLocaleString("id-ID")}`
                  : asText(t.Kondisi || t.Grade),
            }))}
            onAddToCart={(item) =>
              handleAddManualItem(item.name, item.sku, item.price)
            }
            onOpenUpload={() => setIsUploadOpen(true)}
            onSyncSheets={() => syncFromGoogleSheets(true)}
            isSyncing={isSyncingSheets}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 dark:border-slate-800/70 pt-4 pb-20 md:py-5 px-3 sm:px-6 lg:px-8 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5 text-center sm:text-left">
          <div>
            <strong>DIGI CHOICE</strong> • Digimap Retail Consultation
          </div>
          <div>
            Master Pricelist November 2026
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Navigasi Utama Smartphone"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 backdrop-blur-xl bg-white/95 dark:bg-slate-950/95 border-t border-slate-200/90 dark:border-slate-800/90 grid grid-cols-4 px-1"
      >
        <button
          type="button"
          onClick={() => setActiveTab("COMPARISON")}
          aria-current={activeTab === "COMPARISON" ? "page" : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-bold transition ${
            activeTab === "COMPARISON"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Komparasi</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("ACCESSORIES")}
          aria-current={activeTab === "ACCESSORIES" ? "page" : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-bold transition ${
            activeTab === "ACCESSORIES"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Aksesoris</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("SIMULATOR")}
          aria-current={activeTab === "SIMULATOR" ? "page" : undefined}
          className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-bold transition ${
            activeTab === "SIMULATOR"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <div className="relative">
            <Calculator className="w-4 h-4" />
            {totalCartQty > 0 && (
              <span className="absolute -top-1.5 -right-2.5 px-1 min-w-[14px] h-3.5 rounded-full bg-blue-600 text-white text-[9px] font-extrabold flex items-center justify-center">
                {totalCartQty}
              </span>
            )}
          </div>
          <span>Simulasi</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("PRICELIST")}
          aria-current={activeTab === "PRICELIST" ? "page" : undefined}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-bold transition ${
            activeTab === "PRICELIST"
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Pricelist</span>
        </button>
      </nav>

      {/* Excel / CSV Upload Modal */}
      <DataUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        devices={safeDevices}
        accessories={safeAccessories}
        bankPromos={safeBanks}
        bnplProviders={safeBnpl}
        tradeInDevices={safeTradeIn}
        qoalaTiers={safeQoala}
        onApplyBundle={(bundle: ParsedWorkbookBundle) => {
          const nextPersist: Parameters<typeof persistMaster>[0] = {};
          const summaryParts: string[] = [];

          if (bundle.devices && bundle.devices.length > 0) {
            const normalized = mapUploadedDevices(bundle.devices);
            if (normalized.length > 0) {
              setDevices(normalized);
              nextPersist.devices = normalized;
              summaryParts.push(`${normalized.length.toLocaleString("id-ID")} Devices`);
            }
          }
          if (bundle.accessories && bundle.accessories.length > 0) {
            const normalized = mapUploadedAccessories(bundle.accessories);
            if (normalized.length > 0) {
              setAccessories(normalized);
              nextPersist.accessories = normalized;
              summaryParts.push(`${normalized.length.toLocaleString("id-ID")} Accessories`);
            }
          }
          if (bundle.qoala && bundle.qoala.length > 0) {
            const enriched = bundle.qoala.map((q: any) => ({
              ...q,
              SRP_12_Bln: q.SRP_12_Bln ?? Math.round((asNumber(q.Premi_12_Bln) || 0) * 1.25),
              SRP_18_Bln: q.SRP_18_Bln ?? Math.round((asNumber(q.Premi_18_Bln) || 0) * 1.25),
              SRP_24_Bln: q.SRP_24_Bln ?? Math.round((asNumber(q.Premi_24_Bln) || 0) * 1.25),
            }));
            setQoalaTiers(enriched);
            nextPersist.qoalaTiers = enriched;
            summaryParts.push(`${enriched.length} Tier Qoala`);
          }
          if (bundle.bankPromos && bundle.bankPromos.length > 0) {
            const normalized = normalizeBankPromoRows(bundle.bankPromos) as BankPromo[];
            if (normalized.length > 0) {
              setBankPromos(normalized);
              nextPersist.bankPromos = normalized;
              summaryParts.push(`${normalized.length} Promo Bank`);
            }
          }
          if (bundle.bnpl && bundle.bnpl.length > 0) {
            const normalized = normalizeBnplRows(bundle.bnpl) as BnplProvider[];
            if (normalized.length > 0) {
              setBnplProviders(normalized);
              nextPersist.bnplProviders = normalized;
              summaryParts.push(`${normalized.length} BNPL`);
            }
          }
          if (bundle.tradeIn && bundle.tradeIn.length > 0) {
            const normalized = normalizeTradeInRows(bundle.tradeIn) as TradeInDevice[];
            if (normalized.length > 0) {
              setTradeInDevices(normalized);
              nextPersist.tradeInDevices = normalized;
              summaryParts.push(`${normalized.length} Trade-In`);
            }
          }

          if (summaryParts.length === 0) {
            setNotice({
              type: "warn",
              text: "Tidak ada baris valid dari file upload. Data sebelumnya dipertahankan.",
            });
            return;
          }

          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          persistMaster(nextPersist);
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, {
              devices: nextPersist.devices ?? latestMasterRef.current.devices,
              accessories: nextPersist.accessories ?? latestMasterRef.current.accessories,
              qoalaTiers: nextPersist.qoalaTiers ?? latestMasterRef.current.qoalaTiers,
            }),
          }));
          setNotice({
            type: "ok",
            text: `Pembaruan Excel/CSV diterapkan ke seluruh website: ${summaryParts.join(", ")}.`,
          });
        }}
        onApplyDevices={(updated) => {
          const normalized = mapUploadedDevices(updated);
          if (!report("Devices", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setDevices(normalized);
          persistMaster({ devices: normalized });
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, { devices: normalized }),
          }));
        }}
        onApplyAccessories={(updated) => {
          const normalized = mapUploadedAccessories(updated);
          if (!report("Accessories", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setAccessories(normalized);
          persistMaster({ accessories: normalized });
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, { accessories: normalized }),
          }));
        }}
        onApplyBankPromos={(updated) => {
          const normalized = normalizeBankPromoRows(updated) as BankPromo[];
          if (!report("Promo CC", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setBankPromos(normalized);
          persistMaster({ bankPromos: normalized });
        }}
        onApplyBnpl={(updated) => {
          const normalized = normalizeBnplRows(updated) as BnplProvider[];
          if (!report("BNPL", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setBnplProviders(normalized);
          persistMaster({ bnplProviders: normalized });
        }}
        onApplyTradeIn={(updated) => {
          const normalized = normalizeTradeInRows(updated) as TradeInDevice[];
          if (!report("Trade In", updated.length, normalized.length)) return;
          try {
            window.localStorage.setItem(MANUAL_OVERRIDE_KEY, "1");
          } catch {}
          setTradeInDevices(normalized);
          persistMaster({ tradeInDevices: normalized });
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
          persistMaster({ qoalaTiers: enriched });
          updateBatchState((prev) => ({
            ...prev,
            batches: syncBatchesWithMasterData(prev.batches, { qoalaTiers: enriched }),
          }));
        }}
        onResetAllToDefault={handleResetAllToDefault}
      />

      {/* Barcode / SAP Lookup Modal */}
      <BarcodeModal
        isOpen={isBarcodeOpen}
        onClose={() => setIsBarcodeOpen(false)}
        devices={safeDevices}
        accessories={safeAccessories}
        onAddDeviceToCart={handleAddDeviceToCart}
        onAddAccToCart={handleAddAccToCart}
      />

      {/* Staff Identity & Batch Creation Modal */}
      <StaffBatchModal
        isOpen={staffModal.open}
        mode={staffModal.mode}
        nextBatchNumber={batchState.nextBatchNumber}
        knownStaffNames={knownStaffNames}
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
    </div>
  );
}
