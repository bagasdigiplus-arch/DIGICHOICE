"use client";

import React, { useState, useRef } from "react";
import * as XLSX from "xlsx";
import Papa from "papaparse";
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
  RotateCcw,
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
} from "@/types/ascg";
import { formatRupiah } from "@/utils/formatters";
import {
  detectSheetDatasetType,
  matrixToObjects,
  parseWorkbookSheetsBundle,
  type ParsedWorkbookBundle,
  type ParseResultSummary,
  type UploadDatasetType,
  type UploadUpdateMode,
} from "@/lib/uploadParser";
import {
  activePromosToStandardRows,
  buildStandardPromoWorkbook,
  expandWorksheetMerges,
  type PromoConversionResult,
} from "@/lib/promoImportConverter";
import {
  DEFAULT_GEMINI_CONVERTER_URL,
  GEMINI_CONVERTER_PROMPT_TEXT,
  GEMINI_PROMPT_COPIED_TOAST,
  loadSavedGeminiConverterUrl,
  normalizeGeminiConverterUrl,
  saveGeminiConverterUrl,
} from "@/lib/geminiConverterLink";
import {
  EMPTY_CUSTOM_SHEET_LINKS,
  loadCustomSheetLinks,
  saveCustomSheetLinks,
  type CustomSheetLinks,
} from "@/lib/customSheetLinks";

export type { UploadDatasetType, UploadUpdateMode, ParsedWorkbookBundle };

type UploadModalTab = "STANDARD" | "AI_PROMO";

interface DataUploadModalProps {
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
  onApplyBundle?: (bundle: ParsedWorkbookBundle) => void;
  onApplyDevices: (updated: MasterDevice[]) => void;
  onApplyAccessories: (updated: AccessoryItem[]) => void;
  onApplyBankPromos: (updated: BankPromo[]) => void;
  onApplyBnpl: (updated: BnplProvider[]) => void;
  onApplyTradeIn: (updated: TradeInDevice[]) => void;
  onApplyQoala: (updated: QoalaTier[]) => void;
  onClearSoh?: () => void;
  onClearPromos?: () => void;
  onSyncSheets?: () => Promise<void> | void;
  isSyncingSheets?: boolean;
  onResetAllToDefault: () => void;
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
    desc: "Upload workbook .xlsx (banyak tab) maupun file .csv/.xlsx tunggal yang sudah sesuai Template Standar. Sistem otomatis mendeteksi Master Devices, Accessories, SOH, Promo Berjalan, Qoala, Promo CC/BNPL, atau Trade-In.",
    acceptedCols:
      "Master Devices, Master Accessories, SOH Toko, Promo Berjalan (Template Standar), PRICE LIST QOALA, Promo CC BNPL, TradeIn Laku6",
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
    label: "Master Devices (SKU Apple Devices)",
    desc: "Mendukung langsung tab '1. Master Devices' (SKU / Article Code, Nama Produk Lengkap, Harga Normal (SRP), Harga Jual Aktif) maupun 'PRICE LIST APPLE DEVICE'.",
    acceptedCols:
      "SKU / Article Code, Nama Produk Lengkap, Kategori / LOB, Kapasitas / Ukuran, Harga Normal (SRP), Harga Jual Aktif",
  },
  ACCESSORIES: {
    label: "Master Accessories (SKU Aksesoris)",
    desc: "Mendukung langsung tab '3. Master Accessories' maupun 'PRICE LIST ACCESSORIES' tanpa batas jumlah baris.",
    acceptedCols:
      "SKU / Article Code, Brand / Merek, Kategori Aksesoris, Nama Produk Lengkap, Harga Normal (SRP), Harga Jual Aktif",
  },
  QOALA: {
    label: "Proteksi Qoala (8 Tier / 24 Paket 12, 18 & 24 Bulan)",
    desc: "Mendukung langsung tab 'PRICE LIST QOALA' (Harga Unit Gadget, QOALA Description, 12 Months, 18 Months, 24 Months) maupun '5. Proteksi Qoala'.",
    acceptedCols: "Harga Unit Gadget, QOALA Description, 12 Months, 18 Months, 24 Months",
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
    label: "Trade-In Laku6 (Valuasi & Top-Up Bonus)",
    desc: "Mendukung tab '6 TradeIn Laku6' maupun template TradeIn_ID, Tipe_Device_Lama, Harga_Grade_A, Bonus_TopUp.",
    acceptedCols: "Tipe Device / Model, Kapasitas, Harga Grade A / Estimasi, Bonus Top-Up",
  },
};

function sheetToObjectsAndMatrix(worksheet: XLSX.WorkSheet): {
  rows: Record<string, unknown>[];
  rawMatrix: unknown[][];
} {
  const expandedMatrix = expandWorksheetMerges(worksheet);
  return {
    rows: matrixToObjects(expandedMatrix),
    rawMatrix: expandedMatrix,
  };
}

function decodeSpreadsheetTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  let nullOdd = 0;
  const sampleLen = Math.min(200, bytes.length);
  for (let i = 1; i < sampleLen; i += 2) {
    if (bytes[i] === 0) nullOdd++;
  }
  if (sampleLen >= 20 && nullOdd > sampleLen / 4) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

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
  onApplyBundle,
  onApplyDevices,
  onApplyAccessories,
  onApplyBankPromos,
  onApplyBnpl,
  onApplyTradeIn,
  onApplyQoala,
  onClearSoh,
  onClearPromos,
  onSyncSheets,
  isSyncingSheets = false,
  onResetAllToDefault,
}: DataUploadModalProps) {
  const [modalTab, setModalTab] = useState<UploadModalTab>("STANDARD");

  // State Tab 1: Sync Master Data / Template Standar
  const [selectedType, setSelectedType] = useState<UploadDatasetType>(initialDataset);
  const [updateMode, setUpdateMode] = useState<UploadUpdateMode>(
    initialDataset === "SOH" || initialDataset === "PROMO" || initialDataset === "PROMO_VAS"
      ? "replace"
      : "merge"
  );
  const [fileName, setFileName] = useState<string>("");
  const [rawSheets, setRawSheets] = useState<
    { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[] | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [previewSummary, setPreviewSummary] = useState<ParseResultSummary | null>(null);
  const [promoConversion, setPromoConversion] = useState<PromoConversionResult | null>(null);
  const [pendingBundle, setPendingBundle] = useState<ParsedWorkbookBundle | null>(null);
  const [sheetLinks, setSheetLinks] = useState<CustomSheetLinks>({ ...EMPTY_CUSTOM_SHEET_LINKS });
  const [sheetLinksFeedback, setSheetLinksFeedback] = useState<string>("");

  // State Tab 2: AI Promo Converter (Handoff ke Riwayat Chat Gemini + Sync Sheets)
  const [geminiUrlInput, setGeminiUrlInput] = useState<string>(DEFAULT_GEMINI_CONVERTER_URL);
  const [geminiToast, setGeminiToast] = useState<string>("");
  const [syncStatusMsg, setSyncStatusMsg] = useState<string>("");

  // Shared preview pagination/search & clear confirmation
  const [promoSearch, setPromoSearch] = useState<string>("");
  const [promoPage, setPromoPage] = useState<number>(1);
  const [confirmClearTarget, setConfirmClearTarget] = useState<"SOH" | "PROMO" | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  React.useEffect(() => {
    if (isOpen && initialDataset) {
      setSelectedType(initialDataset);
      setUpdateMode(
        initialDataset === "SOH" || initialDataset === "PROMO" || initialDataset === "PROMO_VAS"
          ? "replace"
          : "merge"
      );
      setConfirmClearTarget(null);
      setPromoSearch("");
      setPromoPage(1);
      setGeminiUrlInput(loadSavedGeminiConverterUrl());
      setSheetLinks(loadCustomSheetLinks());
      setSheetLinksFeedback("");
      setGeminiToast("");
      setSyncStatusMsg("");
    }
  }, [isOpen, initialDataset]);

  React.useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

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

  const evaluateSheets = (
    sheets: { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[],
    type: UploadDatasetType,
    mode: UploadUpdateMode
  ) => {
    const result = parseWorkbookSheetsBundle(
      sheets,
      type,
      {
        devices,
        accessories,
        qoalaTiers,
        bankPromos,
        bnplProviders,
        tradeInDevices,
        sohItems,
        activePromos,
      },
      mode
    );
    const conv = result.promoConversion || result.summary?.promoConversion || null;
    setPromoConversion(conv);
    setPromoPage(1);
    setPromoSearch("");

    if (result.errorMsg || !result.bundle || !result.summary) {
      setErrorMsg(result.errorMsg || "Format file tidak dikenali.");
      setPendingBundle(null);
      setPreviewSummary(null);
      return;
    }
    setErrorMsg("");
    setPendingBundle(result.bundle);
    setPreviewSummary(result.summary);
  };

  const readWorkbookSheets = async (
    file: File
  ): Promise<{ name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[]> => {
    const ext = file.name.split(".").pop()?.toLowerCase();
    const buffer = await file.arrayBuffer();

    const parseDelimitedFallback = () => {
      const text = decodeSpreadsheetTextBuffer(buffer);
      const parsed = Papa.parse<unknown[]>(text, {
        header: false,
        skipEmptyLines: true,
        delimiter: text.includes("\t") ? "\t" : undefined,
      });
      const matrix = parsed.data || [];
      return [{ name: file.name, rows: matrixToObjects(matrix), rawMatrix: matrix }];
    };

    if (ext === "csv" || ext === "tsv" || ext === "txt") {
      return parseDelimitedFallback();
    }

    try {
      const workbook = XLSX.read(buffer, { type: "array" });
      const parsedSheets = workbook.SheetNames.map((sheetName) => {
        const { rows, rawMatrix } = sheetToObjectsAndMatrix(workbook.Sheets[sheetName]);
        return {
          name: sheetName,
          rows,
          rawMatrix,
        };
      });
      if (parsedSheets.some((s) => s.rows.length > 0 || s.rawMatrix.length > 0)) {
        return parsedSheets;
      }
    } catch {
      // Fallback ke parser TSV/CSV apabila .xls adalah ekspor teks/UTF-16LE
    }

    return parseDelimitedFallback();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value agar upload ulang file dengan nama sama tetap memicu onChange
    e.target.value = "";
    if (!file) return;

    setErrorMsg("");
    setPreviewSummary(null);
    setPendingBundle(null);
    setFileName(file.name);

    try {
      const sheets = await readWorkbookSheets(file);
      setRawSheets(sheets);
      const detectedTypes = sheets
        .map((s) => detectSheetDatasetType(s.name, s.rows, s.rawMatrix))
        .filter((t): t is NonNullable<typeof t> => Boolean(t));
      let nextMode = updateMode;
      if (
        selectedType === "ALL_SHEETS" &&
        detectedTypes.length > 0 &&
        detectedTypes.every((t) => t === "SOH" || t === "PROMO")
      ) {
        nextMode = "replace";
        setUpdateMode("replace");
      }
      evaluateSheets(sheets, selectedType, nextMode);
    } catch (err) {
      setRawSheets(null);
      setErrorMsg(
        `Gagal membaca file: ${err instanceof Error ? err.message : "Unknown error"}`
      );
    }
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
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setGeminiToast("");
    }, 15000);
  };

  const handleGeminiUrlChange = (val: string) => {
    setGeminiUrlInput(val);
    saveGeminiConverterUrl(val);
  };

  const handleGeminiUrlBlur = () => {
    const normalized = saveGeminiConverterUrl(geminiUrlInput);
    setGeminiUrlInput(normalized);
  };

  const handleResetGeminiUrl = () => {
    const normalized = saveGeminiConverterUrl("");
    setGeminiUrlInput(normalized);
  };

  const handleOpenGeminiConverter = () => {
    const normalized = saveGeminiConverterUrl(geminiUrlInput);
    setGeminiUrlInput(normalized);
    copyPromptToClipboard(GEMINI_CONVERTER_PROMPT_TEXT);
    showGeminiPromptToast();
  };

  const handleQuickSyncSheets = async () => {
    if (!onSyncSheets || isSyncingSheets) return;
    setSyncStatusMsg("");
    await onSyncSheets();
    setSyncStatusMsg(
      "Sinkronisasi Google Sheets selesai. Data promo terbaru dari tab 10. Master Promo Acc sudah diperbarui."
    );
  };

  const handleSaveAndSyncSheetLinks = async () => {
    const saved = saveCustomSheetLinks(sheetLinks);
    setSheetLinks(saved);
    if (!onSyncSheets || isSyncingSheets) {
      setSheetLinksFeedback("Link Google Spreadsheet tersimpan di browser.");
      return;
    }
    setSheetLinksFeedback("Menyinkronkan Promo Bank & BNPL dari Google Spreadsheet...");
    await onSyncSheets();
    setSheetLinksFeedback("Sinkronisasi Google Spreadsheet Promo Bank & BNPL selesai.");
  };

  const handleSelectDatasetType = (nextType: UploadDatasetType) => {
    const nextMode: UploadUpdateMode =
      nextType === "SOH" || nextType === "PROMO" || nextType === "PROMO_VAS"
        ? "replace"
        : "merge";
    setSelectedType(nextType);
    setUpdateMode(nextMode);
    if (rawSheets) {
      evaluateSheets(rawSheets, nextType, nextMode);
    } else {
      setPreviewSummary(null);
      setPromoConversion(null);
      setPendingBundle(null);
      setErrorMsg("");
    }
  };

  const handleSelectUpdateMode = (nextMode: UploadUpdateMode) => {
    setUpdateMode(nextMode);
    if (rawSheets) {
      evaluateSheets(rawSheets, selectedType, nextMode);
    }
  };

  const handleApply = () => {
    if (!pendingBundle) return;

    if (onApplyBundle) {
      onApplyBundle(pendingBundle);
    } else {
      if (pendingBundle.devices && pendingBundle.devices.length > 0) {
        onApplyDevices(pendingBundle.devices);
      }
      if (pendingBundle.accessories && pendingBundle.accessories.length > 0) {
        onApplyAccessories(pendingBundle.accessories);
      }
      if (pendingBundle.qoala && pendingBundle.qoala.length > 0) {
        onApplyQoala(pendingBundle.qoala);
      }
      if (pendingBundle.bankPromos && pendingBundle.bankPromos.length > 0) {
        onApplyBankPromos(pendingBundle.bankPromos);
      }
      if (pendingBundle.bnpl && pendingBundle.bnpl.length > 0) {
        onApplyBnpl(pendingBundle.bnpl);
      }
      if (pendingBundle.tradeIn && pendingBundle.tradeIn.length > 0) {
        onApplyTradeIn(pendingBundle.tradeIn);
      }
    }

    setPendingBundle(null);
    setPreviewSummary(null);
    setPromoConversion(null);
    setRawSheets(null);
    setFileName("");
    onClose();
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

  const hasWidePreview =
    activeConversion &&
    (activeConversion.rows.length > 0 || activeConversion.rowErrors.length > 0);
  const canApplyActiveTab = modalTab === "STANDARD" && Boolean(pendingBundle);
  const resolvedGeminiUrl = normalizeGeminiConverterUrl(geminiUrlInput);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2.5 sm:p-4">
      <div
        className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full overflow-hidden flex flex-col max-h-[90dvh] transition-all ${
          hasWidePreview ? "max-w-4xl" : "max-w-2xl"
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
                Excel &amp; CSV Master Data Sync Hub
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-300 truncate">
                Upload Template Standar atau arahkan konversi promo via chat Gemini &amp; Google Sheets
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal upload"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Separated Upload Architecture Tabs */}
        <div className="px-3.5 sm:px-6 pt-3 pb-2 bg-slate-50 border-b border-slate-200 shrink-0">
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
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">
                  Sync Master Data / Template Standar
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  Master Device, Accessories, SOH, &amp; Template Standar Promo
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
              <div className="min-w-0">
                <div className="text-xs font-bold truncate flex items-center gap-1.5">
                  AI Promo Converter (Excel Mentah)
                  <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-extrabold text-violet-700">
                    Gemini Chat
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  Buka thread Gemini + salin prompt &rarr; update tab 10. Master Promo Acc
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3.5 sm:p-6 overflow-y-auto space-y-3.5 sm:space-y-5">
          {modalTab === "STANDARD" ? (
            <>
              {/* Panduan Prosedur Update & Clear Data */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2">
                <div className="flex items-start gap-2 text-xs text-blue-900">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      Prosedur Pembaruan Data (SOH, Promo Berjalan &amp; Master Pricelist):
                    </p>
                    <p className="text-[11px] leading-relaxed text-blue-800">
                      • Gunakan <strong>Ganti Total Modul (Replace)</strong> atau tekan tombol{" "}
                      <strong>Clear Data</strong> di bawah sebelum mengunggah file SOH / Promo terbaru agar data lama yang sudah habis atau berakhir tidak menumpuk.
                      <br />• Gunakan <strong>Gabung &amp; Update SKU (Merge)</strong> jika hanya memperbarui sebagian harga atau menambah SKU baru.
                    </p>
                  </div>
                </div>

                {(onClearSoh || onClearPromos) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-blue-200/70">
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
                  </div>
                )}
              </div>

              {/* Dataset Selector */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  1. Pilih Mode Sinkronisasi Excel / CSV
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(Object.keys(DATASET_META) as UploadDatasetType[]).map((key) => {
                    const active = selectedType === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleSelectDatasetType(key)}
                        className={`px-3 py-2 rounded-xl border text-left transition text-xs font-semibold flex items-center gap-2 ${
                          active
                            ? "bg-blue-50 border-blue-600 text-blue-700 shadow-sm"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        } ${key === "ALL_SHEETS" ? "col-span-2 sm:col-span-4" : ""}`}
                      >
                        {key === "ALL_SHEETS" ? (
                          <Sparkles className="w-4 h-4 shrink-0 text-blue-600" />
                        ) : (
                          <Layers className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="leading-tight text-[11px]">
                          {key === "ALL_SHEETS"
                            ? "FULL WORKBOOK / AUTO-DETECT (Semua Tab & CSV)"
                            : key === "SOH"
                            ? "Upload SOH"
                            : key === "PROMO"
                            ? "Promo Device & Acc"
                            : key === "PROMO_VAS"
                            ? "Promo VAS"
                            : key.replace("_", " ")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Update Strategy Selector (Merge vs Replace) */}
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

              {/* Info & Template Download */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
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
              </div>

              {/* Koneksi Google Spreadsheet Promo Bank & BNPL */}
              <div
                className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5"
                data-testid="custom-sheet-links-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                    <Link2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>Koneksi Google Spreadsheet Promo Bank (2B) &amp; BNPL (2C)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span className="rounded bg-white px-2 py-0.5 border border-indigo-200 text-indigo-700">
                      Bank: {bankPromos.length} aktif
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 border border-indigo-200 text-indigo-700">
                      BNPL: {bnplProviders.length} aktif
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
                      value={sheetLinks.promoBankSheetUrl}
                      onChange={(e) => {
                        const next = { ...sheetLinks, promoBankSheetUrl: e.target.value };
                        setSheetLinks(next);
                        saveCustomSheetLinks(next);
                      }}
                      placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                    <p className="text-[10px] text-slate-500">
                      {bankPromos.length === 0
                        ? "0 Promo Bank bawaan — isi URL Google Spreadsheet jika ingin memuat Promo Bank."
                        : "URL Google Spreadsheet Promo Bank terhubung."}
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
                      value={sheetLinks.bnplSheetUrl}
                      onChange={(e) => {
                        const next = { ...sheetLinks, bnplSheetUrl: e.target.value };
                        setSheetLinks(next);
                        saveCustomSheetLinks(next);
                      }}
                      placeholder="Opsional — kosongkan untuk tab 5 Promo CC BNPL default"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                    <p className="text-[10px] text-slate-500">
                      Mendukung tenor dinamis &amp; bunga 0% sesuai isi Google Spreadsheet BNPL.
                    </p>
                  </div>
                </div>

                {sheetLinksFeedback && (
                  <div className="text-[11px] font-semibold text-indigo-800 bg-white/90 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                    {sheetLinksFeedback}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {(sheetLinks.promoBankSheetUrl || sheetLinks.bnplSheetUrl) && (
                    <button
                      type="button"
                      onClick={() => {
                        const cleared = saveCustomSheetLinks({
                          promoBankSheetUrl: "",
                          bnplSheetUrl: "",
                        });
                        setSheetLinks(cleared);
                        setSheetLinksFeedback("Link khusus dikosongkan. Klik Sync Sheets untuk menerapkan.");
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition"
                    >
                      Kosongkan Link
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="save-sync-sheet-links-btn"
                    disabled={isSyncingSheets}
                    onClick={handleSaveAndSyncSheetLinks}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-1.5 text-[11px] font-bold text-white transition"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${isSyncingSheets ? "animate-spin" : ""}`}
                    />
                    <span>Simpan &amp; Sync Sheets</span>
                  </button>
                </div>
              </div>

              {/* Dropzone / Upload Box */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  2. Upload File Excel (.xlsx / .xls) atau CSV (.csv)
                </label>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-6 text-center cursor-pointer bg-slate-50/60 hover:bg-blue-50/40 transition"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="w-11 h-11 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto mb-3">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-800">
                    {fileName ? fileName : "Klik untuk memilih file Excel / CSV dari komputer"}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Mendukung workbook penuh Google Sheets maupun CSV pembaruan harga/item baru
                  </p>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {previewSummary && (
                <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>
                        File Berhasil Diparsing (
                        {previewSummary.totalParsed.toLocaleString("id-ID")} baris)
                      </span>
                    </div>
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      {previewSummary.matchedCount.toLocaleString("id-ID")} cocok
                      {previewSummary.priceChangedCount > 0
                        ? ` • ${previewSummary.priceChangedCount.toLocaleString("id-ID")} harga berubah`
                        : ""}{" "}
                      • {previewSummary.newCount.toLocaleString("id-ID")} item baru
                    </span>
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

                  {previewSummary.sampleChanges.length > 0 && !promoConversion && (
                    <div className="bg-white rounded-lg border border-emerald-100 divide-y divide-slate-100 text-xs">
                      {previewSummary.sampleChanges.map((chg, idx) => (
                        <div
                          key={idx}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="truncate flex items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-400">
                              {chg.id}
                            </span>
                            <span className="font-semibold text-slate-800 truncate">
                              {chg.name}
                            </span>
                            {chg.kind === "new" && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                                BARU
                              </span>
                            )}
                          </div>
                          <div className="shrink-0 font-semibold text-emerald-700">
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
              {/* TAB 2: AI Promo Converter (Handoff ke Chat Gemini -> Sync Sheets) */}
              {geminiToast && (
                <div
                  role="status"
                  data-testid="gemini-prompt-copied-toast"
                  className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-2 text-xs font-bold text-emerald-900 shadow-sm"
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
              )}

              <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3.5 space-y-1.5">
                <div className="flex items-start gap-2.5 text-xs text-violet-950">
                  <Wand2 className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      AI Promo Converter via Chat Gemini &amp; Google Sheets
                    </p>
                    <p className="text-[11px] leading-relaxed text-violet-900">
                      Konversi Excel promo mentah langsung melalui thread chat Gemini yang sudah terhubung ke Google Sheets{" "}
                      <strong>Master Database - DigiChoice</strong> (tab{" "}
                      <strong>10. Master Promo Acc</strong>), tanpa batas kuota API atau timeout di server website.
                    </p>
                  </div>
                </div>
              </div>

              {/* Pengaturan Link Riwayat Chat Gemini Converter (Persistent URL) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="gemini-converter-url-input"
                    className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
                  >
                    <Link2 className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                    Link Riwayat Chat Gemini Converter
                  </label>
                  {resolvedGeminiUrl !== DEFAULT_GEMINI_CONVERTER_URL && (
                    <button
                      type="button"
                      onClick={handleResetGeminiUrl}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-violet-700 transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Default
                    </button>
                  )}
                </div>
                <input
                  id="gemini-converter-url-input"
                  data-testid="gemini-converter-url-input"
                  type="url"
                  value={geminiUrlInput}
                  onChange={(e) => handleGeminiUrlChange(e.target.value)}
                  onBlur={handleGeminiUrlBlur}
                  placeholder={DEFAULT_GEMINI_CONVERTER_URL}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
                <p className="text-[11px] text-slate-500">
                  Tempel URL spesifik thread chat Gemini yang sudah terhubung ke Google Sheets{" "}
                  <span className="font-semibold text-slate-700">Master Database - DigiChoice</span>{" "}
                  (tab <span className="font-semibold text-slate-700">10. Master Promo Acc</span>). Link otomatis tersimpan di browser ini.
                </p>
              </div>

              {/* Tombol Utama & Preview Prompt Tersalin */}
              <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50/90 to-indigo-50/60 p-4 space-y-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-violet-700 flex items-center gap-1.5">
                    <Copy className="w-3.5 h-3.5" />
                    Prompt Instruksi Otomatis Tersalin saat Tombol Diklik
                  </div>
                  <p className="rounded-lg border border-violet-200/80 bg-white/90 px-3 py-2 text-xs font-medium text-slate-700 leading-relaxed select-all">
                    {GEMINI_CONVERTER_PROMPT_TEXT}
                  </p>
                </div>

                <a
                  href={resolvedGeminiUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="ai-open-gemini-btn"
                  onClick={handleOpenGeminiConverter}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-700 px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm transition"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Konversi AI Promo (Buka Gemini)</span>
                  <ExternalLink className="w-4 h-4 shrink-0 opacity-90" />
                </a>
              </div>

              {/* Panduan Alur 3 Langkah & Tombol Cepat Sync Sheets */}
              <div
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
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
                      Klik <strong>Konversi AI Promo (Buka Gemini)</strong> untuk masuk ke riwayat chat Gemini yang sama dan unggah file Excel promo mentah.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-violet-100 text-violet-700 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Tunggu hingga Gemini selesai memasukkan hasil konversi ke tab{" "}
                      <strong>10. Master Promo Acc</strong> di{" "}
                      <strong>Master Database - DigiChoice</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-violet-100 text-violet-700 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Kembali ke website ini dan klik tombol <strong>Sync Sheets</strong> agar data promo terbaru langsung aktif.
                    </span>
                  </li>
                </ol>

                {syncStatusMsg && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{syncStatusMsg}</span>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Promo aktif saat ini:{" "}
                    <strong className="text-slate-700">
                      {activePromos.length.toLocaleString("id-ID")} aturan promo
                    </strong>
                  </span>
                  <button
                    type="button"
                    data-testid="ai-sync-sheets-btn"
                    disabled={isSyncingSheets || !onSyncSheets}
                    onClick={handleQuickSyncSheets}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white shadow-sm transition"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncingSheets ? "animate-spin" : ""}`}
                    />
                    <span>{isSyncingSheets ? "Syncing..." : "Sync Sheets"}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onResetAllToDefault();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reset Bawaan
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              {modalTab === "AI_PROMO" ? "Tutup" : "Batal"}
            </button>
            {modalTab === "STANDARD" && (
              <button
                type="button"
                disabled={!canApplyActiveTab}
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-blue-600 disabled:bg-slate-300 text-white text-xs font-bold hover:bg-blue-700 transition"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Terapkan</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
