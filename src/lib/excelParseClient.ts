import type { UploadDatasetType, UploadUpdateMode } from "./uploadParser";
import type { FirstSheetMatrixExtraction } from "./priceListReplace";
import {
  EXCEL_PARSE_STAGE_LABELS,
  buildSerializableExistingData,
  evaluateParsedSheetsCore,
  normalizeSkuKeysChunkedAsync,
  readWorkbookSheetsFromBuffer,
  yieldToEventLoop,
  type ExcelParseExistingData,
  type ExcelParseProgress,
  type ExcelParseStage,
  type ExcelParseTaskResult,
  type ExcelParseWorkerMessage,
  type ExcelParseWorkerRequest,
  type ParsedSheetData,
} from "./excelParseCore";

export {
  EXCEL_PARSE_STAGE_LABELS,
  type ExcelParseExistingData,
  type ExcelParseProgress,
  type ExcelParseStage,
  type ExcelParseTaskResult,
  type ParsedSheetData,
};

export class ExcelParseCancelledError extends Error {
  constructor(message = "Proses pembacaan file dibatalkan.") {
    super(message);
    this.name = "ExcelParseCancelledError";
  }
}

export interface ExcelParseHandle {
  promise: Promise<ExcelParseTaskResult>;
  cancel: () => void;
}

export interface ParseFileOptions {
  fileName: string;
  buffer: ArrayBuffer;
  targetType: UploadDatasetType;
  requestedUpdateMode: UploadUpdateMode;
  forcedDataset?: UploadDatasetType;
  existingData: ExcelParseExistingData;
  onProgress?: (progress: ExcelParseProgress) => void;
  /** Internal/test override to simulate Worker constructor or unavailable Worker */
  workerFactory?: () => Worker;
  disableWorker?: boolean;
}

export interface EvaluateSheetsOptions {
  sheets: ParsedSheetData[];
  firstExtract: FirstSheetMatrixExtraction | null;
  targetType: UploadDatasetType;
  requestedUpdateMode: UploadUpdateMode;
  forcedDataset?: UploadDatasetType;
  existingData: ExcelParseExistingData;
  onProgress?: (progress: ExcelParseProgress) => void;
  workerFactory?: () => Worker;
  disableWorker?: boolean;
}

let requestCounter = 0;

function nextRequestId(): string {
  requestCounter += 1;
  return `xl_parse_${Date.now()}_${requestCounter}`;
}

export async function runExcelParseFallbackAsync(
  request: ExcelParseWorkerRequest,
  onProgress?: (progress: ExcelParseProgress) => void,
  shouldCancel: () => boolean = () => false
): Promise<ExcelParseTaskResult> {
  const throwIfCancelled = () => {
    if (shouldCancel()) {
      throw new ExcelParseCancelledError();
    }
  };

  if (request.type === "PARSE_FILE") {
    onProgress?.({
      stage: "READING_SHEET",
      percent: 10,
      message: `Membaca "${request.fileName}" (mode kompatibilitas)...`,
    });
    await yieldToEventLoop();
    throwIfCancelled();

    const { sheets, firstExtract } = readWorkbookSheetsFromBuffer(
      request.fileName,
      request.buffer,
      request.targetType,
      onProgress
    );

    await yieldToEventLoop();
    throwIfCancelled();

    onProgress?.({
      stage: "NORMALIZING_SKU",
      percent: 42,
      message: "Menormalkan kunci SKU tanpa mengubah harga asli...",
    });
    const normalizedSkuCount = await normalizeSkuKeysChunkedAsync(sheets, {
      chunkSize: 400,
      onProgress,
      shouldCancel,
    });
    throwIfCancelled();

    onProgress?.({
      stage: "MATCHING_MASTER",
      percent: 68,
      message: "Mencocokkan baris dengan Master Database...",
    });
    await yieldToEventLoop();
    throwIfCancelled();

    const result = evaluateParsedSheetsCore({
      sheets,
      firstExtract,
      fileName: request.fileName,
      targetType: request.targetType,
      requestedUpdateMode: request.requestedUpdateMode,
      forcedDataset: request.forcedDataset,
      existingData: request.existingData,
      normalizedSkuCount,
      usedWorker: false,
      onProgress,
    });

    onProgress?.({
      stage: "DONE",
      percent: 100,
      message: "Selesai memproses file.",
    });

    return result;
  }

  onProgress?.({
    stage: "NORMALIZING_SKU",
    percent: 42,
    message: "Menormalkan ulang kunci SKU...",
  });
  await yieldToEventLoop();
  throwIfCancelled();

  const normalizedSkuCount = await normalizeSkuKeysChunkedAsync(request.sheets, {
    chunkSize: 400,
    onProgress,
    shouldCancel,
  });
  throwIfCancelled();

  onProgress?.({
    stage: "MATCHING_MASTER",
    percent: 68,
    message: "Mencocokkan ulang dengan Master Database...",
  });
  await yieldToEventLoop();
  throwIfCancelled();

  const result = evaluateParsedSheetsCore({
    sheets: request.sheets,
    firstExtract: request.firstExtract,
    targetType: request.targetType,
    requestedUpdateMode: request.requestedUpdateMode,
    forcedDataset: request.forcedDataset,
    existingData: request.existingData,
    normalizedSkuCount,
    usedWorker: false,
    onProgress,
  });

  onProgress?.({
    stage: "DONE",
    percent: 100,
    message: "Selesai mencocokkan ulang data.",
  });

  return result;
}

function createDefaultExcelParseWorker(): Worker {
  return new Worker(new URL("../workers/excelParseWorker.ts", import.meta.url), {
    type: "module",
  });
}

function executeWithWorkerOrFallback(
  request: ExcelParseWorkerRequest,
  options: {
    onProgress?: (progress: ExcelParseProgress) => void;
    workerFactory?: () => Worker;
    disableWorker?: boolean;
  }
): ExcelParseHandle {
  let cancelled = false;
  let settled = false;
  let fallbackStarted = false;
  let activeWorker: Worker | null = null;

  const terminateWorker = () => {
    if (activeWorker) {
      try {
        activeWorker.terminate();
      } catch {
        // ignore terminate failures
      }
      activeWorker = null;
    }
  };

  let rejectPromise: ((reason?: unknown) => void) | null = null;
  let resolvePromise: ((value: ExcelParseTaskResult) => void) | null = null;

  const runFallback = () => {
    if (cancelled || settled || fallbackStarted) return;
    fallbackStarted = true;
    terminateWorker();

    runExcelParseFallbackAsync(request, options.onProgress, () => cancelled)
      .then((res) => {
        if (settled) return;
        settled = true;
        resolvePromise?.(res);
      })
      .catch((err) => {
        if (settled) return;
        settled = true;
        if (!(err instanceof ExcelParseCancelledError)) {
          const msg =
            err instanceof Error ? err.message : "Gagal memproses file spreadsheet.";
          options.onProgress?.({
            stage: "ERROR",
            percent: 0,
            message: msg,
          });
        }
        rejectPromise?.(err);
      });
  };

  const promise = new Promise<ExcelParseTaskResult>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;

    const canUseWorker =
      !options.disableWorker &&
      (Boolean(options.workerFactory) || typeof Worker !== "undefined");

    if (!canUseWorker) {
      runFallback();
      return;
    }

    try {
      const worker = options.workerFactory
        ? options.workerFactory()
        : createDefaultExcelParseWorker();
      activeWorker = worker;

      worker.onmessage = (event: MessageEvent<ExcelParseWorkerMessage>) => {
        if (cancelled || settled) return;
        const data = event.data;
        if (!data || data.requestId !== request.requestId) return;

        if (data.stage === "DONE") {
          settled = true;
          terminateWorker();
          options.onProgress?.({
            stage: "DONE",
            percent: 100,
            message: data.message,
          });
          resolve(data.result);
          return;
        }

        if (data.stage === "ERROR") {
          settled = true;
          terminateWorker();
          options.onProgress?.({
            stage: "ERROR",
            percent: 0,
            message: data.message,
          });
          reject(new Error(data.error || data.message));
          return;
        }

        options.onProgress?.({
          stage: data.stage,
          percent: data.percent,
          message: data.message,
        });
      };

      worker.onerror = () => {
        if (cancelled || settled) return;
        // Worker gagal boot/runtime sebelum selesai -> otomatis fallback chunked async
        runFallback();
      };

      worker.onmessageerror = () => {
        if (cancelled || settled) return;
        runFallback();
      };

      // Kirim plain serializable object TANPA detach buffer agar fallback tetap aman
      worker.postMessage(request);
    } catch {
      runFallback();
    }
  });

  return {
    promise,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      terminateWorker();
      if (!settled) {
        settled = true;
        rejectPromise?.(new ExcelParseCancelledError());
      }
    },
  };
}

export function parseUploadFileWithWorker(
  options: ParseFileOptions
): ExcelParseHandle {
  const request: ExcelParseWorkerRequest = {
    requestId: nextRequestId(),
    type: "PARSE_FILE",
    fileName: options.fileName,
    buffer: options.buffer,
    targetType: options.targetType,
    requestedUpdateMode: options.requestedUpdateMode,
    forcedDataset: options.forcedDataset,
    existingData: buildSerializableExistingData(options.existingData),
  };
  return executeWithWorkerOrFallback(request, options);
}

export function evaluateSheetsWithWorker(
  options: EvaluateSheetsOptions
): ExcelParseHandle {
  const request: ExcelParseWorkerRequest = {
    requestId: nextRequestId(),
    type: "EVALUATE_SHEETS",
    sheets: options.sheets,
    firstExtract: options.firstExtract,
    targetType: options.targetType,
    requestedUpdateMode: options.requestedUpdateMode,
    forcedDataset: options.forcedDataset,
    existingData: buildSerializableExistingData(options.existingData),
  };
  return executeWithWorkerOrFallback(request, options);
}
