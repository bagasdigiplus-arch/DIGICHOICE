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

export type { UploadDatasetType, UploadUpdateMode, ParsedWorkbookBundle };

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
    desc: "Upload workbook .xlsx (banyak tab) maupun file .csv/.xlsx tunggal. Sistem otomatis mendeteksi Master Devices, Accessories, SOH, Promo Berjalan, Qoala, Promo CC/BNPL, atau Trade-In.",
    acceptedCols:
      "Master Devices, Master Accessories, SOH Toko, Promo Berjalan, PRICE LIST QOALA, Promo CC BNPL, TradeIn Laku6",
  },
  SOH: {
    label: "Stock On Hand (SOH) Ready Toko",
    desc: "Mendukung langsung raw export ETP 'stockpositionreportdetail.xls' (.xls/.xlsx) maupun template SOH Excel/CSV. Otomatis menggabungkan unit serial & lokasi (L001/L002) serta menyaring unit Demo/Supporting.",
    acceptedCols:
      "Raw stockpositionreportdetail.xls (Stock Position Report), atau SKU / Article Code, Nama Produk Lengkap, On Hand / Stock / SOH",
  },
  PROMO: {
    label: "Promo Berjalan (Device, Aksesoris PWP, Provider)",
    desc: "Upload aturan promo berjalan yang otomatis diterapkan pada Essential Bundling (PWP) dan Simulasi Pembayaran (ETP).",
    acceptedCols:
      "Kode Promo, Nama Promo, Scope (Device/Accessory/Provider), Promo Type (PWP/DISCOUNT/CASHBACK), Target SKU, Target Keyword, Tipe Diskon, Nominal Diskon, Required With Device",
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

function sheetToObjects(worksheet: XLSX.WorkSheet): Record<string, unknown>[] {
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: "" });
  return matrixToObjects(rawMatrix);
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
  const [selectedType, setSelectedType] = useState<UploadDatasetType>(initialDataset);
  const [updateMode, setUpdateMode] = useState<UploadUpdateMode>(
    initialDataset === "SOH" || initialDataset === "PROMO" ? "replace" : "merge"
  );
  const [fileName, setFileName] = useState<string>("");
  const [rawSheets, setRawSheets] = useState<
    { name: string; rows: Record<string, unknown>[] }[] | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [previewSummary, setPreviewSummary] = useState<ParseResultSummary | null>(null);
  const [pendingBundle, setPendingBundle] = useState<ParsedWorkbookBundle | null>(null);
  const [confirmClearTarget, setConfirmClearTarget] = useState<"SOH" | "PROMO" | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (isOpen && initialDataset) {
      setSelectedType(initialDataset);
      setUpdateMode(initialDataset === "SOH" || initialDataset === "PROMO" ? "replace" : "merge");
      setConfirmClearTarget(null);
    }
  }, [isOpen, initialDataset]);

  if (!isOpen) return null;

  const evaluateSheets = (
    sheets: { name: string; rows: Record<string, unknown>[] }[],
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
  ): Promise<{ name: string; rows: Record<string, unknown>[] }[]> => {
    const ext = file.name.split(".").pop()?.toLowerCase();
    const buffer = await file.arrayBuffer();

    const parseDelimitedFallback = () => {
      const text = decodeSpreadsheetTextBuffer(buffer);
      const parsed = Papa.parse<unknown[]>(text, {
        header: false,
        skipEmptyLines: true,
        delimiter: text.includes("\t") ? "\t" : undefined,
      });
      return [{ name: file.name, rows: matrixToObjects(parsed.data || []) }];
    };

    if (ext === "csv" || ext === "tsv" || ext === "txt") {
      return parseDelimitedFallback();
    }

    try {
      const workbook = XLSX.read(buffer, { type: "array" });
      const parsedSheets = workbook.SheetNames.map((sheetName) => ({
        name: sheetName,
        rows: sheetToObjects(workbook.Sheets[sheetName]),
      }));
      if (parsedSheets.some((s) => s.rows.length > 0)) {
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
        .map((s) => detectSheetDatasetType(s.name, s.rows))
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

  const handleSelectDatasetType = (nextType: UploadDatasetType) => {
    const nextMode: UploadUpdateMode =
      nextType === "SOH" || nextType === "PROMO" ? "replace" : "merge";
    setSelectedType(nextType);
    setUpdateMode(nextMode);
    if (rawSheets) {
      evaluateSheets(rawSheets, nextType, nextMode);
    } else {
      setPreviewSummary(null);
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
    setRawSheets(null);
    setFileName("");
    onClose();
  };

  const handleDownloadTemplate = () => {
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
    } else if (selectedType === "PROMO") {
      dataRows = (
        activePromos.length > 0
          ? activePromos.map((p) => ({
              "Kode Promo": p.code,
              "Nama Promo": p.title,
              Scope: p.scope,
              "Promo Type": p.promoType,
              "Target LOB": p.targetLob || "",
              "Target SKU": p.targetSkus.join(", "),
              "Target Keyword": p.targetKeywords.join(", "),
              "Required With Device": p.requiredWithDevice ? "YA" : "TIDAK",
              "Tipe Diskon": p.discountType,
              "Nominal Diskon": p.discountValue,
              "Min Transaksi": p.minTransaction,
              Periode: p.periodLabel,
              Keterangan: p.notes || "",
              Status: p.isActive ? "AKTIF" : "NONAKTIF",
            }))
          : []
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2.5 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90dvh]">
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
                Upload Excel atau CSV untuk perbarui harga &amp; produk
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

        {/* Body */}
        <div className="p-3.5 sm:p-6 overflow-y-auto space-y-3.5 sm:space-y-5">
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
                      <span className="text-[11px] font-bold text-rose-700">Hapus semua SOH?</span>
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
                      <span className="text-[11px] font-bold text-rose-700">Hapus semua Promo?</span>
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
                        ? "Upload Promo"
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

              {previewSummary.sampleChanges.length > 0 && (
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
              disabled={!pendingBundle}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-blue-600 disabled:bg-slate-300 text-white text-xs font-bold hover:bg-blue-700 transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Terapkan</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
