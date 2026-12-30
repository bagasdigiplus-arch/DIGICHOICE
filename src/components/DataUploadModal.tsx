"use client";
import {sohQuantityBasis} from "@/lib/sohUploadVerification";
import {knownSharedMasterBundleVersion} from "@/lib/realtimeSyncClient";

import React, { useState, useRef, useCallback } from "react";
import {canUploadMaster,type StaffRole} from "@/lib/staffAuth";
import SharedUploadHub,{isSharedUploadMode} from "./SharedUploadHub";
import UploadFeedbackBanner from "./UploadFeedbackBanner";
import {normalizeUploadResult,type UploadApplyResult,type UploadFeedback} from "@/lib/uploadFeedback";
import * as XLSX from "xlsx";
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Download,
  RefreshCw,
  Database,
  Layers,
  Sparkles,
  Trash2,
  Info,
  Wand2,
  ExternalLink,
  Copy,
  Link2,
  Lock,
  ArrowRight,
  Clock,
} from "lucide-react";
import {
  MasterDevice,
  AccessoryItem,
  ActivePromoRule,
  BankPromo,
  BnplProvider,
  TradeInDevice,
  QoalaTier,
  SohItem,
  MasterVasItem,
} from "@/types/ascg";
import { formatRupiah } from "@/utils/formatters";
import {
  matrixToObjects,
  type ParsedWorkbookBundle,
  type ParseResultSummary,
  type UploadDatasetType,
  type UploadUpdateMode,
} from "@/lib/uploadParser";
import {
  activePromosToStandardRows,
  buildStandardPromoWorkbook,
  type PromoConversionResult,
} from "@/lib/promoImportConverter";
import {
  DEFAULT_GEMINI_CONVERTER_URL,
  GEMINI_CONVERTER_PROMPT_TEXT,
  GEMINI_PROMPT_COPIED_TOAST,
} from "@/lib/geminiConverterLink";
import type { BackendAppLinksConfig } from "@/lib/backendAppLinks";
import {
  PRICE_LIST_REPLACE_TARGETS,
  checkPriceListSlotCompatibility,
  isPriceListReplaceDataset,
  normalizeRawSheetMatrix,
  type FirstSheetMatrixExtraction,
  type SlotCompatibilityResult,
} from "@/lib/priceListReplace";
import {
  EXCEL_PARSE_STAGE_LABELS,
  ExcelParseCancelledError,
  evaluateSheetsWithWorker,
  parseUploadFileWithWorker,
  type ExcelParseProgress,
} from "@/lib/excelParseClient";
import {
  fetchMasterPricelistSyncStatus,
  syncPriceListMatrixToMasterSheet,
  type PriceListSyncProgress,
  type PriceListSyncStatusInfo,
  type PriceListSyncVerification,
} from "@/lib/priceListSyncClient";

export type { UploadDatasetType, UploadUpdateMode, ParsedWorkbookBundle };

type UploadModalTab = "STANDARD" | "AI_PROMO";
type SyncHubMode = UploadDatasetType | "SHEET_BANK_BNPL";
const VAS_UPLOAD_MODES = ["MASTER_VAS", "QOALA", "PROMO_VAS"] as const;
const isVasUploadMode = (mode: SyncHubMode) =>
  mode === "MASTER_VAS" || mode === "QOALA" || mode === "PROMO_VAS";
const UPLOAD_CATEGORIES: Array<{ mode: SyncHubMode; label: string; detail: string }> = [
  { mode: "ALL_SHEETS", label: "Deteksi otomatis", detail: "Excel asli / workbook lengkap" },
  { mode: "DEVICES", label: "Pricelist Device", detail: "Harga unit Apple" },
  { mode: "ACCESSORIES", label: "Pricelist Accessories", detail: "Harga aksesoris" },
  { mode: "MASTER_VAS", label: "VAS & Qoala", detail: "Provider, proteksi dan promo VAS" },
  { mode: "SOH", label: "Stock On Hand", detail: "File ekspor ETP" },
  { mode: "PROMO", label: "Promo Device & ACC", detail: "Cashback, PWP & bundling" },
  { mode: "SHEET_BANK_BNPL", label: "Bank & BNPL", detail: "Sync spreadsheet" },
  { mode: "BNPL", label: "Upload BNPL", detail: "PayLater & tenor" },
  { mode: "TRADE_IN", label: "Trade-In", detail: "Estimasi Laku6" },
];

interface DataUploadModalProps {
  demo?:boolean;
  isOpen: boolean;
  onClose: () => void;
  initialDataset?: UploadDatasetType;
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  bankPromos: BankPromo[];
  bnplProviders: BnplProvider[];
  tradeInDevices: TradeInDevice[];
  qoalaTiers: QoalaTier[];
  sohItems?: SohItem[];
  activePromos?: ActivePromoRule[];
  masterVas?: MasterVasItem[];
  onApplyBundle?: (
    bundle: ParsedWorkbookBundle,
    options?: { fromMasterDbReplace?: boolean; targetSheetName?: string; expectedSohBasis?: string; expectedMasterVersion?:number }
  ) => Promise<UploadApplyResult | void | boolean> | UploadApplyResult | void | boolean;
  onApplyDevices: (updated: MasterDevice[]) => void;
  onApplyAccessories: (updated: AccessoryItem[]) => void;
  onApplyMasterVas?: (updated: MasterVasItem[]) => void;
  onApplyBankPromos: (updated: BankPromo[]) => void;
  onApplyBnpl: (updated: BnplProvider[]) => void;
  onApplyTradeIn: (updated: TradeInDevice[]) => void;
  onApplyQoala: (updated: QoalaTier[]) => void;
  onClearSoh?: () => void;
  onClearPromos?: () => void;
  onSyncSheets?: (mode?: "quick" | "full") => Promise<void> | void;
  isSyncingSheets?: boolean;
  sheetSyncStatuses?: Array<{ key: string; tabName: string; status: string; rowCount: number }>;
  onResetAllToDefault: () => void;
  userRole?: StaffRole;
}

const DATASET_META: Record<
  UploadDatasetType,
  {
    label: string;
    desc: string;
    acceptedCols: string;
  }
> = {
  ALL_SHEETS: {
    label: "Auto-Detect / Full Master Workbook (Excel & CSV)",
    desc: "Upload workbook .xlsx (banyak tab) maupun file .csv/.xlsx tunggal yang sudah sesuai Template Standar atau Pricelist SAP Digimap (PRICE LIST APPLE DEVICE, PRICE LIST ACCESSORIES, PRICE LIST QOALA, PRICELIST VAS).",
    acceptedCols:
      "PRICE LIST APPLE DEVICE, PRICE LIST ACCESSORIES, PRICE LIST QOALA, PRICELIST VAS, Master Devices/Accessories/VAS, SOH Toko, Promo Berjalan, Promo CC BNPL, TradeIn Laku6",
  },
  SOH: {
    label: "Stock On Hand (SOH) Ready Toko",
    desc: "Mendukung langsung raw export ETP 'stockpositionreportdetail.xls' (.xls/.xlsx) maupun template SOH Excel/CSV. Otomatis menggabungkan unit serial & lokasi (L001/L002) serta menyaring unit Demo/Supporting.",
    acceptedCols:
      "Raw stockpositionreportdetail.xls (Stock Position Report), atau SKU / Article Code, Nama Produk Lengkap, On Hand / Stock / SOH",
  },
  PROMO: {
    label: "Promo Berjalan Device & Aksesoris (Template Standar)",
    desc: "Khusus untuk file Excel (.xlsx, sheet 'Promo Berjalan') atau CSV aturan promo Device & Aksesoris (Cashback Unit, PWP Bundling, Diskon Aksesoris). Untuk promo VAS (Qoala & Operator), pilih mode 'Upload Promo VAS'.",
    acceptedCols:
      "Kode Promo, Nama Promo, Scope (Device/Accessory), Promo Type, Target SKU, Target Keyword, Tipe Diskon, Nominal Diskon, Required With Device",
  },
  PROMO_VAS: {
    label: "Promo VAS — Proteksi Qoala & Operator (Telkomsel / Indosat / XL)",
    desc: "Upload khusus promo Value Added Services (Qoala & paket operator Telkomsel, Indosat, XL). Tidak menimpa daftar promo Device & Aksesoris yang sudah aktif.",
    acceptedCols:
      "Kode Promo, Nama Promo, Scope (VAS), Target SKU, Target Keyword (Qoala / Telkomsel / Indosat / XL), Tipe Diskon, Nominal Diskon, Periode",
  },
  DEVICES: {
    label: "Price List Apple Device (Perbarui Daftar Pusat)",
    desc: "Membaca lembar pertama file Excel PRICE LIST DIGIMAP lalu memperbarui seluruh daftar harga unit Apple di Master Database DigiChoice.",
    acceptedCols:
      "Lembar pertama (18 kolom): Kode Infinite, SKU SAP, Nama Produk, Kategori, Harga Normal, Harga Promo",
  },
  ACCESSORIES: {
    label: "Price List Accessories (Perbarui Daftar Pusat)",
    desc: "Membaca lembar pertama file Excel Accessories (4.200+ baris) lalu memperbarui seluruh daftar harga aksesoris di Master Database secara bertahap dan aman.",
    acceptedCols:
      "Lembar pertama (10 kolom): Merek, SKU SAP, Kode Mapemall, Nama Produk, Kategori, Harga Referensi, Harga Jual, Keterangan",
  },
  QOALA: {
    label: "Proteksi Qoala (Tier Matrix & Pricelist SAP)",
    desc: "Mendukung daftar harga Proteksi Qoala format paket 12/18/24 bulan maupun daftar harga SAP serta lembar '5. Proteksi Qoala'.",
    acceptedCols:
      "Harga Unit Gadget, Nama Paket Qoala, 12/18/24 Bulan — ATAU — Merek, SKU SAP, Deskripsi, Harga Normal & Promo",
  },
  MASTER_VAS: {
    label: "Price List Layanan Tambahan (Perbarui Daftar Pusat)",
    desc: "Membaca lembar pertama file Excel Provider & Proteksi lalu memperbarui seluruh daftar layanan tambahan (PRICELIST VAS) di Master Database.",
    acceptedCols:
      "Lembar pertama (14 kolom): Merek, SKU SAP, Deskripsi, Promo Paket, BR, Catatan",
  },
  PROMO_CC: {
    label: "Promo Kartu Kredit & Bank (0% / Cashback)",
    desc: "Mendukung tab '5 Promo CC BNPL' maupun template Bank_ID, Nama_Bank, Tenor_Tersedia, Min_Transaksi.",
    acceptedCols:
      "Metode Pembayaran, Nama Bank / Provider, Tenor Cicilan, Min. Transaksi, Benefit / Promo",
  },
  BNPL: {
    label: "BNPL / PayLater (Kredivo, Home Credit, Indodana, SPayLater)",
    desc: "Mendukung tab '5 Promo CC BNPL' maupun template BNPL_ID, Nama_Provider, Tenor_Tersedia.",
    acceptedCols: "Metode Pembayaran, Nama Bank / Provider, Tenor Cicilan, Bunga / Admin",
  },
  TRADE_IN: {
    label: "Trade-In Laku6 (Estimasi Grade A, B, C)",
    desc: "Mendukung tab '6 TradeIn Laku6' maupun template TradeIn ID, Brand Tipe Lama, Brand, Estimasi Harga Grade A/B/C.",
    acceptedCols: "TradeIn ID / SKU, Merek, Kategori, Produk / Model, Penyimpanan, Harga Grade A, Grade B, Grade C",
  },
};

export default function DataUploadModal({
  isOpen,
  onClose,
  initialDataset = "ALL_SHEETS",
  devices,
  accessories,
  bankPromos,
  bnplProviders,
  tradeInDevices,
  qoalaTiers,
  sohItems = [],
  activePromos = [],
  masterVas = [],
  onApplyBundle,
  onApplyDevices,
  onApplyAccessories,
  onApplyMasterVas,
  onApplyBankPromos,
  onApplyBnpl,
  onApplyTradeIn,
  onApplyQoala,
  onClearSoh,
  onClearPromos,
  onSyncSheets,
  isSyncingSheets = false,
  sheetSyncStatuses = [],
  onResetAllToDefault,
  userRole = "STAFF",
  demo = false,
}: DataUploadModalProps) {
  const isSpv = userRole === "SPV";
  const canUpload = canUploadMaster(userRole);
  const [modalTab, setModalTab] = useState<UploadModalTab>("STANDARD");

  // State Tab 1: Upload langsung
  const [selectedMode, setSelectedMode] = useState<SyncHubMode>(initialDataset);
  const selectedType: UploadDatasetType =
    selectedMode === "SHEET_BANK_BNPL" ? "PROMO_CC" : selectedMode;
  const [updateMode, setUpdateMode] = useState<UploadUpdateMode>(
    initialDataset === "SOH" ||
      initialDataset === "PROMO" ||
      initialDataset === "PROMO_VAS" ||
      isPriceListReplaceDataset(initialDataset)
      ? "replace"
      : "merge"
  );
  const [fileName, setFileName] = useState<string>("");
  const [rawSheets, setRawSheets] = useState<
    { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[] | null
  >(null);
  const [firstSheetExtract, setFirstSheetExtract] =
    useState<FirstSheetMatrixExtraction | null>(null);
  const [slotCompatibility, setSlotCompatibility] =
    useState<SlotCompatibilityResult | null>(null);
  const [confirmSlotMismatch, setConfirmSlotMismatch] = useState<boolean>(false);
  const [appsScriptStatus, setAppsScriptStatus] =
    useState<PriceListSyncStatusInfo | null>(null);
  const [isSyncingPriceListDb, setIsSyncingPriceListDb] = useState<boolean>(false);
  const [syncProgress, setSyncProgress] = useState<PriceListSyncProgress | null>(null);
  const [syncErrorMsg, setSyncErrorMsg] = useState<string>("");
  const [applyFeedback,setApplyFeedback]=useState<UploadFeedback|null>(null);
  const applyInFlight=useRef(false);
  const previewSohBasis=useRef<string|undefined>(undefined);
  const previewMasterVersion=useRef<number|undefined>(undefined);
  const [syncVerification, setSyncVerification] =
    useState<PriceListSyncVerification | null>(null);
  const [showAppsScriptGuide, setShowAppsScriptGuide] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [previewSummary, setPreviewSummary] = useState<ParseResultSummary | null>(null);
  const [promoConversion, setPromoConversion] = useState<PromoConversionResult | null>(null);
  const [pendingBundle, setPendingBundle] = useState<ParsedWorkbookBundle | null>(null);
  const [backendLinks, setBackendLinks] = useState<BackendAppLinksConfig>({
    geminiConverterUrl: DEFAULT_GEMINI_CONVERTER_URL,
    promoBankSheetUrl: "",
    bnplSheetUrl: "",
    promoBankConfigured: false,
    bnplUsingCustomSheet: false,
  });
  const [sheetLinksFeedback, setSheetLinksFeedback] = useState<string>("");

  // State Tab 2: AI Promo Converter (Gemini Skill -> Unduh Template .xlsx)
  const [geminiToast, setGeminiToast] = useState<string>("");
  const [promptCopiedFlag, setPromptCopiedFlag] = useState<boolean>(false);
  const [lastPromoUploadedAt, setLastPromoUploadedAt] = useState<string>("");
  const [isDraggingStandard, setIsDraggingStandard] = useState<boolean>(false);

  // Shared preview pagination/search & clear confirmation
  const [promoSearch, setPromoSearch] = useState<string>("");
  const [promoPage, setPromoPage] = useState<number>(1);
  const [confirmClearTarget, setConfirmClearTarget] = useState<"SOH" | "PROMO" | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const activeParseCancelRef = useRef<(() => void) | null>(null);
  const parseSeqRef = useRef<number>(0);

  const [isParsingFile, setIsParsingFile] = useState<boolean>(false);
  const [parseProgress, setParseProgress] = useState<ExcelParseProgress | null>(null);

  const cancelActiveParse = useCallback((resetMessage = true) => {
    parseSeqRef.current += 1;
    if (activeParseCancelRef.current) {
      const cancelFn = activeParseCancelRef.current;
      activeParseCancelRef.current = null;
      cancelFn();
    }
    setIsParsingFile(false);
    if (resetMessage) {
      setParseProgress(null);
    }
  }, []);

  const handleRequestClose = useCallback(() => {
    if (applyInFlight.current) return;
    cancelActiveParse(true);
    onClose();
  }, [cancelActiveParse, onClose]);

  const PROMO_LAST_UPLOADED_KEY = "digichoice_promo_last_uploaded_at_v1";

  React.useEffect(() => {
    if (!isOpen) {
      cancelActiveParse(true);
      return;
    }
    if (initialDataset) {
      setApplyFeedback(null);
      setSelectedMode(initialDataset);
      setUpdateMode(
        initialDataset === "SOH" ||
          initialDataset === "PROMO" ||
          initialDataset === "PROMO_VAS" ||
          isPriceListReplaceDataset(initialDataset)
          ? "replace"
          : "merge"
      );
      setConfirmClearTarget(null);
      setPromoSearch("");
      setPromoPage(1);
      setSheetLinksFeedback("");
      setGeminiToast("");
      setPromptCopiedFlag(false);
      setIsDraggingStandard(false);
      setFirstSheetExtract(null);
      setSlotCompatibility(null);
      setConfirmSlotMismatch(false);
      setIsSyncingPriceListDb(false);
      setSyncProgress(null);
      setSyncErrorMsg("");
      setSyncVerification(null);
      setShowAppsScriptGuide(false);
      setIsParsingFile(false);
      setParseProgress(null);
      try {
        setLastPromoUploadedAt(
          window.localStorage.getItem(PROMO_LAST_UPLOADED_KEY) || ""
        );
      } catch {
        setLastPromoUploadedAt("");
      }
    }

  }, [isOpen, initialDataset, cancelActiveParse]);

  const legacyUploadOpen = isOpen && canUpload && !isSharedUploadMode(selectedMode);
  React.useEffect(() => {
    if (!legacyUploadOpen||demo) return;
    let active = true;
    fetch("/api/app-links", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { ok?: boolean; links?: BackendAppLinksConfig } | null) => {
        if (!active || !payload?.ok || !payload.links) return;
        setBackendLinks(payload.links);
      })
      .catch(() => {
        // retain safe defaults
      });

    return () => {
      active = false;
    };
  }, [legacyUploadOpen,demo]);

  React.useEffect(() => {
    if (!legacyUploadOpen || demo || !isPriceListReplaceDataset(selectedType)) return;
    let active = true;
    void fetchMasterPricelistSyncStatus().then(status=>{if(active&&status)setAppsScriptStatus(status);});
    return ()=>{active=false;};
  }, [legacyUploadOpen,selectedType,demo]);

  React.useEffect(() => {
    return () => {
      cancelActiveParse(false);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [cancelActiveParse]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSharedUploadMode(selectedMode)) {
        handleRequestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleRequestClose, selectedMode]);

  const activeConversion = modalTab === "STANDARD" ? promoConversion : null;

  const filteredPromoRows = React.useMemo(() => {
    if (!activeConversion?.rows) return [];
    const q = promoSearch.trim().toLowerCase();
    if (!q) return activeConversion.rows;
    return activeConversion.rows.filter((r) =>
      [
        r["Kode Promo"],
        r["Nama Promo"],
        r["Target SKU"],
        r["Target Keyword"],
        r["Required With Device"],
        r.Scope,
        r["Promo Type"],
        r["Tipe Diskon"],
        r.Keterangan || "",
        r._sourceSheet || "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [activeConversion, promoSearch]);

  const promoPageSize = 10;
  const promoTotalPages = Math.max(1, Math.ceil(filteredPromoRows.length / promoPageSize));
  const safePromoPage = Math.min(promoPage, promoTotalPages);
  const visiblePromoRows = React.useMemo(() => {
    const start = (safePromoPage - 1) * promoPageSize;
    return filteredPromoRows.slice(start, start + promoPageSize);
  }, [filteredPromoRows, safePromoPage]);

  if (!isOpen) return null;
  if(!canUpload)return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"><section role="dialog" className="rounded-2xl bg-white p-5 max-w-sm"><h2 className="font-bold">Akses upload terbatas</h2><p className="my-3 text-sm">Upload hanya untuk SPV, MT, Store Trainer, dan Kasir.</p><button type="button" onClick={onClose} className="rounded-lg bg-blue-600 p-3 text-white w-full">Tutup</button></section></div>;
  if(canUpload&&isSharedUploadMode(selectedMode))return <SharedUploadHub demo={demo} allowQuarantineRelease={isSpv} initialMode={selectedMode} onClose={handleRequestClose} onOther={m=>setSelectedMode(m)} onCommitted={async()=>{await onSyncSheets?.("full");}}/>;

  const existingDataPayload = {
    devices,
    accessories,
    masterVas,
    qoalaTiers,
    bankPromos,
    bnplProviders,
    tradeInDevices,
    sohItems,
    activePromos,
  };

  const applyEvalResultToState = (
    evalResult: {
      bundle: ParsedWorkbookBundle | null;
      summary: ParseResultSummary | null;
      errorMsg?: string;
      promoConversion?: PromoConversionResult;
    } | null
  ) => {
    const conv =
      evalResult?.promoConversion || evalResult?.summary?.promoConversion || null;
    setPromoConversion(conv);
    setPromoPage(1);
    setPromoSearch("");

    if (!evalResult || evalResult.errorMsg || !evalResult.bundle || !evalResult.summary) {
      setErrorMsg(evalResult?.errorMsg || "Format file tidak dikenali.");
      setPendingBundle(null);
      setPreviewSummary(null);
      return;
    }
    setErrorMsg("");
    setPendingBundle(evalResult.bundle);
    setPreviewSummary(evalResult.summary);
  };

  const evaluateSheets = (
    sheets: { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[],
    type: UploadDatasetType,
    mode: UploadUpdateMode,
    extractOverride: FirstSheetMatrixExtraction | null = firstSheetExtract
  ) => {
    cancelActiveParse(false);
    const seq = parseSeqRef.current;
    previewSohBasis.current=sohQuantityBasis(sohItems);
    previewMasterVersion.current=knownSharedMasterBundleVersion();
    setIsParsingFile(true);
    setParseProgress({
      stage: "NORMALIZING_SKU",
      percent: 42,
      message: "Menormalkan ulang kunci SKU...",
    });

    const handle = evaluateSheetsWithWorker({
      sheets,
      firstExtract: extractOverride,
      targetType: type,
      requestedUpdateMode: mode,
      existingData: existingDataPayload,
      onProgress: (progress) => {
        if (parseSeqRef.current !== seq) return;
        setParseProgress(progress);
      },
    });
    activeParseCancelRef.current = handle.cancel;

    void handle.promise
      .then((result) => {
        if (parseSeqRef.current !== seq) return;
        activeParseCancelRef.current = null;
        setIsParsingFile(false);
        setParseProgress({
          stage: "DONE",
          percent: 100,
          message: `Selesai mencocokkan (${result.normalizedSkuCount.toLocaleString("id-ID")} SKU dinormalisasi).`,
        });
        if (isPriceListReplaceDataset(type) && result.slotCompatibility) {
          setSlotCompatibility(result.slotCompatibility);
        }
        if (result.emptyFirstSheetError) {
          setErrorMsg(result.emptyFirstSheetError);
          setPendingBundle(null);
          setPreviewSummary(null);
          return;
        }
        applyEvalResultToState(result.evalResult);
      })
      .catch((err) => {
        if (parseSeqRef.current !== seq) return;
        activeParseCancelRef.current = null;
        setIsParsingFile(false);
        if (err instanceof ExcelParseCancelledError) {
          setParseProgress(null);
          return;
        }
        const message =
          err instanceof Error ? err.message : "Gagal memproses ulang file.";
        setParseProgress({ stage: "ERROR", percent: 0, message });
        setErrorMsg(message);
        setPendingBundle(null);
        setPreviewSummary(null);
      });
  };

  const processUploadedFile = async (
    file: File,
    forcedDataset?: UploadDatasetType
  ) => {
    if (applyInFlight.current) return;
    setApplyFeedback(null);
    cancelActiveParse(false);
    const seq = parseSeqRef.current;
    previewSohBasis.current=sohQuantityBasis(sohItems);
    previewMasterVersion.current=knownSharedMasterBundleVersion();

    setErrorMsg("");
    setSyncErrorMsg("");
    setSyncVerification(null);
    setSyncProgress(null);
    setConfirmSlotMismatch(false);
    setSlotCompatibility(null);
    setPreviewSummary(null);
    setPendingBundle(null);
    setPromoConversion(null);
    setRawSheets(null);
    setFirstSheetExtract(null);
    setFileName(file.name);
    setIsParsingFile(true);
    setParseProgress({
      stage: "READING_SHEET",
      percent: 6,
      message: `Membuka file "${file.name}"...`,
    });

    const targetType = forcedDataset ?? selectedType;
    if (forcedDataset) {
      setSelectedMode(forcedDataset);
    }

    try {
      const buffer = await file.arrayBuffer();
      if (parseSeqRef.current !== seq) return;

      const handle = parseUploadFileWithWorker({
        fileName: file.name,
        buffer,
        targetType,
        requestedUpdateMode: updateMode,
        forcedDataset,
        existingData: existingDataPayload,
        onProgress: (progress) => {
          if (parseSeqRef.current !== seq) return;
          setParseProgress(progress);
        },
      });
      activeParseCancelRef.current = handle.cancel;

      const result = await handle.promise;
      if (parseSeqRef.current !== seq) return;
      activeParseCancelRef.current = null;
      setIsParsingFile(false);
      setParseProgress({
        stage: "DONE",
        percent: 100,
        message: `Selesai memproses "${file.name}" (${result.normalizedSkuCount.toLocaleString("id-ID")} SKU dinormalisasi).`,
      });

      setRawSheets(result.sheets);
      setFirstSheetExtract(result.firstExtract);

      if (result.emptyFirstSheetError) {
        setErrorMsg(result.emptyFirstSheetError);
        return;
      }

      if (isPriceListReplaceDataset(targetType)) {
        setUpdateMode("replace");
        setSlotCompatibility(result.slotCompatibility);
        applyEvalResultToState(result.evalResult);
        return;
      }

      if (result.nextMode !== updateMode) {
        setUpdateMode(result.nextMode);
      }
      applyEvalResultToState(result.evalResult);
    } catch (err) {
      if (parseSeqRef.current !== seq) return;
      activeParseCancelRef.current = null;
      setIsParsingFile(false);
      if (err instanceof ExcelParseCancelledError) {
        setParseProgress(null);
        return;
      }
      const message = `Gagal membaca file: ${err instanceof Error ? err.message : "Unknown error"}`;
      setRawSheets(null);
      setFirstSheetExtract(null);
      setParseProgress({ stage: "ERROR", percent: 0, message });
      setErrorMsg(message);
    }
  };

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    forcedDataset?: UploadDatasetType
  ) => {
    const file = e.target.files?.[0];
    // Reset input value agar upload ulang file dengan nama sama tetap memicu onChange
    e.target.value = "";
    if (!file) return;
    await processUploadedFile(file, forcedDataset);
  };

  const copyPromptToClipboard = (text: string) => {
    const fallbackCopy = () => {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {}
    };

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {
        fallbackCopy();
      });
    } else {
      fallbackCopy();
    }
  };

  const showGeminiPromptToast = () => {
    setGeminiToast(GEMINI_PROMPT_COPIED_TOAST);
    setPromptCopiedFlag(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setGeminiToast("");
      setPromptCopiedFlag(false);
    }, 15000);
  };

  const handleOpenGeminiConverter = () => {
    copyPromptToClipboard(GEMINI_CONVERTER_PROMPT_TEXT);
    showGeminiPromptToast();
  };

  const handleSwitchToPromoUploadTab = () => {
    setModalTab("STANDARD");
    setPromoSearch("");
    setPromoPage(1);
    handleSelectMode("PROMO");
  };

  const handleSyncBackendSheets = async () => {
    if (!onSyncSheets || isSyncingSheets) return;
    setSheetLinksFeedback("Menyinkronkan Promo Bank & BNPL dari Google Spreadsheet...");
    await onSyncSheets("quick");
    setSheetLinksFeedback("Sinkronisasi Google Spreadsheet Promo Bank & BNPL selesai.");
  };

  const handleSelectMode = (nextModeValue: SyncHubMode) => {
    if (applyInFlight.current) return;
    setApplyFeedback(null);
    setSelectedMode(nextModeValue);
    setSyncErrorMsg("");
    setSyncVerification(null);
    setSyncProgress(null);
    setConfirmSlotMismatch(false);

    if (nextModeValue === "SHEET_BANK_BNPL") {
      setPreviewSummary(null);
      setPromoConversion(null);
      setPendingBundle(null);
      setSlotCompatibility(null);
      setErrorMsg("");
      return;
    }

    const nextMode: UploadUpdateMode =
      nextModeValue === "SOH" ||
      nextModeValue === "PROMO" ||
      nextModeValue === "PROMO_VAS" ||
      isPriceListReplaceDataset(nextModeValue)
        ? "replace"
        : "merge";
    setUpdateMode(nextMode);

    if (isPriceListReplaceDataset(nextModeValue)) {
      if (firstSheetExtract && firstSheetExtract.nonEmptyRowCount > 0) {
        setSlotCompatibility(
          checkPriceListSlotCompatibility(nextModeValue, firstSheetExtract.values)
        );
        const tabZeroSheet = {
          name: firstSheetExtract.sourceSheetName,
          rows: matrixToObjects(firstSheetExtract.values),
          rawMatrix: firstSheetExtract.values,
        };
        evaluateSheets([tabZeroSheet], nextModeValue, "replace");
      } else if (rawSheets && rawSheets.length > 0) {
        const normalized = normalizeRawSheetMatrix(rawSheets[0].rawMatrix || []);
        setSlotCompatibility(
          checkPriceListSlotCompatibility(nextModeValue, normalized.values)
        );
        evaluateSheets([rawSheets[0]], nextModeValue, "replace");
      } else {
        setPreviewSummary(null);
        setPromoConversion(null);
        setPendingBundle(null);
        setSlotCompatibility(null);
        setErrorMsg("");
      }
      return;
    }

    setSlotCompatibility(null);
    if (rawSheets) {
      evaluateSheets(rawSheets, nextModeValue, nextMode);
    } else {
      setPreviewSummary(null);
      setPromoConversion(null);
      setPendingBundle(null);
      setErrorMsg("");
    }
  };

  const handleSelectUpdateMode = (nextMode: UploadUpdateMode) => {
    if (applyInFlight.current) return;
    setApplyFeedback(null);
    if (isPriceListReplaceDataset(selectedType)) {
      setUpdateMode("replace");
      return;
    }
    setUpdateMode(nextMode);
    if (rawSheets && selectedMode !== "SHEET_BANK_BNPL") {
      evaluateSheets(rawSheets, selectedType, nextMode);
    }
  };

  const handleApply = async () => {
    if (!canUpload || isSharedUploadMode(selectedMode)) return;
    if (!pendingBundle || applyInFlight.current) return;

    if (isPriceListReplaceDataset(selectedType)) {
      if (!firstSheetExtract || firstSheetExtract.nonEmptyRowCount === 0) {
        setSyncErrorMsg(
          "File tidak memiliki baris data yang bisa dibaca pada lembar pertama. Data lama tetap aman dan tidak berubah — periksa file Excel lalu unggah ulang."
        );
        return;
      }
      if (slotCompatibility && !slotCompatibility.compatible && !confirmSlotMismatch) {
        setSyncErrorMsg(
          "Harap centang konfirmasi ketidakcocokan slot atau pindahkan ke slot yang sesuai sebelum me-replace Master Database."
        );
        return;
      }

      setIsSyncingPriceListDb(true);
      setSyncErrorMsg("");
      setSyncVerification(null);
      setSyncProgress(null);

      // Shared production master is authoritative. Do not clear the raw catalog
      // in a series of partial chunk uploads before durable confirmation.
      if (demo || process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production") {
        try {
          const result=normalizeUploadResult(await onApplyBundle?.(pendingBundle));
          setApplyFeedback(result);
          if (result.status !== "saved") {
            setSyncErrorMsg(result.message);
            return;
          }
          setPendingBundle(null);
        } catch {
          setSyncErrorMsg("Koneksi terputus sebelum konfirmasi. Muat ulang master bersama sebelum mengulang.");
        } finally {setIsSyncingPriceListDb(false);}
        return;
      }
      const syncResult = await syncPriceListMatrixToMasterSheet({
        dataset: selectedType,
        sourceSheetName: firstSheetExtract.sourceSheetName,
        fileName: fileName || "pricelist.xlsx",
        values: firstSheetExtract.values,
        onProgress: (prog) => setSyncProgress(prog),
      });

      if (!syncResult.ok) {
        setIsSyncingPriceListDb(false);
        setSyncErrorMsg(syncResult.error);
        if (
          syncResult.code === "APPS_SCRIPT_NOT_CONFIGURED" ||
          syncResult.code === "APPS_SCRIPT_HTML_RESPONSE" ||
          syncResult.code === "UNSUPPORTED_ACTION" ||
          syncResult.code === "APPS_SCRIPT_NON_JSON"
        ) {
          setShowAppsScriptGuide(true);
        }
        return;
      }

      if (onApplyBundle) {
        await onApplyBundle(pendingBundle, {
          fromMasterDbReplace: true,
          targetSheetName: syncResult.targetSheetName,
        });
      } else {
        if (pendingBundle.devices && pendingBundle.devices.length > 0) {
          onApplyDevices(pendingBundle.devices);
        }
        if (pendingBundle.accessories && pendingBundle.accessories.length > 0) {
          onApplyAccessories(pendingBundle.accessories);
        }
        if (pendingBundle.masterVas && pendingBundle.masterVas.length > 0 && onApplyMasterVas) {
          onApplyMasterVas(pendingBundle.masterVas);
        }
        if (pendingBundle.qoala && pendingBundle.qoala.length > 0) {
          onApplyQoala(pendingBundle.qoala);
        }
      }

      if (onSyncSheets) {
        try {
          await onSyncSheets("full");
        } catch {
          // Local bundle & verification remain intact even if background CSV refresh fails temporarily
        }
      }

      setSyncVerification(syncResult);
      setIsSyncingPriceListDb(false);
      return;
    }

    // Keep the result visible until staff explicitly closes the modal.
    // A second click, escape or switching upload modes must not replay a write.
    applyInFlight.current=true;
    setIsSyncingPriceListDb(true);
    setApplyFeedback({status:"saving",message:"Tunggu verifikasi penyimpanan. Jangan tutup atau upload ulang."});
    setSyncErrorMsg("");
    try {
      const result=normalizeUploadResult(await onApplyBundle?.(pendingBundle,{expectedSohBasis:previewSohBasis.current,expectedMasterVersion:previewMasterVersion.current}));
      setApplyFeedback(result);
      // Require a fresh preview after a rejection or uncertain result.
      setPendingBundle(null);
      setPreviewSummary(null);
      setPromoConversion(null);
      setRawSheets(null);setFirstSheetExtract(null);
      if(result.status==="saved" && pendingBundle.activePromos !== undefined){
        const nowLabel=new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date())+" WIB";
        setLastPromoUploadedAt(nowLabel);
        try{window.localStorage.setItem(PROMO_LAST_UPLOADED_KEY,nowLabel)}catch{}
      }
    } catch(err) {
      setApplyFeedback({status:"unconfirmed",message:(err instanceof Error?err.message:"Koneksi terputus.")+" Periksa data pusat sebelum mengulangi upload."});
      setPendingBundle(null);setPreviewSummary(null);setRawSheets(null);setPromoConversion(null);setFirstSheetExtract(null);
    } finally{
      applyInFlight.current=false;
      setIsSyncingPriceListDb(false);
    }
  };

  const handleDownloadConvertedPromoExcel = (conversion: PromoConversionResult | null) => {
    if (!conversion || conversion.rows.length === 0) return;
    const wb = buildStandardPromoWorkbook(conversion.rows);
    XLSX.writeFile(
      wb,
      `DIGI_CHOICE_PROMO_STANDAR_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const handleDownloadTemplate = () => {
    if (selectedType === "PROMO") {
      const nonVasPromos = activePromos.filter(
        (p) => p.scope !== "VAS" && p.scope !== "Provider"
      );
      const standardRows =
        nonVasPromos.length > 0
          ? activePromosToStandardRows(nonVasPromos)
          : [
              {
                "Kode Promo": "96205 V.1",
                "Nama Promo": "PWP Case 50% - iPhone 18 Pro / Pro Max",
                Scope: "Accessory" as const,
                "Promo Type": "PWP" as const,
                "Target SKU": "APPMK8T4FE/A",
                "Target Keyword": "IPHONE 18 PRO SI CASE MAGENTA",
                "Tipe Diskon": "NOMINAL" as const,
                "Nominal Diskon": 649500,
                "Required With Device": "APPMJRP4ID/A, APPMJRU4ID/A",
              },
            ];
      const wb = buildStandardPromoWorkbook(standardRows);
      XLSX.writeFile(
        wb,
        `DIGI_CHOICE_PROMO_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      return;
    }

    if (selectedType === "PROMO_VAS") {
      const vasPromos = activePromos.filter(
        (p) => p.scope === "VAS" || p.scope === "Provider"
      );
      const vasRows =
        vasPromos.length > 0
          ? activePromosToStandardRows(vasPromos)
          : [
              {
                "Kode Promo": "VAS-QOALA-01",
                "Nama Promo": "Promo VAS Proteksi Qoala 24 Bulan",
                Scope: "VAS" as const,
                "Promo Type": "DISCOUNT" as const,
                "Target SKU": "KLAGOLD-24M",
                "Target Keyword": "QOALA",
                "Tipe Diskon": "NOMINAL" as const,
                "Nominal Diskon": 150000,
                "Required With Device": "YA",
              },
              {
                "Kode Promo": "VAS-TSEL-01",
                "Nama Promo": "Promo VAS Paket Telkomsel / Indosat / XL",
                Scope: "VAS" as const,
                "Promo Type": "CASHBACK" as const,
                "Target SKU": "",
                "Target Keyword": "TELKOMSEL, INDOSAT, XL",
                "Tipe Diskon": "NOMINAL" as const,
                "Nominal Diskon": 100000,
                "Required With Device": "YA",
              },
            ];
      const wb = buildStandardPromoWorkbook(vasRows);
      XLSX.writeFile(
        wb,
        `DIGI_CHOICE_PROMO_VAS_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      return;
    }

    let dataRows: Record<string, unknown>[] = [];
    if (selectedType === "DEVICES" || selectedType === "ALL_SHEETS") {
      dataRows = devices as unknown as Record<string, unknown>[];
    } else if (selectedType === "SOH") {
      dataRows = (
        sohItems.length > 0
          ? sohItems.slice(0, 100).map((s) => ({
              "SKU / Article Code": s.sku,
              "Nama Produk Lengkap": s.productName,
              "Item Type": s.itemType,
              "Kategori / LOB": s.lob || s.category,
              "Brand / Merek": s.brand || "Apple",
              "On Hand": s.onHandQty,
            }))
          : [
              {
                "SKU / Article Code": "APPMG8G4ID/A",
                "Nama Produk Lengkap": "iPhone 17 Pro 256GB Cosmic Orange",
                "Item Type": "Device",
                "Kategori / LOB": "iPhone",
                "Brand / Merek": "Apple",
                "On Hand": 3,
              },
            ]
      ) as Record<string, unknown>[];
    } else if (selectedType === "ACCESSORIES") {
      dataRows = accessories as unknown as Record<string, unknown>[];
    } else if (selectedType === "PROMO_CC") {
      dataRows = bankPromos as unknown as Record<string, unknown>[];
    } else if (selectedType === "BNPL") {
      dataRows = bnplProviders as unknown as Record<string, unknown>[];
    } else if (selectedType === "TRADE_IN") {
      dataRows = tradeInDevices as unknown as Record<string, unknown>[];
    } else if (selectedType === "QOALA") {
      dataRows = qoalaTiers as unknown as Record<string, unknown>[];
    } else if (selectedType === "MASTER_VAS") {
      dataRows =
        masterVas.length > 0
          ? masterVas.map((v) => ({
              "SKU / Article Code": v.sku,
              "Article Mapemall": v.articleMapemall,
              "Provider / Brand": v.provider,
              "Kategori VAS": v.kategoriVas,
              "Nama Layanan VAS": v.namaLayananVas,
              "Tipe Layanan & Kuota": v.tipeLayananKuota,
              "Durasi / Tenor Kontrak": v.durasiTenor,
              "Kompatibilitas Device": v.kompatibilitasDevice,
              "Harga Normal (SRP)": v.hargaNormal,
              "Harga Jual Aktif": v.hargaJualAktif,
              "Nominal Diskon": v.nominalDiskon,
              "Keterangan Promo & BR": v.keteranganPromoBr,
              "Status Layanan": v.statusLayanan,
              "Tier Harga VAS": v.tierHargaVas,
              "Benefit & Cakupan Layanan": v.benefitCakupan,
              "Rekomendasi Bundling Store": v.rekomendasiBundling,
            }))
          : [
              {
                "SKU / Article Code": "VAS-TSEL-01",
                "Article Mapemall": "-",
                "Provider / Brand": "Telkomsel",
                "Kategori VAS": "Paket Data / Operator",
                "Nama Layanan VAS": "Telkomsel Halo+ Bundling iPhone 150GB",
                "Tipe Layanan & Kuota": "Pascabayar 150GB + Telepon",
                "Durasi / Tenor Kontrak": "12 Bulan",
                "Kompatibilitas Device": "iPhone",
                "Harga Normal (SRP)": 1800000,
                "Harga Jual Aktif": 1200000,
                "Nominal Diskon": 600000,
                "Keterangan Promo & BR": "Cashback Bundling Unit",
                "Status Layanan": "Active",
                "Tier Harga VAS": "Mid Tier",
                "Benefit & Cakupan Layanan": "Kuota Nasional + Roaming",
                "Rekomendasi Bundling Store": "Wajib ditawarkan saat beli iPhone",
              },
            ];
    }

    const ws = XLSX.utils.json_to_sheet(dataRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, selectedType);
    XLSX.writeFile(
      wb,
      `DIGI_CHOICE_${selectedType}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const renderPromoConversionPreview = (
    conversion: PromoConversionResult,
    isAiMode: boolean
  ) => {
    if (conversion.rows.length === 0 && conversion.rowErrors.length === 0) return null;

    return (
      <div className="space-y-3" data-testid="promo-conversion-preview">
        {conversion.rows.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                    Pratinjau Hasil Konversi Template Standar
                  </h4>
                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                    {conversion.rows.length.toLocaleString("id-ID")} Baris Valid
                  </span>
                  {isAiMode ? (
                    <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">
                      AI Converted -&gt; Template Standar
                    </span>
                  ) : conversion.isRawConverted ? (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      Auto-Converted -&gt; Excel Standar
                    </span>
                  ) : (
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      Template Standar Excel
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Periksa hasil pemetaan kolom, pewarisan merged cells, &amp; normalisasi benefit sebelum download atau terapkan ke website.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={promoSearch}
                  onChange={(e) => {
                    setPromoSearch(e.target.value);
                    setPromoPage(1);
                  }}
                  placeholder="Cari kode / SKU / keyword..."
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none w-44 sm:w-52"
                />
                <button
                  type="button"
                  data-testid="std-download-standard-excel-btn"
                  onClick={() => handleDownloadConvertedPromoExcel(conversion)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Excel Template Standar (.xlsx)
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="sticky top-0 bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-2.5 py-2 whitespace-nowrap">#</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Kode Promo</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Nama Promo</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Scope</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Type</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Target SKU</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Target Keyword</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Tipe Diskon</th>
                    <th className="px-2.5 py-2 whitespace-nowrap text-right">Nominal Diskon</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Periode</th>
                    <th className="px-2.5 py-2 whitespace-nowrap">Required With Device</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {visiblePromoRows.map((row, rIdx) => {
                    const rowNum = (safePromoPage - 1) * promoPageSize + rIdx + 1;
                    const reqDev = row["Required With Device"] || "-";
                    const discType = row["Tipe Diskon"];
                    const isPct = discType === "PERCENT" || discType === "PERCENTAGE";
                    const isFreeGift = discType === "FREE_GIFT";
                    return (
                      <tr
                        key={`${row["Kode Promo"]}-${row["Target SKU"]}-${rowNum}`}
                        className="hover:bg-slate-50/80"
                      >
                        <td className="px-2.5 py-1.5 text-slate-400 font-mono">{rowNum}</td>
                        <td className="px-2.5 py-1.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {row["Kode Promo"]}
                        </td>
                        <td
                          className="px-2.5 py-1.5 max-w-[180px] truncate"
                          title={row["Nama Promo"]}
                        >
                          {row["Nama Promo"]}
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold">
                            {row.Scope}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap font-semibold text-amber-800">
                          {row["Promo Type"]}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono whitespace-nowrap text-slate-800">
                          {row["Target SKU"] || "-"}
                        </td>
                        <td
                          className="px-2.5 py-1.5 max-w-[180px] truncate"
                          title={row.Keterangan ? `${row["Target Keyword"]} (${row.Keterangan})` : row["Target Keyword"]}
                        >
                          {row["Target Keyword"]}
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">{discType}</td>
                        <td className="px-2.5 py-1.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                          {isFreeGift ? (
                            <span
                              className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800"
                              title={row.Keterangan || "Free Gift"}
                            >
                              FREE GIFT
                            </span>
                          ) : isPct ? (
                            `${row["Nominal Diskon"]}%`
                          ) : (
                            formatRupiah(row["Nominal Diskon"])
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap font-mono text-[10px] text-slate-600">
                          {row.Periode || "-"}
                        </td>
                        <td
                          className="px-2.5 py-1.5 max-w-[180px] truncate font-mono text-[10px] text-slate-500"
                          title={reqDev}
                        >
                          {reqDev}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {promoTotalPages > 1 && (
              <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                <span>
                  Menampilkan {(safePromoPage - 1) * promoPageSize + 1}–
                  {Math.min(safePromoPage * promoPageSize, filteredPromoRows.length)} dari{" "}
                  {filteredPromoRows.length.toLocaleString("id-ID")} baris
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePromoPage <= 1}
                    onClick={() => setPromoPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold disabled:opacity-40 hover:bg-slate-100"
                  >
                    Prev
                  </button>
                  <span className="font-semibold">
                    Hal {safePromoPage}/{promoTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePromoPage >= promoTotalPages}
                    onClick={() => setPromoPage((p) => Math.min(promoTotalPages, p + 1))}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold disabled:opacity-40 hover:bg-slate-100"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {conversion.rowErrors.length > 0 && (
          <div
            className="rounded-xl border border-amber-300 bg-amber-50/90 p-3 space-y-2"
            data-testid="promo-conversion-errors"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {conversion.rowErrors.length} Baris Bermasalah Dilewati (Baris Valid Tetap Siap Disimpan)
                </span>
              </div>
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-amber-200 bg-white divide-y divide-amber-100 text-[11px]">
              {conversion.rowErrors.map((issue, idx) => (
                <div
                  key={`${issue.sheetName}-${issue.rowNumber}-${idx}`}
                  className="px-3 py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                      Baris #{issue.rowNumber}
                    </span>
                    <span className="font-semibold text-slate-700">[{issue.sheetName}]</span>
                    <span className="text-rose-700 font-medium">{issue.reason}</span>
                  </div>
                  {issue.rawSummary && (
                    <span className="text-[10px] font-mono text-slate-500 truncate max-w-xs">
                      {issue.rawSummary}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const isPriceListMode = isPriceListReplaceDataset(selectedType);
  const priceListTargetSpec = isPriceListMode
    ? PRICE_LIST_REPLACE_TARGETS[selectedType]
    : null;
  const isSlotBlockedByMismatch = Boolean(
    isPriceListMode &&
      slotCompatibility &&
      !slotCompatibility.compatible &&
      !confirmSlotMismatch
  );
  const hasWidePreview =
    activeConversion &&
    (activeConversion.rows.length > 0 || activeConversion.rowErrors.length > 0);
  const canApplyActiveTab =
    modalTab === "STANDARD" &&
    selectedMode !== "SHEET_BANK_BNPL" &&
    Boolean(pendingBundle) &&
    !isParsingFile &&
    !isSyncingPriceListDb &&
    !isSlotBlockedByMismatch &&
    applyFeedback?.status!=="saved" && applyFeedback?.status!=="unconfirmed" && applyFeedback?.status!=="rejected";
  const resolvedGeminiUrl =
    backendLinks.geminiConverterUrl || DEFAULT_GEMINI_CONVERTER_URL;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 sm:p-4">
      <div
        className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full overflow-hidden flex flex-col max-h-[90dvh] transition-all ${
          hasWidePreview ? "max-w-4xl" : "max-w-3xl"
        }`}
      >
        {/* Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                Pusat Upload Data
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-300 truncate">
                Baca file Excel asli · cek hasil · simpan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            disabled={isSyncingPriceListDb}
            aria-label="Tutup modal upload"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Separated Upload Architecture Tabs */}
        <div inert={isSyncingPriceListDb} className="px-3.5 sm:px-6 pt-3 pb-2 bg-slate-50 border-b border-slate-200 shrink-0">
          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-2"
            role="tablist"
            aria-label="Pilih alur upload"
          >
            <button
              type="button"
              role="tab"
              aria-selected={modalTab === "STANDARD"}
              data-testid="tab-standard-upload"
              onClick={() => {
                setModalTab("STANDARD");
                setPromoSearch("");
                setPromoPage(1);
              }}
              className={`px-3.5 py-2.5 rounded-xl border text-left transition flex items-center gap-2.5 ${
                modalTab === "STANDARD"
                  ? "bg-white border-blue-600 text-blue-700 shadow-sm ring-1 ring-blue-600/20"
                  : "bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-white"
              }`}
            >
              <FileSpreadsheet
                className={`w-4 h-4 shrink-0 ${
                  modalTab === "STANDARD" ? "text-blue-600" : "text-slate-500"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate">
                  Upload langsung
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  Excel / CSV, tanpa konversi manual
                </div>
              </div>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={modalTab === "AI_PROMO"}
              data-testid="tab-ai-promo-converter"
              onClick={() => {
                setModalTab("AI_PROMO");
                setPromoSearch("");
                setPromoPage(1);
              }}
              className={`px-3.5 py-2.5 rounded-xl border text-left transition flex items-center gap-2.5 ${
                modalTab === "AI_PROMO"
                  ? "bg-white border-violet-600 text-violet-700 shadow-sm ring-1 ring-violet-600/20"
                  : "bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-white"
              }`}
            >
              <Wand2
                className={`w-4 h-4 shrink-0 ${
                  modalTab === "AI_PROMO" ? "text-violet-600" : "text-slate-500"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-bold truncate">
                    Bantuan konversi promo
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-extrabold text-violet-700">
                    Gemini Skill
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  Opsional jika format promo belum dikenali
                </div>
              </div>
            </button>
          </div>
        </div>

        {modalTab === "AI_PROMO" && geminiToast && (
          <div className="px-3.5 sm:px-6 pt-3 shrink-0">
            <div
              role="status"
              data-testid="gemini-prompt-copied-toast"
              className="p-2.5 sm:p-3 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-2 text-xs font-bold text-emerald-900 shadow-sm"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{geminiToast}</span>
              </div>
              <button
                type="button"
                onClick={() => setGeminiToast("")}
                aria-label="Tutup notifikasi"
                className="text-emerald-700 hover:text-emerald-950 px-1"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div inert={isSyncingPriceListDb} className="p-3.5 sm:p-5 overflow-y-auto space-y-3.5 sm:space-y-4">
          {modalTab === "STANDARD" ? (
            <>
              {/* Panduan Prosedur Update & Clear Data */}
              <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <summary className="cursor-pointer text-xs font-semibold text-slate-700">Opsi lanjutan · panduan dan Clear Data (SPV)</summary>
                <div className="flex items-start gap-2 text-xs text-blue-900 mt-2">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      Prosedur Pembaruan Data (SOH, Promo Berjalan &amp; Master Pricelist):
                    </p>
                    <p className="text-[11px] leading-relaxed text-blue-800">
                      • Upload file terbaru dan cek hasilnya sebelum menyimpan. <strong>Replace</strong> mengganti daftar modul; tidak perlu Clear Data sebelum upload biasa.
                      <br />• Gunakan <strong>Gabung &amp; Update SKU (Merge)</strong> jika hanya memperbarui sebagian harga atau menambah SKU baru.
                    </p>
                  </div>
                </div>

                {(onClearSoh || onClearPromos) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-blue-200/70">
                    {isSpv ? (
                      <>
                        {onClearSoh &&
                          (confirmClearTarget === "SOH" ? (
                            <div className="flex items-center gap-1.5 bg-white border border-rose-300 rounded-lg px-2 py-1">
                              <span className="text-[11px] font-bold text-rose-700">
                                Hapus semua SOH?
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  onClearSoh();
                                  setConfirmClearTarget(null);
                                }}
                                className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"
                              >
                                Ya, Clear SOH
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmClearTarget(null)}
                                className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={sohItems.length === 0}
                              onClick={() => setConfirmClearTarget("SOH")}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition"
                            >
                              <Trash2 className="w-3 h-3" />
                              Clear Data SOH ({sohItems.length})
                            </button>
                          ))}

                        {onClearPromos &&
                          (confirmClearTarget === "PROMO" ? (
                            <div className="flex items-center gap-1.5 bg-white border border-rose-300 rounded-lg px-2 py-1">
                              <span className="text-[11px] font-bold text-rose-700">
                                Hapus semua Promo?
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  onClearPromos();
                                  setConfirmClearTarget(null);
                                  setLastPromoUploadedAt("");
                                  try {
                                    window.localStorage.removeItem(PROMO_LAST_UPLOADED_KEY);
                                  } catch {}
                                }}
                                className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"
                              >
                                Ya, Clear Promo
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmClearTarget(null)}
                                className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={activePromos.length === 0}
                              onClick={() => setConfirmClearTarget("PROMO")}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition"
                            >
                              <Trash2 className="w-3 h-3" />
                              Clear Data Promo ({activePromos.length})
                            </button>
                          ))}
                      </>
                    ) : (
                      <span className="text-[11px] font-semibold text-slate-500">
                        Aksi hapus/clear SOH &amp; Promo serta replace Master DB hanya tersedia untuk akun SPV.
                      </span>
                    )}
                  </div>
                )}
              </details>

              {/* Dataset & Sync Mode Selector */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  1. Pilih jenis data
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {UPLOAD_CATEGORIES.map(({ mode, label, detail }) => {
                    const active = mode === "MASTER_VAS"
                      ? isVasUploadMode(selectedMode)
                      : mode === "SHEET_BANK_BNPL"
                        ? selectedMode === mode || selectedMode === "PROMO_CC"
                        : selectedMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={active}
                        data-testid={mode === "MASTER_VAS" ? "sync-mode-btn-VAS_GROUP" : `sync-mode-btn-${mode}`}
                        disabled={isSyncingPriceListDb}
                        onClick={() => handleSelectMode(mode === "MASTER_VAS" && isVasUploadMode(selectedMode) ? selectedMode : mode)}
                        className={`min-h-[60px] px-3 py-2.5 rounded-xl border text-left transition flex items-start gap-2.5 ${active ? "bg-blue-50 border-blue-600 text-blue-800 ring-1 ring-blue-600/20" : "bg-white border-slate-200 text-slate-800 hover:bg-slate-50"}`}
                      >
                        {mode === "ALL_SHEETS" ? <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-blue-600" /> :
                         mode === "SHEET_BANK_BNPL" ? <Link2 className="w-4 h-4 mt-0.5 shrink-0 text-indigo-600" /> :
                         <Layers className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />}
                        <span className="min-w-0">
                          <span className="block text-xs font-bold leading-snug">{label}</span>
                          <span className="block text-[11px] font-normal text-slate-500 leading-snug mt-0.5">{detail}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {isVasUploadMode(selectedMode) && (
                  <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3" data-testid="vas-upload-group">
                    <p className="text-sm font-bold text-slate-900">VAS &amp; Qoala</p>
                    <p className="text-xs text-slate-600 mt-1 mb-2">Satu menu untuk layanan tambahan. Pilih jenis file agar harga provider, tier proteksi, dan promo masuk ke data yang tepat.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {VAS_UPLOAD_MODES.map((mode) => (
                        <button type="button" key={mode} data-testid={`sync-mode-btn-${mode}`}
                          aria-pressed={selectedMode === mode}
                          disabled={isSyncingPriceListDb}
                          onClick={() => handleSelectMode(mode)}
                          className={`min-h-[44px] rounded-lg px-3 py-2 border text-left text-xs font-semibold ${selectedMode === mode ? "bg-blue-600 border-blue-600 text-white" : "bg-white border-slate-200 text-slate-700 hover:border-blue-400"}`}>
                          {mode === "MASTER_VAS" ? "Pricelist Provider / VAS" : mode === "QOALA" ? "Pricelist Proteksi Qoala" : "Promo VAS & Qoala"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {selectedMode === "SHEET_BANK_BNPL" ? (
                <div
                  className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3"
                  data-testid="sheet-bank-bnpl-mode-panel"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-indigo-950">
                      <Link2 className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>Koneksi Google Spreadsheet Promo Bank (2B) &amp; BNPL (2C)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      <span className="rounded bg-white px-2 py-0.5 border border-indigo-200 text-indigo-700">
                        Bank: {bankPromos.length} aktif
                      </span>
                      <span className="rounded bg-white px-2 py-0.5 border border-indigo-200 text-indigo-700">
                        BNPL: {bnplProviders.length} aktif
                      </span>
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 border border-slate-200 text-slate-600">
                        <Lock className="w-3 h-3" />
                        Dikelola Backend
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label
                        htmlFor="sheet-url-promo-bank"
                        className="block text-[11px] font-semibold text-slate-700"
                      >
                        Link Google Spreadsheet Promo Bank (Menu 2B)
                      </label>
                      <input
                        id="sheet-url-promo-bank"
                        data-testid="sheet-url-promo-bank"
                        type="url"
                        readOnly
                        aria-readonly="true"
                        value={
                          backendLinks.promoBankConfigured
                            ? backendLinks.promoBankSheetUrl
                            : ""
                        }
                        placeholder="Belum dikonfigurasi di backend (0 Promo Bank bawaan)"
                        className="w-full rounded-lg border border-slate-200 bg-slate-100/90 px-2.5 py-1.5 text-[11px] font-mono text-slate-600 cursor-not-allowed focus:outline-none"
                      />
                      <p className="text-[10px] text-slate-500">
                        {backendLinks.promoBankConfigured
                          ? "URL Promo Bank terkunci & disinkronkan dari konfigurasi backend."
                          : "Belum ada URL Promo Bank di backend (0 Promo Bank bawaan)."}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="sheet-url-bnpl"
                        className="block text-[11px] font-semibold text-slate-700"
                      >
                        Link Google Spreadsheet BNPL (Menu 2C)
                      </label>
                      <input
                        id="sheet-url-bnpl"
                        data-testid="sheet-url-bnpl"
                        type="url"
                        readOnly
                        aria-readonly="true"
                        value={backendLinks.bnplSheetUrl}
                        placeholder="Tab 5 Promo CC BNPL default dari backend"
                        className="w-full rounded-lg border border-slate-200 bg-slate-100/90 px-2.5 py-1.5 text-[11px] font-mono text-slate-600 cursor-not-allowed focus:outline-none"
                      />
                      <p className="text-[10px] text-slate-500">
                        Mendukung tenor dinamis &amp; bunga 0% (link terkunci di backend).
                      </p>
                    </div>
                  </div>

                  {sheetLinksFeedback && (
                    <div className="text-[11px] font-semibold text-indigo-800 bg-white/90 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                      {sheetLinksFeedback}
                    </div>
                  )}

                  {sheetSyncStatuses.filter((s) => s.key === "PROMO_CC_BNPL" || s.key === "PROMO_BANK").length > 0 && (
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {sheetSyncStatuses
                        .filter((s) => s.key === "PROMO_CC_BNPL" || s.key === "PROMO_BANK")
                        .map((s) => (
                          <span
                            key={s.key}
                            className={`rounded px-2 py-0.5 font-semibold border ${
                              s.status === "ok"
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                : s.status === "fallback_gid"
                                ? "bg-amber-50 border-amber-200 text-amber-700"
                                : s.status === "failed"
                                ? "bg-rose-50 border-rose-200 text-rose-700"
                                : "bg-slate-50 border-slate-200 text-slate-600"
                            }`}
                          >
                            {s.tabName}: {s.status} ({s.rowCount} baris)
                          </span>
                        ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-indigo-200/70">
                    <span className="text-[11px] text-slate-600 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-slate-500 shrink-0" />
                      Perubahan link hanya dapat dilakukan lewat konfigurasi backend.
                    </span>
                    <button
                      type="button"
                      data-testid="sync-sheet-bank-bnpl-btn"
                      disabled={isSyncingSheets}
                      onClick={handleSyncBackendSheets}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white transition"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isSyncingSheets ? "animate-spin" : ""}`}
                      />
                      <span>Sync Sheets Promo Bank &amp; BNPL</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Update Strategy Selector (Merge vs Replace) */}
                  {isPriceListMode && priceListTargetSpec ? (
                    <div
                      data-testid="pricelist-replace-target-banner"
                      className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            Target Replace Penuh Master Database:{" "}
                            <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-amber-300 text-amber-900">
                              {priceListTargetSpec.sheetName}
                            </span>
                          </span>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                            appsScriptStatus?.configured
                              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                              : "bg-rose-50 border-rose-200 text-rose-800"
                          }`}
                        >
                          {appsScriptStatus?.configured
                            ? "Koneksi Master Harga Siap"
                            : "Koneksi Master Harga Belum Siap"}
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-900/90 leading-relaxed">
                        File asli dibaca dari <strong>lembar pertama</strong> ({priceListTargetSpec.expectedColsHint}). Periksa preview sebelum menyimpan untuk mengganti daftar modul ini; tab lain tidak diubah.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-100/80 border border-slate-200">
                      <span className="text-xs font-semibold text-slate-700">
                        Strategi Update Data:
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSelectUpdateMode("merge")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                            updateMode === "merge"
                              ? "bg-blue-600 text-white shadow-sm"
                              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          Gabung &amp; Update SKU (Merge)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectUpdateMode("replace")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                            updateMode === "replace"
                              ? "bg-amber-600 text-white shadow-sm"
                              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          Ganti Total Modul (Replace)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Info & Template Download */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          {DATASET_META[selectedType].label}
                        </h3>
                        <p className="text-xs text-slate-600 mt-1">
                          {DATASET_META[selectedType].desc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleDownloadTemplate}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Excel Saat Ini
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">Tab / Kolom Didukung:</span>{" "}
                      {DATASET_META[selectedType].acceptedCols}
                    </p>

                    {selectedType === "PROMO" && (
                      <div
                        className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2"
                        data-testid="promo-mode-status-bar"
                      >
                        <p className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-bold text-slate-800 tabular-nums">
                            {activePromos.length.toLocaleString("id-ID")} aturan promo aktif
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            {lastPromoUploadedAt
                              ? `Terakhir diunggah: ${lastPromoUploadedAt}`
                              : "Belum ada riwayat unggah"}
                          </span>
                        </p>
                        {onClearPromos && isSpv && (
                          <button
                            type="button"
                            data-testid="promo-mode-reset-btn"
                            disabled={activePromos.length === 0}
                            onClick={() => setConfirmClearTarget("PROMO")}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus / Reset Promo
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Dropzone / Upload Box */}
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      2. Upload File Excel (.xlsx / .xls) atau CSV (.csv)
                    </label>
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingStandard(true);
                      }}
                      onDragLeave={() => setIsDraggingStandard(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingStandard(false);
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped) {
                          void processUploadedFile(dropped);
                        }
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition ${
                        isDraggingStandard
                          ? "border-blue-600 bg-blue-50/70"
                          : "border-slate-300 hover:border-blue-500 bg-slate-50/60 hover:bg-blue-50/40"
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        data-testid="standard-dropzone-file-input"
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={(e) => void handleFileChange(e)}
                        className="hidden"
                      />
                      <div className="w-11 h-11 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto mb-3">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-slate-800">
                        {fileName
                          ? fileName
                          : selectedType === "PROMO"
                          ? "Seret & lepas atau pilih file Promo (.xlsx, .xls, .csv)"
                          : "Seret & lepas atau klik untuk memilih file Excel / CSV"}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {selectedType === "PROMO"
                          ? "Otomatis membaca sheet Promo Berjalan (mengabaikan Ringkasan Sumber) dengan 9 kolom standar."
                          : "Upload file asli .xlsx, .xls, atau .csv. Cek hasil pembacaan sebelum menyimpan."}
                      </p>
                    </div>
                  </div>
                </>
              )}

              {parseProgress && (isParsingFile || parseProgress.stage === "DONE") && (
                <div
                  data-testid="upload-parse-progress"
                  role="status"
                  aria-live="polite"
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    parseProgress.stage === "DONE"
                      ? "bg-emerald-50/80 border-emerald-200 text-emerald-900"
                      : "bg-blue-50/80 border-blue-200 text-blue-950"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {isParsingFile ? (
                        <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      <span className="text-xs font-bold truncate">
                        {EXCEL_PARSE_STAGE_LABELS[parseProgress.stage]}
                      </span>
                      <span
                        data-testid="upload-parse-progress-stage"
                        className="sr-only"
                      >
                        {parseProgress.stage}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold tabular-nums">
                        {Math.min(100, Math.max(0, Math.round(parseProgress.percent)))}%
                      </span>
                      {isParsingFile && (
                        <button
                          type="button"
                          data-testid="upload-parse-cancel-btn"
                          onClick={() => cancelActiveParse(true)}
                          className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-blue-300 bg-white hover:bg-blue-100 text-[11px] font-bold text-blue-800 transition"
                        >
                          Batal
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-white/90 border border-slate-200/80 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        parseProgress.stage === "DONE" ? "bg-emerald-600" : "bg-blue-600"
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(4, Math.round(parseProgress.percent)))}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] leading-snug opacity-90">
                    {parseProgress.message}
                  </p>
                </div>
              )}

              {errorMsg && (
                <div
                  data-testid="upload-error-banner"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {isPriceListMode && firstSheetExtract && (
                <div
                  data-testid="pricelist-tab0-metadata"
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">
                      Tab Sumber (Index 0):{" "}
                      <span className="font-mono text-blue-700">
                        {firstSheetExtract.sourceSheetName}
                      </span>
                    </span>
                    <span>•</span>
                    <span className="tabular-nums font-semibold">
                      {firstSheetExtract.rowCount.toLocaleString("id-ID")} baris ×{" "}
                      {firstSheetExtract.colCount} kolom
                    </span>
                  </div>
                  {firstSheetExtract.ignoredSheetNames.length > 0 && (
                    <span className="text-[10px] text-slate-500">
                      Tab diabaikan ({firstSheetExtract.ignoredSheetNames.length}):{" "}
                      {firstSheetExtract.ignoredSheetNames.slice(0, 3).join(", ")}
                      {firstSheetExtract.ignoredSheetNames.length > 3 ? ", ..." : ""}
                    </span>
                  )}
                </div>
              )}

              {isPriceListMode &&
                slotCompatibility &&
                !slotCompatibility.compatible && (
                  <div
                    data-testid="pricelist-slot-mismatch-warning"
                    className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5 text-xs text-amber-950"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold">
                          Peringatan Kecocokan File &amp; Slot Master Database
                        </p>
                        <p className="text-[11px] leading-relaxed text-amber-900">
                          {slotCompatibility.warningMessage}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/80">
                      <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-amber-950 cursor-pointer">
                        <input
                          type="checkbox"
                          data-testid="confirm-slot-mismatch-checkbox"
                          checked={confirmSlotMismatch}
                          onChange={(e) => setConfirmSlotMismatch(e.target.checked)}
                          className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                        />
                        <span>
                          Saya yakin tetap ingin me-replace tab{" "}
                          <strong>{priceListTargetSpec?.sheetName}</strong>
                        </span>
                      </label>

                      {slotCompatibility.likelyDataset && (
                        <button
                          type="button"
                          data-testid="switch-to-suggested-slot-btn"
                          onClick={() => handleSelectMode(slotCompatibility.likelyDataset!)}
                          className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white transition"
                        >
                          Pindah ke{" "}
                          {
                            PRICE_LIST_REPLACE_TARGETS[slotCompatibility.likelyDataset]
                              .sheetName
                          }
                        </button>
                      )}
                    </div>
                  </div>
                )}

              {isSyncingPriceListDb && syncProgress && (
                <div
                  data-testid="pricelist-sync-progress"
                  className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-blue-900">
                    <span className="inline-flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      Mengirim baris {syncProgress.sentStartRow.toLocaleString("id-ID")}–
                      {syncProgress.sentEndRow.toLocaleString("id-ID")} dari{" "}
                      {syncProgress.totalRows.toLocaleString("id-ID")} ke{" "}
                      {syncProgress.sheetName} (Batch {syncProgress.chunkIndex + 1}/
                      {syncProgress.totalChunks})...
                    </span>
                    <span className="tabular-nums">{syncProgress.percent}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-blue-100 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-200"
                      style={{ width: `${syncProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {syncErrorMsg && (
                <div
                  data-testid="pricelist-sync-error"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 space-y-2 text-xs text-rose-800"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1 min-w-0">
                      <p className="font-bold">
                        Daftar harga belum berhasil diperbarui ke pusat
                      </p>
                      <p className="text-[11px] leading-relaxed">
                        Data lama di toko tetap aman. Periksa koneksi internet toko lalu coba unggah ulang, atau hubungi SPV/admin toko bila masalah berlanjut.
                      </p>
                    </div>
                  </div>
                  <details className="rounded-lg bg-white border border-rose-200 p-2.5 text-[11px] text-slate-700">
                    <summary className="cursor-pointer font-bold text-rose-900 select-none min-h-[32px] flex items-center">
                      Detail Teknis (Opsional)
                    </summary>
                    <div className="mt-2 space-y-2 border-t border-rose-100 pt-2">
                      <p className="font-mono text-[11px] text-rose-800 break-words">
                        {syncErrorMsg}
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAppsScriptGuide((prev) => !prev)}
                        className="text-[11px] font-bold text-slate-700 underline hover:text-slate-900"
                      >
                        {showAppsScriptGuide
                          ? "Sembunyikan panduan admin"
                          : "Tampilkan panduan koneksi untuk admin"}
                      </button>
                      {showAppsScriptGuide && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-700 space-y-1">
                          <p className="font-bold text-slate-900">
                            Langkah pengaturan ulang koneksi Master Database:
                          </p>
                          <ol className="list-decimal list-inside space-y-0.5">
                            <li>
                              Buka spreadsheet <strong>Master Database - DigiChoice</strong> lalu buka menu <strong>Extensions → Apps Script</strong>.
                            </li>
                            <li>
                              Perbarui kode dari berkas <code className="font-mono">google-apps-script/Code.gs</code> lalu simpan.
                            </li>
                            <li>
                              Klik <strong>Deploy → Manage deployments → Edit → Version: New version → Deploy</strong>.
                            </li>
                            <li>
                              Pastikan alamat layanan (<code className="font-mono">/exec</code>) sudah sesuai pada pengaturan server toko.
                            </li>
                          </ol>
                        </div>
                      )}
                    </div>
                  </details>
                </div>
              )}

              {syncVerification && (
                <div
                  data-testid="pricelist-sync-verification"
                  className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2 text-xs text-emerald-950"
                >
                  <div className="flex items-center gap-2 font-bold text-emerald-800 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Master Database Google Sheets Berhasil Di-Replace &amp; Disinkronkan!
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg bg-white/90 border border-emerald-200 p-3 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Sheet Sumber (Index 0)</span>
                      <strong className="font-mono text-slate-900">
                        {syncVerification.sourceSheetName}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Tab Tujuan Master Database</span>
                      <strong className="font-mono text-emerald-800">
                        {syncVerification.targetSheetName}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Total Baris &amp; Kolom</span>
                      <strong className="tabular-nums text-slate-900">
                        {syncVerification.totalRows.toLocaleString("id-ID")} baris ×{" "}
                        {syncVerification.totalCols} kolom ({syncVerification.totalChunks} batch)
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Waktu Pembaruan Terakhir</span>
                      <strong className="text-slate-900">
                        {new Intl.DateTimeFormat("id-ID", {
                          timeZone: "Asia/Jakarta",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                          hour12: false,
                        }).format(new Date(syncVerification.updatedAt))}{" "}
                        WIB
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {previewSummary && (
                <div
                  data-testid="upload-preview-summary"
                  className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>
                        File Berhasil Diparsing (
                        {previewSummary.totalParsed.toLocaleString("id-ID")} baris)
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 tabular-nums">
                        {previewSummary.matchedCount.toLocaleString("id-ID")} SKU Cocok
                      </span>
                      <span
                        data-testid="upload-price-changed-count"
                        className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 tabular-nums"
                      >
                        {previewSummary.priceChangedCount.toLocaleString("id-ID")} SKU Master Diperbarui Harganya
                      </span>
                      <span
                        data-testid="upload-new-sku-count"
                        className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 tabular-nums"
                      >
                        {previewSummary.newCount.toLocaleString("id-ID")} SKU Baru Ditambahkan
                      </span>
                    </div>
                  </div>

                  {previewSummary.details.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {previewSummary.details.map((d, idx) => (
                        <span
                          key={idx}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                        >
                          {d}
                        </span>
                      ))}
                    </div>
                  )}

                  {pendingBundle && (
                    <div
                      data-testid="upload-module-breakdown"
                      className="flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-white/90 px-3 py-2 text-[11px] font-semibold text-slate-700"
                    >
                      <span className="text-emerald-800 font-bold mr-1">Target Database:</span>
                      {pendingBundle.devices && pendingBundle.devices.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          Devices: {pendingBundle.devices.length.toLocaleString("id-ID")} SKU
                        </span>
                      )}
                      {pendingBundle.accessories && pendingBundle.accessories.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          Accessories: {pendingBundle.accessories.length.toLocaleString("id-ID")} SKU
                        </span>
                      )}
                      {pendingBundle.qoala && pendingBundle.qoala.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 tabular-nums">
                          Qoala: {pendingBundle.qoala.length.toLocaleString("id-ID")} Tier ({(pendingBundle.qoala.length * 3).toLocaleString("id-ID")} paket)
                        </span>
                      )}
                      {pendingBundle.masterVas && pendingBundle.masterVas.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 tabular-nums">
                          Master VAS: {pendingBundle.masterVas.length.toLocaleString("id-ID")} layanan
                        </span>
                      )}
                      {pendingBundle.bankPromos && pendingBundle.bankPromos.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          Promo Bank: {pendingBundle.bankPromos.length.toLocaleString("id-ID")}
                        </span>
                      )}
                      {pendingBundle.bnpl && pendingBundle.bnpl.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          BNPL: {pendingBundle.bnpl.length.toLocaleString("id-ID")}
                        </span>
                      )}
                      {pendingBundle.tradeIn && pendingBundle.tradeIn.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          Trade-In: {pendingBundle.tradeIn.length.toLocaleString("id-ID")}
                        </span>
                      )}
                      {pendingBundle.sohItems !== undefined && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          SOH: {pendingBundle.sohItems.length.toLocaleString("id-ID")} SKU
                        </span>
                      )}
                      {pendingBundle.activePromos !== undefined && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums">
                          Promo Berjalan: {pendingBundle.activePromos.length.toLocaleString("id-ID")}
                        </span>
                      )}
                    </div>
                  )}

                  {previewSummary.sampleChanges.length > 0 && !promoConversion && (
                    <div className="bg-white rounded-lg border border-emerald-100 divide-y divide-slate-100 text-xs max-h-60 overflow-y-auto">
                      {previewSummary.sampleChanges.map((chg, idx) => (
                        <div
                          key={idx}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                              {chg.id}
                            </span>
                            <span className="font-semibold text-slate-800 truncate">
                              {chg.name}
                            </span>
                            {chg.kind === "new" ? (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 shrink-0">
                                BARU
                              </span>
                            ) : chg.kind === "updated" ? (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                                HARGA UPDATE
                              </span>
                            ) : null}
                          </div>
                          <div className="shrink-0 font-semibold text-emerald-700 tabular-nums">
                            {chg.oldPrice !== undefined && (
                              <span className="line-through text-slate-400 mr-2">
                                {chg.name.includes("(SOH Qty)")
                                  ? `${chg.oldPrice} unit`
                                  : formatRupiah(chg.oldPrice)}
                              </span>
                            )}
                            {chg.name.includes("(SOH Qty)")
                              ? `${chg.newPrice} unit`
                              : (selectedType === "PROMO" || selectedType === "PROMO_VAS") &&
                                chg.newPrice <= 100
                              ? `${chg.newPrice}%`
                              : formatRupiah(chg.newPrice)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {promoConversion && renderPromoConversionPreview(promoConversion, false)}
            </>
          ) : (
            <>
              {/* TAB 2: AI Promo Converter (Gemini Skill -> Unduh .xlsx) */}
              <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3 space-y-1">
                <div className="flex items-start gap-2.5 text-xs text-violet-950">
                  <Wand2 className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold">AI Promo Converter via Gemini Skill</p>
                    <p className="text-[11px] leading-relaxed text-violet-900">
                      Konversi file Excel/CSV promo mentah menjadi file template standar DigiChoice (.xlsx) menggunakan skill{" "}
                      <strong>digichoice-promo-converter</strong>, lalu unggah file hasilnya melalui tab{" "}
                      <strong>Upload langsung</strong>.
                    </p>
                  </div>
                </div>
              </div>

              {/* Pengaturan Link Gemini Skill Converter (Read-Only · Dikelola Backend) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="gemini-converter-url-input"
                    className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
                  >
                    <Link2 className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                    Link Gemini Skill Converter
                  </label>
                  <span
                    data-testid="gemini-link-locked-badge"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600"
                  >
                    <Lock className="w-3 h-3 text-slate-500" />
                    Terkunci · Dikelola Backend
                  </span>
                </div>
                <input
                  id="gemini-converter-url-input"
                  data-testid="gemini-converter-url-input"
                  type="url"
                  value={resolvedGeminiUrl}
                  readOnly
                  aria-readonly="true"
                  className="w-full rounded-xl border border-slate-200 bg-slate-100/90 px-3 py-1.5 text-xs font-mono text-slate-600 cursor-not-allowed select-all focus:outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  Link berbagi Gemini Skill{" "}
                  <span className="font-semibold text-slate-700">digichoice-promo-converter</span>{" "}
                  dikunci dan hanya dapat diubah melalui konfigurasi backend. Klik{" "}
                  <span className="font-semibold text-slate-700">&quot;Add Skill&quot;</span> saat pertama kali membuka link di akun Gemini staf.
                </p>
              </div>

              {/* Tombol Utama & Preview Prompt Tersalin */}
              <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50/90 to-indigo-50/60 p-3.5 space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-violet-700 flex items-center gap-1.5">
                      <Copy className="w-3.5 h-3.5" />
                      Prompt Instruksi Otomatis Tersalin saat Tombol Diklik
                    </div>
                    {promptCopiedFlag && (
                      <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Prompt Tersalin
                      </span>
                    )}
                  </div>
                  <p className="rounded-lg border border-violet-200/80 bg-white/90 px-3 py-1.5 text-xs font-medium text-slate-700 leading-relaxed select-all">
                    {GEMINI_CONVERTER_PROMPT_TEXT}
                  </p>
                </div>

                <a
                  href={resolvedGeminiUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="ai-open-gemini-btn"
                  onClick={handleOpenGeminiConverter}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Konversi AI Promo (Buka Gemini)</span>
                  <ExternalLink className="w-4 h-4 shrink-0 opacity-90" />
                </a>
              </div>

              {/* Panduan Alur 3 Langkah & Tombol Navigasi Bawah */}
              <div
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                data-testid="gemini-3-step-guide"
              >
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  Panduan Alur 3 Langkah
                </h3>
                <ol className="space-y-2 text-xs text-slate-700">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-violet-100 text-violet-700 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Klik <strong>Konversi AI Promo (Buka Gemini)</strong> untuk membuka Gemini Skill (prompt otomatis tersalin).{" "}
                      <em>
                        Jika baru pertama kali menggunakan akun staf tersebut, klik <strong>Add Skill</strong> lalu buka chat baru.
                      </em>
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-violet-100 text-violet-700 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Unggah file Excel/CSV promo mentah ke chat Gemini, tekan <strong>Ctrl+V</strong> (paste prompt) lalu{" "}
                      <strong>Enter</strong>, dan unduh file <strong>.xlsx</strong> hasil konversi dari Gemini.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-violet-100 text-violet-700 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Kembali ke modal ini, buka tab <strong>Upload langsung</strong>, lalu unggah file{" "}
                      <strong>.xlsx</strong> hasil olahan tersebut sama seperti mengunggah SOH atau Pricelist.
                    </span>
                  </li>
                </ol>

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Promo aktif saat ini:{" "}
                    <strong className="text-slate-700 tabular-nums">
                      {activePromos.length.toLocaleString("id-ID")} aturan promo
                    </strong>
                  </span>
                  <button
                    type="button"
                    data-testid="ai-next-to-standard-upload-btn"
                    onClick={handleSwitchToPromoUploadTab}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-4 py-2 text-xs font-bold text-blue-700 transition"
                  >
                    <span>Lanjut Upload File Hasil Konversi</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Persistent receipt sits outside the scroll area. */}
        {(applyFeedback||errorMsg||isParsingFile||pendingBundle)&&<div className="shrink-0 border-t bg-white px-3.5 py-2"><UploadFeedbackBanner fileName={fileName} feedback={applyFeedback||(errorMsg?{status:"rejected",message:errorMsg}:isParsingFile?{status:"reading",message:"Membaca Excel/CSV, belum ada perubahan data."}:{status:"ready",message:"Periksa ringkasan lalu tekan Terapkan untuk menyimpan."})}/></div>}
        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 shrink-0">
          {isSpv ? (
            <button
              type="button"
              disabled={isSyncingPriceListDb}
              onClick={() => {
                if(applyInFlight.current)return;
                onResetAllToDefault();
                onClose();
              }}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center sm:justify-start gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Bawaan
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-slate-400 text-center sm:text-left">
              Akses upload · aksi hapus/reset khusus SPV
            </span>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:ml-auto w-full sm:w-auto">
            <button
              type="button"
              disabled={isSyncingPriceListDb}
              onClick={handleRequestClose}
              className="min-h-[44px] sm:min-h-0 w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition"
            >
              {syncVerification || applyFeedback?.status==="saved" ? "Selesai & Tutup" : applyFeedback?.status==="unconfirmed"||applyFeedback?.status==="rejected" ? "Tutup" : modalTab === "AI_PROMO" ? "Tutup" : "Batal"}
            </button>
            {modalTab === "STANDARD" && !syncVerification && applyFeedback?.status!=="saved" && (
              <button
                type="button"
                data-testid="upload-apply-btn"
                disabled={!canApplyActiveTab || !canUpload}
                onClick={() => void handleApply()}
                title={
                  !canUpload
                    ? "Pembaruan daftar pusat memerlukan akses upload"
                    : undefined
                }
                className="min-h-[44px] sm:min-h-0 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 disabled:bg-slate-300 text-white text-xs font-bold hover:bg-blue-700 transition"
              >
                {isSyncingPriceListDb ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4" />
                )}
                <span>
                  {isSyncingPriceListDb
                    ? "Menunggu konfirmasi server..."
                    : isPriceListMode
                    ? canUpload
                      ? "Perbarui Daftar Pusat"
                      : "Khusus SPV"
                    : selectedType==="SOH"?"Simpan & Upload SOH":"Terapkan"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
