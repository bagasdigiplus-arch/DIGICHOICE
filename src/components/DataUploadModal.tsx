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
  Loader2,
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
  parseActivePromoObjects,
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
  buildAiPromoBatches,
  DEFAULT_AI_PROMO_BATCH_SIZE,
  extractRawSheetsForAi,
  normalizeAiConvertedOutput,
  type AiConvertedPromoItem,
  type AiPromoBatchResponse,
  type RawAiPromoSheetInput,
} from "@/lib/aiPromoConverter";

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
    label: "Promo Berjalan (Template Standar Excel / CSV)",
    desc: "Khusus untuk file Excel (.xlsx, sheet 'Promo Berjalan') atau CSV yang sudah mengikuti format Template Standar website. Untuk file promo mentah dengan layout bebas/merged cells, gunakan tab 'AI Promo Converter (Excel Mentah)'.",
    acceptedCols:
      "Kode Promo, Nama Promo, Scope, Promo Type, Target SKU, Target Keyword, Tipe Diskon, Nominal Diskon, Required With Device",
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
  onResetAllToDefault,
}: DataUploadModalProps) {
  const [modalTab, setModalTab] = useState<UploadModalTab>("STANDARD");

  // State Tab 1: Sync Master Data / Template Standar
  const [selectedType, setSelectedType] = useState<UploadDatasetType>(initialDataset);
  const [updateMode, setUpdateMode] = useState<UploadUpdateMode>(
    initialDataset === "SOH" || initialDataset === "PROMO" ? "replace" : "merge"
  );
  const [fileName, setFileName] = useState<string>("");
  const [rawSheets, setRawSheets] = useState<
    { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[] | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [previewSummary, setPreviewSummary] = useState<ParseResultSummary | null>(null);
  const [promoConversion, setPromoConversion] = useState<PromoConversionResult | null>(null);
  const [pendingBundle, setPendingBundle] = useState<ParsedWorkbookBundle | null>(null);

  // State Tab 2: AI Promo Converter (Excel Mentah)
  const [aiFileName, setAiFileName] = useState<string>("");
  const [aiRawSheets, setAiRawSheets] = useState<RawAiPromoSheetInput[] | null>(null);
  const [aiBatchCount, setAiBatchCount] = useState<number>(0);
  const [aiUpdateMode, setAiUpdateMode] = useState<UploadUpdateMode>("replace");
  const [aiConverting, setAiConverting] = useState<boolean>(false);
  const [aiProgress, setAiProgress] = useState<{
    current: number;
    total: number;
    sheetName: string;
  } | null>(null);
  const [aiErrorMsg, setAiErrorMsg] = useState<string>("");
  const [aiPromoConversion, setAiPromoConversion] = useState<PromoConversionResult | null>(null);
  const [aiPendingBundle, setAiPendingBundle] = useState<ParsedWorkbookBundle | null>(null);

  // Shared preview pagination/search & clear confirmation
  const [promoSearch, setPromoSearch] = useState<string>("");
  const [promoPage, setPromoPage] = useState<number>(1);
  const [confirmClearTarget, setConfirmClearTarget] = useState<"SOH" | "PROMO" | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const aiFileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (isOpen && initialDataset) {
      setSelectedType(initialDataset);
      setUpdateMode(initialDataset === "SOH" || initialDataset === "PROMO" ? "replace" : "merge");
      setConfirmClearTarget(null);
      setPromoSearch("");
      setPromoPage(1);
    }
  }, [isOpen, initialDataset]);

  const activeConversion =
    modalTab === "AI_PROMO" ? aiPromoConversion : promoConversion;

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

  const handleAiRawFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setAiErrorMsg("");
    setAiPromoConversion(null);
    setAiPendingBundle(null);
    setAiProgress(null);
    setAiFileName(file.name);
    setPromoSearch("");
    setPromoPage(1);

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext !== "xlsx" && ext !== "xls") {
      setAiRawSheets(null);
      setAiBatchCount(0);
      setAiErrorMsg("AI Promo Converter hanya menerima file Excel mentah berformat .xlsx atau .xls.");
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const rawAiSheets = extractRawSheetsForAi(workbook);
      if (rawAiSheets.length === 0) {
        setAiRawSheets(null);
        setAiBatchCount(0);
        setAiErrorMsg("File Excel kosong atau tidak memiliki baris data yang dapat dibaca.");
        return;
      }

      const batches = buildAiPromoBatches(rawAiSheets, DEFAULT_AI_PROMO_BATCH_SIZE);
      setAiRawSheets(rawAiSheets);
      setAiBatchCount(batches.length);
    } catch (err) {
      setAiRawSheets(null);
      setAiBatchCount(0);
      setAiErrorMsg(
        `Gagal membaca file Excel mentah: ${err instanceof Error ? err.message : "Unknown error"}`
      );
    }
  };

  const buildActivePromoBundleFromConversion = (
    conversion: PromoConversionResult,
    mode: UploadUpdateMode
  ): ParsedWorkbookBundle | null => {
    if (!conversion.rows.length) return null;
    const basePromos = mode === "replace" ? [] : [...activePromos];
    const parsed = parseActivePromoObjects(
      conversion.rows as unknown as Record<string, unknown>[],
      basePromos,
      mode
    );
    if (parsed.list.length === 0) return null;
    return { activePromos: parsed.list };
  };

  const handleRunAiConversion = async () => {
    if (!aiRawSheets || aiRawSheets.length === 0 || aiConverting) return;

    const batches = buildAiPromoBatches(aiRawSheets, DEFAULT_AI_PROMO_BATCH_SIZE);
    if (batches.length === 0) {
      setAiErrorMsg("Tidak ada baris yang dapat diproses.");
      return;
    }

    setAiConverting(true);
    setAiErrorMsg("");
    setAiPromoConversion(null);
    setAiPendingBundle(null);
    setPromoSearch("");
    setPromoPage(1);

    try {
      const batchResults: Array<{
        sheetName: string;
        items: AiConvertedPromoItem[];
        issues?: Array<{ rowNumber: number; reason: string; rawSummary?: string }>;
      }> = [];

      for (const batch of batches) {
        setAiProgress({
          current: batch.batchIndex,
          total: batch.totalBatches,
          sheetName: batch.sheetName,
        });

        const res = await fetch("/api/ai-promo-convert", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batch }),
        });

        const payload = (await res.json().catch(() => null)) as AiPromoBatchResponse | null;
        if (!res.ok || !payload?.ok) {
          throw new Error(
            payload?.error ||
              `Gagal memproses batch ${batch.batchIndex} dari ${batch.totalBatches} (HTTP ${res.status}).`
          );
        }

        batchResults.push({
          sheetName: batch.sheetName,
          items: Array.isArray(payload.items) ? payload.items : [],
          issues: Array.isArray(payload.issues) ? payload.issues : [],
        });
      }

      const totalRowsScanned = aiRawSheets.reduce((s, sh) => s + sh.totalRows, 0);
      const conversion = normalizeAiConvertedOutput({
        batchResults,
        totalRowsScanned,
      });

      if (conversion.rows.length === 0) {
        setAiPromoConversion(conversion);
        setAiPendingBundle(null);
        setAiErrorMsg(
          "AI tidak menemukan baris promo valid di file ini. Periksa kembali isi sheet atau catatan baris bermasalah di bawah."
        );
        return;
      }

      const bundle = buildActivePromoBundleFromConversion(conversion, aiUpdateMode);
      if (!bundle) {
        setAiPromoConversion(conversion);
        setAiPendingBundle(null);
        setAiErrorMsg(
          "Hasil konversi AI tidak menghasilkan aturan promo aktif yang valid untuk website."
        );
        return;
      }

      setAiPromoConversion(conversion);
      setAiPendingBundle(bundle);
    } catch (err) {
      setAiErrorMsg(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat menjalankan konversi otomatis dengan AI."
      );
    } finally {
      setAiConverting(false);
      setAiProgress(null);
    }
  };

  const handleSelectAiUpdateMode = (mode: UploadUpdateMode) => {
    setAiUpdateMode(mode);
    if (aiPromoConversion) {
      setAiPendingBundle(buildActivePromoBundleFromConversion(aiPromoConversion, mode));
    }
  };

  const handleSelectDatasetType = (nextType: UploadDatasetType) => {
    const nextMode: UploadUpdateMode =
      nextType === "SOH" || nextType === "PROMO" ? "replace" : "merge";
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
    const bundleToApply = modalTab === "AI_PROMO" ? aiPendingBundle : pendingBundle;
    if (!bundleToApply) return;

    if (onApplyBundle) {
      onApplyBundle(bundleToApply);
    } else {
      if (bundleToApply.devices && bundleToApply.devices.length > 0) {
        onApplyDevices(bundleToApply.devices);
      }
      if (bundleToApply.accessories && bundleToApply.accessories.length > 0) {
        onApplyAccessories(bundleToApply.accessories);
      }
      if (bundleToApply.qoala && bundleToApply.qoala.length > 0) {
        onApplyQoala(bundleToApply.qoala);
      }
      if (bundleToApply.bankPromos && bundleToApply.bankPromos.length > 0) {
        onApplyBankPromos(bundleToApply.bankPromos);
      }
      if (bundleToApply.bnpl && bundleToApply.bnpl.length > 0) {
        onApplyBnpl(bundleToApply.bnpl);
      }
      if (bundleToApply.tradeIn && bundleToApply.tradeIn.length > 0) {
        onApplyTradeIn(bundleToApply.tradeIn);
      }
    }

    setPendingBundle(null);
    setPreviewSummary(null);
    setPromoConversion(null);
    setRawSheets(null);
    setFileName("");

    setAiPendingBundle(null);
    setAiPromoConversion(null);
    setAiRawSheets(null);
    setAiFileName("");
    setAiBatchCount(0);
    setAiErrorMsg("");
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
      const standardRows =
        activePromos.length > 0
          ? activePromosToStandardRows(activePromos)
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
                  data-testid={
                    isAiMode
                      ? "ai-download-standard-excel-btn"
                      : "std-download-standard-excel-btn"
                  }
                  onClick={() => handleDownloadConvertedPromoExcel(conversion)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Excel Template Standar (.xlsx)
                </button>
                {isAiMode && aiPendingBundle && (
                  <button
                    type="button"
                    data-testid="ai-apply-promo-btn"
                    onClick={handleApply}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Terapkan ke Website
                  </button>
                )}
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
  const canApplyActiveTab =
    modalTab === "AI_PROMO" ? Boolean(aiPendingBundle) : Boolean(pendingBundle);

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
                Upload Template Standar atau konversi Excel promo mentah otomatis dengan AI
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
                    Gemini AI
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  Auto-ekstrak .xlsx/.xls mentah, merged cells, &amp; FREE GIFT ke Template Standar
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
                        <span className="truncate">
                          {key === "ALL_SHEETS"
                            ? "FULL WORKBOOK / AUTO-DETECT (Semua Tab & CSV)"
                            : key === "SOH"
                            ? "Upload SOH"
                            : key === "PROMO"
                            ? "Upload Promo Standar"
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
                              : selectedType === "PROMO" && chg.newPrice <= 100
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
              {/* TAB 2: AI Promo Converter (Excel Mentah) */}
              <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3.5 space-y-1.5">
                <div className="flex items-start gap-2.5 text-xs text-violet-950">
                  <Wand2 className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      AI Promo Converter (Excel Mentah -&gt; Template Standar)
                    </p>
                    <p className="text-[11px] leading-relaxed text-violet-900">
                      Unggah file Excel promo mentah (.xlsx / .xls) tanpa merapikan kop surat, merged cells, atau kolom secara manual. Sistem memproses per batch ({DEFAULT_AI_PROMO_BATCH_SIZE} baris/request) menggunakan Gemini 2.5 Flash agar seluruh SKU terkonversi akurat, termasuk diskon nominal, persentase, maupun item{" "}
                      <strong>FREE GIFT</strong>.
                    </p>
                  </div>
                </div>
              </div>

              {/* Strategi Update ke Website */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-100/80 border border-slate-200">
                <span className="text-xs font-semibold text-slate-700">
                  Mode Penerapan ke Website:
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectAiUpdateMode("replace")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      aiUpdateMode === "replace"
                        ? "bg-amber-600 text-white shadow-sm"
                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Ganti Total Promo (Replace)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectAiUpdateMode("merge")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      aiUpdateMode === "merge"
                        ? "bg-blue-600 text-white shadow-sm"
                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Gabung Promo (Merge)
                  </button>
                </div>
              </div>

              {/* Dropzone khusus .xlsx / .xls mentah */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  1. Upload File Excel Promo Mentah (.xlsx / .xls)
                </label>
                <div
                  onClick={() => !aiConverting && aiFileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 text-center transition ${
                    aiConverting
                      ? "border-slate-200 bg-slate-50 cursor-not-allowed opacity-70"
                      : "border-violet-300 hover:border-violet-500 cursor-pointer bg-violet-50/30 hover:bg-violet-50/60"
                  }`}
                >
                  <input
                    ref={aiFileInputRef}
                    data-testid="ai-raw-excel-input"
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleAiRawFileChange}
                    className="hidden"
                  />
                  <div className="w-11 h-11 rounded-full bg-violet-100 text-violet-600 flex items-center justify-center mx-auto mb-3">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-800">
                    {aiFileName
                      ? aiFileName
                      : "Klik untuk memilih file Excel Promo Mentah (.xlsx / .xls)"}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Struktur tabel &amp; sel kosong tetap dipertahankan untuk pembacaan layout oleh AI
                  </p>
                </div>
              </div>

              {/* Ringkasan File Mentah & Tombol Utama Konversi */}
              {aiRawSheets && aiRawSheets.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-bold text-slate-800">
                      Siap Diproses: {aiRawSheets.length} Sheet (
                      {aiRawSheets
                        .reduce((s, sh) => s + sh.totalRows, 0)
                        .toLocaleString("id-ID")}{" "}
                      baris mentah • {aiBatchCount} Batch AI)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {aiRawSheets.map((sh) => (
                        <span
                          key={sh.sheetName}
                          className="rounded bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                        >
                          {sh.sheetName} ({sh.totalRows} baris)
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="ai-convert-promo-btn"
                    disabled={aiConverting}
                    onClick={handleRunAiConversion}
                    className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-violet-400 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition"
                  >
                    {aiConverting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Memproses...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Konversi Otomatis dengan AI</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Indikator Progres Batch */}
              {aiConverting && aiProgress && (
                <div
                  className="p-3.5 rounded-xl bg-violet-50 border border-violet-200 space-y-2"
                  data-testid="ai-batch-progress"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-violet-900">
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                      Memproses batch {aiProgress.current} dari {aiProgress.total}...
                    </span>
                    <span className="font-mono text-[11px] text-violet-700">
                      Sheet: {aiProgress.sheetName}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-violet-200 overflow-hidden">
                    <div
                      className="h-full bg-violet-600 transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (aiProgress.current / Math.max(1, aiProgress.total)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {aiErrorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{aiErrorMsg}</span>
                </div>
              )}

              {aiPromoConversion && renderPromoConversionPreview(aiPromoConversion, true)}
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
              Batal
            </button>
            <button
              type="button"
              disabled={!canApplyActiveTab}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-blue-600 disabled:bg-slate-300 text-white text-xs font-bold hover:bg-blue-700 transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{modalTab === "AI_PROMO" ? "Terapkan ke Website" : "Terapkan"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
