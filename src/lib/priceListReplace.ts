import * as XLSX from "xlsx";

export type PriceListReplaceDataset = "DEVICES" | "ACCESSORIES" | "MASTER_VAS";

export type PriceListTargetSheetName =
  | "PRICE LIST APPLE DEVICE"
  | "PRICE LIST ACCESSORIES"
  | "PRICELIST VAS";

export interface PriceListTargetSpec {
  dataset: PriceListReplaceDataset;
  sheetName: PriceListTargetSheetName;
  label: string;
  expectedColsHint: string;
  signatureKeywords: string[];
}

export const PRICE_LIST_REPLACE_TARGETS: Record<
  PriceListReplaceDataset,
  PriceListTargetSpec
> = {
  DEVICES: {
    dataset: "DEVICES",
    sheetName: "PRICE LIST APPLE DEVICE",
    label: "Price List Apple Device",
    expectedColsHint: "18 kolom (A:R)",
    signatureKeywords: [
      "infinite article",
      "sapdescription",
      "sap description",
      "normal price",
      "promotion price",
    ],
  },
  ACCESSORIES: {
    dataset: "ACCESSORIES",
    sheetName: "PRICE LIST ACCESSORIES",
    label: "Price List Accessories",
    expectedColsHint: "10 kolom (A:J)",
    signatureKeywords: [
      "article mapemall",
      "current srp cash",
      "repricing cash",
      "reference srp",
      "br/ zoutn",
    ],
  },
  MASTER_VAS: {
    dataset: "MASTER_VAS",
    sheetName: "PRICELIST VAS",
    label: "Price List VAS",
    expectedColsHint: "14 kolom (A:N)",
    signatureKeywords: [
      "indosat",
      "qoala",
      "telkomsel",
      "bundling promo",
      "bts mop",
      "tamat",
      "xxl",
    ],
  },
};

export const ALLOWED_PRICE_LIST_TARGET_TABS: readonly PriceListTargetSheetName[] = [
  "PRICE LIST APPLE DEVICE",
  "PRICE LIST ACCESSORIES",
  "PRICELIST VAS",
] as const;

export const DEFAULT_PRICE_LIST_CHUNK_SIZE = 400;

export function isPriceListReplaceDataset(
  dataset: string
): dataset is PriceListReplaceDataset {
  return dataset === "DEVICES" || dataset === "ACCESSORIES" || dataset === "MASTER_VAS";
}

export function isAllowedPriceListTargetTab(
  sheetName: unknown
): sheetName is PriceListTargetSheetName {
  return (
    typeof sheetName === "string" &&
    (ALLOWED_PRICE_LIST_TARGET_TABS as readonly string[]).includes(sheetName)
  );
}

const SPREADSHEET_ERROR_RE =
  /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|ERROR!|SPILL!|CALC!|GETTING_DATA)$/i;

export type SanitizedSheetCell = string | number | boolean;

function formatSafeDateString(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = date.getUTCHours();
  const mi = date.getUTCMinutes();
  const ss = date.getUTCSeconds();
  if (hh === 0 && mi === 0 && ss === 0) {
    return `${yyyy}-${mm}-${dd}`;
  }
  return `${yyyy}-${mm}-${dd} ${String(hh).padStart(2, "0")}:${String(mi).padStart(
    2,
    "0"
  )}:${String(ss).padStart(2, "0")}`;
}

/**
 * Sanitasi satu sel agar aman untuk JSON & Google Apps Script `Range.setValues()`:
 * - null / undefined / NaN / Infinity / error formula (#N/A, #REF!, dll) -> ""
 * - Date -> string tanggal rapi ISO (YYYY-MM-DD)
 * - number -> dipertahankan sebagai number (tidak diformat koma)
 * - string -> trim spasi luar tanpa menghapus nol di depan (mis. "00123")
 */
export function sanitizeSheetCellValue(
  val: unknown,
  isErrorCell = false
): SanitizedSheetCell {
  if (isErrorCell || val === null || val === undefined) {
    return "";
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : "";
  }
  if (typeof val === "boolean") {
    return val;
  }
  if (val instanceof Date) {
    return formatSafeDateString(val);
  }
  if (typeof val === "string") {
    const trimmed = val.replace(/\u00A0/g, " ").trim();
    if (!trimmed) return "";
    if (SPREADSHEET_ERROR_RE.test(trimmed)) return "";
    return trimmed;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (obj.t === "e") return "";
    if (obj.v !== undefined) {
      return sanitizeSheetCellValue(obj.v, false);
    }
    if (obj.w !== undefined) {
      return sanitizeSheetCellValue(obj.w, false);
    }
  }
  return "";
}

function isRowCompletelyEmpty(row: SanitizedSheetCell[]): boolean {
  return row.every((cell) => cell === "");
}

/**
 * Normalisasi matriks 2D mentah dari sel A1:
 * - Mempertahankan baris kosong di awal / tengah (offset judul & header untuk rumus tab turunan)
 * - Memangkas baris benar-benar kosong HANYA di akhir matriks (trailing empty rows)
 * - Menyamakan panjang kolom seluruh baris (padding "" ke maxCols)
 */
export function normalizeRawSheetMatrix(
  rawMatrix: unknown[][],
  errorCells?: Set<string>
): {
  values: SanitizedSheetCell[][];
  rowCount: number;
  colCount: number;
  nonEmptyRowCount: number;
} {
  if (!Array.isArray(rawMatrix) || rawMatrix.length === 0) {
    return { values: [], rowCount: 0, colCount: 0, nonEmptyRowCount: 0 };
  }

  let maxCols = 0;
  const sanitizedRows: SanitizedSheetCell[][] = rawMatrix.map((rawRow, rIdx) => {
    const arr = Array.isArray(rawRow) ? rawRow : [];
    const cleanRow: SanitizedSheetCell[] = arr.map((cell, cIdx) => {
      const isErr = errorCells ? errorCells.has(`${rIdx}:${cIdx}`) : false;
      return sanitizeSheetCellValue(cell, isErr);
    });
    // Pangkas sel kosong di paling kanan hanya untuk menentukan maxCols sebenarnya
    let lastNonEmptyCol = cleanRow.length - 1;
    while (lastNonEmptyCol >= 0 && cleanRow[lastNonEmptyCol] === "") {
      lastNonEmptyCol -= 1;
    }
    if (lastNonEmptyCol + 1 > maxCols) {
      maxCols = lastNonEmptyCol + 1;
    }
    return cleanRow;
  });

  // Pangkas baris benar-benar kosong HANYA di bagian paling akhir
  let endRow = sanitizedRows.length - 1;
  while (endRow >= 0 && isRowCompletelyEmpty(sanitizedRows[endRow])) {
    endRow -= 1;
  }

  if (endRow < 0 || maxCols === 0) {
    return { values: [], rowCount: 0, colCount: 0, nonEmptyRowCount: 0 };
  }

  const trimmedRows = sanitizedRows.slice(0, endRow + 1);
  let nonEmptyRowCount = 0;
  const paddedValues: SanitizedSheetCell[][] = trimmedRows.map((row) => {
    const normalizedRow = new Array<SanitizedSheetCell>(maxCols);
    let hasContent = false;
    for (let c = 0; c < maxCols; c++) {
      const cell = c < row.length ? row[c] : "";
      normalizedRow[c] = cell;
      if (cell !== "") {
        hasContent = true;
      }
    }
    if (hasContent) {
      nonEmptyRowCount += 1;
    }
    return normalizedRow;
  });

  return {
    values: paddedValues,
    rowCount: paddedValues.length,
    colCount: maxCols,
    nonEmptyRowCount,
  };
}

export interface FirstSheetMatrixExtraction {
  sourceSheetName: string;
  values: SanitizedSheetCell[][];
  rowCount: number;
  colCount: number;
  nonEmptyRowCount: number;
  ignoredSheetNames: string[];
}

/**
 * WAJIB mengambil sheet index 0 (`workbook.SheetNames[0]`) saja.
 * Mengabaikan sheet ke-2 dan seterusnya, membaca mulai sel A1 dengan blankrows: true,
 * mendeteksi cell bertipe error (`cell.t === 'e'`), dan menormalisasi matriks 2D.
 */
export function extractAndSanitizeFirstSheetMatrix(
  workbook: XLSX.WorkBook
): FirstSheetMatrixExtraction {
  const sheetNames = Array.isArray(workbook?.SheetNames) ? workbook.SheetNames : [];
  if (sheetNames.length === 0) {
    throw new Error("Workbook Excel tidak memiliki sheet apa pun.");
  }

  const firstSheetName = sheetNames[0];
  const worksheet = workbook.Sheets?.[firstSheetName];
  if (!worksheet) {
    throw new Error(`Worksheet pertama ("${firstSheetName}") tidak dapat dibaca.`);
  }

  const errorCells = new Set<string>();
  if (worksheet["!ref"]) {
    try {
      const range = XLSX.utils.decode_range(worksheet["!ref"]);
      for (let r = range.s.r; r <= range.e.r; r++) {
        for (let c = range.s.c; c <= range.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cellObj = worksheet[addr] as XLSX.CellObject | undefined;
          if (cellObj && cellObj.t === "e") {
            errorCells.add(`${r - range.s.r}:${c - range.s.c}`);
          }
        }
      }
    } catch {
      // ignore invalid !ref range
    }
  }

  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: "",
    raw: true,
    blankrows: true,
  });

  // Jika range sheet dimulai bukan di A1 (mis. !ref = B2:K100), sisipkan padding atas/kiri
  // agar posisi baris & kolom tetap persis sejajar dengan A1 saat ditulis kembali.
  let offsetTop = 0;
  let offsetLeft = 0;
  if (worksheet["!ref"]) {
    try {
      const range = XLSX.utils.decode_range(worksheet["!ref"]);
      offsetTop = Math.max(0, range.s.r);
      offsetLeft = Math.max(0, range.s.c);
    } catch {
      offsetTop = 0;
      offsetLeft = 0;
    }
  }

  let alignedMatrix = rawMatrix;
  let alignedErrors = errorCells;
  if (offsetTop > 0 || offsetLeft > 0) {
    alignedMatrix = [
      ...Array.from({ length: offsetTop }, () => []),
      ...rawMatrix.map((row) => [
        ...Array.from({ length: offsetLeft }, () => ""),
        ...(Array.isArray(row) ? row : []),
      ]),
    ];
    alignedErrors = new Set<string>();
    errorCells.forEach((key) => {
      const [rStr, cStr] = key.split(":");
      alignedErrors.add(`${Number(rStr) + offsetTop}:${Number(cStr) + offsetLeft}`);
    });
  }

  const normalized = normalizeRawSheetMatrix(alignedMatrix, alignedErrors);

  return {
    sourceSheetName: firstSheetName,
    values: normalized.values,
    rowCount: normalized.rowCount,
    colCount: normalized.colCount,
    nonEmptyRowCount: normalized.nonEmptyRowCount,
    ignoredSheetNames: sheetNames.slice(1),
  };
}

export interface SlotCompatibilityResult {
  compatible: boolean;
  likelyDataset?: PriceListReplaceDataset;
  warningMessage?: string;
}

/**
 * Validasi kecocokan ringan antara file raw Price List (Tab 0) dan slot tujuan yang dipilih
 * agar user tidak tidak sengaja menimpa PRICE LIST APPLE DEVICE dengan file Accessories/VAS atau sebaliknya.
 */
export function checkPriceListSlotCompatibility(
  selectedDataset: PriceListReplaceDataset,
  matrix: SanitizedSheetCell[][]
): SlotCompatibilityResult {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return {
      compatible: false,
      warningMessage: "File kosong dan tidak memiliki baris data untuk diverifikasi.",
    };
  }

  const headText = matrix
    .slice(0, 15)
    .flat()
    .map((c) => String(c ?? "").trim().toLowerCase())
    .filter(Boolean)
    .join(" ");

  const sampleBodyText = matrix
    .slice(0, 120)
    .flat()
    .map((c) => String(c ?? "").trim().toLowerCase())
    .filter(Boolean)
    .join(" ");

  const combined = `${headText} ${sampleBodyText}`;

  const hasInfiniteArticle = /\binfinite\s*article\b/.test(headText);
  const hasSapDeviceCols =
    (/\bsap\s*description\b|\bsapdescription\b/.test(headText) &&
      /\bnormal\s*price\b|\bpromotion\s*price\b/.test(headText)) ||
    /\b(iphone|ipad|macbook|apple\s*watch)\b/.test(sampleBodyText);

  const hasAccCols =
    /\barticle\s*mapemall\b/.test(headText) ||
    /\bcurrent\s*srp\s*cash\b/.test(headText) ||
    /\brepricing\s*cash\b/.test(headText) ||
    /\bbr\/\s*zoutn\b/.test(headText);

  const hasVasKeywords =
    /\b(indosat|qoala|telkomsel|bundling\s*promo|bts\s*mop|tamat|klabronze|klasilver|klagold|klavvip|klaelite|kladuo)\b/.test(
      combined
    ) || (/\bxxl\b/.test(combined) && /\bsap\s*article\b/.test(headText));

  if (selectedDataset === "DEVICES") {
    if (hasInfiniteArticle || (!hasAccCols && !hasVasKeywords && hasSapDeviceCols)) {
      return { compatible: true };
    }
    if (hasVasKeywords && !hasInfiniteArticle) {
      return {
        compatible: false,
        likelyDataset: "MASTER_VAS",
        warningMessage:
          'File ini tampak berisi data VAS / Operator / Proteksi (Indosat / Telkomsel / Qoala), bukan Price List Apple Device ("Infinite Article"). Periksa slot tujuan sebelum menimpa tab "PRICE LIST APPLE DEVICE".',
      };
    }
    if (hasAccCols && !hasInfiniteArticle) {
      return {
        compatible: false,
        likelyDataset: "ACCESSORIES",
        warningMessage:
          'File ini memiliki header Price List Accessories ("Article Mapemall" / "Current SRP Cash" / "Repricing Cash"), bukan Price List Apple Device ("Infinite Article"). Pastikan Anda memilih slot PL ACCESSORIES jika file ini untuk aksesoris.',
      };
    }
    if (!hasSapDeviceCols) {
      return {
        compatible: false,
        warningMessage:
          'Header khas Price List Apple Device ("Infinite Article" / "Normal Price" / "Promotion Price") tidak terdeteksi pada 15 baris awal. Konfirmasi ulang sebelum menimpa tab "PRICE LIST APPLE DEVICE".',
      };
    }
    return { compatible: true };
  }

  if (selectedDataset === "ACCESSORIES") {
    if (hasInfiniteArticle) {
      return {
        compatible: false,
        likelyDataset: "DEVICES",
        warningMessage:
          'File ini memiliki kolom "Infinite Article" khas Price List Apple Device, bukan Price List Accessories. Pindah ke slot PL DEVICE jika Anda ingin memperbarui unit Apple.',
      };
    }
    if (hasVasKeywords && !/\b(case|casing|tempered|screen|adapter|cable|strap)\b/.test(combined)) {
      return {
        compatible: false,
        likelyDataset: "MASTER_VAS",
        warningMessage:
          'File ini mengandung kata kunci layanan VAS (Indosat / Telkomsel / Qoala / TAMAT). Pastikan Anda tidak salah memilih slot PL ACCESSORIES saat mengunggah Price List VAS.',
      };
    }
    if (!hasAccCols && !/\bsap\s*article\b/.test(headText)) {
      return {
        compatible: false,
        warningMessage:
          'Kolom khas Price List Accessories ("Article Mapemall" / "Current SRP Cash" / "Repricing Cash" / "Reference SRP") tidak terdeteksi. Konfirmasi ulang sebelum menimpa "PRICE LIST ACCESSORIES".',
      };
    }
    return { compatible: true };
  }

  // MASTER_VAS -> PRICELIST VAS
  if (hasInfiniteArticle) {
    return {
      compatible: false,
      likelyDataset: "DEVICES",
      warningMessage:
        'File ini memiliki kolom "Infinite Article" khas Price List Apple Device, bukan Price List VAS.',
    };
  }
  if (hasVasKeywords) {
    return { compatible: true };
  }
  if (hasAccCols && /\b(case|casing|tempered|screen\s*protector|adapter|strap)\b/.test(combined)) {
    return {
      compatible: false,
      likelyDataset: "ACCESSORIES",
      warningMessage:
        'File ini tampak seperti katalog Price List Accessories (casing / screen protector / adapter), bukan Price List VAS (Indosat / Telkomsel / Qoala / XXL / TAMAT).',
    };
  }
  return {
    compatible: false,
    warningMessage:
      'Kata kunci khas Price List VAS (Indosat / Telkomsel / Qoala / Bundling Promo / BTS MOP) tidak terdeteksi pada file ini. Konfirmasi ulang sebelum menimpa tab "PRICELIST VAS".',
  };
}

export interface PriceListChunkPayload {
  action: "replacePriceList";
  dataset: PriceListReplaceDataset;
  sheetName: PriceListTargetSheetName;
  mode: "replace" | "append_at";
  startRow: number;
  chunkIndex: number;
  totalChunks: number;
  totalRows: number;
  totalCols: number;
  sourceSheetName: string;
  fileName: string;
  values: SanitizedSheetCell[][];
}

export function buildPriceListSyncChunks(params: {
  dataset: PriceListReplaceDataset;
  sourceSheetName: string;
  fileName: string;
  values: SanitizedSheetCell[][];
  chunkSize?: number;
}): PriceListChunkPayload[] {
  const {
    dataset,
    sourceSheetName,
    fileName,
    values,
    chunkSize = DEFAULT_PRICE_LIST_CHUNK_SIZE,
  } = params;

  if (!Array.isArray(values) || values.length === 0) {
    return [];
  }

  const targetSheetName = PRICE_LIST_REPLACE_TARGETS[dataset].sheetName;
  const safeChunkSize = Math.max(50, Math.min(1000, Math.floor(chunkSize)));
  const totalRows = values.length;
  const totalCols = values[0]?.length || 0;
  const totalChunks = Math.ceil(totalRows / safeChunkSize);
  const chunks: PriceListChunkPayload[] = [];

  for (let i = 0; i < totalChunks; i++) {
    const startIdx = i * safeChunkSize;
    const slice = values.slice(startIdx, startIdx + safeChunkSize);
    chunks.push({
      action: "replacePriceList",
      dataset,
      sheetName: targetSheetName,
      mode: i === 0 ? "replace" : "append_at",
      startRow: startIdx + 1,
      chunkIndex: i,
      totalChunks,
      totalRows,
      totalCols,
      sourceSheetName,
      fileName,
      values: slice,
    });
  }

  return chunks;
}
