import {assertSharedWorkbookBounds,assertSpreadsheetContainer,SharedWorkbookLimitError,SHARED_UPLOAD_MAX_ROWS,SHARED_UPLOAD_MAX_CELLS} from "./spreadsheetUploadLimits";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import type {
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
import {
  detectSheetDatasetType,
  matrixToObjects,
  parseWorkbookSheetsBundle,
  type ParsedWorkbookBundle,
  type ParseResultSummary,
  type UploadDatasetType,
  type UploadUpdateMode,
} from "./uploadParser";
import {
  expandWorksheetMerges,
  type PromoConversionResult,
} from "./promoImportConverter";
import {
  checkPriceListSlotCompatibility,
  extractAndSanitizeFirstSheetMatrix,
  isPriceListReplaceDataset,
  normalizeRawSheetMatrix,
  type FirstSheetMatrixExtraction,
  type SlotCompatibilityResult,
} from "./priceListReplace";
import { normalizeSkuKey } from "./storeOperations";

export type ExcelParseStage =
  | "READING_SHEET"
  | "NORMALIZING_SKU"
  | "MATCHING_MASTER"
  | "DONE"
  | "ERROR";

export interface ExcelParseProgress {
  stage: ExcelParseStage;
  percent: number;
  message: string;
}

export interface ParsedSheetData {
  name: string;
  rows: Record<string, unknown>[];
  rawMatrix?: unknown[][];
}

export interface ExcelParseExistingData {
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  masterVas: MasterVasItem[];
  qoalaTiers: QoalaTier[];
  bankPromos: BankPromo[];
  bnplProviders: BnplProvider[];
  tradeInDevices: TradeInDevice[];
  sohItems: SohItem[];
  activePromos: ActivePromoRule[];
}

export interface ExcelParseEvalResult {
  bundle: ParsedWorkbookBundle | null;
  summary: ParseResultSummary | null;
  errorMsg?: string;
  promoConversion?: PromoConversionResult;
}

export interface ExcelParseTaskResult {
  sheets: ParsedSheetData[];
  firstExtract: FirstSheetMatrixExtraction | null;
  slotCompatibility: SlotCompatibilityResult | null;
  detectedTypes: string[];
  nextMode: UploadUpdateMode;
  evalResult: ExcelParseEvalResult | null;
  normalizedSkuCount: number;
  usedWorker: boolean;
  emptyFirstSheetError?: string;
}

export type ExcelParseWorkerRequest =
  | {
      requestId: string;
      type: "PARSE_FILE";
      fileName: string;
      buffer: ArrayBuffer;
      targetType: UploadDatasetType;
      requestedUpdateMode: UploadUpdateMode;
      forcedDataset?: UploadDatasetType;
      existingData: ExcelParseExistingData;
    }
  | {
      requestId: string;
      type: "EVALUATE_SHEETS";
      sheets: ParsedSheetData[];
      firstExtract: FirstSheetMatrixExtraction | null;
      targetType: UploadDatasetType;
      requestedUpdateMode: UploadUpdateMode;
      forcedDataset?: UploadDatasetType;
      existingData: ExcelParseExistingData;
    };

export type ExcelParseWorkerMessage =
  | {
      requestId: string;
      stage: "READING_SHEET" | "NORMALIZING_SKU" | "MATCHING_MASTER";
      percent: number;
      message: string;
    }
  | {
      requestId: string;
      stage: "DONE";
      percent: 100;
      message: string;
      result: ExcelParseTaskResult;
    }
  | {
      requestId: string;
      stage: "ERROR";
      percent: 0;
      message: string;
      error: string;
    };

export const EXCEL_PARSE_STAGE_LABELS: Record<ExcelParseStage, string> = {
  READING_SHEET: "Membaca Lembar",
  NORMALIZING_SKU: "Normalisasi SKU",
  MATCHING_MASTER: "Mencocokkan Master",
  DONE: "Selesai",
  ERROR: "Gagal Memproses",
};

const SKU_HEADER_MATCH_RE =
  /^(sap[\s_]*article|infinite[\s_]*article|article([\s_]*code|[\s_]*mapemall)?|sku([\s_]*(12|18|24)[\s_]*bln|[\s_]*code)?|device[\s_]*id|acc[\s_]*id|target[\s_]*sku|kode[\s_]*(produk|barang|sku))$/i;

export function decodeSpreadsheetTextBuffer(buffer: ArrayBuffer): string {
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

export function sheetToObjectsAndMatrix(
  worksheet: XLSX.WorkSheet,
  onMergeProgress?: (processed: number, total: number) => void
): {
  rows: Record<string, unknown>[];
  rawMatrix: unknown[][];
} {
  const expandedMatrix = expandWorksheetMerges(worksheet, onMergeProgress);
  return {
    rows: matrixToObjects(expandedMatrix),
    rawMatrix: expandedMatrix,
  };
}

/**
 * Menjalankan normalisasi `normalizeSkuKey` pada kolom bertipe SKU/Article di seluruh sheet
 * secara non-destruktif: tidak pernah mengubah nilai harga, string SKU asli, maupun atribut
 * kurasi Master sehingga pencocokan eksak per SAP_Article/SKU (Revisi 12) tetap 100% presisi.
 */
export function normalizeSkuKeysSync(
  sheets: ParsedSheetData[],
  onProgress?: (progress: ExcelParseProgress) => void
): number {
  const totalRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
  if (totalRows === 0) {
    onProgress?.({
      stage: "NORMALIZING_SKU",
      percent: 62,
      message: "Tidak ada baris SKU untuk dinormalisasi.",
    });
    return 0;
  }

  let processedRows = 0;
  let normalizedSkuCount = 0;
  const seenKeys = new Set<string>();
  const reportEvery = Math.max(200, Math.floor(totalRows / 8));

  for (const sheet of sheets) {
    const sampleKeys = new Set<string>();
    const sampleLimit = Math.min(sheet.rows.length, 25);
    for (let i = 0; i < sampleLimit; i++) {
      const row = sheet.rows[i];
      if (!row || typeof row !== "object") continue;
      for (const k of Object.keys(row)) {
        if (SKU_HEADER_MATCH_RE.test(k.trim())) {
          sampleKeys.add(k);
        }
      }
    }
    const skuColumns = Array.from(sampleKeys);

    for (let i = 0; i < sheet.rows.length; i++) {
      const row = sheet.rows[i];
      if (row && typeof row === "object" && skuColumns.length > 0) {
        for (const col of skuColumns) {
          const val = row[col];
          if (val !== undefined && val !== null && String(val).trim() !== "") {
            const norm = normalizeSkuKey(val);
            if (norm) {
              seenKeys.add(norm);
              normalizedSkuCount += 1;
            }
          }
        }
      }
      processedRows += 1;
      if (processedRows === totalRows || processedRows % reportEvery === 0) {
        const ratio = processedRows / totalRows;
        onProgress?.({
          stage: "NORMALIZING_SKU",
          percent: Math.round(42 + ratio * 24),
          message: `Menormalkan ${seenKeys.size.toLocaleString("id-ID")} SKU unik (${processedRows.toLocaleString("id-ID")}/${totalRows.toLocaleString("id-ID")} baris)...`,
        });
      }
    }
  }

  return seenKeys.size || normalizedSkuCount;
}

export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function normalizeSkuKeysChunkedAsync(
  sheets: ParsedSheetData[],
  options?: {
    chunkSize?: number;
    onProgress?: (progress: ExcelParseProgress) => void;
    shouldCancel?: () => boolean;
  }
): Promise<number> {
  const chunkSize = Math.max(100, options?.chunkSize ?? 450);
  const totalRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
  if (totalRows === 0) {
    options?.onProgress?.({
      stage: "NORMALIZING_SKU",
      percent: 62,
      message: "Tidak ada baris SKU untuk dinormalisasi.",
    });
    return 0;
  }

  let processedRows = 0;
  const seenKeys = new Set<string>();
  let normalizedSkuCount = 0;

  for (const sheet of sheets) {
    if (options?.shouldCancel?.()) return seenKeys.size;
    const sampleKeys = new Set<string>();
    const sampleLimit = Math.min(sheet.rows.length, 25);
    for (let i = 0; i < sampleLimit; i++) {
      const row = sheet.rows[i];
      if (!row || typeof row !== "object") continue;
      for (const k of Object.keys(row)) {
        if (SKU_HEADER_MATCH_RE.test(k.trim())) {
          sampleKeys.add(k);
        }
      }
    }
    const skuColumns = Array.from(sampleKeys);

    for (let i = 0; i < sheet.rows.length; i += chunkSize) {
      if (options?.shouldCancel?.()) return seenKeys.size;
      const end = Math.min(i + chunkSize, sheet.rows.length);
      for (let r = i; r < end; r++) {
        const row = sheet.rows[r];
        if (row && typeof row === "object" && skuColumns.length > 0) {
          for (const col of skuColumns) {
            const val = row[col];
            if (val !== undefined && val !== null && String(val).trim() !== "") {
              const norm = normalizeSkuKey(val);
              if (norm) {
                seenKeys.add(norm);
                normalizedSkuCount += 1;
              }
            }
          }
        }
      }
      processedRows += end - i;
      const ratio = processedRows / totalRows;
      options?.onProgress?.({
        stage: "NORMALIZING_SKU",
        percent: Math.round(42 + ratio * 24),
        message: `Menormalkan ${seenKeys.size.toLocaleString("id-ID")} SKU unik (${processedRows.toLocaleString("id-ID")}/${totalRows.toLocaleString("id-ID")} baris)...`,
      });
      if (processedRows < totalRows) {
        await yieldToEventLoop();
      }
    }
  }

  return seenKeys.size || normalizedSkuCount;
}

export function readWorkbookSheetsFromBuffer(
  fileName: string,
  buffer: ArrayBuffer,
  targetType: UploadDatasetType,
  onProgress?: (progress: ExcelParseProgress) => void,
  strictSharedLimits=false
): {
  sheets: ParsedSheetData[];
  firstExtract: FirstSheetMatrixExtraction | null;
} {
  const ext = fileName.split(".").pop()?.toLowerCase();
  const isStrictPriceList = isPriceListReplaceDataset(targetType);
  if(strictSharedLimits)assertSpreadsheetContainer(buffer,fileName);

  onProgress?.({
    stage: "READING_SHEET",
    percent: 12,
    message: `Membaca file "${fileName}"...`,
  });

  const parseDelimitedFallback = () => {
    onProgress?.({
      stage: "READING_SHEET",
      percent: 24,
      message: `Memproses teks CSV/TSV "${fileName}"...`,
    });
    const text = decodeSpreadsheetTextBuffer(buffer);
    const parsed = Papa.parse<unknown[]>(text, {
      header: false,
      skipEmptyLines: isStrictPriceList ? false : true,
      delimiter: text.includes("\t") ? "\t" : undefined,
    });
    const rawMatrix = parsed.data || [];
    if(strictSharedLimits&&(rawMatrix.length>SHARED_UPLOAD_MAX_ROWS||rawMatrix.some(r=>r.length>300)||rawMatrix.reduce((n,r)=>n+r.length,0)>SHARED_UPLOAD_MAX_CELLS))throw new SharedWorkbookLimitError("CSV melebihi batas baris/kolom/sel.");
    const normalized = normalizeRawSheetMatrix(rawMatrix);
    const firstExtract: FirstSheetMatrixExtraction = {
      sourceSheetName: fileName,
      values: normalized.values,
      rowCount: normalized.rowCount,
      colCount: normalized.colCount,
      nonEmptyRowCount: normalized.nonEmptyRowCount,
      ignoredSheetNames: [],
    };
    onProgress?.({
      stage: "READING_SHEET",
      percent: 38,
      message: `Selesai membaca ${normalized.rowCount.toLocaleString("id-ID")} baris teks.`,
    });
    return {
      sheets: [
        {
          name: fileName,
          rows: matrixToObjects(isStrictPriceList ? normalized.values : rawMatrix),
          rawMatrix: isStrictPriceList ? normalized.values : rawMatrix,
        },
      ],
      firstExtract,
    };
  };

  if (ext === "csv" || ext === "tsv" || ext === "txt") {
    return parseDelimitedFallback();
  }

  try {
    const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
    if(strictSharedLimits)assertSharedWorkbookBounds(workbook,XLSX.utils.decode_range);
    onProgress?.({
      stage: "READING_SHEET",
      percent: 24,
      message: `Membaca ${workbook.SheetNames.length} lembar dari "${fileName}"...`,
    });

    const firstExtract = extractAndSanitizeFirstSheetMatrix(workbook);

    if (isStrictPriceList) {
      onProgress?.({
        stage: "READING_SHEET",
        percent: 38,
        message: `Lembar pertama "${firstExtract.sourceSheetName}" (${firstExtract.rowCount.toLocaleString("id-ID")} baris) siap diproses.`,
      });
      // WAJIB ambil sheet index 0 saja — abaikan tab ke-2 dan seterusnya
      return {
        sheets: [
          {
            name: firstExtract.sourceSheetName,
            rows: matrixToObjects(firstExtract.values),
            rawMatrix: firstExtract.values,
          },
        ],
        firstExtract,
      };
    }

    const totalSheets = Math.max(1, workbook.SheetNames.length);
    const parsedSheets = workbook.SheetNames.map((sheetName, idx) => {
      const { rows, rawMatrix } = sheetToObjectsAndMatrix(workbook.Sheets[sheetName]);
      onProgress?.({
        stage: "READING_SHEET",
        percent: Math.round(24 + ((idx + 1) / totalSheets) * 14),
        message: `Membaca lembar "${sheetName}" (${idx + 1}/${totalSheets})...`,
      });
      return {
        name: sheetName,
        rows,
        rawMatrix,
      };
    });

    if (parsedSheets.some((s) => s.rows.length > 0 || s.rawMatrix.length > 0)) {
      return { sheets: parsedSheets, firstExtract };
    }
  } catch (err) {
    if(strictSharedLimits&&(err instanceof SharedWorkbookLimitError||ext==="xlsx"))throw err;
    if (isStrictPriceList) {
      return parseDelimitedFallback();
    }
    // Fallback ke parser TSV/CSV apabila .xls adalah ekspor teks/UTF-16LE
  }

  return parseDelimitedFallback();
}

export function evaluateParsedSheetsCore(params: {
  sheets: ParsedSheetData[];
  firstExtract: FirstSheetMatrixExtraction | null;
  fileName?: string;
  targetType: UploadDatasetType;
  requestedUpdateMode: UploadUpdateMode;
  forcedDataset?: UploadDatasetType;
  existingData: ExcelParseExistingData;
  normalizedSkuCount: number;
  usedWorker: boolean;
  onProgress?: (progress: ExcelParseProgress) => void;
}): ExcelParseTaskResult {
  const {
    sheets,
    firstExtract,
    fileName = "",
    targetType,
    requestedUpdateMode,
    forcedDataset,
    existingData,
    normalizedSkuCount,
    usedWorker,
    onProgress,
  } = params;

  if (isPriceListReplaceDataset(targetType)) {
    if (
      !firstExtract ||
      firstExtract.nonEmptyRowCount === 0 ||
      firstExtract.values.length === 0
    ) {
      return {
        sheets,
        firstExtract,
        slotCompatibility: null,
        detectedTypes: [],
        nextMode: "replace",
        evalResult: null,
        normalizedSkuCount,
        usedWorker,
        emptyFirstSheetError: `Tab pertama ("${firstExtract?.sourceSheetName || fileName || "Sheet 1"}") kosong atau gagal diparsing. Data lama di Master Database tidak diubah.`,
      };
    }

    onProgress?.({
      stage: "MATCHING_MASTER",
      percent: 70,
      message: "Memeriksa kesesuaian slot Price List...",
    });

    const compat = checkPriceListSlotCompatibility(targetType, firstExtract.values);
    const evalResult = parseWorkbookSheetsBundle(
      [sheets[0]],
      targetType,
      existingData,
      "replace",
      onProgress
    );

    return {
      sheets,
      firstExtract,
      slotCompatibility: compat,
      detectedTypes: [],
      nextMode: "replace",
      evalResult,
      normalizedSkuCount,
      usedWorker,
    };
  }

  const detectedTypes = sheets
    .map((s) => detectSheetDatasetType(s.name, s.rows, s.rawMatrix))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  let nextMode: UploadUpdateMode =
    forcedDataset === "PROMO" || forcedDataset === "SOH" || forcedDataset === "PROMO_VAS"
      ? "replace"
      : requestedUpdateMode;

  if (
    targetType === "ALL_SHEETS" &&
    detectedTypes.length > 0 &&
    detectedTypes.every((t) => t === "SOH" || t === "PROMO")
  ) {
    nextMode = "replace";
  }

  const evalResult = parseWorkbookSheetsBundle(
    sheets,
    targetType,
    existingData,
    nextMode,
    onProgress
  );

  return {
    sheets,
    firstExtract,
    slotCompatibility: null,
    detectedTypes,
    nextMode,
    evalResult,
    normalizedSkuCount,
    usedWorker,
  };
}

/**
 * Hanya mengembalikan plain serializable object untuk keamanan `postMessage`.
 */
export function buildSerializableExistingData(
  existingData: ExcelParseExistingData
): ExcelParseExistingData {
  return {
    devices: Array.isArray(existingData.devices) ? existingData.devices : [],
    accessories: Array.isArray(existingData.accessories) ? existingData.accessories : [],
    masterVas: Array.isArray(existingData.masterVas) ? existingData.masterVas : [],
    qoalaTiers: Array.isArray(existingData.qoalaTiers) ? existingData.qoalaTiers : [],
    bankPromos: Array.isArray(existingData.bankPromos) ? existingData.bankPromos : [],
    bnplProviders: Array.isArray(existingData.bnplProviders)
      ? existingData.bnplProviders
      : [],
    tradeInDevices: Array.isArray(existingData.tradeInDevices)
      ? existingData.tradeInDevices
      : [],
    sohItems: Array.isArray(existingData.sohItems) ? existingData.sohItems : [],
    activePromos: Array.isArray(existingData.activePromos)
      ? existingData.activePromos
      : [],
  };
}
