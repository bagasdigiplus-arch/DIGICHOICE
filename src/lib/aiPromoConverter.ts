// src/lib/aiPromoConverter.ts
import * as XLSX from "xlsx";
import { STANDARD_PROMO_COLUMNS } from "@/config/promoColumnSynonyms";
import type { PromoKind, PromoScope } from "@/types/ascg";
import {
  normalizePromoDateToIso,
  normalizePromoPrice,
  type PromoConversionResult,
  type PromoConversionRowIssue,
  type StandardPromoTemplateRow,
} from "@/lib/promoImportConverter";

export const DEFAULT_AI_PROMO_BATCH_SIZE = 125;

export interface RawAiSheetRow {
  rowNumber: number; // 1-based Excel row number
  cells: string[]; // preserves empty cells ("") for table/merged alignment
}

export interface RawAiPromoSheetInput {
  sheetName: string;
  totalRows: number;
  maxCols: number;
  mergedRanges: string[];
  rows: RawAiSheetRow[];
}

export interface AiPromoBatchPayload {
  batchIndex: number;
  totalBatches: number;
  sheetName: string;
  mergedRanges: string[];
  headerContextRows: RawAiSheetRow[];
  carryOverRows: RawAiSheetRow[];
  dataRows: RawAiSheetRow[];
}

export interface AiConvertedPromoItem {
  kodePromo: string;
  namaPromo: string;
  scope: PromoScope;
  promoType: PromoKind;
  targetSku: string;
  targetKeyword: string;
  tipeDiskon: "NOMINAL" | "PERCENTAGE" | "PERCENT" | "PROMO_PRICE" | "FREE_GIFT";
  nilaiDiskon: number;
  requiredWithDevice: string;
  periodeMulai: string;
  periodeSelesai: string;
  targetLob?: string;
  minTransaksi?: number;
  provider?: string;
  keterangan?: string;
  sourceRowNumber?: number;
}

export interface AiPromoBatchResponse {
  ok: boolean;
  items?: AiConvertedPromoItem[];
  issues?: Array<{ rowNumber: number; reason: string; rawSummary?: string }>;
  error?: string;
  code?: string;
}

function encodeA1Cell(r: number, c: number): string {
  return XLSX.utils.encode_cell({ r, c });
}

function scoreHeaderRowCandidate(cells: string[]): number {
  const tokens = cells.map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (tokens.length < 2) return 0;

  const keywords = [
    "article",
    "sku",
    "desc",
    "description",
    "nama",
    "produk",
    "promo",
    "program",
    "benefit",
    "diskon",
    "potongan",
    "harga",
    "price",
    "no. br",
    "no br",
    "kode",
    "scope",
    "bundling",
    "periode",
    "tanggal",
    "start",
    "end",
    "required",
  ];

  let hits = 0;
  for (const t of tokens) {
    if (keywords.some((kw) => t.includes(kw))) hits++;
  }
  return hits;
}

/**
 * Baca seluruh sheet pada workbook SheetJS menjadi array baris mentah (2D),
 * mempertahankan sel kosong ("") di antara kolom yang terpakai agar struktur tabel
 * dan merged cells tetap terlihat oleh Gemini AI.
 */
export function extractRawSheetsForAi(
  workbook: XLSX.WorkBook
): RawAiPromoSheetInput[] {
  const sheets: RawAiPromoSheetInput[] = [];

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;

    // Gunakan raw: false agar angka persentase ("50%"), harga terformat, dan tanggal teks
    // tetap terbaca persis sebagaimana tampil di Excel, sambil menjaga defval: ""
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      raw: false,
    });

    let maxCols = 0;
    for (const row of rawMatrix) {
      if (!Array.isArray(row)) continue;
      for (let c = row.length - 1; c >= 0; c--) {
        if (String(row[c] ?? "").trim() !== "") {
          if (c + 1 > maxCols) maxCols = c + 1;
          break;
        }
      }
    }

    if (maxCols === 0) continue;

    // Potong baris kosong beruntun di paling bawah sheet
    let lastNonEmptyIdx = -1;
    for (let r = rawMatrix.length - 1; r >= 0; r--) {
      const row = rawMatrix[r] || [];
      if (row.slice(0, maxCols).some((v) => String(v ?? "").trim() !== "")) {
        lastNonEmptyIdx = r;
        break;
      }
    }
    if (lastNonEmptyIdx < 0) continue;

    const rows: RawAiSheetRow[] = [];
    for (let r = 0; r <= lastNonEmptyIdx; r++) {
      const src = rawMatrix[r] || [];
      const cells = Array.from({ length: maxCols }, (_, c) =>
        String(src[c] ?? "")
          .replace(/\r?\n/g, " ")
          .replace(/\s+/g, " ")
          .trim()
      );
      // Pertahankan seluruh baris non-kosong; pertahankan posisi kolom kosong antar-kolom
      if (cells.some((v) => v !== "")) {
        rows.push({
          rowNumber: r + 1,
          cells,
        });
      }
    }

    if (rows.length === 0) continue;

    const mergedRanges = (ws["!merges"] || [])
      .slice(0, 80)
      .map(
        (m) => `${encodeA1Cell(m.s.r, m.s.c)}:${encodeA1Cell(m.e.r, m.e.c)}`
      );

    sheets.push({
      sheetName,
      totalRows: rows.length,
      maxCols,
      mergedRanges,
      rows,
    });
  }

  return sheets;
}

/**
 * Bagi sheet mentah menjadi batch 120–150 baris per request.
 * Setiap batch menyertakan baris kop/header utama dan baris induk terdekat (carry-over)
 * agar sel yang ter-merge lintas batas batch tetap mewarisi metadata promo dengan sempurna.
 */
export function buildAiPromoBatches(
  sheets: RawAiPromoSheetInput[],
  batchSize = DEFAULT_AI_PROMO_BATCH_SIZE
): AiPromoBatchPayload[] {
  const clampedSize = Math.max(20, Math.min(150, Math.round(batchSize)));
  const rawBatches: Omit<AiPromoBatchPayload, "totalBatches">[] = [];

  for (const sheet of sheets) {
    if (sheet.rows.length === 0) continue;

    // Deteksi batas akhir blok header/judul di 18 baris awal
    const topSlice = sheet.rows.slice(0, 18);
    let bestHeaderPos = -1;
    let bestScore = 0;
    topSlice.forEach((row, idx) => {
      const score = scoreHeaderRowCandidate(row.cells);
      if (score >= bestScore && score >= 2) {
        bestScore = score;
        bestHeaderPos = idx;
      }
    });

    // Jika baris tepat setelah bestHeaderPos terlihat seperti sub-header (Cash / Cicilan / Article)
    let headerEndIdx = bestHeaderPos >= 0 ? bestHeaderPos + 1 : Math.min(4, sheet.rows.length);
    if (
      bestHeaderPos >= 0 &&
      bestHeaderPos + 1 < sheet.rows.length &&
      sheet.rows[bestHeaderPos + 1].cells.some((c) =>
        /^(cash|cicilan|article|desc|retail price|unit price)$/i.test(c.trim())
      )
    ) {
      headerEndIdx = bestHeaderPos + 2;
    }

    const headerContextRows = sheet.rows.slice(0, headerEndIdx);
    const bodyRows = sheet.rows.slice(headerEndIdx);

    // Jika setelah header masih ada data, chunk bodyRows; kalau file sangat pendek tanpa header jelas, proses semua baris
    const targetDataRows = bodyRows.length > 0 ? bodyRows : sheet.rows;

    for (let offset = 0; offset < targetDataRows.length; offset += clampedSize) {
      const chunk = targetDataRows.slice(offset, offset + clampedSize);
      const carryOverRows =
        offset > 0
          ? targetDataRows.slice(Math.max(0, offset - 5), offset)
          : [];

      rawBatches.push({
        batchIndex: rawBatches.length + 1,
        sheetName: sheet.sheetName,
        mergedRanges: sheet.mergedRanges,
        headerContextRows,
        carryOverRows,
        dataRows: chunk,
      });
    }
  }

  const totalBatches = rawBatches.length;
  return rawBatches.map((b, idx) => ({
    ...b,
    batchIndex: idx + 1,
    totalBatches,
  }));
}

function normalizeAiScope(raw: unknown, title: string, keyword: string): PromoScope {
  const s = String(raw ?? "").trim().toUpperCase();
  if (s === "PROVIDER") return "Provider";
  if (s === "DEVICE") return "Device";
  if (s === "ACCESSORY" || s === "ACCESSORIES" || s === "AKSESORIS") return "Accessory";

  const combined = `${s} ${title} ${keyword}`.toUpperCase();
  if (/\b(BANK|BNPL|PAYLATER|CICILAN|KREDIVO|INDODANA)\b/.test(combined)) {
    return "Provider";
  }
  if (
    /\b(CASE|CASING|STRAP|BAND|PENCIL|ADAPTER|CHARGER|CABLE|PROTECTOR|GLASS|AIRPODS|KORA|PANZER|ZAGG|UNIQ)\b/.test(
      combined
    )
  ) {
    return "Accessory";
  }
  return "Device";
}

function normalizeAiPromoType(raw: unknown, title: string, scope: PromoScope): PromoKind {
  const s = String(raw ?? "").trim().toUpperCase();
  if (s === "PWP" || title.toUpperCase().includes("PWP")) return "PWP";
  if (s === "CASHBACK") return "CASHBACK";
  if (s === "CICILAN_0" || s.includes("CICILAN")) return "CICILAN_0";
  if (s === "BUNDLE" || s.includes("BUNDL")) return "BUNDLE";
  if (scope === "Provider") return "CASHBACK";
  return "DISCOUNT";
}

/**
 * Konversi hasil JSON dari Gemini AI menjadi StandardPromoTemplateRow[]
 * beserta daftar validasi baris yang 100% kompatibel dengan DataUploadModal,
 * buildStandardPromoWorkbook, dan parseActivePromoObjects.
 */
export function normalizeAiConvertedOutput(params: {
  batchResults: Array<{
    sheetName: string;
    items: AiConvertedPromoItem[];
    issues?: Array<{ rowNumber: number; reason: string; rawSummary?: string }>;
  }>;
  totalRowsScanned: number;
}): PromoConversionResult {
  const rows: StandardPromoTemplateRow[] = [];
  const rowErrors: PromoConversionRowIssue[] = [];
  const dedupKeys = new Set<string>();
  const sheetCounts = new Map<string, { valid: number; invalid: number }>();

  for (const batch of params.batchResults) {
    const counts = sheetCounts.get(batch.sheetName) || { valid: 0, invalid: 0 };

    for (const issue of batch.issues || []) {
      counts.invalid++;
      rowErrors.push({
        sheetName: batch.sheetName,
        rowNumber: Number(issue.rowNumber || 0) || 1,
        reason: issue.reason || "Baris tidak dapat dibaca",
        rawSummary: issue.rawSummary,
      });
    }

    for (const item of batch.items || []) {
      const targetSku = String(item.targetSku || "").trim();
      const targetKeyword = String(item.targetKeyword || "").trim();
      const title = String(item.namaPromo || "").trim() || targetKeyword || targetSku;
      const code = String(item.kodePromo || "").trim() || `AI-${rows.length + 1}`;
      const scope = normalizeAiScope(item.scope, title, `${targetKeyword} ${item.provider || ""}`);
      const promoType = normalizeAiPromoType(item.promoType, title, scope);
      const sourceRow = Number(item.sourceRowNumber || 0) || undefined;

      if (!targetSku && !targetKeyword && scope !== "Provider") {
        counts.invalid++;
        rowErrors.push({
          sheetName: batch.sheetName,
          rowNumber: sourceRow || 1,
          reason: "Target SKU & Target Keyword kosong pada hasil ekstraksi AI",
          rawSummary: `${code} | ${title}`,
        });
        continue;
      }

      const rawType = String(item.tipeDiskon || "").trim().toUpperCase();
      let tipeDiskon: StandardPromoTemplateRow["Tipe Diskon"] = "NOMINAL";
      if (
        rawType === "FREE_GIFT" ||
        rawType.includes("FREE") ||
        rawType.includes("GRATIS") ||
        rawType.includes("GIFT")
      ) {
        tipeDiskon = "FREE_GIFT";
      } else if (rawType === "PERCENTAGE" || rawType === "PERCENT" || rawType.includes("PERSEN")) {
        tipeDiskon = "PERCENTAGE";
      } else if (rawType === "PROMO_PRICE" || rawType.includes("HARGA")) {
        tipeDiskon = "PROMO_PRICE";
      }

      const parsedVal =
        typeof item.nilaiDiskon === "number" && Number.isFinite(item.nilaiDiskon)
          ? item.nilaiDiskon
          : normalizePromoPrice(item.nilaiDiskon);

      let nominalDiskon = 0;
      if (tipeDiskon === "FREE_GIFT") {
        nominalDiskon = 0;
      } else if (tipeDiskon === "PERCENTAGE") {
        const pct = parsedVal !== null ? Number(parsedVal) : 0;
        if (pct <= 0 || pct > 100) {
          counts.invalid++;
          rowErrors.push({
            sheetName: batch.sheetName,
            rowNumber: sourceRow || 1,
            reason: `Persentase diskon tidak valid (${String(item.nilaiDiskon)})`,
            rawSummary: `${code} | ${targetSku || targetKeyword}`,
          });
          continue;
        }
        nominalDiskon = pct;
      } else {
        if (parsedVal === null || parsedVal < 0 || (tipeDiskon === "NOMINAL" && parsedVal <= 0)) {
          counts.invalid++;
          rowErrors.push({
            sheetName: batch.sheetName,
            rowNumber: sourceRow || 1,
            reason: "Nilai diskon nominal tidak valid atau kosong",
            rawSummary: `${code} | ${targetSku || targetKeyword}`,
          });
          continue;
        }
        nominalDiskon = Math.round(parsedVal);
      }

      const startIso = item.periodeMulai
        ? normalizePromoDateToIso(item.periodeMulai) || ""
        : "";
      const endIso = item.periodeSelesai
        ? normalizePromoDateToIso(item.periodeSelesai) || ""
        : "";
      const periodLabel =
        startIso && endIso
          ? startIso === endIso
            ? startIso
            : `${startIso} s/d ${endIso}`
          : startIso
          ? `${startIso} s/d Further Notice`
          : endIso
          ? `s/d ${endIso}`
          : "Promo Berjalan";

      const reqDev =
        String(item.requiredWithDevice || "").trim() ||
        (promoType === "PWP" ? "YA" : "TIDAK");
      const keterangan =
        String(item.keterangan || "").trim() ||
        (tipeDiskon === "FREE_GIFT" ? `FREE GIFT: ${title}` : "");

      const dedupKey = `${code.toUpperCase()}::${scope}::${promoType}::${targetSku.toUpperCase()}::${targetKeyword.toUpperCase()}::${tipeDiskon}::${nominalDiskon}::${reqDev.toUpperCase()}`;
      if (dedupKeys.has(dedupKey)) continue;
      dedupKeys.add(dedupKey);

      counts.valid++;
      rows.push({
        [STANDARD_PROMO_COLUMNS.code]: code,
        [STANDARD_PROMO_COLUMNS.title]: title,
        Scope: scope,
        [STANDARD_PROMO_COLUMNS.promoType]: promoType,
        [STANDARD_PROMO_COLUMNS.targetSku]: targetSku,
        [STANDARD_PROMO_COLUMNS.targetKeyword]: targetKeyword || title,
        [STANDARD_PROMO_COLUMNS.discountType]: tipeDiskon,
        [STANDARD_PROMO_COLUMNS.discountValue]: nominalDiskon,
        [STANDARD_PROMO_COLUMNS.requiredWithDevice]: reqDev,
        Periode: periodLabel,
        ...(startIso ? { [STANDARD_PROMO_COLUMNS.startDate]: startIso } : {}),
        ...(endIso ? { [STANDARD_PROMO_COLUMNS.endDate]: endIso } : {}),
        ...(item.targetLob ? { [STANDARD_PROMO_COLUMNS.targetLob]: item.targetLob } : {}),
        ...(item.minTransaksi && item.minTransaksi > 0
          ? { [STANDARD_PROMO_COLUMNS.minTransaction]: Math.round(item.minTransaksi) }
          : {}),
        ...(item.provider ? { [STANDARD_PROMO_COLUMNS.providerName]: item.provider } : {}),
        ...(keterangan ? { [STANDARD_PROMO_COLUMNS.notes]: keterangan } : {}),
        Status: "AKTIF",
        _sourceSheet: batch.sheetName,
        ...(sourceRow ? { _sourceRow: sourceRow } : {}),
      } as StandardPromoTemplateRow);
    }

    sheetCounts.set(batch.sheetName, counts);
  }

  return {
    rows,
    rowErrors,
    sheetInfos: Array.from(sheetCounts.entries()).map(([sheetName, counts]) => ({
      sheetName,
      layout: "STANDARD_OR_RAW_FLAT",
      headerRowNumber: 1,
      mappedColumns: {
        code: "Kode Promo (AI)",
        title: "Nama Promo (AI)",
        scope: "Scope (AI)",
        promoType: "Type (AI)",
        targetSku: "Target SKU (AI)",
        targetKeyword: "Target Keyword (AI)",
        discountType: "Tipe Diskon (AI)",
        discountValue: "Nilai Diskon (AI)",
        requiredWithDevice: "Required With Device (AI)",
      },
      validRowsCount: counts.valid,
      invalidRowsCount: counts.invalid,
    })),
    mappedColumnCount: 9,
    totalRowsScanned: params.totalRowsScanned,
    isRawConverted: true,
  };
}
