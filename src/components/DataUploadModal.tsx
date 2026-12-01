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
} from "lucide-react";
import {
  MasterDevice,
  AccessoryItem,
  BankPromo,
  BnplProvider,
  TradeInDevice,
  QoalaTier,
} from "@/types/ascg";
import { formatRupiah } from "@/utils/formatters";
import {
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
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  bankPromos: BankPromo[];
  bnplProviders: BnplProvider[];
  tradeInDevices: TradeInDevice[];
  qoalaTiers: QoalaTier[];
  onApplyBundle?: (bundle: ParsedWorkbookBundle) => void;
  onApplyDevices: (updated: MasterDevice[]) => void;
  onApplyAccessories: (updated: AccessoryItem[]) => void;
  onApplyBankPromos: (updated: BankPromo[]) => void;
  onApplyBnpl: (updated: BnplProvider[]) => void;
  onApplyTradeIn: (updated: TradeInDevice[]) => void;
  onApplyQoala: (updated: QoalaTier[]) => void;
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
    desc: "Upload workbook .xlsx (banyak tab) maupun file .csv/.xlsx tunggal. Sistem otomatis mendeteksi tab Devices, Accessories, Qoala, Promo CC/BNPL, atau Trade-In dari nama tab maupun header kolom.",
    acceptedCols:
      "1. Master Devices, PRICE LIST APPLE DEVICE, 3. Master Accessories, PRICE LIST ACCESSORIES, PRICE LIST QOALA, 5 Promo CC BNPL, 6 TradeIn Laku6, atau file CSV satuan",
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
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1 });
  return matrixToObjects(rawMatrix);
}

export default function DataUploadModal({
  isOpen,
  onClose,
  devices,
  accessories,
  bankPromos,
  bnplProviders,
  tradeInDevices,
  qoalaTiers,
  onApplyBundle,
  onApplyDevices,
  onApplyAccessories,
  onApplyBankPromos,
  onApplyBnpl,
  onApplyTradeIn,
  onApplyQoala,
  onResetAllToDefault,
}: DataUploadModalProps) {
  const [selectedType, setSelectedType] = useState<UploadDatasetType>("ALL_SHEETS");
  const [updateMode, setUpdateMode] = useState<UploadUpdateMode>("merge");
  const [fileName, setFileName] = useState<string>("");
  const [rawSheets, setRawSheets] = useState<
    { name: string; rows: Record<string, unknown>[] }[] | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [previewSummary, setPreviewSummary] = useState<ParseResultSummary | null>(null);
  const [pendingBundle, setPendingBundle] = useState<ParsedWorkbookBundle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    if (ext === "csv") {
      const text = await file.text();
      const parsed = Papa.parse<unknown[]>(text, {
        header: false,
        skipEmptyLines: true,
      });
      return [{ name: file.name, rows: matrixToObjects(parsed.data || []) }];
    }

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    return workbook.SheetNames.map((sheetName) => ({
      name: sheetName,
      rows: sheetToObjects(workbook.Sheets[sheetName]),
    }));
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
      evaluateSheets(sheets, selectedType, updateMode);
    } catch (err) {
      setRawSheets(null);
      setErrorMsg(
        `Gagal membaca file: ${err instanceof Error ? err.message : "Unknown error"}`
      );
    }
  };

  const handleSelectDatasetType = (nextType: UploadDatasetType) => {
    setSelectedType(nextType);
    if (rawSheets) {
      evaluateSheets(rawSheets, nextType, updateMode);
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
      `ASCG_Master_${selectedType}_${new Date().toISOString().slice(0, 10)}.xlsx`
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
          {/* Dataset Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              1. Pilih Mode Sinkronisasi Excel / CSV
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(DATASET_META) as UploadDatasetType[]).map((key) => {
                const active = selectedType === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectDatasetType(key)}
                    className={`px-3 py-2.5 rounded-xl border text-left transition text-xs font-semibold flex items-center gap-2 ${
                      active
                        ? "bg-blue-50 border-blue-600 text-blue-700 shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    } ${key === "ALL_SHEETS" ? "col-span-2 sm:col-span-3" : ""}`}
                  >
                    {key === "ALL_SHEETS" ? (
                      <Sparkles className="w-4 h-4 shrink-0 text-blue-600" />
                    ) : (
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {key === "ALL_SHEETS"
                        ? "FULL WORKBOOK / AUTO-DETECT (Semua Tab & CSV)"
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
                            {formatRupiah(chg.oldPrice)}
                          </span>
                        )}
                        {formatRupiah(chg.newPrice)}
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
