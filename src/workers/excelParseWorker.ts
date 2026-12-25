/// <reference lib="webworker" />

import {
  evaluateParsedSheetsCore,
  normalizeSkuKeysSync,
  readWorkbookSheetsFromBuffer,
  type ExcelParseProgress,
  type ExcelParseWorkerMessage,
  type ExcelParseWorkerRequest,
} from "../lib/excelParseCore";

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

function postWorkerMessage(message: ExcelParseWorkerMessage): void {
  workerScope.postMessage(message);
}

workerScope.onmessage = (event: MessageEvent<ExcelParseWorkerRequest>) => {
  const payload = event.data;
  if (!payload || typeof payload !== "object" || !payload.requestId) {
    return;
  }

  const { requestId } = payload;
  const emitProgress = (progress: ExcelParseProgress) => {
    if (
      progress.stage === "READING_SHEET" ||
      progress.stage === "NORMALIZING_SKU" ||
      progress.stage === "MATCHING_MASTER"
    ) {
      postWorkerMessage({
        requestId,
        stage: progress.stage,
        percent: progress.percent,
        message: progress.message,
      });
    }
  };

  try {
    if (payload.type === "PARSE_FILE") {
      emitProgress({
        stage: "READING_SHEET",
        percent: 8,
        message: `Membuka "${payload.fileName}" di latar belakang...`,
      });

      const { sheets, firstExtract } = readWorkbookSheetsFromBuffer(
        payload.fileName,
        payload.buffer,
        payload.targetType,
        emitProgress
      );

      emitProgress({
        stage: "NORMALIZING_SKU",
        percent: 42,
        message: "Menormalkan kunci SKU tanpa mengubah harga asli...",
      });

      const normalizedSkuCount = normalizeSkuKeysSync(sheets, emitProgress);

      emitProgress({
        stage: "MATCHING_MASTER",
        percent: 68,
        message: "Mencocokkan baris dengan Master Database...",
      });

      const result = evaluateParsedSheetsCore({
        sheets,
        firstExtract,
        fileName: payload.fileName,
        targetType: payload.targetType,
        requestedUpdateMode: payload.requestedUpdateMode,
        forcedDataset: payload.forcedDataset,
        existingData: payload.existingData,
        normalizedSkuCount,
        usedWorker: true,
        onProgress: emitProgress,
      });

      postWorkerMessage({
        requestId,
        stage: "DONE",
        percent: 100,
        message: "Selesai memproses file.",
        result,
      });
      return;
    }

    if (payload.type === "EVALUATE_SHEETS") {
      emitProgress({
        stage: "NORMALIZING_SKU",
        percent: 42,
        message: "Menormalkan ulang kunci SKU untuk mode baru...",
      });

      const normalizedSkuCount = normalizeSkuKeysSync(payload.sheets, emitProgress);

      emitProgress({
        stage: "MATCHING_MASTER",
        percent: 68,
        message: "Mencocokkan ulang dengan Master Database...",
      });

      const result = evaluateParsedSheetsCore({
        sheets: payload.sheets,
        firstExtract: payload.firstExtract,
        targetType: payload.targetType,
        requestedUpdateMode: payload.requestedUpdateMode,
        forcedDataset: payload.forcedDataset,
        existingData: payload.existingData,
        normalizedSkuCount,
        usedWorker: true,
        onProgress: emitProgress,
      });

      postWorkerMessage({
        requestId,
        stage: "DONE",
        percent: 100,
        message: "Selesai mencocokkan ulang data.",
        result,
      });
    }
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Terjadi kesalahan saat memproses file.";
    postWorkerMessage({
      requestId,
      stage: "ERROR",
      percent: 0,
      message: errorMessage,
      error: errorMessage,
    });
  }
};
