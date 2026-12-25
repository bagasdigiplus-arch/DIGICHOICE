// src/lib/promoImportConverter.ts
import * as XLSX from "xlsx";
import {
  PROMO_COLUMN_SYNONYMS,
  RAW_BUNDLING_MATRIX_SYNONYMS,
  STANDARD_PROMO_COLUMNS,
  STANDARD_PROMO_CORE_HEADERS,
  STANDARD_PROMO_SHEET_NAME,
  type StandardPromoColumnKey,
} from "@/config/promoColumnSynonyms";
import type { ActivePromoRule, PromoKind, PromoScope } from "@/types/ascg";
import { isSpreadsheetHeaderOrJunk } from "@/utils/csvParser";
import { getOperationalDateParts } from "./storeOperations";

export interface StandardPromoTemplateRow {
  "Kode Promo": string;
  "Nama Promo": string;
  Scope: PromoScope;
  "Promo Type": PromoKind;
  "Target SKU": string;
  "Target Keyword": string;
  "Tipe Diskon": "NOMINAL" | "PERCENT" | "PERCENTAGE" | "PROMO_PRICE" | "FREE_GIFT";
  "Nominal Diskon": number;
  "Required With Device": string;
  Periode?: string;
  "Tanggal Mulai"?: string;
  "Tanggal Berakhir"?: string;
  "Target LOB"?: string;
  "Min Transaksi"?: number;
  Provider?: string;
  Keterangan?: string;
  Status?: "AKTIF" | "NONAKTIF";
  _sourceSheet?: string;
  _sourceRow?: number;
}

export interface PromoConversionRowIssue {
  sheetName: string;
  rowNumber: number; // 1-based Excel/CSV row index
  reason: string;
  rawSummary?: string;
}

export interface PromoSheetDetectionInfo {
  sheetName: string;
  layout: "STANDARD_OR_RAW_FLAT" | "BUNDLING_MATRIX" | "SKIPPED";
  headerRowNumber: number | null;
  mappedColumns: Partial<Record<StandardPromoColumnKey, string>>;
  validRowsCount: number;
  invalidRowsCount: number;
}

export interface PromoConversionResult {
  rows: StandardPromoTemplateRow[];
  rowErrors: PromoConversionRowIssue[];
  sheetInfos: PromoSheetDetectionInfo[];
  mappedColumnCount: number;
  totalRowsScanned: number;
  isRawConverted: boolean;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  nop: 11,
  nopember: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

function normalizeColToken(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeColCompact(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Bersihkan format harga ("Rp 1.250.000", "649,500", "IDR 500.000,-", 386081.5) menjadi angka murni.
 * Mengembalikan null apabila nilai kosong atau bukan angka yang valid (untuk validasi baris).
 */
export function normalizePromoPrice(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw);
  }

  let s = String(raw).trim();
  if (!s || s === "-" || s.startsWith("#")) return null;

  if (/^(free|gratis)$/i.test(s)) return 0;

  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  // Hapus Rp, IDR, simbol mata uang, spasi, % atau suffix ,-
  s = s
    .replace(/rp\.?|idr/gi, "")
    .replace(/\s+/g, "")
    .replace(/,-$/, "")
    .replace(/%$/, "");

  if (!s || !/\d/.test(s)) return null;

  // Tolak string campur huruf seperti "500rb invalid" / "ABC123"
  if (/[a-z]/i.test(s)) return null;

  if (/^-?\d+$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  // Format desimal titik ("649500.5" atau "25.5") vs ribuan titik ("649.500", "1.250.000")
  if (/^-?\d+\.\d{1,2}$/.test(s) && !/^\d{1,3}\.\d{3}$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  if (/^-?\d+,\d{1,2}$/.test(s)) {
    const n = Number(s.replace(",", "."));
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  // Hapus ",00" / ".00" di ujung setelah ribuan
  s = s.replace(/[.,]00$/, "");

  if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    const n = Number(s.replace(/\./g, ""));
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
    const n = Number(s.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  if (/^-?\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) {
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  // Fallback jika campuran tanda pemisah tidak lazim namun hanya angka + pemisah
  if (/^-?[\d.,]+$/.test(s)) {
    const cleaned = s.replace(/[.,]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  return null;
}

/**
 * Seragamkan berbagai format tanggal (Excel serial, DD/MM/YYYY, DD-MM-YYYY, "18 November 2026", "23 Okt")
 * menjadi format baku YYYY-MM-DD. Mengembalikan null apabila tidak valid.
 */
export function normalizePromoDateToIso(
  raw: unknown,
  fallbackYear?: number
): string | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = raw.getMonth() + 1;
    const d = raw.getDate();
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  if (typeof raw === "number") {
    // Excel serial date range ~ 2000-01-01 (36526) s/d 2050-12-31 (55153)
    if (Number.isFinite(raw) && raw >= 30000 && raw <= 75000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86400000;
      const dt = new Date(utcMs);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
    }
    return null;
  }

  const s = String(raw).trim();
  if (!s) return null;

  // Excel serial string
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (num >= 30000 && num <= 75000) {
      return normalizePromoDateToIso(num, fallbackYear);
    }
  }

  // ISO YYYY-MM-DD atau YYYY/MM/DD (opsional waktu T...)
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // DD/MM/YYYY atau DD-MM-YYYY atau DD.MM.YYYY
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    // Prioritaskan DD/MM/YYYY (standar Indonesia); jika bulan > 12 anggap MM/DD/YYYY
    let d = p1;
    let mo = p2;
    if (mo > 12 && p1 <= 12) {
      mo = p1;
      d = p2;
    }
    return isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // Format teks: "18 November 2026", "31 Des 2023", "12 Mar", "16 Januari"
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{2,4}))?$/i);
  if (m) {
    const d = Number(m[1]);
    const monthName = m[2].toLowerCase().replace(/[^a-z]/g, "");
    const mo = MONTH_MAP[monthName];
    if (!mo) return null;
    const wibYear = Number(getOperationalDateParts(new Date(), "Asia/Jakarta").dateKey.slice(0, 4)) || 2026;
    let y = m[3] ? Number(m[3]) : fallbackYear || wibYear;
    if (y < 100) y += 2000;
    return isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // Format teks "November 18, 2026"
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
  if (m) {
    const mo = MONTH_MAP[m[1].toLowerCase()];
    const d = Number(m[2]);
    const y = Number(m[3]);
    if (!mo) return null;
    return isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  return null;
}

/**
 * Parsing rentang tanggal seperti "Effective date : 18 November 2026 - 13 January 2027"
 * atau "2026-11-01 s/d 2026-11-30" atau "23 Dec 2025- Further" menjadi YYYY-MM-DD terstruktur.
 */
export function normalizePromoPeriodRange(
  raw: unknown,
  fallbackYear?: number
): { startDate: string; endDate: string; periodLabel: string; isInvalid: boolean } {
  const s = String(raw ?? "")
    .replace(/^(effective\s*date|periode|period|masa\s*berlaku)\s*[:=-]?\s*/i, "")
    .trim();

  if (!s || s === "-") {
    return { startDate: "", endDate: "", periodLabel: "", isInvalid: false };
  }

  const singleIso = normalizePromoDateToIso(s, fallbackYear);
  if (singleIso) {
    return { startDate: singleIso, endDate: singleIso, periodLabel: singleIso, isInvalid: false };
  }

  // Split range memakai " - ", " s/d ", " sd ", " to ", atau "-Further"
  const parts = s
    .split(/\s*(?:\bs\/d\b|\bsd\b|\bto\b|\bsampai\b|–|—)\s*|\s+-\s*|-(?=\s*(?:further|\d{1,2}\s+[a-z]))/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const leftRaw = parts[0];
    const rightRaw = parts.slice(1).join(" - ");
    const rightFurther = /^(further|further\s*notice|tba|seterusnya|ongoing)$/i.test(rightRaw);

    // Cari tahun eksplisit di sisi kanan untuk dipakai jika sisi kiri tidak menyebut tahun
    const yearMatch = rightRaw.match(/\b(20\d{2})\b/) || leftRaw.match(/\b(20\d{2})\b/);
    const wibYear = Number(getOperationalDateParts(new Date(), "Asia/Jakarta").dateKey.slice(0, 4)) || 2026;
    const ctxYear = yearMatch ? Number(yearMatch[1]) : fallbackYear || wibYear;

    const startDate = normalizePromoDateToIso(leftRaw, ctxYear) || "";
    const endDate = rightFurther ? "" : normalizePromoDateToIso(rightRaw, ctxYear) || "";

    if (!startDate && !rightFurther && !endDate) {
      return { startDate: "", endDate: "", periodLabel: "", isInvalid: true };
    }

    const periodLabel =
      startDate && endDate
        ? `${startDate} s/d ${endDate}`
        : startDate && rightFurther
        ? `${startDate} s/d Further Notice`
        : startDate || endDate || s;

    return { startDate, endDate, periodLabel, isInvalid: false };
  }

  // Cek jika string memang berniat tanggal namun formatnya salah
  const looksInvalidDate = /\d{1,4}[-/.]\d{1,4}/.test(s) || /\b(20\d{2})\b/.test(s);
  return {
    startDate: "",
    endDate: "",
    periodLabel: looksInvalidDate ? "" : s,
    isInvalid: looksInvalidDate,
  };
}

/**
 * Ekspansi seluruh merged cells (`!merges`) pada worksheet SheetJS ke dalam matrix 2D,
 * sehingga sel yang di-merge secara vertikal maupun horizontal terisi otomatis (forward-fill).
 */
export function expandWorksheetMerges(
  worksheet: XLSX.WorkSheet,
  onProgress?: (processed: number, total: number) => void
): unknown[][] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: "",
    raw: true,
  });

  const merges = worksheet["!merges"] || [];
  const totalMerges = merges.length;
  for (let i = 0; i < totalMerges; i++) {
    const merge = merges[i];
    const startR = merge.s.r;
    const endR = Math.min(merge.e.r, Math.max(0, matrix.length - 1));
    const startC = merge.s.c;
    const endC = merge.e.c;
    const baseVal = matrix[startR]?.[startC];

    if (baseVal === undefined || baseVal === null || String(baseVal).trim() === "") {
      continue;
    }

    for (let r = startR; r <= endR; r++) {
      if (!matrix[r]) matrix[r] = [];
      for (let c = startC; c <= endC; c++) {
        const cur = matrix[r][c];
        if (cur === undefined || cur === null || String(cur).trim() === "") {
          matrix[r][c] = baseVal;
        }
      }
    }

    if (onProgress && (i === totalMerges - 1 || (i + 1) % 250 === 0)) {
      onProgress(i + 1, totalMerges);
    }
  }

  return matrix;
}

function matchHeaderToStandardKey(headerText: string): StandardPromoColumnKey | null {
  const token = normalizeColToken(headerText);
  const compact = normalizeColCompact(headerText);
  if (!token || !compact) return null;

  const entries = Object.entries(PROMO_COLUMN_SYNONYMS) as [
    StandardPromoColumnKey,
    string[],
  ][];

  // 1. Exact match (case-insensitive) dengan nama baku atau kamus sinonim
  for (const [key, synonyms] of entries) {
    const stdCompact = normalizeColCompact(STANDARD_PROMO_COLUMNS[key]);
    if (compact === stdCompact) return key;
    for (const syn of synonyms) {
      if (token === normalizeColToken(syn) || compact === normalizeColCompact(syn)) {
        return key;
      }
    }
  }

  // 2. Partial keyword match (sinonim min 4 karakter agar tidak bentrok)
  for (const [key, synonyms] of entries) {
    for (const syn of synonyms) {
      const synToken = normalizeColToken(syn);
      if (synToken.length >= 4 && token.includes(synToken)) {
        return key;
      }
    }
  }

  return null;
}

export function isBundlingMatrixHeaderRow(row: unknown[]): boolean {
  const cells = row.map((c) => normalizeColToken(String(c ?? "")));
  const joined = cells.join(" ");
  const hasArticle = cells.some((c) =>
    RAW_BUNDLING_MATRIX_SYNONYMS.mainArticle.includes(c)
  );
  const hasDesc = cells.some((c) =>
    RAW_BUNDLING_MATRIX_SYNONYMS.mainDesc.includes(c)
  );
  const hasBundling =
    RAW_BUNDLING_MATRIX_SYNONYMS.bundleSection.some((k) => joined.includes(k)) ||
    RAW_BUNDLING_MATRIX_SYNONYMS.bundleBenefit.some((k) => joined.includes(k));
  const articleCount = cells.filter((c) => c === "article").length;

  return (hasArticle && hasDesc && hasBundling) || articleCount >= 2;
}

function detectFlatHeaderRow(
  matrix: unknown[][],
  maxScanRows = 15
): {
  headerIdx: number;
  score: number;
  columnMap: Map<number, StandardPromoColumnKey>;
  mappedHeaders: Partial<Record<StandardPromoColumnKey, string>>;
} | null {
  const limit = Math.min(maxScanRows, matrix.length);
  let bestIdx = -1;
  let bestScore = 0;
  let bestMap = new Map<number, StandardPromoColumnKey>();
  let bestLabels: Partial<Record<StandardPromoColumnKey, string>> = {};

  for (let r = 0; r < limit; r++) {
    const row = matrix[r] || [];
    const nonEmptyCount = row.filter((c) => String(c ?? "").trim() !== "").length;
    if (nonEmptyCount < 2) continue;

    // Abaikan baris judul / kop surat seperti "Effective date : ..." atau "Program Bundling ..."
    const firstText = String(row[0] ?? "").trim();
    if (
      nonEmptyCount <= 2 &&
      /^(program\s+bundling|pwp\b|effective\s*date|no\.?\s*br|no\.?\s*strategy|all\s+stores|quota)/i.test(
        firstText
      )
    ) {
      continue;
    }

    const colMap = new Map<number, StandardPromoColumnKey>();
    const labels: Partial<Record<StandardPromoColumnKey, string>> = {};
    const seenKeys = new Set<StandardPromoColumnKey>();

    row.forEach((cell, cIdx) => {
      const raw = String(cell ?? "").trim().replace(/\s+/g, " ");
      if (!raw) return;
      const key = matchHeaderToStandardKey(raw);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        colMap.set(cIdx, key);
        labels[key] = raw;
      }
    });

    // Penilaian: prioritaskan row yang punya target/diskon/kode promo
    let score = seenKeys.size;
    if (seenKeys.has("targetSku") || seenKeys.has("targetKeyword")) score += 1.5;
    if (seenKeys.has("discountValue") || seenKeys.has("code")) score += 1.5;

    if (seenKeys.size >= 2 && score > bestScore) {
      bestScore = score;
      bestIdx = r;
      bestMap = colMap;
      bestLabels = labels;
    }
  }

  if (bestIdx === -1) return null;
  return {
    headerIdx: bestIdx,
    score: bestScore,
    columnMap: bestMap,
    mappedHeaders: bestLabels,
  };
}

function classifyProductItemKind(sku: string, desc: string): "Device" | "Accessory" {
  const s = String(sku || "").trim().toUpperCase();
  const d = String(desc || "").trim().toUpperCase();

  // Accessory keywords win immediately even if the SKU name starts with "iPhone 18 Pro SI Case"
  if (
    /\b(CASE|CASING|SI CASE|CL CASE|TE CASE|WALLET|FOLIO|STRAP|BAND|SPORT BAND|LOOP|PENCIL|MAGIC KEYBOARD|KEYBOARD FOLIO|MAGIC MOUSE|AIRPODS|ADAPTER|CHARGER|CABLE|KABEL|SCREEN|PROTECTOR|TEMPERED|GLS|KORA|OFFICE|POSA|VENTION|BUMPER|COVER|CVR|SLEEVE)\b/i.test(
      d
    ) ||
    /^(KOA|VNT|LMQ|NOXC|MFTEP|ZAGG|PANZ|UNIQ)/i.test(s) ||
    /FE\/A$/i.test(s)
  ) {
    // Cek khusus Apple Watch Strap agar tidak tertukar Apple Watch unit
    if (
      /APPLE WATCH/i.test(d) &&
      !/\b(BAND|STRAP|SPORT BAND|SB S\/M|SB M\/L|NS FAE|SL-FAE|SP FAE|MG S\/M|MB M-FAE)\b/i.test(
        d
      ) &&
      !/FE\/A$/i.test(s)
    ) {
      return "Device";
    }
    return "Accessory";
  }

  if (
    /\b(IPHONE|IPAD|MACBOOK|MBA|MBP|IMAC|MAC MINI|APPLE WATCH)\b/i.test(d) ||
    /(ID\/A|PA\/A|SA\/A|IC\/B)$/i.test(s)
  ) {
    return "Device";
  }

  return "Accessory";
}

function inferScopeFromText(rawScope: string, promoTitle: string, targetDesc: string): PromoScope {
  const trimmedScope = rawScope.trim();
  if (/^DEVICE$/i.test(trimmedScope)) return "Device";
  if (/^(ACCESSORY|ACCESSORIES|AKSESORIS)$/i.test(trimmedScope)) return "Accessory";
  if (/^(VAS|VALUE\s*ADDED|PROVIDER)$/i.test(trimmedScope)) return "VAS";

  const combined = `${rawScope} ${promoTitle} ${targetDesc}`.toUpperCase();
  if (/\b(VAS|QOALA|TELKOMSEL|INDOSAT|XL|OPERATOR|PROVIDER|BANK|BNPL|PAYLATER|CICILAN|KARTU KREDIT|KREDIVO|INDODANA)\b/.test(combined)) {
    return "VAS";
  }
  if (/^DEVICE/i.test(trimmedScope)) return "Device";
  if (/^ACCESSOR|^AKSESORIS/i.test(trimmedScope)) return "Accessory";
  if (classifyProductItemKind("", targetDesc) === "Accessory") {
    return "Accessory";
  }
  return "Device";
}

function inferPromoKind(rawType: string, promoTitle: string, scope: PromoScope): PromoKind {
  const combined = `${rawType} ${promoTitle}`.toUpperCase();
  if (combined.includes("PWP")) return "PWP";
  if (combined.includes("CASHBACK")) return "CASHBACK";
  if (combined.includes("CICILAN")) return "CICILAN_0";
  if (combined.includes("BUNDLE") || combined.includes("BUNDLING")) return "BUNDLE";
  if (scope === "Provider" || scope === "VAS") return "CASHBACK";
  return "DISCOUNT";
}

function extractMatrixBannerMetadata(matrix: unknown[][], beforeRowIdx: number, sheetName: string) {
  let bannerTitle = "";
  let bannerNoBr = "";
  let bannerPeriodRaw = "";

  for (let r = 0; r < Math.min(beforeRowIdx, 15); r++) {
    const row = matrix[r] || [];
    const cells = row.map((c) => String(c ?? "").trim()).filter(Boolean);
    if (cells.length === 0) continue;

    for (const cell of cells) {
      if (
        !bannerTitle &&
        /^(program\s+bundling|pwp\b|promo\b)/i.test(cell) &&
        !/no\.?\s*br|no\.?\s*strategy/i.test(cell)
      ) {
        bannerTitle = cell;
      }

      const effMatch = cell.match(/effective\s*date\s*[:=-]?\s*(.+)$/i);
      if (effMatch && effMatch[1]) {
        bannerPeriodRaw = effMatch[1].trim();
      }

      const brMatch = cell.match(/no\.?\s*br\s*[:=-]?\s*(.+)$/i);
      if (brMatch && brMatch[1]) {
        const cleaned = brMatch[1].trim();
        if (cleaned) {
          bannerNoBr = bannerNoBr ? `${bannerNoBr} / ${cleaned}` : cleaned;
        }
      }
    }
  }

  const periodInfo = normalizePromoPeriodRange(bannerPeriodRaw);
  return {
    title: bannerTitle || `PWP ${sheetName}`.trim(),
    code: bannerNoBr || sheetName.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 24),
    startDate: periodInfo.startDate,
    endDate: periodInfo.endDate,
    periodLabel: periodInfo.periodLabel,
  };
}

interface MatrixBundledEntry {
  targetSku: string;
  targetDesc: string;
  targetPrice: number | null;
  benefit: number | null;
  isFree: boolean;
  programLabel: string;
  noBr: string;
  sourceRow: number;
  kind: "Device" | "Accessory";
}

interface MatrixLeftEntry {
  sku: string;
  desc: string;
  kind: "Device" | "Accessory";
  sourceRow: number;
}

/**
 * Konversi sheet format Matrix Bundling (format sample Digimap/Digiplus:
 * Article | Desc | Current Price | Bundling with : [Article | Desc | Price] | Total Price | Benefit | ...)
 * menjadi baris-baris Template Standar Website.
 */
function convertBundlingMatrixSheet(
  matrix: unknown[][],
  sheetName: string
): {
  rows: StandardPromoTemplateRow[];
  rowErrors: PromoConversionRowIssue[];
  firstHeaderRowNumber: number | null;
} {
  // Cari semua baris header matrix (bisa >1 section vertikal di satu sheet)
  const headerRows: number[] = [];
  for (let r = 0; r < matrix.length; r++) {
    if (isBundlingMatrixHeaderRow(matrix[r] || [])) {
      headerRows.push(r);
      // Lewati baris sub-header tepat di bawah header utama (mis. hasil vertical merge Article/Desc + Cash)
      const nextSub = (matrix[r + 1] || []).map((c) => normalizeColToken(String(c ?? "")));
      if (
        nextSub.some(
          (c) =>
            c === "cash" ||
            c === "cicilan" ||
            c === "retail price" ||
            (c === "article" && nextSub.includes("cash"))
        )
      ) {
        r += 1;
      }
    }
  }

  if (headerRows.length === 0) {
    return { rows: [], rowErrors: [], firstHeaderRowNumber: null };
  }

  const banner = extractMatrixBannerMetadata(matrix, headerRows[0], sheetName);
  const convertedRows: StandardPromoTemplateRow[] = [];
  const rowErrors: PromoConversionRowIssue[] = [];

  for (let sIdx = 0; sIdx < headerRows.length; sIdx++) {
    const hRowIdx = headerRows[sIdx];
    const nextSectionIdx =
      sIdx + 1 < headerRows.length ? headerRows[sIdx + 1] : matrix.length;

    const topHdr = (matrix[hRowIdx] || []).map((c) => normalizeColToken(String(c ?? "")));
    const subHdrRaw = matrix[hRowIdx + 1] || [];
    const subHdr = subHdrRaw.map((c) => normalizeColToken(String(c ?? "")));

    const hasSubHeader = subHdr.some(
      (c) => c === "cash" || c === "cicilan" || c === "article" || c === "retail price"
    );
    const dataStartIdx = hasSubHeader ? hRowIdx + 2 : hRowIdx + 1;

    // Deteksi posisi kolom Kiri, Kanan (Bundling with), Benefit, Program, dan No. BR
    const leftSkuCol = topHdr.findIndex((c) => c === "article");
    const leftDescCol = topHdr.findIndex(
      (c, i) => i > leftSkuCol && (c === "desc" || c === "description")
    );
    let rightSkuCol = subHdr.findIndex(
      (c, i) => i > leftSkuCol && (c === "article" || c === "sku")
    );
    if (rightSkuCol === -1) {
      rightSkuCol = topHdr.findIndex((c, i) => i > leftSkuCol && c === "article");
    }
    if (rightSkuCol === -1) {
      const bundIdx = topHdr.findIndex((c) => c.includes("bundling with"));
      if (bundIdx !== -1) rightSkuCol = bundIdx;
    }

    let rightDescCol = subHdr.findIndex(
      (c, i) => i > rightSkuCol && (c === "desc" || c === "description")
    );
    if (rightDescCol === -1) rightDescCol = rightSkuCol + 1;

    let rightPriceCol = subHdr.findIndex(
      (c, i) =>
        i > rightSkuCol &&
        (c === "cash" || c === "current price" || c === "retail price" || c === "price")
    );
    if (rightPriceCol === -1) rightPriceCol = rightDescCol + 1;

    const benefitCol = topHdr.findIndex((c) =>
      RAW_BUNDLING_MATRIX_SYNONYMS.bundleBenefit.some((kw) => c.includes(kw))
    );
    const programCol = topHdr.findIndex((c) =>
      RAW_BUNDLING_MATRIX_SYNONYMS.programCol.some((kw) => c === kw)
    );
    let noBrCol = topHdr.findIndex((c) =>
      RAW_BUNDLING_MATRIX_SYNONYMS.noBrCol.some((kw) => c.includes(kw))
    );
    if (noBrCol === -1) {
      noBrCol = subHdr.findIndex((c) =>
        RAW_BUNDLING_MATRIX_SYNONYMS.noBrCol.some((kw) => c.includes(kw))
      );
    }

    // Jika file punya kolom FREE/DISC di sebelahnya tanpa header nama program (seperti sheet MBA Kora)
    const fallbackNoteCol =
      programCol !== -1
        ? programCol
        : benefitCol !== -1 && topHdr.length > benefitCol + 2
        ? benefitCol + 2
        : -1;

    const leftEntries: MatrixLeftEntry[] = [];
    const rightEntries: MatrixBundledEntry[] = [];

    for (let r = dataStartIdx; r < nextSectionIdx; r++) {
      const row = matrix[r] || [];
      const rowValues = row.map((c) => String(c ?? "").trim());
      if (rowValues.every((v) => !v)) continue;

      const joined = rowValues.filter(Boolean).join(" ");
      if (
        /^(total|grand total|note|syarat|effective\s*date|program\s+bundling|all\s+stores)/i.test(
          joined
        )
      ) {
        continue;
      }

      const leftSku = leftSkuCol >= 0 ? rowValues[leftSkuCol] || "" : "";
      const leftDesc = leftDescCol >= 0 ? rowValues[leftDescCol] || "" : "";
      const rightSku = rightSkuCol >= 0 ? rowValues[rightSkuCol] || "" : "";
      const rightDesc = rightDescCol >= 0 ? rowValues[rightDescCol] || "" : "";
      const rightPrice = rightPriceCol >= 0 ? normalizePromoPrice(row[rightPriceCol]) : null;
      const benefit = benefitCol >= 0 ? normalizePromoPrice(row[benefitCol]) : null;
      const noteText =
        fallbackNoteCol >= 0 && !/^(APPM|KOA|VNT|LMQ|NOXC)/i.test(rowValues[fallbackNoteCol] || "")
          ? rowValues[fallbackNoteCol] || ""
          : "";

      let rowNoBr = noBrCol >= 0 ? rowValues[noBrCol] || "" : "";
      if (!rowNoBr && benefitCol >= 0) {
        // Fallback: cek kolom sebelah kanan Benefit apabila No. BR diletakkan di kolom "Site" atau kolom ekstra
        for (let ci = benefitCol + 1; ci < rowValues.length; ci++) {
          const val = rowValues[ci];
          if (val && /^\d{4,6}(?:\s*V\.?\s*\d+)?$/i.test(val)) {
            rowNoBr = val;
            break;
          }
        }
      }

      if (leftSku && !isSpreadsheetHeaderOrJunk(leftSku)) {
        leftEntries.push({
          sku: leftSku,
          desc: leftDesc || leftSku,
          kind: classifyProductItemKind(leftSku, leftDesc),
          sourceRow: r + 1,
        });
      }

      if (rightSku && !isSpreadsheetHeaderOrJunk(rightSku)) {
        const isFree = /\bfree\b|\bgratis\b/i.test(`${noteText} ${sheetName} ${banner.title}`);
        const resolvedBenefit =
          benefit !== null && benefit > 0
            ? benefit
            : isFree && rightPrice !== null && rightPrice > 0
            ? rightPrice
            : benefit;

        rightEntries.push({
          targetSku: rightSku,
          targetDesc: rightDesc || rightSku,
          targetPrice: rightPrice,
          benefit: resolvedBenefit,
          isFree,
          programLabel: noteText,
          noBr: rowNoBr,
          sourceRow: r + 1,
          kind: classifyProductItemKind(rightSku, rightDesc),
        });
      } else if (!leftSku && rightDesc && benefit !== null) {
        rowErrors.push({
          sheetName,
          rowNumber: r + 1,
          reason: "Target SKU bundling kosong pada baris promo",
          rawSummary: rightDesc,
        });
      }
    }

    if (rightEntries.length === 0) continue;

    // Tentukan arah pairing:
    // Jika Kiri didominasi Accessory dan Kanan didominasi Device (mis. Strap/AirPods di Kiri + Apple Watch di Kanan),
    // balikkan peran sehingga Target SKU = Accessory dan Required With Device = Device SKUs.
    const leftAccessoryCount = leftEntries.filter((x) => x.kind === "Accessory").length;
    const rightDeviceCount = rightEntries.filter((x) => x.kind === "Device").length;
    const leftIsMainlyAccessory =
      leftEntries.length > 0 && leftAccessoryCount > leftEntries.length / 2;
    const rightIsMainlyDevice =
      rightEntries.length > 0 && rightDeviceCount > rightEntries.length / 2;

    if (leftIsMainlyAccessory && rightIsMainlyDevice) {
      // Contoh: PWP AW 12 with Strap & Promo AW New 12 with airpods 4
      const reqDevices = Array.from(new Set(rightEntries.map((x) => x.targetSku)));
      const validRightBenefit = rightEntries.find((x) => (x.benefit || 0) > 0);
      const sharedBenefit = validRightBenefit?.benefit || 0;
      const sharedCode =
        rightEntries.find((x) => x.noBr)?.noBr || banner.code;

      if (sharedBenefit <= 0) {
        rowErrors.push({
          sheetName,
          rowNumber: hRowIdx + 1,
          reason: "Benefit bundling untuk kombinasi Accessory-Device kosong atau tidak valid",
          rawSummary: banner.title,
        });
        continue;
      }

      const dedupLeft = new Map<string, MatrixLeftEntry>();
      for (const l of leftEntries) {
        const k = l.sku.toUpperCase();
        if (!dedupLeft.has(k)) dedupLeft.set(k, l);
      }

      for (const l of Array.from(dedupLeft.values())) {
        convertedRows.push({
          "Kode Promo": sharedCode,
          "Nama Promo": banner.title,
          Scope: "Accessory",
          "Promo Type": "PWP",
          "Target SKU": l.sku,
          "Target Keyword": l.desc,
          "Tipe Diskon": "NOMINAL",
          "Nominal Diskon": sharedBenefit,
          "Required With Device": reqDevices.join(", "),
          Periode: banner.periodLabel || "Promo Berjalan",
          ...(banner.startDate ? { "Tanggal Mulai": banner.startDate } : {}),
          ...(banner.endDate ? { "Tanggal Berakhir": banner.endDate } : {}),
          Status: "AKTIF",
          _sourceSheet: sheetName,
          _sourceRow: l.sourceRow,
        });
      }
    } else {
      // Kanan adalah Target Promo (Accessory atau Secondary Device seperti Apple Watch), Kiri adalah Required With Device
      const reqDevices = Array.from(new Set(leftEntries.map((x) => x.sku)));
      const brCount = rightEntries.filter((x) => Boolean(x.noBr)).length;
      const useRowNoBr = brCount >= Math.max(1, Math.floor(rightEntries.length * 0.2));

      const dedupRight = new Map<string, StandardPromoTemplateRow>();
      for (const rItem of rightEntries) {
        const isValidFreeGift = rItem.isFree && (rItem.benefit === null || rItem.benefit <= 0);
        if (!isValidFreeGift && (rItem.benefit === null || rItem.benefit <= 0)) {
          rowErrors.push({
            sheetName,
            rowNumber: rItem.sourceRow,
            reason: "Benefit bundling kosong atau nominal harga tidak valid",
            rawSummary: `${rItem.targetSku} (${rItem.targetDesc || "-"})`,
          });
          continue;
        }

        const promoCode = (useRowNoBr && rItem.noBr) ? rItem.noBr : banner.code;
        const promoTitle =
          rItem.programLabel && !/^(free|disc\s+\d+%)$/i.test(rItem.programLabel)
            ? `${banner.title} - ${rItem.programLabel}`
            : banner.title;
        const scope: PromoScope = rItem.kind === "Accessory" ? "Accessory" : "Device";
        const discType: StandardPromoTemplateRow["Tipe Diskon"] = isValidFreeGift
          ? "FREE_GIFT"
          : "NOMINAL";
        const discNominal = isValidFreeGift ? 0 : (rItem.benefit || 0);
        const key = `${promoCode}::${rItem.targetSku.toUpperCase()}::${discType}::${discNominal}`;

        if (!dedupRight.has(key)) {
          dedupRight.set(key, {
            "Kode Promo": promoCode,
            "Nama Promo": promoTitle,
            Scope: scope,
            "Promo Type": "PWP",
            "Target SKU": rItem.targetSku,
            "Target Keyword": rItem.targetDesc,
            "Tipe Diskon": discType,
            "Nominal Diskon": discNominal,
            "Required With Device": reqDevices.join(", "),
            Periode: banner.periodLabel || "Promo Berjalan",
            ...(banner.startDate ? { "Tanggal Mulai": banner.startDate } : {}),
            ...(banner.endDate ? { "Tanggal Berakhir": banner.endDate } : {}),
            ...(isValidFreeGift
              ? { Keterangan: rItem.programLabel || `FREE: ${rItem.targetDesc}` }
              : {}),
            Status: "AKTIF",
            _sourceSheet: sheetName,
            _sourceRow: rItem.sourceRow,
          });
        }
      }

      convertedRows.push(...Array.from(dedupRight.values()));
    }
  }

  return {
    rows: convertedRows,
    rowErrors,
    firstHeaderRowNumber: headerRows[0] + 1,
  };
}

/**
 * Konversi sheet tabel promo flat mentah (kolom bebas berdasarkan kamus sinonim)
 * menjadi struktur Template Standar + daftar validasi per baris.
 */
function convertFlatRawPromoSheet(
  matrix: unknown[][],
  sheetName: string
): {
  rows: StandardPromoTemplateRow[];
  rowErrors: PromoConversionRowIssue[];
  headerRowNumber: number | null;
  mappedHeaders: Partial<Record<StandardPromoColumnKey, string>>;
} {
  const detected = detectFlatHeaderRow(matrix, 15);
  if (!detected) {
    return { rows: [], rowErrors: [], headerRowNumber: null, mappedHeaders: {} };
  }

  const { headerIdx, columnMap, mappedHeaders } = detected;
  const colEntries = Array.from(columnMap.entries());
  const rows: StandardPromoTemplateRow[] = [];
  const rowErrors: PromoConversionRowIssue[] = [];

  // Forward-fill state untuk kolom kelompok yang kosong di baris bawah (mis. efek merge / grouping)
  const forwardState: Partial<Record<StandardPromoColumnKey, string>> = {};
  const FORWARD_FILL_KEYS: StandardPromoColumnKey[] = [
    "code",
    "title",
    "scope",
    "promoType",
    "discountType",
    "period",
    "startDate",
    "endDate",
    "targetLob",
    "providerName",
  ];

  // Ekstrak metadata tahun dari baris kop di atas header (jika ada)
  const bannerMeta = extractMatrixBannerMetadata(matrix, headerIdx, sheetName);

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r] || [];
    const rowStrings = rawRow.map((c) => String(c ?? "").trim());

    // Skip baris sepenuhnya kosong
    if (rowStrings.every((v) => !v)) continue;

    // Abaikan baris sub-header atau total footer
    const firstNonEmpty = rowStrings.find(Boolean) || "";
    if (
      /^(total|grand\s*total|catatan|note\s*:|syarat\s*&?\s*ketentuan)/i.test(firstNonEmpty)
    ) {
      continue;
    }

    const rawByKey: Partial<Record<StandardPromoColumnKey, unknown>> = {};
    const strByKey: Partial<Record<StandardPromoColumnKey, string>> = {};

    for (const [colIdx, key] of colEntries) {
      const cellRaw = rawRow[colIdx];
      const cellStr = cellRaw === undefined || cellRaw === null ? "" : String(cellRaw).trim();
      rawByKey[key] = cellRaw;
      strByKey[key] = cellStr;
    }

    // Jika ada Kode Promo baru yang eksplisit, reset forward-fill metadata sebelumnya agar tidak bocor
    if (strByKey.code && strByKey.code !== forwardState.code) {
      forwardState.title = undefined;
      forwardState.period = undefined;
      forwardState.startDate = undefined;
      forwardState.endDate = undefined;
    }

    // Cek apakah baris ini punya konten item/promo inti (Target SKU, Target Keyword, Nominal, atau Provider)
    const hasCoreItemData = Boolean(
      strByKey.targetSku ||
        strByKey.targetKeyword ||
        strByKey.discountValue ||
        strByKey.providerName
    );
    if (!hasCoreItemData && !strByKey.title && !strByKey.code) continue;

    // Terapkan forward-fill vertikal pada kolom kelompok
    for (const fKey of FORWARD_FILL_KEYS) {
      const curVal = strByKey[fKey];
      if (curVal) {
        forwardState[fKey] = curVal;
      } else if (hasCoreItemData && forwardState[fKey]) {
        strByKey[fKey] = forwardState[fKey];
        rawByKey[fKey] = forwardState[fKey];
      }
    }

    const code = strByKey.code || bannerMeta.code || `PRM-${r + 1}`;
    const title = strByKey.title || strByKey.targetKeyword || bannerMeta.title;
    const sku = (strByKey.targetSku || "")
      .split(/[,;|]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .join(", ");
    const keyword = strByKey.targetKeyword || "";
    const providerName = strByKey.providerName || "";

    const rawScope = strByKey.scope || "";
    const rawType = strByKey.promoType || "";
    const scope = inferScopeFromText(rawScope, title, `${keyword} ${providerName}`);
    const promoType = inferPromoKind(rawType, title, scope);

    // Validasi 1: Target produk / keyword tidak boleh kosong seluruhnya
    if (!sku && !keyword && !((scope === "Provider" || scope === "VAS") && providerName)) {
      rowErrors.push({
        sheetName,
        rowNumber: r + 1,
        reason: "Target SKU & Nama/Keyword promo kosong",
        rawSummary: [code, title, strByKey.discountValue].filter(Boolean).join(" | "),
      });
      continue;
    }

    if ((sku && isSpreadsheetHeaderOrJunk(sku)) || (title && isSpreadsheetHeaderOrJunk(title))) {
      continue;
    }

    // Normalisasi & Validasi 2: Harga / Nominal Diskon
    const rawDiscType = (strByKey.discountType || "").toUpperCase();
    const rawDiscStr = strByKey.discountValue || "";
    let discountType: StandardPromoTemplateRow["Tipe Diskon"] = "NOMINAL";

    if (
      rawDiscType.includes("FREE_GIFT") ||
      rawDiscType === "FREE" ||
      rawDiscType.includes("GRATIS") ||
      rawDiscType.includes("GIFT") ||
      /^(free|gratis)\b/i.test(rawDiscStr.trim())
    ) {
      discountType = "FREE_GIFT";
    } else if (
      rawDiscType.includes("PERCENT") ||
      rawDiscType.includes("PERSEN") ||
      rawDiscStr.includes("%")
    ) {
      discountType = "PERCENT";
    } else if (rawDiscType.includes("PROMO_PRICE") || rawDiscType.includes("HARGA")) {
      discountType = "PROMO_PRICE";
    }

    let discountValue: number | null = null;
    if (discountType === "FREE_GIFT") {
      discountValue = 0;
    } else if (discountType === "PERCENT") {
      const cleanedPct = rawDiscStr.replace(/%|persen/gi, "").replace(",", ".").trim();
      const pctNum = Number(cleanedPct);
      discountValue =
        cleanedPct && Number.isFinite(pctNum) && pctNum > 0 && pctNum <= 100
          ? pctNum
          : null;
    } else {
      discountValue = normalizePromoPrice(rawByKey.discountValue);
    }

    if (
      discountValue === null ||
      ((discountType === "NOMINAL" || discountType === "PERCENT") && discountValue <= 0) ||
      (discountType === "PROMO_PRICE" && discountValue < 0)
    ) {
      rowErrors.push({
        sheetName,
        rowNumber: r + 1,
        reason: "Nominal diskon kosong atau format harga tidak valid",
        rawSummary: `${sku || keyword || title} (${rawDiscStr || "kosong"})`,
      });
      continue;
    }

    // Normalisasi & Validasi 3: Tanggal -> YYYY-MM-DD
    let startDate = "";
    let endDate = "";
    let periodLabel = "";
    let invalidDateReason = "";

    const rawStart = rawByKey.startDate;
    const rawEnd = rawByKey.endDate;
    const rawPeriod = rawByKey.period;

    if (rawStart !== undefined && String(rawStart).trim() !== "") {
      const isoStart = normalizePromoDateToIso(rawStart);
      if (!isoStart) {
        invalidDateReason = `Format Tanggal Mulai tidak valid (${String(rawStart).trim()})`;
      } else {
        startDate = isoStart;
      }
    }

    if (!invalidDateReason && rawEnd !== undefined && String(rawEnd).trim() !== "") {
      const rawEndStr = String(rawEnd).trim();
      if (/^(further|further\s*notice|ongoing|seterusnya)$/i.test(rawEndStr)) {
        endDate = "";
      } else {
        const isoEnd = normalizePromoDateToIso(rawEnd);
        if (!isoEnd) {
          invalidDateReason = `Format Tanggal Berakhir tidak valid (${rawEndStr})`;
        } else {
          endDate = isoEnd;
        }
      }
    }

    if (!invalidDateReason && rawPeriod !== undefined && String(rawPeriod).trim() !== "") {
      const parsedRange = normalizePromoPeriodRange(rawPeriod);
      if (parsedRange.isInvalid) {
        invalidDateReason = `Format Periode/Tanggal tidak valid (${String(rawPeriod).trim()})`;
      } else {
        if (!startDate) startDate = parsedRange.startDate;
        if (!endDate) endDate = parsedRange.endDate;
        periodLabel = parsedRange.periodLabel;
      }
    }

    if (invalidDateReason) {
      rowErrors.push({
        sheetName,
        rowNumber: r + 1,
        reason: invalidDateReason,
        rawSummary: `${code} - ${sku || keyword}`,
      });
      continue;
    }

    if (!periodLabel) {
      if (startDate && endDate) {
        periodLabel = startDate === endDate ? startDate : `${startDate} s/d ${endDate}`;
      } else if (startDate) {
        periodLabel = `${startDate} s/d Further Notice`;
      } else if (endDate) {
        periodLabel = `s/d ${endDate}`;
      } else {
        periodLabel = bannerMeta.periodLabel || "Promo Berjalan";
      }
    }

    const rawReqDev = strByKey.requiredWithDevice || (promoType === "PWP" ? "YA" : "");
    const reqDeviceStr = rawReqDev
      ? rawReqDev
          .split(/[,;|]/)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
          .join(", ")
      : "";
    const statusRaw = (strByKey.status || "").toUpperCase();
    const statusValue: "AKTIF" | "NONAKTIF" =
      statusRaw === "NONAKTIF" ||
      statusRaw === "INACTIVE" ||
      statusRaw === "FALSE" ||
      statusRaw === "NO" ||
      statusRaw === "0"
        ? "NONAKTIF"
        : "AKTIF";

    const minTrx = normalizePromoPrice(rawByKey.minTransaction) ?? 0;

    rows.push({
      "Kode Promo": code,
      "Nama Promo": title,
      Scope: scope,
      "Promo Type": promoType,
      "Target SKU": sku,
      "Target Keyword": keyword || title,
      "Tipe Diskon": discountType,
      "Nominal Diskon": discountValue,
      "Required With Device": reqDeviceStr,
      Periode: periodLabel,
      ...(startDate ? { "Tanggal Mulai": startDate } : {}),
      ...(endDate ? { "Tanggal Berakhir": endDate } : {}),
      ...(strByKey.targetLob ? { "Target LOB": strByKey.targetLob } : {}),
      ...(minTrx > 0 ? { "Min Transaksi": minTrx } : {}),
      ...(providerName ? { Provider: providerName } : {}),
      ...(strByKey.notes ? { Keterangan: strByKey.notes } : {}),
      Status: statusValue,
      _sourceSheet: sheetName,
      _sourceRow: r + 1,
    });
  }

  return {
    rows,
    rowErrors,
    headerRowNumber: headerIdx + 1,
    mappedHeaders,
  };
}

/**
 * Konversi matrix 2D mentah (misal dari CSV atau test) ke struktur Template Standar + laporan validasi.
 */
export function convertRawPromoMatrix(
  matrix: unknown[][],
  sheetName = "Sheet1"
): PromoConversionResult {
  // Cek 15 baris pertama untuk menentukan apakah sheet menggunakan format Matrix Bundling atau Flat Table
  let hasMatrixHeader = false;
  for (let r = 0; r < Math.min(15, matrix.length); r++) {
    if (isBundlingMatrixHeaderRow(matrix[r] || [])) {
      hasMatrixHeader = true;
      break;
    }
  }

  if (hasMatrixHeader) {
    const res = convertBundlingMatrixSheet(matrix, sheetName);
    return {
      rows: res.rows,
      rowErrors: res.rowErrors,
      sheetInfos: [
        {
          sheetName,
          layout: "BUNDLING_MATRIX",
          headerRowNumber: res.firstHeaderRowNumber,
          mappedColumns: {
            code: "No. BR",
            title: "Program / Banner",
            targetSku: "Bundling with : Article",
            targetKeyword: "Bundling with : Desc",
            discountValue: "Benefit Bundling for customer",
            requiredWithDevice: "Article (Device)",
            period: "Effective date",
          },
          validRowsCount: res.rows.length,
          invalidRowsCount: res.rowErrors.length,
        },
      ],
      mappedColumnCount: 7,
      totalRowsScanned: matrix.length,
      isRawConverted: true,
    };
  }

  const flat = convertFlatRawPromoSheet(matrix, sheetName);
  const mappedKeys = Object.keys(flat.mappedHeaders) as StandardPromoColumnKey[];
  const isAlreadyStandard =
    flat.headerRowNumber === 1 &&
    flat.mappedHeaders.code === STANDARD_PROMO_COLUMNS.code &&
    flat.mappedHeaders.targetSku === STANDARD_PROMO_COLUMNS.targetSku &&
    flat.mappedHeaders.discountValue === STANDARD_PROMO_COLUMNS.discountValue;

  return {
    rows: flat.rows,
    rowErrors: flat.rowErrors,
    sheetInfos: [
      {
        sheetName,
        layout: flat.headerRowNumber ? "STANDARD_OR_RAW_FLAT" : "SKIPPED",
        headerRowNumber: flat.headerRowNumber,
        mappedColumns: flat.mappedHeaders,
        validRowsCount: flat.rows.length,
        invalidRowsCount: flat.rowErrors.length,
      },
    ],
    mappedColumnCount: mappedKeys.length,
    totalRowsScanned: matrix.length,
    isRawConverted: !isAlreadyStandard,
  };
}

/**
 * Konversi workbook SheetJS (.xlsx / .xls) lengkap (multi-sheet atau single-sheet)
 * menjadi struktur Template Standar + laporan validasi baris per sheet.
 */
export function convertRawPromoWorkbook(workbook: XLSX.WorkBook): PromoConversionResult {
  const allRows: StandardPromoTemplateRow[] = [];
  const allErrors: PromoConversionRowIssue[] = [];
  const sheetInfos: PromoSheetDetectionInfo[] = [];
  let maxMappedCols = 0;
  let totalScanned = 0;
  let anyRawConverted = false;

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;
    const expandedMatrix = expandWorksheetMerges(ws);
    if (expandedMatrix.length === 0) continue;

    const sheetRes = convertRawPromoMatrix(expandedMatrix, sheetName);
    allRows.push(...sheetRes.rows);
    allErrors.push(...sheetRes.rowErrors);
    sheetInfos.push(...sheetRes.sheetInfos);
    maxMappedCols = Math.max(maxMappedCols, sheetRes.mappedColumnCount);
    totalScanned += sheetRes.totalRowsScanned;
    if (sheetRes.isRawConverted || workbook.SheetNames.length > 1) {
      anyRawConverted = true;
    }
  }

  return {
    rows: allRows,
    rowErrors: allErrors,
    sheetInfos,
    mappedColumnCount: maxMappedCols,
    totalRowsScanned: totalScanned,
    isRawConverted: anyRawConverted,
  };
}

/**
 * Ekspor array baris hasil konversi menjadi workbook Excel (.xlsx) berformat Template Standar Website
 * (sheet "Promo Berjalan", 9 kolom inti A1:I1).
 */
export function buildStandardPromoWorkbook(
  rows: StandardPromoTemplateRow[]
): XLSX.WorkBook {
  const sheetRows = rows.map((row) => ({
    [STANDARD_PROMO_COLUMNS.code]: row["Kode Promo"] ?? "",
    [STANDARD_PROMO_COLUMNS.title]: row["Nama Promo"] ?? "",
    [STANDARD_PROMO_COLUMNS.scope]: row.Scope ?? "Accessory",
    [STANDARD_PROMO_COLUMNS.promoType]: row["Promo Type"] ?? "PWP",
    [STANDARD_PROMO_COLUMNS.targetSku]: row["Target SKU"] ?? "",
    [STANDARD_PROMO_COLUMNS.targetKeyword]: row["Target Keyword"] ?? "",
    [STANDARD_PROMO_COLUMNS.discountType]: row["Tipe Diskon"] ?? "NOMINAL",
    [STANDARD_PROMO_COLUMNS.discountValue]: Number(row["Nominal Diskon"] || 0),
    [STANDARD_PROMO_COLUMNS.requiredWithDevice]: row["Required With Device"] ?? "",
  }));

  const ws = XLSX.utils.json_to_sheet(sheetRows, {
    header: [...STANDARD_PROMO_CORE_HEADERS],
  });
  ws["!cols"] = [
    { wch: 14 },
    { wch: 40 },
    { wch: 12 },
    { wch: 12 },
    { wch: 18 },
    { wch: 36 },
    { wch: 14 },
    { wch: 16 },
    { wch: 48 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, STANDARD_PROMO_SHEET_NAME);
  return wb;
}

/**
 * Konversi ActivePromoRule[] yang sedang aktif menjadi baris-baris Template Standar Excel (9 kolom).
 */
export function activePromosToStandardRows(
  promos: ActivePromoRule[]
): StandardPromoTemplateRow[] {
  const out: StandardPromoTemplateRow[] = [];
  for (const rule of promos || []) {
    const tipeDiskon: StandardPromoTemplateRow["Tipe Diskon"] =
      rule.discountType === "FIXED" ? "NOMINAL" : rule.discountType;
    const reqDev =
      rule.requiredDeviceSkus && rule.requiredDeviceSkus.length > 0
        ? rule.requiredDeviceSkus.join(", ")
        : rule.requiredWithDevice
        ? "YA"
        : "TIDAK";

    const skus = rule.targetSkus && rule.targetSkus.length > 0 ? rule.targetSkus : [""];
    const keywords = rule.targetKeywords || [];

    skus.forEach((sku, idx) => {
      out.push({
        "Kode Promo": rule.code,
        "Nama Promo": rule.title,
        Scope: rule.scope,
        "Promo Type": rule.promoType,
        "Target SKU": sku,
        "Target Keyword": keywords[idx] || keywords[0] || rule.title,
        "Tipe Diskon": tipeDiskon,
        "Nominal Diskon": rule.discountValue,
        "Required With Device": reqDev,
        Periode: rule.periodLabel,
        ...(rule.startDate ? { "Tanggal Mulai": rule.startDate } : {}),
        ...(rule.endDate ? { "Tanggal Berakhir": rule.endDate } : {}),
        Status: rule.isActive ? "AKTIF" : "NONAKTIF",
      });
    });
  }
  return out;
}

/**
 * Ekspor array baris hasil konversi menjadi string CSV berformat 9 kolom inti.
 */
export function formatConvertedPromoCsv(rows: StandardPromoTemplateRow[]): string {
  const headers = [
    "Kode Promo",
    "Nama Promo",
    "Scope",
    "Promo Type",
    "Target SKU",
    "Target Keyword",
    "Tipe Diskon",
    "Nominal Diskon",
    "Required With Device",
  ] as const;

  const escapeCsvCell = (val: unknown) => {
    const s = String(val ?? "");
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return lines.join("\n");
}


