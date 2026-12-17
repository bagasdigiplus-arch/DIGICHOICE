import {
  buildPriceListSyncChunks,
  type PriceListReplaceDataset,
  type PriceListTargetSheetName,
  type SanitizedSheetCell,
} from "./priceListReplace";

export interface PriceListSyncProgress {
  chunkIndex: number;
  totalChunks: number;
  sentStartRow: number;
  sentEndRow: number;
  totalRows: number;
  sheetName: PriceListTargetSheetName;
  percent: number;
}

export interface PriceListSyncVerification {
  ok: true;
  sourceSheetName: string;
  targetSheetName: PriceListTargetSheetName;
  totalRows: number;
  totalCols: number;
  totalChunks: number;
  updatedAt: string;
}

export interface PriceListSyncStatusInfo {
  configured: boolean;
  configError?: string;
  allowedTabs: string[];
}

export async function fetchMasterPricelistSyncStatus(): Promise<PriceListSyncStatusInfo | null> {
  try {
    const res = await fetch("/api/master-pricelist-sync", {
      method: "GET",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      configured?: boolean;
      configError?: string;
      allowedTabs?: string[];
    };
    if (!data?.ok) return null;
    return {
      configured: Boolean(data.configured),
      ...(data.configError ? { configError: data.configError } : {}),
      allowedTabs: Array.isArray(data.allowedTabs) ? data.allowedTabs : [],
    };
  } catch {
    return null;
  }
}

export async function syncPriceListMatrixToMasterSheet(params: {
  dataset: PriceListReplaceDataset;
  sourceSheetName: string;
  fileName: string;
  values: SanitizedSheetCell[][];
  chunkSize?: number;
  onProgress?: (progress: PriceListSyncProgress) => void;
}): Promise<
  | PriceListSyncVerification
  | { ok: false; code?: string; error: string; failedChunkIndex?: number }
> {
  const chunks = buildPriceListSyncChunks({
    dataset: params.dataset,
    sourceSheetName: params.sourceSheetName,
    fileName: params.fileName,
    values: params.values,
    chunkSize: params.chunkSize,
  });

  if (chunks.length === 0) {
    return {
      ok: false,
      code: "EMPTY_MATRIX",
      error: "Tidak ada baris valid untuk dikirim ke Master Database.",
    };
  }

  let lastUpdatedAt = new Date().toISOString();

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const startRow = chunk.startRow;
    const endRow = chunk.startRow + chunk.rows.length - 1;
    params.onProgress?.({
      chunkIndex: i,
      totalChunks: chunk.totalChunks,
      sentStartRow: startRow,
      sentEndRow: endRow,
      totalRows: chunk.totalRows,
      sheetName: chunk.sheetName,
      percent: Math.min(99, Math.round((i / chunk.totalChunks) * 100)),
    });

    let res: Response;
    try {
      res = await fetch("/api/master-pricelist-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: chunk.action,
          sheetName: chunk.sheetName,
          mode: chunk.mode,
          startRow: chunk.startRow,
          rows: chunk.rows,
          chunkIndex: chunk.chunkIndex,
          totalChunks: chunk.totalChunks,
          totalRows: chunk.totalRows,
          totalCols: chunk.totalCols,
        }),
      });
    } catch (err) {
      return {
        ok: false,
        code: "NETWORK_ERROR",
        failedChunkIndex: i,
        error: `Gagal menghubungi server saat mengirim batch ${i + 1}/${chunk.totalChunks}: ${
          err instanceof Error ? err.message : "Network error"
        }`,
      };
    }

    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return {
        ok: false,
        code: "NON_JSON_RESPONSE",
        failedChunkIndex: i,
        error: `Server mengembalikan HTTP ${res.status} (non-JSON) pada batch ${i + 1}/${chunk.totalChunks}.`,
      };
    }

    const payload = (await res.json()) as {
      ok?: boolean;
      code?: string;
      error?: string;
      updatedAt?: string;
    };

    if (!res.ok || payload?.ok !== true) {
      return {
        ok: false,
        code: payload?.code || `HTTP_${res.status}`,
        failedChunkIndex: i,
        error:
          payload?.error ||
          `Gagal mengganti data di Master Database (HTTP ${res.status}, batch ${i + 1}/${chunk.totalChunks}).`,
      };
    }

    if (payload.updatedAt) {
      lastUpdatedAt = payload.updatedAt;
    }

    params.onProgress?.({
      chunkIndex: i,
      totalChunks: chunk.totalChunks,
      sentStartRow: startRow,
      sentEndRow: endRow,
      totalRows: chunk.totalRows,
      sheetName: chunk.sheetName,
      percent: Math.round(((i + 1) / chunk.totalChunks) * 100),
    });
  }

  return {
    ok: true,
    sourceSheetName: params.sourceSheetName,
    targetSheetName: chunks[0].sheetName,
    totalRows: chunks[0].totalRows,
    totalCols: chunks[0].totalCols,
    totalChunks: chunks.length,
    updatedAt: lastUpdatedAt,
  };
}
