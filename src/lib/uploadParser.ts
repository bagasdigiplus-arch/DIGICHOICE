import type {
  AccessoryItem,
  ActivePromoRule,
  AppleLobCategory,
  BankPromo,
  BnplProvider,
  CartItem,
  MasterDevice,
  MasterVasItem,
  PromoKind,
  PromoScope,
  QoalaTier,
  SegmenTarget,
  SohItem,
  TradeInDevice,
} from "@/types/ascg";
import { getSkuLookupCandidates, normalizeSkuKey } from "./storeOperations";
import { inferVasCategoryAndDuration } from "./dataNormalizer";
import { deduplicateActivePromos } from "./promoEngine";
import { normalizeAppleLob } from "./deviceCatalogRules";
import { formatDeviceDisplayName } from "./barcodeDropdownFormat";
import { DEFAULT_QOALA_TIERS, isSpreadsheetHeaderOrJunk } from "@/utils/csvParser";
import { formatRupiah } from "@/utils/formatters";
import { buildBnplProgramId, resolveBnplAdminMeta } from "./bnplCascade";
import {
  convertRawPromoMatrix,
  isBundlingMatrixHeaderRow,
  normalizePromoDateToIso,
  type PromoConversionResult,
  type PromoConversionRowIssue,
  type PromoSheetDetectionInfo,
  type StandardPromoTemplateRow,
} from "./promoImportConverter";
import { PROMO_COLUMN_SYNONYMS } from "@/config/promoColumnSynonyms";

export type UploadDatasetType =
  | "ALL_SHEETS"
  | "DEVICES"
  | "ACCESSORIES"
  | "MASTER_VAS"
  | "QOALA"
  | "PROMO_CC"
  | "BNPL"
  | "TRADE_IN"
  | "SOH"
  | "PROMO"
  | "PROMO_VAS";

export type UploadUpdateMode = "merge" | "replace";

export interface UploadChangeSample {
  id: string;
  name: string;
  oldPrice?: number;
  newPrice: number;
  kind?: "updated" | "new";
}

export interface ParsedWorkbookBundle {
  devices?: MasterDevice[];
  accessories?: AccessoryItem[];
  masterVas?: MasterVasItem[];
  qoala?: QoalaTier[];
  bankPromos?: BankPromo[];
  bnpl?: BnplProvider[];
  tradeIn?: TradeInDevice[];
  sohItems?: SohItem[];
  activePromos?: ActivePromoRule[];
}

export interface ParseResultSummary {
  matchedCount: number;
  priceChangedCount: number;
  newCount: number;
  totalParsed: number;
  details: string[];
  sampleChanges: UploadChangeSample[];
  promoConversion?: PromoConversionResult;
}

export function cleanUploadNum(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? Math.round(val) : 0;
  if (val === null || val === undefined) return 0;
  let s = String(val).trim();
  if (!s || s === "-" || s.startsWith("#")) return 0;
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }
  s = s.replace(/rp|idr/gi, "").replace(/\s+/g, "").replace(/,-$/, "");
  if (/^-?\d+(\.\d{1,2})?$/.test(s)) {
    return Math.round(Number(s)) || 0;
  }
  if (/^-?\d+(,\d{1,2})?$/.test(s)) {
    return Math.round(Number(s.replace(",", "."))) || 0;
  }
  s = s.replace(/[.,]00$/, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    return Number(s.replace(/\./g, "")) || 0;
  }
  if (/^\d{1,3}(,\d{3})+$/.test(s)) {
    return Number(s.replace(/,/g, "")) || 0;
  }
  const digits = s.replace(/[^0-9-]/g, "");
  const num = Number(digits);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

// Stock is an integer quantity, never a monetary parser. Blank, malformed,
 // negative and fractional quantities must not be silently coerced to zero.
export function parseStockQty(value:unknown):number|null {
  if(typeof value==="number")return Number.isSafeInteger(value)&&value>=0?value:null;
  if(typeof value!=="string")return null;
  const raw=value.trim();
  if(!raw||!/^\d+(?:[.,]0{1,2})?$/.test(raw))return null;
  const qty=Number(raw.replace(",","."));
  return Number.isSafeInteger(qty)&&qty>=0?qty:null;
}

const normalizeHeaderKey = (k: string): string =>
  k.toLowerCase().replace(/[^a-z0-9]+/g, "");

function buildNormalizedRowIndex(row: Record<string, unknown>): Map<string, unknown> {
  const m = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    const nk = normalizeHeaderKey(k);
    if (nk && !m.has(nk)) {
      m.set(nk, v);
    }
  }
  return m;
}

function pickCol(
  row: Record<string, unknown>,
  normIdx: Map<string, unknown>,
  ...aliases: string[]
): unknown {
  for (const alias of aliases) {
    if (
      row[alias] !== undefined &&
      row[alias] !== null &&
      String(row[alias]).trim() !== ""
    ) {
      return row[alias];
    }
    const val = normIdx.get(normalizeHeaderKey(alias));
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return undefined;
}

function pickColStr(
  row: Record<string, unknown>,
  normIdx: Map<string, unknown>,
  ...aliases: string[]
): string {
  const val = pickCol(row, normIdx, ...aliases);
  return val === undefined || val === null ? "" : String(val).trim();
}

function isPlaceholderCell(val: string): boolean {
  const s = String(val || "").trim();
  return !s || /^(-+|—+|n\/?a|#n\/?a|null|undefined)$/i.test(s);
}

function pickMeaningfulStr(
  row: Record<string, unknown>,
  normIdx: Map<string, unknown>,
  ...aliases: string[]
): string {
  for (const alias of aliases) {
    const val = pickColStr(row, normIdx, alias);
    if (!isPlaceholderCell(val)) return val;
  }
  return "";
}

function resolveKeyFromAliasMaps(
  rawSku: string,
  exactMap: Map<string, unknown>,
  aliasMap: Map<string, string>
): string {
  const exactKey = normalizeSkuKey(rawSku);
  if (!exactKey) return "";
  if (exactMap.has(exactKey)) return exactKey;
  for (const cand of getSkuLookupCandidates(rawSku)) {
    const hit = aliasMap.get(cand);
    if (hit) return hit;
  }
  return exactKey;
}

function pickColPositiveNum(
  row: Record<string, unknown>,
  normIdx: Map<string, unknown>,
  ...aliases: string[]
): number {
  for (const alias of aliases) {
    const raw =
      row[alias] !== undefined && row[alias] !== null && String(row[alias]).trim() !== ""
        ? row[alias]
        : normIdx.get(normalizeHeaderKey(alias));
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      const parsed = cleanUploadNum(raw);
      if (parsed > 0) return parsed;
    }
  }
  return 0;
}

function formatVariantChangeName(baseName: string, extras: Array<string | undefined>): string {
  const base = String(baseName || "").trim();
  const baseUpper = base.toUpperCase();
  const suffixParts = extras
    .map((x) => String(x || "").trim())
    .filter((x) => x && x !== "-" && !baseUpper.includes(x.toUpperCase()));
  return suffixParts.length > 0 ? `${base} (${suffixParts.join(" · ")})` : base;
}

export function detectLob(rawCat: string, model: string): AppleLobCategory {
  const resolved = normalizeAppleLob(rawCat, model);
  if (resolved !== "Other") return resolved;
  const combined = `${rawCat} ${model}`.toUpperCase();
  if (combined.includes("WATCH")) return "Apple Watch";
  if (combined.includes("MAC")) return "MacBook";
  if (combined.includes("IPAD")) return "iPad";
  if (combined.includes("IPHONE") || combined.includes("SMARTPHONE")) return "iPhone";
  return "AirPods";
}

export function detectSegmen(lob: AppleLobCategory, text: string): SegmenTarget {
  const u = text.toUpperCase();
  if (lob === "Apple Watch" || lob === "AirPods") return "Ecosystem";
  if (
    u.includes("PRO") ||
    u.includes("MAX") ||
    u.includes("ULTRA") ||
    u.includes("STUDIO")
  ) {
    return "Pro/Flagship";
  }
  return "Base/Entry";
}

export function extractStorage(text: string): string {
  const m = text.match(
    /\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB|4TB|8TB|38MM|40MM|41MM|42MM|44MM|45MM|46MM|49MM)\b/i
  );
  return m ? m[1].toUpperCase() : "-";
}

const HEADER_DETECT_KEYWORDS = [
  "sku / article code",
  "nama produk lengkap",
  "sap article",
  "sap_article",
  "sap description",
  "sapdescription",
  "article mapemall",
  "reference srp",
  "current srp cash",
  "repricing cash",
  "infinite article",
  "article code",
  "kode sku",
  "device_id",
  "acc_id",
  "model_varian",
  "nama_produk",
  "qoala description",
  "harga unit gadget",
  "tier_id",
  "kode_tier",
  "premi_12_bln",
  "promo id",
  "provider partner",
  "bank_id",
  "bnpl_id",
  "nama_bank",
  "nama_provider",
  "tradein id",
  "tradein_id",
  "brand tipe lama",
  "metode pembayaran",
  "kategori payment",
  "tipe_device_lama",
  "harga_grade_a",
  "harga normal",
  "harga promo",
  "harga jual",
  "normal price",
  "promotion price",
  "stock on hand",
  "on hand",
  "on_hand",
  "available qty",
  "qty soh",
  "kode promo",
  "nama promo",
  "promo type",
  "target sku",
  "target keyword",
  "tipe diskon",
  "nama layanan vas",
  "kategori vas",
  "provider / brand",
  "tipe layanan & kuota",
  "durasi / tenor kontrak",
  "tier harga vas",
  "benefit & cakupan layanan",
  "rekomendasi bundling store",
];

const STOCK_POSITION_GROUP_RE = /^(DEVICES|ACCESSORIES|DEMO|SUPPORTING)$/i;
const SKU_DESC_SLASH_RE = /^([A-Za-z0-9][A-Za-z0-9./_\- ]{1,38}?)\s+\/\s+(.+)$/;

function isStockPositionReportMatrix(rawMatrix: unknown[][], bestKeywordScore: number): boolean {
  let hasReportBanner = false;
  let stockDataRowHits = 0;

  for (let i = 0; i < Math.min(30, rawMatrix.length); i++) {
    const row = rawMatrix[i] || [];
    const textCells = row.map((c) => String(c ?? "").trim()).filter(Boolean);
    if (textCells.length === 0) continue;

    const joined = textCells.join(" ");
    if (/stock\s*position\s*report/i.test(joined) || /^store\s*:?$/i.test(textCells[0] || "")) {
      hasReportBanner = true;
    }

    const slashCell = row.find((c) => SKU_DESC_SLASH_RE.test(String(c ?? "").trim()));
    const hasGroupCell = row.some((c) => STOCK_POSITION_GROUP_RE.test(String(c ?? "").trim()));
    if (slashCell && hasGroupCell) {
      stockDataRowHits += 1;
    }
  }

  if (hasReportBanner && stockDataRowHits >= 1) return true;
  if (bestKeywordScore < 2 && stockDataRowHits >= 2) return true;
  return false;
}

function stockPositionMatrixToObjects(rawMatrix: unknown[][]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];

  for (let r = 0; r < rawMatrix.length; r++) {
    const rowArr = rawMatrix[r] || [];
    if (
      rowArr.every(
        (cell) => cell === null || cell === undefined || String(cell).trim() === ""
      )
    ) {
      continue;
    }

    const firstCell = String(rowArr[0] ?? "").trim();
    const rowJoined = rowArr.map((c) => String(c ?? "").trim()).filter(Boolean).join(" ");

    if (
      /^(store|user|date|time|report\s*title)\s*:?$/i.test(firstCell) ||
      /stock\s*position\s*report/i.test(rowJoined) ||
      /grand\s*total\s*for\s*stock/i.test(rowJoined) ||
      /average\s*selling\s*price/i.test(rowJoined)
    ) {
      continue;
    }

    // Locate "<SKU> / <Product Name>" cell (col 4 in standard ETP export; fallback scan if spacer columns exist)
    const c4Raw = String(rowArr[4] ?? "").trim();
    let slashIdx = SKU_DESC_SLASH_RE.test(c4Raw) ? 4 : -1;
    if (slashIdx === -1) {
      slashIdx = rowArr.findIndex((c) => SKU_DESC_SLASH_RE.test(String(c ?? "").trim()));
    }
    if (slashIdx === -1) continue;

    const skuDescRaw = String(rowArr[slashIdx] ?? "").trim();
    const match = skuDescRaw.match(SKU_DESC_SLASH_RE);
    if (!match) continue;

    const sku = match[1].trim();
    const productName = match[2].trim();
    if (!sku || !productName) continue;

    let brand = "";
    let division = "";
    let stockGroup = "";
    let subCategory = "";
    let barcode = "";
    let unitPrice = 0;
    let onHandQty:unknown = undefined;
    let location = "";

    if (slashIdx === 4 && rowArr.length >= 8) {
      brand = String(rowArr[0] ?? "").trim();
      division = String(rowArr[1] ?? "").trim();
      stockGroup = String(rowArr[2] ?? "").trim();
      subCategory = String(rowArr[3] ?? "").trim();
      barcode = String(rowArr[5] ?? "").trim();
      unitPrice = cleanUploadNum(rowArr[6]);
      onHandQty = rowArr[7];
      location = String(rowArr[9] ?? "").trim();
    } else {
      const leftCells = rowArr
        .slice(0, slashIdx)
        .map((c) => String(c ?? "").trim())
        .filter(Boolean);
      const rightCells = rowArr
        .slice(slashIdx + 1)
        .map((c) => String(c ?? "").trim())
        .filter(Boolean);

      brand = leftCells[0] || "";
      division = leftCells[1] || "";
      stockGroup =
        leftCells.find((c) => STOCK_POSITION_GROUP_RE.test(c)) ||
        leftCells[2] ||
        "";
      subCategory = leftCells[leftCells.length - 1] || "";
      if (subCategory === stockGroup) subCategory = "";

      if (rightCells.length >= 3) {
        const lastCell = rightCells[rightCells.length - 1] || "";
        const hasLocSuffix = /^L\d{2,4}$/i.test(lastCell) || /^[A-Z]\d{2,4}$/i.test(lastCell);
        if (hasLocSuffix) {
          location = lastCell;
        }
        const numericPool = (hasLocSuffix ? rightCells.slice(0, -1) : rightCells);
        if (numericPool.length >= 4) {
          barcode = numericPool[0] || "";
          unitPrice = cleanUploadNum(numericPool[1]);
          onHandQty = numericPool[2];
        } else if (numericPool.length === 3) {
          unitPrice = cleanUploadNum(numericPool[0]);
          onHandQty = numericPool[1];
        } else if (numericPool.length >= 2) {
          unitPrice = cleanUploadNum(numericPool[0]);
          onHandQty = numericPool[1];
        }
      }
    }

    const groupUpper = stockGroup.toUpperCase();
    const itemTypeHint =
      groupUpper === "DEVICES"
        ? "Device"
        : groupUpper === "ACCESSORIES"
        ? "Accessory"
        : stockGroup;

    rows.push({
      "SKU / Article Code": sku,
      "Nama Produk Lengkap": productName,
      "On Hand": onHandQty,
      "Brand / Merek": brand,
      "Kategori / LOB": subCategory || stockGroup,
      "Item Type": itemTypeHint,
      "Unit Price": unitPrice,
      Barcode: barcode,
      Location: location,
      _StockGroup: stockGroup,
      _Division: division,
      _ReportSource: "STOCK_POSITION_REPORT",
    });
  }

  return rows;
}

export function matrixToObjects(rawMatrix: unknown[][]): Record<string, unknown>[] {
  if (!Array.isArray(rawMatrix) || rawMatrix.length === 0) return [];
  let headerIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < Math.min(20, rawMatrix.length); i++) {
    const row = rawMatrix[i] || [];
    const cells = row.map((c) => String(c || "").trim().toLowerCase()).filter(Boolean);
    if (cells.length < 2) continue;

    let score = 0;
    for (const kw of HEADER_DETECT_KEYWORDS) {
      if (cells.some((c) => c === kw || c.includes(kw))) {
        score += 1;
      }
    }

    if (score >= 2 && score > bestScore) {
      bestScore = score;
      headerIdx = i;
      break;
    }
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  if (isStockPositionReportMatrix(rawMatrix, bestScore)) {
    const stockRows = stockPositionMatrixToObjects(rawMatrix);
    if (stockRows.length > 0) return stockRows;
  }

  const headers = (rawMatrix[headerIdx] || []).map((h, idx) =>
    h ? String(h).trim().replace(/\s+/g, " ") : `col_${idx}`
  );

  const rows: Record<string, unknown>[] = [];
  for (let r = headerIdx + 1; r < rawMatrix.length; r++) {
    const rowArr = rawMatrix[r] || [];
    if (
      rowArr.every(
        (cell) => cell === null || cell === undefined || String(cell).trim() === ""
      )
    ) {
      continue;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = rowArr[cIdx];
    });
    rows.push(obj);
  }
  return rows;
}

export function isPromoAuditSheetName(name: string): boolean {
  const n = String(name || "").trim().toLowerCase();
  return (
    /^(ringkasan|ringkasan\s+sumber|summary|audit|catatan|panduan|petunjuk|readme|notes)$/i.test(
      n
    ) || /\bringkasan\s+sumber\b/i.test(n)
  );
}

export function selectTargetPromoSheets<
  T extends { name: string; rows?: Record<string, unknown>[]; rawMatrix?: unknown[][] },
>(sheets: T[]): T[] {
  if (!Array.isArray(sheets) || sheets.length === 0) return [];
  const nonAudit = sheets.filter((s) => !isPromoAuditSheetName(s.name));
  const pool = nonAudit.length > 0 ? nonAudit : [sheets[0]];
  const promoBerjalan = pool.find((s) => /promo\s*berjalan/i.test(s.name));
  if (promoBerjalan) {
    return [promoBerjalan];
  }
  const firstRowKeys = Object.keys(pool[0]?.rows?.[0] || {}).map((k) =>
    k.trim().toLowerCase()
  );
  if (
    pool.length > 1 &&
    firstRowKeys.some(
      (k) => k === "kode promo" || k === "target sku" || k === "nominal diskon"
    )
  ) {
    return [pool[0]];
  }
  return pool;
}

export function detectSheetDatasetType(
  sheetName: string,
  rows: Record<string, unknown>[],
  rawMatrix?: unknown[][]
): Exclude<UploadDatasetType, "ALL_SHEETS" | "PROMO_CC" | "BNPL" | "PROMO_VAS"> | "PROMO_CC_BNPL" | null {
  if (isPromoAuditSheetName(sheetName)) return null;
  const n = sheetName.toLowerCase();

  // 1. Cek berdasarkan nama sheet terlebih dahulu jika eksplisit
  if (/\bsoh\b|stock\s*on\s*hand|stock\s*position|stok\s*toko|ready\s*stock/i.test(n)) return "SOH";
  if (/promo\s*berjalan|promo\s*toko|promo\s*pwp|promo\s*unit|promo\s*aksesoris|promo\s*vas|\bpwp\b/i.test(n)) {
    return "PROMO";
  }
  if (/qoala|proteksi/i.test(n)) return "QOALA";
  if (/trade[\s_-]?in|laku6|lak6/i.test(n)) return "TRADE_IN";
  if (/promo\s*cc|bnpl|paylater|bank/i.test(n)) return "PROMO_CC_BNPL";
  if (/\b(?:master|price\s*list)\s*vas\b|value\s*added|\bvas\b/i.test(n) && !/promo/i.test(n)) {
    return "MASTER_VAS";
  }
  if (/price\s*list\s*accessories|master\s*accessories|accessor|aksesoris/i.test(n)) {
    return "ACCESSORIES";
  }
  if (/price\s*list\s*apple\s*device|price\s*list\s*device|master\s*devices?|apple\s*device|\bdevices?\b/i.test(n)) {
    return "DEVICES";
  }

  // 1b. Cek struktur Matrix Bundling mentah pada rawMatrix (15 baris pertama)
  if (Array.isArray(rawMatrix) && rawMatrix.length > 0) {
    for (let r = 0; r < Math.min(15, rawMatrix.length); r++) {
      if (isBundlingMatrixHeaderRow(rawMatrix[r] || [])) {
        return "PROMO";
      }
    }
  }

  // 2. Fallback cerdas: cek header kolom dari isi sheet/CSV (penting untuk single CSV atau Excel "Sheet1")
  const sampleRow = rows[0];
  if (!sampleRow) return null;
  if (sampleRow._ReportSource === "STOCK_POSITION_REPORT") {
    return "SOH";
  }
  const headerKeys = Object.keys(sampleRow).map((k) => normalizeHeaderKey(k));
  const hasAny = (...candidates: string[]) =>
    candidates.some((c) => headerKeys.includes(normalizeHeaderKey(c)));

  if (
    hasAny(
      "Scope",
      "Promo Scope",
      "Target SKU",
      "Target Keyword",
      "Promo Type",
      "Tipe Promo",
      "Kode Promo",
      "Nama Promo",
      "Required With Device",
      "Wajib Device",
      "Tipe Diskon",
      "Nominal Diskon",
      "Benefit Bundling for customer",
      "No. BR",
      "No.BR"
    )
  ) {
    return "PROMO";
  }

  if (
    hasAny(
      "On Hand",
      "OnHand",
      "On_Hand",
      "Stock On Hand",
      "SOH",
      "Qty SOH",
      "Available Qty",
      "Stok Toko",
      "Stock"
    ) &&
    !hasAny("Harga Normal (SRP)", "Harga Jual Aktif", "Reference SRP", "Normal Price")
  ) {
    return "SOH";
  }

  if (
    hasAny(
      "QOALA Description",
      "Harga Unit Gadget",
      "Kode_Tier",
      "Premi_12_Bln",
      "Premi_24_Bln",
      "SKU_ETP",
      "12 Months",
      "24 Months"
    )
  ) {
    return "QOALA";
  }

  if (
    hasAny(
      "TradeIn ID",
      "TradeIn_ID",
      "Tipe_Device_Lama",
      "Brand Tipe Lama",
      "Estimasi Harga Grade A",
      "Estimasi Harga Grade B",
      "Estimasi Harga Grade C",
      "Harga_Grade_A",
      "Harga Grade A",
      "TopUp Subsidi Store",
      "Bonus_TopUp"
    )
  ) {
    return "TRADE_IN";
  }

  if (
    hasAny(
      "Promo ID",
      "Provider Partner",
      "Bank_ID",
      "Nama_Bank",
      "BNPL_ID",
      "Nama_Provider",
      "Metode Pembayaran",
      "Kategori Payment",
      "Suku Bunga Pct",
      "Bunga_Bulanan_Pct"
    )
  ) {
    return "PROMO_CC_BNPL";
  }

  if (
    hasAny(
      "Nama Layanan VAS",
      "Kategori VAS",
      "Tipe Layanan & Kuota",
      "Durasi / Tenor Kontrak",
      "Tier Harga VAS",
      "Benefit & Cakupan Layanan",
      "Rekomendasi Bundling Store",
      "Keterangan Promo & BR"
    )
  ) {
    return "MASTER_VAS";
  }

  if (
    hasAny(
      "Acc_ID",
      "Accessory_ID",
      "Kategori Aksesoris",
      "Kategori_Aksesoris",
      "Tier_Casing",
      "Tier Harga",
      "Brand / Merek",
      "Repricing Cash",
      "Reference SRP",
      "Current SRP Cash",
      "Harga_Normal",
      "Harga_Promo"
    )
  ) {
    const textSample = rows
      .slice(0, 10)
      .map((r) => Object.values(r).join(" "))
      .join(" ")
      .toUpperCase();
    if (
      /\bQOALA\b|\bKLA(?:BRONZE|SILVER|GOLD|EMERALD|DIAMOND|PLATINUM|TITANIUM|VVIP|ELITE|DUO|ACCY)\b/.test(
        textSample
      )
    ) {
      return "QOALA";
    }
    if (
      /\b(NETFLIX|SPOTIFY|HALO\+|TELKOMSEL|INDOSAT|IM3|APPLE ONE|ICLOUD|PAKET DATA)\b/.test(
        textSample
      )
    ) {
      return "MASTER_VAS";
    }
    return "ACCESSORIES";
  }

  if (
    hasAny(
      "Device_ID",
      "Model_Varian",
      "MSRP_Normal",
      "Harga_SRP_Promo",
      "Layar & Refresh Rate",
      "Chipset & AI",
      "Kategori / LOB",
      "SKU / Article Code",
      "SAP Article",
      "SAP_Article",
      "Nama Produk Lengkap",
      "SAPDescription",
      "SAP Description",
      "Normal Price",
      "Promotion Price",
      "Harga Normal",
      "Harga Promo",
      "Harga Jual Aktif",
      "SRP",
      "SKU"
    )
  ) {
    // Jika kolom generik (mis. SKU + Nama Produk + Harga), cek beberapa baris awal
    const textSample = rows
      .slice(0, 10)
      .map((r) => Object.values(r).join(" "))
      .join(" ")
      .toUpperCase();
    if (
      /\bQOALA\b|\bKLA(?:BRONZE|SILVER|GOLD|EMERALD|DIAMOND|PLATINUM|TITANIUM|VVIP|ELITE|DUO|ACCY)\b/.test(
        textSample
      )
    ) {
      return "QOALA";
    }
    if (
      /\b(NETFLIX|SPOTIFY|HALO\+|TELKOMSEL|INDOSAT|IM3|APPLE ONE|ICLOUD|PAKET DATA)\b/.test(
        textSample
      )
    ) {
      return "MASTER_VAS";
    }
    if (
      /\b(CASE|CASING|TEMPERED|GLASS|STRAP|ADAPTER|CHARGER|CABLE|SLEEVE|PROTECTOR)\b/.test(
        textSample
      ) &&
      !/\b(IPHONE 1[4-9]|MACBOOK|IPAD (PRO|AIR|MINI)|APPLE WATCH)\b/.test(textSample)
    ) {
      return "ACCESSORIES";
    }
    return "DEVICES";
  }

  return null;
}

export function parseDeviceObjects(
  rows: Record<string, unknown>[],
  existingDevices: MasterDevice[],
  updateMode: UploadUpdateMode = "merge"
): {
  list: MasterDevice[];
  matchedCount: number;
  priceChangedCount: number;
  newCount: number;
  changes: UploadChangeSample[];
} {
  const existingMap = new Map<string, MasterDevice>();
  const existingAliasMap = new Map<string, string>();
  const existingByDevId = new Map<string, string>();
  existingDevices.forEach((d) => {
    if (
      !d ||
      isSpreadsheetHeaderOrJunk(d.SAP_Article) ||
      isSpreadsheetHeaderOrJunk(d.Model_Varian) ||
      (d.MSRP_Normal <= 0 && d.Harga_SRP_Promo <= 0)
    ) {
      return;
    }
    const primaryKey = normalizeSkuKey(d.SAP_Article || d.Device_ID);
    if (!primaryKey) return;
    existingMap.set(primaryKey, { ...d });
    for (const cand of getSkuLookupCandidates(d.SAP_Article)) {
      if (!existingAliasMap.has(cand)) existingAliasMap.set(cand, primaryKey);
    }
    if (d.Barcode_EAN && /[A-Z]/i.test(d.Barcode_EAN)) {
      for (const cand of getSkuLookupCandidates(d.Barcode_EAN)) {
        if (!existingAliasMap.has(cand)) existingAliasMap.set(cand, primaryKey);
      }
    }
    const idKey = normalizeSkuKey(d.Device_ID);
    if (idKey && !existingByDevId.has(idKey)) {
      existingByDevId.set(idKey, primaryKey);
    }
  });

  const targetMap =
    updateMode === "replace" ? new Map<string, MasterDevice>() : new Map(existingMap);

  let matchedCount = 0;
  let priceChangedCount = 0;
  let newCount = 0;
  const updatedChanges: UploadChangeSample[] = [];
  const addedChanges: UploadChangeSample[] = [];

  rows.forEach((r, idx) => {
    const ni = buildNormalizedRowIndex(r);
    const sap = pickColStr(
      r,
      ni,
      "SKU / Article Code",
      "SAP Article",
      "SAP_Article",
      "Infinite Article",
      "Article Code",
      "Kode SKU",
      "SKU"
    );
    const devId = pickColStr(r, ni, "Device_ID", "ID");
    const desc = pickColStr(
      r,
      ni,
      "Nama Produk Lengkap",
      "SAPDescription",
      "SAP Description",
      "Model_Varian",
      "Model Varian",
      "Nama Produk",
      "Model",
      "Description"
    );

    if (!sap && !devId) return;
    if (
      isSpreadsheetHeaderOrJunk(sap) ||
      (desc && isSpreadsheetHeaderOrJunk(desc))
    ) {
      return;
    }

    const normalPrice = pickColPositiveNum(
      r,
      ni,
      "Harga Normal (SRP)",
      "Normal Price",
      "Reference SRP",
      "MSRP_Normal",
      "Harga Normal",
      "MSRP",
      "SRP"
    );
    const promoRaw = pickColPositiveNum(
      r,
      ni,
      "Harga Jual Aktif",
      "Promotion Price",
      "Repricing Cash",
      "Current SRP Cash",
      "Harga_SRP_Promo",
      "Harga Promo",
      "Harga Jual",
      "Selling Price",
      "Promo Price",
      "Promo"
    );

    // Abaikan baris judul grup tanpa harga seperti "Macbook Air 2021", "MBA M2 15", "MBA M4 2025"
    if (normalPrice <= 0 && promoRaw <= 0) {
      return;
    }
    if (sap && /\s/.test(sap) && !/^[A-Z0-9]{4,}[\/-][A-Z0-9]+$/i.test(sap)) {
      return;
    }

    const sapKey = resolveKeyFromAliasMaps(sap, existingMap, existingAliasMap);
    const devIdKey = normalizeSkuKey(devId);
    const lookupKey =
      sapKey ||
      (devIdKey ? existingByDevId.get(devIdKey) || devIdKey : "");
    if (!lookupKey) return;

    const existing = existingMap.get(lookupKey) || targetMap.get(lookupKey);

    const promoPrice = promoRaw || normalPrice || existing?.Harga_SRP_Promo || 0;
    const resolvedNormal =
      normalPrice ||
      (existing?.MSRP_Normal && existing.MSRP_Normal >= promoPrice
        ? existing.MSRP_Normal
        : promoPrice);

    if (resolvedNormal <= 0 && promoPrice <= 0) return;

    const rawCat = pickMeaningfulStr(r, ni, "Kategori / LOB", "Category", "Kategori", "LOB");
    const modelName = existing?.Model_Varian || desc || sap;
    const lob = existing?.Kategori || detectLob(rawCat, desc || modelName);
    const segmen = existing?.Segmen_Target || detectSegmen(lob, desc || modelName);
    const storage =
      pickMeaningfulStr(r, ni, "Kapasitas / Ukuran", "Storage", "Kapasitas") ||
      (existing?.Storage && existing.Storage !== "-" ? existing.Storage : "") ||
      extractStorage(desc || modelName);
    const warna =
      pickMeaningfulStr(r, ni, "Warna / Finish", "Warna", "Color") ||
      existing?.Warna ||
      undefined;

    const rawUpc = pickMeaningfulStr(r, ni, "S/N / UPC", "UPC", "EAN");
    const nominalDiskonRaw = cleanUploadNum(pickCol(r, ni, "Nominal Diskon", "Nominal_Diskon"));
    const finalNormal = resolvedNormal || promoPrice;
    const finalPromo = promoPrice || finalNormal;
    const finalDiskon =
      nominalDiskonRaw > 0 ? nominalDiskonRaw : Math.max(0, finalNormal - finalPromo);

    const uploadedRemarks = pickMeaningfulStr(
      r,
      ni,
      "Periode & Kode Promo",
      "Periode_Promo",
      "Remarks",
      "Keterangan Promo"
    );

    const record: MasterDevice = {
      Device_ID:
        existing?.Device_ID ||
        devId ||
        `MD-DEV-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: existing?.SAP_Article || sap || devId,
      Barcode_EAN:
        pickMeaningfulStr(r, ni, "Clean SKU / MPN", "Barcode_EAN", "UPC", "EAN") ||
        existing?.Barcode_EAN ||
        sap.replace(/\//g, "-"),
      ...(rawUpc || existing?.UPC ? { UPC: rawUpc || existing?.UPC } : {}),
      Kategori: lob,
      Seri_Keluarga:
        pickMeaningfulStr(r, ni, "Model Series", "Seri_Keluarga") ||
        existing?.Seri_Keluarga ||
        modelName,
      Model_Varian: desc && !existing?.Model_Varian ? desc : modelName,
      Segmen_Target: segmen,
      Storage: storage || "-",
      ...(warna ? { Warna: warna } : {}),
      MSRP_Normal: finalNormal,
      Harga_SRP_Promo: finalPromo,
      Nominal_Diskon: finalDiskon,
      Periode_Promo: uploadedRemarks || existing?.Periode_Promo || undefined,
      Status_SKU:
        pickMeaningfulStr(r, ni, "Status SKU", "Status_SKU", "EOL Status", "Status") ||
        existing?.Status_SKU ||
        "Active",
      Tahun_Rilis:
        pickMeaningfulStr(r, ni, "Tahun Rilis", "Tahun_Rilis") ||
        existing?.Tahun_Rilis ||
        undefined,
      Casing_Compatibility_Tier:
        pickMeaningfulStr(r, ni, "Casing_Compatibility_Tier", "Casing Tier") ||
        existing?.Casing_Compatibility_Tier ||
        (segmen === "Pro/Flagship" ? "Pro Series" : "Base Series"),
      Layar_Refresh_Rate:
        pickMeaningfulStr(r, ni, "Layar & Refresh Rate", "Layar_Refresh_Rate") ||
        (existing?.Layar_Refresh_Rate && existing.Layar_Refresh_Rate !== "-"
          ? existing.Layar_Refresh_Rate
          : "-"),
      Chipset_AI:
        pickMeaningfulStr(r, ni, "Chipset & AI", "Chipset_AI") ||
        (existing?.Chipset_AI && existing.Chipset_AI !== "-"
          ? existing.Chipset_AI
          : "-"),
      Kamera_Utama:
        pickMeaningfulStr(r, ni, "Kamera Utama", "Kamera_Utama") ||
        (existing?.Kamera_Utama && existing.Kamera_Utama !== "-"
          ? existing.Kamera_Utama
          : "-"),
      Baterai_Port:
        pickMeaningfulStr(r, ni, "Baterai & Port", "Baterai_Port") ||
        (existing?.Baterai_Port && existing.Baterai_Port !== "-"
          ? existing.Baterai_Port
          : "-"),
      Material:
        pickMeaningfulStr(r, ni, "Material") ||
        (existing?.Material && existing.Material !== "-" ? existing.Material : "-"),
      Key_Selling_Points:
        pickMeaningfulStr(r, ni, "Key Selling Points", "Key_Selling_Points") ||
        existing?.Key_Selling_Points ||
        undefined,
      Rekomendasi_Bundling:
        pickMeaningfulStr(r, ni, "Rekomendasi Bundling", "Rekomendasi_Bundling") ||
        existing?.Rekomendasi_Bundling ||
        undefined,
      ...(uploadedRemarks || existing?.Remarks
        ? { Remarks: uploadedRemarks || existing?.Remarks }
        : {}),
    };

    const displaySampleName = formatVariantChangeName(record.Model_Varian, [
      record.Storage,
      record.Warna,
    ]);

    if (existing) {
      matchedCount++;
      if (
        existing.Harga_SRP_Promo !== record.Harga_SRP_Promo ||
        existing.MSRP_Normal !== record.MSRP_Normal
      ) {
        priceChangedCount++;
        updatedChanges.push({
          id: record.SAP_Article,
          name: displaySampleName,
          oldPrice: existing.Harga_SRP_Promo,
          newPrice: record.Harga_SRP_Promo,
          kind: "updated",
        });
      }
    } else {
      newCount++;
      addedChanges.push({
        id: record.SAP_Article,
        name: displaySampleName,
        newPrice: record.Harga_SRP_Promo,
        kind: "new",
      });
    }

    targetMap.set(lookupKey, record);
  });

  const list = Array.from(targetMap.values());
  const changes = [...updatedChanges, ...addedChanges].slice(0, 20);
  if (changes.length === 0 && list.length > 0) {
    list.slice(-5).forEach((d) =>
      changes.push({
        id: d.SAP_Article,
        name: formatVariantChangeName(d.Model_Varian, [d.Storage, d.Warna]),
        newPrice: d.Harga_SRP_Promo,
      })
    );
  }

  return { list, matchedCount, priceChangedCount, newCount, changes };
}

export function parseMasterVasObjects(
  rows: Record<string, unknown>[],
  existingVas: MasterVasItem[] = [],
  updateMode: UploadUpdateMode = "merge"
): {
  list: MasterVasItem[];
  matchedCount: number;
  priceChangedCount: number;
  newCount: number;
  changes: UploadChangeSample[];
} {
  const existingMap = new Map<string, MasterVasItem>();
  const existingAliasMap = new Map<string, string>();
  (Array.isArray(existingVas) ? existingVas : []).forEach((v) => {
    if (!v || isSpreadsheetHeaderOrJunk(v.sku) || isSpreadsheetHeaderOrJunk(v.namaLayananVas)) {
      return;
    }
    const key = normalizeSkuKey(v.sku || v.namaLayananVas);
    if (!key) return;
    existingMap.set(key, { ...v });
    for (const cand of getSkuLookupCandidates(v.sku)) {
      if (!existingAliasMap.has(cand)) existingAliasMap.set(cand, key);
    }
  });

  const targetMap =
    updateMode === "replace" ? new Map<string, MasterVasItem>() : new Map(existingMap);

  let matchedCount = 0;
  let priceChangedCount = 0;
  let newCount = 0;
  const updatedChanges: UploadChangeSample[] = [];
  const addedChanges: UploadChangeSample[] = [];

  rows.forEach((r, idx) => {
    const ni = buildNormalizedRowIndex(r);
    const rawSku = pickColStr(
      r,
      ni,
      "SKU / Article Code",
      "SKU_Article_Code",
      "SAP Article",
      "SAP_Article",
      "SKU",
      "Article Code"
    );
    const sku = rawSku
      .replace(/^MASTER\s+VAS[\s\S]*?(?=SKU\s*\/\s*Article\s*Code)/i, "")
      .replace(/^SKU\s*\/\s*Article\s*Code\s*/i, "")
      .trim();
    const nama = pickColStr(
      r,
      ni,
      "Nama Layanan VAS",
      "Nama_Layanan_VAS",
      "SAP Description",
      "SAPDescription",
      "Nama Produk",
      "Nama Layanan"
    );
    if ((!sku && !nama) || isSpreadsheetHeaderOrJunk(sku) || (nama && isSpreadsheetHeaderOrJunk(nama))) {
      return;
    }
    if (/^(MASTER\s+VAS|KATEGORI\s+VAS|SKEMA\s+LAYANAN)/i.test(`${sku} ${nama}`)) {
      return;
    }

    const normalRaw = pickColPositiveNum(
      r,
      ni,
      "Harga Normal (SRP)",
      "Harga_Normal_SRP",
      "Reference SRP",
      "Normal Price",
      "SRP",
      "Harga Normal"
    );
    const aktifRaw = pickColPositiveNum(
      r,
      ni,
      "Harga Jual Aktif",
      "Harga_Jual_Aktif",
      "Repricing Cash",
      "Current SRP Cash",
      "Promotion Price",
      "Bundling Promo",
      "Harga Jual",
      "Harga Aktif"
    );
    const lookupKey =
      resolveKeyFromAliasMaps(sku, existingMap, existingAliasMap) ||
      normalizeSkuKey(sku || nama);
    if (!lookupKey) return;
    const existing = existingMap.get(lookupKey) || targetMap.get(lookupKey);

    const hargaAktif = aktifRaw || normalRaw || existing?.hargaJualAktif || 0;
    const hargaNormal =
      normalRaw ||
      (existing?.hargaNormal && existing.hargaNormal >= hargaAktif
        ? existing.hargaNormal
        : hargaAktif);
    if (hargaNormal <= 0 && hargaAktif <= 0) {
      return;
    }

    const diskonRaw = cleanUploadNum(pickCol(r, ni, "Nominal Diskon", "Nominal_Diskon"));
    const nominalDiskon = diskonRaw || Math.max(0, hargaNormal - hargaAktif);
    const provider =
      pickMeaningfulStr(r, ni, "Provider / Brand", "Provider_Brand", "Brand", "Provider") ||
      (existing?.provider && existing.provider !== "-" ? existing.provider : "-");
    const explicitKategori = pickMeaningfulStr(r, ni, "Kategori VAS", "Kategori_VAS", "Kategori");
    const explicitDurasi = pickMeaningfulStr(
      r,
      ni,
      "Durasi / Tenor Kontrak",
      "Durasi_Tenor_Kontrak",
      "Durasi",
      "Tenor"
    );
    const resolvedNama = nama || existing?.namaLayananVas || sku;
    const inferred = inferVasCategoryAndDuration({
      sku: sku || existing?.sku,
      nama: resolvedNama,
      provider,
      explicitKategori:
        explicitKategori ||
        (existing?.kategoriVas && existing.kategoriVas !== "VAS" ? existing.kategoriVas : ""),
      explicitDurasi:
        explicitDurasi ||
        (existing?.durasiTenor && existing.durasiTenor !== "-" ? existing.durasiTenor : ""),
    });

    const record: MasterVasItem = {
      sku: existing?.sku || sku || `VAS-${idx + 1}`,
      articleMapemall:
        pickMeaningfulStr(r, ni, "Article Mapemall", "Article_Mapemall") ||
        existing?.articleMapemall ||
        sku ||
        "-",
      provider,
      kategoriVas: inferred.kategoriVas,
      namaLayananVas: existing?.namaLayananVas || nama || sku,
      tipeLayananKuota:
        pickMeaningfulStr(r, ni, "Tipe Layanan & Kuota", "Tipe_Layanan_Kuota", "Tipe Layanan") ||
        existing?.tipeLayananKuota ||
        "-",
      durasiTenor: inferred.durasiTenor,
      kompatibilitasDevice:
        pickMeaningfulStr(r, ni, "Kompatibilitas Device", "Kompatibilitas_Device", "Kompatibilitas") ||
        existing?.kompatibilitasDevice ||
        "Universal Apple",
      hargaNormal: hargaNormal || hargaAktif,
      hargaJualAktif: hargaAktif || hargaNormal,
      nominalDiskon: nominalDiskon,
      keteranganPromoBr:
        pickMeaningfulStr(
          r,
          ni,
          "Keterangan Promo & BR",
          "Keterangan_Promo_BR",
          "Keterangan Promo",
          "Bundling Promo",
          "BR",
          "Remarks"
        ) ||
        existing?.keteranganPromoBr ||
        "-",
      statusLayanan:
        pickMeaningfulStr(r, ni, "Status Layanan", "Status_Layanan", "Status") ||
        existing?.statusLayanan ||
        "Active",
      tierHargaVas:
        pickMeaningfulStr(r, ni, "Tier Harga VAS", "Tier_Harga_VAS", "Tier Harga") ||
        existing?.tierHargaVas ||
        "-",
      benefitCakupan:
        pickMeaningfulStr(r, ni, "Benefit & Cakupan Layanan", "Benefit_Cakupan_Layanan", "Benefit") ||
        existing?.benefitCakupan ||
        "-",
      rekomendasiBundling:
        pickMeaningfulStr(r, ni, "Rekomendasi Bundling Store", "Rekomendasi_Bundling_Store", "Rekomendasi Bundling") ||
        existing?.rekomendasiBundling ||
        "-",
    };

    if (existing) {
      matchedCount++;
      if (
        existing.hargaJualAktif !== record.hargaJualAktif ||
        existing.hargaNormal !== record.hargaNormal
      ) {
        priceChangedCount++;
        updatedChanges.push({
          id: record.sku,
          name: formatVariantChangeName(record.namaLayananVas, [record.provider, record.durasiTenor]),
          oldPrice: existing.hargaJualAktif,
          newPrice: record.hargaJualAktif,
          kind: "updated",
        });
      }
    } else {
      newCount++;
      addedChanges.push({
        id: record.sku,
        name: formatVariantChangeName(record.namaLayananVas, [record.provider, record.durasiTenor]),
        newPrice: record.hargaJualAktif,
        kind: "new",
      });
    }

    targetMap.set(lookupKey, record);
  });

  const list = Array.from(targetMap.values());
  const changes = [...updatedChanges, ...addedChanges].slice(0, 20);
  if (changes.length === 0 && list.length > 0) {
    list.slice(-5).forEach((v) =>
      changes.push({
        id: v.sku,
        name: v.namaLayananVas,
        newPrice: v.hargaJualAktif,
      })
    );
  }

  return { list, matchedCount, priceChangedCount, newCount, changes };
}

export function parseAccessoryObjects(
  rows: Record<string, unknown>[],
  existingAccessories: AccessoryItem[],
  updateMode: UploadUpdateMode = "merge"
): {
  list: AccessoryItem[];
  matchedCount: number;
  priceChangedCount: number;
  newCount: number;
  changes: UploadChangeSample[];
} {
  const existingMap = new Map<string, AccessoryItem>();
  const existingAliasMap = new Map<string, string>();
  const existingByAccId = new Map<string, string>();
  existingAccessories.forEach((a) => {
    if (
      !a ||
      isSpreadsheetHeaderOrJunk(a.SAP_Article) ||
      isSpreadsheetHeaderOrJunk(a.Nama_Produk) ||
      (a.Harga_Normal <= 0 && a.Harga_Promo <= 0)
    ) {
      return;
    }
    const key = normalizeSkuKey(a.SAP_Article || a.Acc_ID);
    if (!key) return;
    existingMap.set(key, { ...a });
    for (const cand of getSkuLookupCandidates(a.SAP_Article)) {
      if (!existingAliasMap.has(cand)) existingAliasMap.set(cand, key);
    }
    const idKey = normalizeSkuKey(a.Acc_ID);
    if (idKey && !existingByAccId.has(idKey)) {
      existingByAccId.set(idKey, key);
    }
  });

  const targetMap =
    updateMode === "replace" ? new Map<string, AccessoryItem>() : new Map(existingMap);

  let matchedCount = 0;
  let priceChangedCount = 0;
  let newCount = 0;
  const updatedChanges: UploadChangeSample[] = [];
  const addedChanges: UploadChangeSample[] = [];

  rows.forEach((r, idx) => {
    const ni = buildNormalizedRowIndex(r);
    const sap = pickColStr(
      r,
      ni,
      "SKU / Article Code",
      "SAP Article",
      "SAP_Article",
      "Article Code",
      "Kode SKU",
      "SKU"
    );
    const accId = pickColStr(r, ni, "Acc_ID", "Accessory_ID", "ID");
    const desc = pickColStr(
      r,
      ni,
      "Nama Produk Lengkap",
      "SAP Description",
      "SAPDescription",
      "Nama_Produk",
      "Nama Produk",
      "Accessory_Name"
    );

    if (!sap && !accId) return;
    if (
      isSpreadsheetHeaderOrJunk(sap) ||
      (desc && isSpreadsheetHeaderOrJunk(desc))
    ) {
      return;
    }

    const msrp = pickColPositiveNum(
      r,
      ni,
      "Harga Normal (SRP)",
      "Reference SRP",
      "Normal Price",
      "Harga_Normal",
      "Harga Normal",
      "Harga_MSRP",
      "MSRP",
      "SRP"
    );
    const promoRaw = pickColPositiveNum(
      r,
      ni,
      "Harga Jual Aktif",
      "Repricing Cash",
      "Current SRP Cash",
      "Promotion Price",
      "Harga_Promo",
      "Harga Promo",
      "Harga_Jual_Promo",
      "Harga Jual",
      "Promo Price",
      "Promo"
    );

    if (msrp <= 0 && promoRaw <= 0) {
      return;
    }
    if (sap && /\s/.test(sap) && !/^[A-Z0-9]{4,}[\/-][A-Z0-9]+$/i.test(sap)) {
      return;
    }

    const sapKey = resolveKeyFromAliasMaps(sap, existingMap, existingAliasMap);
    const accIdKey = normalizeSkuKey(accId);
    const lookupKey =
      sapKey ||
      (accIdKey ? existingByAccId.get(accIdKey) || accIdKey : "");
    if (!lookupKey) return;

    const existing = existingMap.get(lookupKey) || targetMap.get(lookupKey);

    const promo = promoRaw || msrp || existing?.Harga_Promo || 0;
    const resolvedNormal =
      msrp ||
      (existing?.Harga_Normal && existing.Harga_Normal >= promo
        ? existing.Harga_Normal
        : promo);

    if (resolvedNormal <= 0 && promo <= 0) return;

    const incomingBrand = pickMeaningfulStr(r, ni, "Brand / Merek", "Brand", "Merek");
    const brand =
      incomingBrand ||
      (existing?.Merek && existing.Merek !== "-" ? existing.Merek : "") ||
      "APPLE";
    const incomingCategory = pickMeaningfulStr(
      r,
      ni,
      "Kategori Aksesoris",
      "Category",
      "Kategori_Aksesoris",
      "Kategori"
    );
    const isGenericIncomingCategory =
      !incomingCategory ||
      /^(accessories|aksesoris|aksesoris lainnya)$/i.test(incomingCategory);
    const existingSpecificCategory =
      existing?.Kategori_Aksesoris &&
      existing.Kategori_Aksesoris !== "-" &&
      !/^(accessories|aksesoris|aksesoris lainnya)$/i.test(existing.Kategori_Aksesoris)
        ? existing.Kategori_Aksesoris
        : "";
    const category =
      (!isGenericIncomingCategory ? incomingCategory : "") ||
      existingSpecificCategory ||
      incomingCategory ||
      "Aksesoris";
    const tier =
      pickMeaningfulStr(r, ni, "Tier Harga", "Tier_Casing", "Tier") ||
      existing?.Tier_Casing ||
      (promo <= 550000
        ? "Entry / Value Tier"
        : promo <= 900000
        ? "Mid Protection Tier"
        : "Premium / Original Tier");

    const bestCol = pickMeaningfulStr(r, ni, "Label_Best_Seller", "Badge").toUpperCase();
    const resolvedBestSeller: AccessoryItem["Label_Best_Seller"] = bestCol
      ? bestCol.includes("BEST")
        ? "BEST SELLER"
        : existing?.Label_Best_Seller || "Regular"
      : existing?.Label_Best_Seller || "Regular";

    const rawSn = pickMeaningfulStr(r, ni, "S/N", "Serial Number", "Serial_Number", "SN");
    const finalNormal = resolvedNormal || promo;
    const finalPromo = promo || finalNormal;
    const diskonRaw = cleanUploadNum(pickCol(r, ni, "Nominal Diskon", "Nominal_Diskon"));
    const finalDiskon =
      diskonRaw > 0 ? diskonRaw : Math.max(0, finalNormal - finalPromo);

    const uploadedRemarks = pickMeaningfulStr(
      r,
      ni,
      "Keterangan Promo",
      "Keterangan_Promo",
      "Remarks"
    );

    const record: AccessoryItem = {
      Acc_ID:
        existing?.Acc_ID ||
        accId ||
        `MA-ACC-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: existing?.SAP_Article || sap || accId,
      Barcode_EAN:
        pickMeaningfulStr(r, ni, "Article Mapemall", "Barcode_EAN", "UPC", "EAN") ||
        existing?.Barcode_EAN ||
        sap,
      ...(rawSn || existing?.Serial_Number
        ? { Serial_Number: rawSn || existing?.Serial_Number }
        : {}),
      Kategori_Aksesoris: category,
      LOB_Target: existing?.LOB_Target || "iPhone",
      Tier_Casing: tier,
      Merek: brand,
      Nama_Produk: desc || existing?.Nama_Produk || sap,
      Varian:
        pickMeaningfulStr(r, ni, "Varian / Spesifikasi", "Varian") ||
        existing?.Varian ||
        undefined,
      Label_Best_Seller: resolvedBestSeller,
      Tag_Value_Utama:
        existing?.Tag_Value_Utama && existing.Tag_Value_Utama.length > 0
          ? existing.Tag_Value_Utama
          : [category, brand].filter(Boolean),
      Kompatibilitas_Segmen:
        (existing?.Kompatibilitas_Segmen && existing.Kompatibilitas_Segmen !== "-"
          ? existing.Kompatibilitas_Segmen
          : "") ||
        pickMeaningfulStr(r, ni, "Kompatibilitas Device", "Kompatibilitas_Segmen") ||
        "Universal Apple",
      Harga_Normal: finalNormal,
      Harga_Promo: finalPromo,
      Nominal_Diskon: finalDiskon,
      Keterangan_Promo: uploadedRemarks || existing?.Keterangan_Promo || undefined,
      Status_SKU:
        pickMeaningfulStr(r, ni, "Status SKU", "Status_SKU", "Status") ||
        existing?.Status_SKU ||
        "Active",
      Material_Proteksi:
        pickMeaningfulStr(r, ni, "Material & Fitur Utama", "Material_Proteksi") ||
        (existing?.Material_Proteksi && existing.Material_Proteksi !== "-"
          ? existing.Material_Proteksi
          : "-"),
      ...(pickMeaningfulStr(r, ni, "Profil Customer", "Profil_Customer") ||
      existing?.Profil_Customer
        ? {
            Profil_Customer:
              pickMeaningfulStr(r, ni, "Profil Customer", "Profil_Customer") ||
              existing?.Profil_Customer,
          }
        : {}),
      ...(pickMeaningfulStr(r, ni, "Prioritas Bundling", "Prioritas_Bundling") ||
      existing?.Prioritas_Bundling
        ? {
            Prioritas_Bundling:
              pickMeaningfulStr(r, ni, "Prioritas Bundling", "Prioritas_Bundling") ||
              existing?.Prioritas_Bundling,
          }
        : {}),
    };

    const displaySampleName = formatVariantChangeName(record.Nama_Produk, [
      record.Varian,
    ]);

    if (existing) {
      matchedCount++;
      if (
        existing.Harga_Promo !== record.Harga_Promo ||
        existing.Harga_Normal !== record.Harga_Normal
      ) {
        priceChangedCount++;
        updatedChanges.push({
          id: record.SAP_Article,
          name: displaySampleName,
          oldPrice: existing.Harga_Promo,
          newPrice: record.Harga_Promo,
          kind: "updated",
        });
      }
    } else {
      newCount++;
      addedChanges.push({
        id: record.SAP_Article,
        name: displaySampleName,
        newPrice: record.Harga_Promo,
        kind: "new",
      });
    }

    targetMap.set(lookupKey, record);
  });

  const list = Array.from(targetMap.values());
  const changes = [...updatedChanges, ...addedChanges].slice(0, 20);
  if (changes.length === 0 && list.length > 0) {
    list.slice(-5).forEach((a) =>
      changes.push({
        id: a.SAP_Article,
        name: formatVariantChangeName(a.Nama_Produk, [a.Varian]),
        newPrice: a.Harga_Promo,
      })
    );
  }

  return { list, matchedCount, priceChangedCount, newCount, changes };
}

const EXTRA_QOALA_TIER_META: Record<
  string,
  { tierId: string; namaPaket: string; minHarga: number; maxHarga: number; cakupan: string }
> = {
  KLAELITE: {
    tierId: "QOA-09",
    namaPaket: "Qoala Elite (> Rp 65 Jt – Rp 80 Jt)",
    minHarga: 65000001,
    maxHarga: 80000000,
    cakupan: "Ultra-Flagship Full Protection untuk MacBook Pro Max / Studio high-spec",
  },
  KLADUO: {
    tierId: "QOA-10",
    namaPaket: "Qoala Duo Protection",
    minHarga: 0,
    maxHarga: 50000000,
    cakupan: "Bundling Proteksi Ganda Perangkat & Ekosistem",
  },
};

function resolveQoalaSapTierMeta(
  rawSku: string,
  rawCode: string
): {
  kodeTier: string;
  tierId: string;
  namaPaket: string;
  minHarga: number;
  maxHarga: number;
  cakupan: string;
  capJuta?: number;
} | null {
  const combined = `${rawSku} ${rawCode}`.toUpperCase();
  const capMatch = combined.match(/\(\s*(?:12|18|24)\s*-\s*(\d+)\s*\)/);
  const capJuta = capMatch ? Number(capMatch[1]) : undefined;

  const accyMatch = combined.match(/(?:KLA\s*)?ACCY[\s_-]*TIER[\s_-]*(1[0-3]|[1-9])\b/);
  if (accyMatch) {
    const tierNum = Number(accyMatch[1]);
    return {
      kodeTier: `KLAACCY TIER ${tierNum}`,
      tierId: `QOA-ACCY-${String(tierNum).padStart(2, "0")}`,
      namaPaket: `Qoala Accy Tier ${tierNum}`,
      minHarga: 0,
      maxHarga: capJuta ? capJuta * 1000000 : 15000000,
      cakupan: "Proteksi Aksesoris Resmi Qoala",
      capJuta,
    };
  }

  const baseMatch = DEFAULT_QOALA_TIERS.find((d) => {
    const short = d.Kode_Tier.replace(/^KLA/, "");
    return (
      combined.includes(d.Kode_Tier) ||
      new RegExp(`(?:^|[^A-Z])${short}(?:[^A-Z]|$)`).test(combined)
    );
  });
  if (baseMatch) {
    return {
      kodeTier: baseMatch.Kode_Tier,
      tierId: baseMatch.Tier_ID,
      namaPaket: baseMatch.Nama_Paket,
      minHarga: baseMatch.Min_Harga,
      maxHarga: baseMatch.Max_Harga,
      cakupan: baseMatch.Cakupan,
      capJuta,
    };
  }

  const extraMatch = combined.match(/(?:KLA)?\b(ELITE|DUO)\b|(?:KLA)(ELITE|DUO)(?:[^A-Z]|$)/);
  const extraWord = extraMatch ? (extraMatch[1] || extraMatch[2]) : "";
  if (extraWord) {
    const kodeTier = `KLA${extraWord}`;
    const meta = EXTRA_QOALA_TIER_META[kodeTier];
    return {
      kodeTier,
      tierId: meta?.tierId || `QOA-${extraWord}`,
      namaPaket: meta?.namaPaket || `Qoala ${extraWord}`,
      minHarga: meta?.minHarga ?? 0,
      maxHarga: capJuta ? capJuta * 1000000 : meta?.maxHarga ?? 80000000,
      cakupan: meta?.cakupan || "Full Protection Qoala",
      capJuta,
    };
  }

  return null;
}

function detectQoalaSapDuration(
  rawSku: string,
  rawCode: string,
  explicitTenor: string,
  skuHit?: { kodeTier: string; duration: 12 | 18 | 24 }
): 12 | 18 | 24 {
  const skuParen = `${rawSku} ${rawCode}`.match(/\(\s*(12|18|24)\s*(?:-|\/|\)|bln|bulan|m)/i);
  if (skuParen) {
    const d = Number(skuParen[1]);
    if (d === 18) return 18;
    if (d === 24) return 24;
    return 12;
  }

  if (explicitTenor) {
    if (/\b18\b/.test(explicitTenor)) return 18;
    if (/\b24\b/.test(explicitTenor)) return 24;
    if (/\b12\b/.test(explicitTenor)) return 12;
  }

  const unitMatch = `${rawCode} ${rawSku}`.match(
    /(?:^|[^0-9])(12|18|24)\s*(?:M|MO|MON|MONTHS?|BLN|BULAN)\b/i
  );
  if (unitMatch) {
    const d = Number(unitMatch[1]);
    if (d === 18) return 18;
    if (d === 24) return 24;
    return 12;
  }

  const compactMatch = `${rawCode} ${rawSku}`.match(/-(12|18|24)M\b|\b(12|18|24)(?:BLN|M)\b/i);
  if (compactMatch) {
    const d = Number(compactMatch[1] || compactMatch[2]);
    if (d === 18) return 18;
    if (d === 24) return 24;
    return 12;
  }

  if (/\b1[.,]5\s*(?:THN|TAHUN)\b/i.test(rawCode)) return 18;
  if (/\b2\s*(?:THN|TAHUN|YRS?|YEARS?)\b/i.test(rawCode)) return 24;
  if (/\b1\s*(?:THN|TAHUN|YR|YEAR)\b/i.test(rawCode)) return 12;

  if (skuHit?.duration) return skuHit.duration;
  return 12;
}

export function isQoalaSapRow(row: Record<string, unknown>): boolean {
  const ni = buildNormalizedRowIndex(row);
  const rawSku = pickColStr(
    row,
    ni,
    "SKU / Article Code",
    "SAP Article",
    "SAP_Article",
    "SKU_ETP",
    "SKU",
    "Article Code"
  );
  const rawBrand = pickColStr(row, ni, "Brand", "Brand / Merek", "Provider / Brand", "Provider");
  const rawDesc = pickColStr(
    row,
    ni,
    "QOALA Description",
    "SAP Description",
    "SAPDescription",
    "Nama Layanan VAS",
    "Nama Produk Lengkap"
  );
  return (
    /^QOALA$/i.test(rawBrand) ||
    /^KLA/i.test(rawSku) ||
    Boolean(resolveQoalaSapTierMeta(rawSku, rawDesc))
  );
}

export function parseQoalaObjects(
  rows: Record<string, unknown>[],
  existingQoala: QoalaTier[] = []
): {
  list: QoalaTier[];
  priceChangedCount: number;
  changes: UploadChangeSample[];
} {
  const existingSource = existingQoala.length > 0 ? existingQoala : DEFAULT_QOALA_TIERS;
  const existingByCode = new Map<string, QoalaTier>();
  const existingSkuMap = new Map<
    string,
    { kodeTier: string; duration: 12 | 18 | 24 }
  >();

  existingSource.forEach((q) => {
    if (!q?.Kode_Tier) return;
    existingByCode.set(q.Kode_Tier, { ...q });
    const s12 = normalizeSkuKey(q.SKU_12_Bln);
    const s18 = normalizeSkuKey(q.SKU_18_Bln);
    const s24 = normalizeSkuKey(q.SKU_24_Bln);
    if (s12) existingSkuMap.set(s12, { kodeTier: q.Kode_Tier, duration: 12 });
    if (s18) existingSkuMap.set(s18, { kodeTier: q.Kode_Tier, duration: 18 });
    if (s24) existingSkuMap.set(s24, { kodeTier: q.Kode_Tier, duration: 24 });
  });

  const byCode = new Map<string, QoalaTier>();
  let priceChangedCount = 0;
  const changes: UploadChangeSample[] = [];
  const changedSkuKeys = new Set<string>();

  rows.forEach((r, idx) => {
    const ni = buildNormalizedRowIndex(r);
    const rawSku = pickColStr(
      r,
      ni,
      "SKU / Article Code",
      "SAP Article",
      "SAP_Article",
      "SKU_ETP",
      "SKU",
      "Article Code"
    );
    const rawBrand = pickColStr(r, ni, "Brand", "Brand / Merek", "Provider / Brand", "Provider");
    const skuKey = normalizeSkuKey(rawSku);
    const planId = pickColStr(r, ni, "Plan ID", "Harga Unit Gadget");
    const rawCode = pickColStr(
      r,
      ni,
      "QOALA Description",
      "Kode_Tier",
      "Tier_ID",
      "Nama_Paket",
      "Plan Name",
      "Nama Produk Lengkap",
      "Nama Layanan VAS",
      "SAP Description",
      "SAPDescription"
    ).toUpperCase();

    if (/SKEMA PROTEKSI|PLAN ID|RATA-RATA/i.test(`${planId} ${rawCode}`)) {
      return;
    }

    const premi12Col = pickColPositiveNum(r, ni, "12 Months", "Premi_12_Bln", "12 Bulan");
    const premi18Col = pickColPositiveNum(r, ni, "18 Months", "Premi_18_Bln", "18 Bulan");
    const premi24Col = pickColPositiveNum(r, ni, "24 Months", "Premi_24_Bln", "24 Bulan");
    const isMatrixRow =
      premi12Col > 0 ||
      premi18Col > 0 ||
      premi24Col > 0 ||
      (planId.includes("-") && !/^QOA-/i.test(planId));

    // 1. Format Pricelist SAP per-SKU Qoala (mis. KLAVVIP(12-65), KLABRONZE(24-3), KLAELITE(12-80), KLADUO(24-50), KLAACCY TIER 1)
    const skuHit = skuKey ? existingSkuMap.get(skuKey) : undefined;
    const singlePremi = pickColPositiveNum(
      r,
      ni,
      "Harga Jual Aktif",
      "Repricing Cash",
      "Current SRP Cash",
      "Premi Proteksi",
      "Promotion Price",
      "Harga Promo",
      "Harga Jual",
      "Premi",
      "Harga Normal (SRP)",
      "Reference SRP",
      "Normal Price"
    );
    const sapMeta = resolveQoalaSapTierMeta(rawSku, rawCode);

    if (
      !isMatrixRow &&
      singlePremi > 0 &&
      (skuHit ||
        sapMeta ||
        /^QOA-/i.test(planId) ||
        /^QOALA$/i.test(rawBrand) ||
        /^KLA/i.test(rawSku))
    ) {
      const targetTierCode = skuHit?.kodeTier || sapMeta?.kodeTier;
      if (targetTierCode) {
        const existingBase =
          byCode.get(targetTierCode) ||
          existingByCode.get(targetTierCode) ||
          DEFAULT_QOALA_TIERS.find((d) => d.Kode_Tier === targetTierCode);

        const base: QoalaTier = existingBase
          ? { ...existingBase }
          : {
              Tier_ID: sapMeta?.tierId || `QOA-${String(idx + 1).padStart(2, "0")}`,
              Kode_Tier: targetTierCode,
              Nama_Paket: sapMeta?.namaPaket || `Qoala ${targetTierCode}`,
              Min_Harga: sapMeta?.minHarga ?? 0,
              Max_Harga: sapMeta?.maxHarga ?? 50000000,
              Premi_12_Bln: 0,
              Premi_18_Bln: 0,
              Premi_24_Bln: 0,
              SKU_12_Bln: `${targetTierCode}-12M`,
              SKU_18_Bln: `${targetTierCode}-18M`,
              SKU_24_Bln: `${targetTierCode}-24M`,
              Deductible: "10% dari nilai klaim",
              Cakupan: sapMeta?.cakupan || "Full Protection Qoala",
            };

        const explicitTenor = pickColStr(
          r,
          ni,
          "Tenor Proteksi",
          "Durasi / Tenor Kontrak",
          "Tenor"
        );
        const detectedDuration = detectQoalaSapDuration(
          rawSku,
          rawCode,
          explicitTenor,
          skuHit
        );

        const nextTier: QoalaTier = { ...base };
        const oldVal =
          detectedDuration === 12
            ? nextTier.Premi_12_Bln
            : detectedDuration === 18
            ? nextTier.Premi_18_Bln
            : nextTier.Premi_24_Bln;

        if (detectedDuration === 12) {
          nextTier.Premi_12_Bln = singlePremi;
          if (rawSku) nextTier.SKU_12_Bln = rawSku;
        } else if (detectedDuration === 18) {
          nextTier.Premi_18_Bln = singlePremi;
          if (rawSku) nextTier.SKU_18_Bln = rawSku;
        } else {
          nextTier.Premi_24_Bln = singlePremi;
          if (rawSku) nextTier.SKU_24_Bln = rawSku;
        }

        byCode.set(targetTierCode, nextTier);
        const changeKey = `${targetTierCode}-${detectedDuration}`;
        if (oldVal !== singlePremi && !changedSkuKeys.has(changeKey)) {
          changedSkuKeys.add(changeKey);
          priceChangedCount++;
          changes.push({
            id: rawSku || nextTier.Kode_Tier,
            name: `${nextTier.Nama_Paket} (${detectedDuration} Bln)`,
            oldPrice: oldVal > 0 ? oldVal : undefined,
            newPrice: singlePremi,
            kind: oldVal > 0 ? "updated" : "new",
          });
        }
        return;
      }
    }

    if (!rawCode || /^QOA-/i.test(planId)) return;

    const matrixMeta = resolveQoalaSapTierMeta(rawSku, rawCode);
    const base = DEFAULT_QOALA_TIERS.find((d) => d.Kode_Tier === matrixMeta?.kodeTier);

    let minHarga = cleanUploadNum(pickCol(r, ni, "Min_Harga"));
    let maxHarga = cleanUploadNum(pickCol(r, ni, "Max_Harga"));
    const rangeStr = pickColStr(r, ni, "Harga Unit Gadget", "Range_Harga");
    if (rangeStr && rangeStr.includes("-")) {
      const parts = rangeStr.split("-");
      minHarga = cleanUploadNum(parts[0]);
      maxHarga = cleanUploadNum(parts[1]);
    }

    if (premi12Col <= 0 && premi18Col <= 0 && premi24Col <= 0 && !base) return;

    const kodeTier =
      matrixMeta?.kodeTier || rawCode.replace(/[^A-Z0-9]/g, "") || `QOALA-${idx + 1}`;
    if (byCode.has(kodeTier)) return;

    const finalMin = minHarga || base?.Min_Harga || matrixMeta?.minHarga || 0;
    const finalMax = maxHarga || base?.Max_Harga || matrixMeta?.maxHarga || 150000000;
    const prev = existingByCode.get(kodeTier);

    const resolved: QoalaTier = {
      Tier_ID:
        base?.Tier_ID ||
        matrixMeta?.tierId ||
        pickColStr(r, ni, "Tier_ID") ||
        `QOA-${String(idx + 1).padStart(2, "0")}`,
      Kode_Tier: kodeTier,
      Nama_Paket:
        pickColStr(r, ni, "Nama_Paket") ||
        base?.Nama_Paket ||
        matrixMeta?.namaPaket ||
        `Qoala ${kodeTier} (${rangeStr || formatRupiah(finalMin)})`,
      Min_Harga: finalMin,
      Max_Harga: finalMax,
      Premi_12_Bln: premi12Col || base?.Premi_12_Bln || prev?.Premi_12_Bln || 0,
      Premi_18_Bln: premi18Col || base?.Premi_18_Bln || prev?.Premi_18_Bln || 0,
      Premi_24_Bln: premi24Col || base?.Premi_24_Bln || prev?.Premi_24_Bln || 0,
      SKU_12_Bln: pickColStr(r, ni, "SKU_12_Bln") || prev?.SKU_12_Bln || `${kodeTier}-12M`,
      SKU_18_Bln: pickColStr(r, ni, "SKU_18_Bln") || prev?.SKU_18_Bln || `${kodeTier}-18M`,
      SKU_24_Bln: pickColStr(r, ni, "SKU_24_Bln") || prev?.SKU_24_Bln || `${kodeTier}-24M`,
      Deductible: base?.Deductible || "10% dari nilai klaim",
      Cakupan:
        pickColStr(r, ni, "Cakupan") ||
        base?.Cakupan ||
        matrixMeta?.cakupan ||
        "Full Protection: Layar pecah, cairan, & kehilangan akibat kekerasan",
    };

    if (
      prev &&
      (prev.Premi_24_Bln !== resolved.Premi_24_Bln ||
        prev.Premi_18_Bln !== resolved.Premi_18_Bln ||
        prev.Premi_12_Bln !== resolved.Premi_12_Bln)
    ) {
      priceChangedCount++;
      changes.push({
        id: resolved.Kode_Tier,
        name: `${resolved.Nama_Paket} (24 Bln)`,
        oldPrice: prev.Premi_24_Bln,
        newPrice: resolved.Premi_24_Bln,
        kind: "updated",
      });
    }

    byCode.set(kodeTier, resolved);
  });

  if (byCode.size === 0) return { list: [], priceChangedCount: 0, changes: [] };
  const baseCodes = new Set(DEFAULT_QOALA_TIERS.map((d) => d.Kode_Tier));
  const extraMerged = new Map<string, QoalaTier>();
  existingByCode.forEach((val, key) => {
    if (!baseCodes.has(key)) extraMerged.set(key, val);
  });
  byCode.forEach((val, key) => {
    if (!baseCodes.has(key)) extraMerged.set(key, val);
  });
  const list = DEFAULT_QOALA_TIERS.map(
    (def) => byCode.get(def.Kode_Tier) || existingByCode.get(def.Kode_Tier) || def
  ).concat(Array.from(extraMerged.values()));

  return {
    list,
    priceChangedCount,
    changes:
      changes.length > 0
        ? changes.slice(0, 12)
        : list.slice(0, 4).map((q) => ({
            id: q.Kode_Tier,
            name: `${q.Nama_Paket} (24 Bln)`,
            newPrice: q.Premi_24_Bln,
          })),
  };
}

export function parsePromoAndBnplObjects(
  rows: Record<string, unknown>[],
  existingBanks: BankPromo[] = [],
  existingBnpl: BnplProvider[] = [],
  updateMode: UploadUpdateMode = "merge"
): {
  bankPromos: BankPromo[];
  bnpl: BnplProvider[];
  matchedCount: number;
  newCount: number;
} {
  const bankMap = new Map<string, BankPromo>();
  const bnplMap = new Map<string, BnplProvider>();

  if (updateMode === "merge") {
    existingBanks.forEach((b) => {
      bankMap.set((b.Bank_ID || b.Nama_Bank).toUpperCase(), { ...b });
    });
    existingBnpl.forEach((p) => {
      bnplMap.set((p.BNPL_ID || p.Nama_Provider).toUpperCase(), { ...p });
    });
  }

  let matchedCount = 0;
  let newCount = 0;

  rows.forEach((r, i) => {
    const ni = buildNormalizedRowIndex(r);
    const promoId = pickColStr(r, ni, "Promo ID", "Bank_ID", "BNPL_ID", "ID");
    const metode = pickColStr(r, ni, "Kategori Payment", "Metode Pembayaran", "Jenis");
    const nama = pickColStr(
      r,
      ni,
      "Provider Partner",
      "Nama Bank / Provider",
      "Nama_Bank",
      "Nama_Provider",
      "Bank",
      "Provider"
    );

    if (
      !nama ||
      isSpreadsheetHeaderOrJunk(promoId) ||
      isSpreadsheetHeaderOrJunk(nama) ||
      /PARTNER FINANSIAL|OPSI CICILAN|KATEGORI PAYMENT/i.test(`${metode} ${nama}`)
    ) {
      return;
    }

    const tenorStr = pickColStr(
      r,
      ni,
      "Tenor Bulan",
      "Tenor Cicilan",
      "Tenor_Tersedia",
      "Tenor"
    );
    const tenors = (tenorStr || "3,6,12,24").match(/\d+/g)?.map(Number) || [
      3, 6, 12, 24,
    ];
    const bungaRaw = pickColStr(
      r,
      ni,
      "Suku Bunga Pct",
      "Bunga_Bulanan_Pct",
      "Bunga_Pct"
    );
    const bungaPct = parseFloat(bungaRaw.replace(/[^0-9.]/g, "")) || 0;
    const rawAdminVal = pickCol(
      r,
      ni,
      "Biaya Layanan Admin",
      "Biaya Admin",
      "Biaya_Admin",
      "Admin_Fee"
    );
    const adminMeta = resolveBnplAdminMeta(rawAdminVal);
    const adminFee = adminMeta.adminFlat;
    const adminPct = adminMeta.adminPercent;
    const minTrxRaw = cleanUploadNum(
      pickCol(r, ni, "Min Transaksi", "Min. Transaksi", "Minimal Transaksi", "Min_Transaksi")
    );
    const minTrx = minTrxRaw > 0 ? minTrxRaw : 0;
    const cashback = cleanUploadNum(
      pickCol(r, ni, "Diskon Cashback Nominal", "Promo Cashback", "Cashback", "Nominal_Diskon")
    );
    const freeCicilanRaw = pickColStr(r, ni, "Free Cicilan", "Free_Cicilan", "Bebas Cicilan");
    const freeCicilan = freeCicilanRaw && freeCicilanRaw !== "-" ? freeCicilanRaw : "";
    const voucherRaw = pickColStr(r, ni, "Kode Voucher", "Kode_Voucher", "Voucher");
    const voucher = voucherRaw && voucherRaw !== "-" ? voucherRaw : "";
    const kuotaRaw = pickColStr(r, ni, "Kuota Status", "Status Promo", "Status_Promo", "Status");
    const kuota = kuotaRaw && kuotaRaw !== "-" ? kuotaRaw : "";
    const syaratRaw = pickColStr(r, ni, "Syarat Ketentuan", "Syarat & Ketentuan", "Syarat_Ketentuan");
    const syarat = syaratRaw && syaratRaw !== "-" ? syaratRaw : "";
    const explicitBenefit = pickColStr(
      r,
      ni,
      "Nama Promo",
      "Nama_Promo",
      "Nama Program",
      "Program Promo",
      "Benefit / Program Promo",
      "Benefit / Promo",
      "Catatan_Promo",
      "Benefit"
    );
    const benefit =
      explicitBenefit ||
      [
        tenors.length ? `${tenors.join("/")} Bln` : "",
        cashback > 0
          ? `Cashback Rp ${cashback.toLocaleString("id-ID")}`
          : "Cicilan 0%",
        voucher ? `Kode: ${voucher}` : "",
        kuota,
      ]
        .filter(Boolean)
        .join(" • ") ||
      "Cicilan 0%";

    const isBnpl =
      /^BNPL-/i.test(promoId) ||
      /BNPL|PAYLATER|MULTIFINANCE|KREDIVO|INDODANA|SPAYLATER|SHOPEEPAY|HOME CREDIT|ATOME|AKULAKU/i.test(
        `${metode} ${nama} ${explicitBenefit}`
      );

    if (isBnpl) {
      const derivedPromoName =
        explicitBenefit ||
        (bungaPct === 0 && adminFee === 0 && adminPct === 0 && freeCicilan
          ? "Triple 0"
          : bungaPct === 0 && adminFee === 0 && adminPct === 0
          ? "Double 0 (Bunga 0% & Bebas Admin)"
          : "");
      const isExplicitCodeId = /^BNPL-\w+/i.test(promoId);
      let id = isExplicitCodeId
        ? promoId
        : buildBnplProgramId({
            provider: nama,
            programName: derivedPromoName || "Reguler",
            tenors,
            adminFee,
            adminPct,
            rowIndex: i,
          });
      if (bnplMap.has(id.toUpperCase()) && !isExplicitCodeId) {
        id = `${id}-${i + 1}`;
      }
      const k = id.toUpperCase();
      if (bnplMap.has(k)) matchedCount++;
      else newCount++;
      const combinedSyarat = [syarat, kuota].filter(Boolean).join(" • ");
      bnplMap.set(k, {
        BNPL_ID: id,
        Nama_Provider: nama,
        ...(derivedPromoName ? { Nama_Promo: derivedPromoName, Benefit: derivedPromoName } : {}),
        Tenor_Tersedia: tenors,
        Bunga_Bulanan_Pct: bungaRaw
          ? bungaPct
          : /0%|TRIPLE\s*0|DOUBLE\s*0/i.test(benefit)
          ? 0
          : 1.99,
        Biaya_Admin: adminFee,
        ...(adminPct > 0 ? { Biaya_Admin_Pct: adminPct } : {}),
        ...(adminMeta.adminType !== "FREE" ? { Admin_Type: adminMeta.adminType } : {}),
        Min_DP_Pct: cleanUploadNum(pickCol(r, ni, "Min_DP_Pct")),
        ...(minTrx > 0 ? { Min_Transaksi: minTrx } : {}),
        ...(cashback > 0 ? { Nominal_Diskon: cashback } : {}),
        ...(freeCicilan ? { Free_Cicilan: freeCicilan } : {}),
        ...(voucher ? { Kode_Voucher: voucher } : {}),
        ...(combinedSyarat ? { Syarat_Ketentuan: combinedSyarat } : {}),
        ...(kuota ? { Status_Promo: kuota } : {}),
      });
    } else {
      const id = promoId || `BANK-${i + 1}`;
      const k = id.toUpperCase();
      if (bankMap.has(k)) matchedCount++;
      else newCount++;
      bankMap.set(k, {
        Bank_ID: id,
        Nama_Bank: nama,
        Tenor_Tersedia: tenors,
        Bunga_Pct: bungaPct,
        Min_Transaksi: minTrx > 0 ? minTrx : 1000000,
        Catatan_Promo: benefit,
        ...(cashback > 0 ? { Nominal_Diskon: cashback, Cashback: cashback } : {}),
        ...(voucher ? { Kode_Voucher: voucher } : {}),
        ...(syarat || kuota ? { Syarat_Ketentuan: [syarat, kuota].filter(Boolean).join(" • ") } : {}),
      } as BankPromo);
    }
  });

  return {
    bankPromos: Array.from(bankMap.values()),
    bnpl: Array.from(bnplMap.values()),
    matchedCount,
    newCount,
  };
}

export function parseTradeInObjects(
  rows: Record<string, unknown>[],
  existingTradeIn: TradeInDevice[] = [],
  updateMode: UploadUpdateMode = "merge"
): {
  list: TradeInDevice[];
  matchedCount: number;
  priceChangedCount: number;
  newCount: number;
  changes: UploadChangeSample[];
} {
  const existingMap = new Map<string, TradeInDevice>();
  existingTradeIn.forEach((t) => {
    if (!t || !t.Tipe_Device_Lama) return;
    const key = (t.TradeIn_ID || t.Tipe_Device_Lama).toUpperCase();
    existingMap.set(key, { ...t });
  });

  const targetMap =
    updateMode === "replace" ? new Map<string, TradeInDevice>() : new Map(existingMap);

  let matchedCount = 0;
  let priceChangedCount = 0;
  let newCount = 0;
  const changes: UploadChangeSample[] = [];

  rows.forEach((r, i) => {
    const ni = buildNormalizedRowIndex(r);
    const cols = Object.values(r);
    const tiId = pickColStr(r, ni, "TradeIn ID", "TradeIn_ID", "SKU/ID", "SKU", "ID");
    const baseModel =
      pickColStr(
        r,
        ni,
        "Tipe_Device_Lama",
        "Brand Tipe Lama",
        "Produk/Model",
        "Produk",
        "Tipe Device / Model",
        "Tipe Device",
        "Model"
      ) || String(cols[0] || "").trim();
    const gradeA = cleanUploadNum(
      pickCol(
        r,
        ni,
        "Harga_Grade_A",
        "Estimasi Harga Grade A",
        "Harga Grade A",
        "Harga Grade A / Estimasi",
        "Estimasi Trade-In"
      ) ?? cols[2]
    );
    const gradeB = cleanUploadNum(
      pickCol(r, ni, "Harga_Grade_B", "Estimasi Harga Grade B", "Harga Grade B")
    );
    const gradeC = cleanUploadNum(
      pickCol(r, ni, "Harga_Grade_C", "Estimasi Harga Grade C", "Harga Grade C")
    );

    if (
      !baseModel ||
      gradeA <= 0 ||
      isSpreadsheetHeaderOrJunk(tiId) ||
      isSpreadsheetHeaderOrJunk(baseModel) ||
      /TIPE SMARTPHONE|RATA-RATA/i.test(baseModel)
    ) {
      return;
    }

    const brand = pickColStr(r, ni, "Brand", "Merek");
    const kategori = pickColStr(r, ni, "Kategori", "Kategori Device");
    const kap = pickColStr(r, ni, "Kapasitas", "Penyimpanan", "Storage");
    const fullModel =
      kap && !baseModel.toUpperCase().includes(kap.toUpperCase())
        ? `${baseModel} ${kap}`.trim()
        : baseModel;

    const resolvedId = tiId || `TI-${i + 1}`;
    const key = (tiId || fullModel).toUpperCase();
    const prev = existingMap.get(key) || targetMap.get(key);

    const record: TradeInDevice = {
      TradeIn_ID: prev?.TradeIn_ID || resolvedId,
      Tipe_Device_Lama: fullModel,
      ...(brand ? { Brand: brand } : {}),
      ...(kategori ? { Kategori: kategori } : {}),
      ...(kap ? { Storage: kap } : {}),
      Harga_Grade_A: gradeA,
      ...(gradeB > 0 ? { Harga_Grade_B: gradeB } : {}),
      ...(gradeC > 0 ? { Harga_Grade_C: gradeC } : {}),
      Bonus_TopUp: 0,
    };

    if (prev) {
      matchedCount++;
      if (
        prev.Harga_Grade_A !== record.Harga_Grade_A ||
        (prev.Harga_Grade_B || 0) !== (record.Harga_Grade_B || 0) ||
        (prev.Harga_Grade_C || 0) !== (record.Harga_Grade_C || 0)
      ) {
        priceChangedCount++;
        changes.push({
          id: record.TradeIn_ID,
          name: record.Tipe_Device_Lama,
          oldPrice: prev.Harga_Grade_A,
          newPrice: record.Harga_Grade_A,
          kind: "updated",
        });
      }
    } else {
      newCount++;
      changes.push({
        id: record.TradeIn_ID,
        name: record.Tipe_Device_Lama,
        newPrice: record.Harga_Grade_A,
        kind: "new",
      });
    }

    targetMap.set(key, record);
  });

  const list = Array.from(targetMap.values());
  return {
    list,
    matchedCount,
    priceChangedCount,
    newCount,
    changes: changes.slice(0, 8),
  };
}

export function parseSohObjects(
  rows: Record<string, unknown>[],
  existingSoh: SohItem[] = [],
  updateMode: UploadUpdateMode = "replace"
): {
  list: SohItem[];
  matchedCount: number;
  newCount: number;
  totalQty: number;
  changes: UploadChangeSample[];
} {
  const existingMap = new Map<string, SohItem>();
  (Array.isArray(existingSoh) ? existingSoh : []).forEach((s) => {
    const key = normalizeSkuKey(s?.sku);
    if (!key || isSpreadsheetHeaderOrJunk(s.sku)) return;
    existingMap.set(key, { ...s });
  });

  const targetMap =
    updateMode === "replace" ? new Map<string, SohItem>() : new Map(existingMap);

  const uploadAccum = new Map<string, SohItem>();
  const nowIso = new Date().toISOString();

  rows.forEach((r) => {
    // Abaikan baris non-sellable dari Stock Position Report (Demo unit & Supporting/NON-MD)
    const stockGroup = String(r._StockGroup ?? "").trim().toUpperCase();
    const division = String(r._Division ?? "").trim().toUpperCase();
    if (
      stockGroup === "DEMO" ||
      stockGroup === "SUPPORTING" ||
      stockGroup === "NON-MD" ||
      division === "NON-MD"
    ) {
      return;
    }

    const ni = buildNormalizedRowIndex(r);
    const sku = pickColStr(
      r,
      ni,
      "SKU / Article Code",
      "SAP Article",
      "SAP_Article",
      "Article Code",
      "Kode SKU",
      "SKU",
      "Infinite Article"
    );
    const productName = pickColStr(
      r,
      ni,
      "Nama Produk Lengkap",
      "Nama Produk",
      "Product Name",
      "SAP Description",
      "SAPDescription",
      "Model_Varian",
      "Model",
      "Description"
    );

    if (!sku || isSpreadsheetHeaderOrJunk(sku)) return;
    if (productName && isSpreadsheetHeaderOrJunk(productName)) return;

    const rawQty = pickCol(
      r,
      ni,
      "On Hand",
      "OnHand",
      "On_Hand",
      "Stock On Hand",
      "SOH",
      "Qty SOH",
      "Available Qty",
      "Stok Toko",
      "Stock",
      "Qty",
      "Jumlah"
    );
    const parsedQty = parseStockQty(rawQty);
    if(parsedQty===null)throw new Error(`Qty SOH tidak valid untuk SKU ${sku}. Isi jumlah bulat >= 0; data lama tidak diubah.`);
    const parsedPrice = Math.max(
      0,
      cleanUploadNum(pickCol(r, ni, "Unit Price", "Harga Jual", "Harga", "Price"))
    );
    const parsedBarcode = pickColStr(r, ni, "Barcode", "Barcode_EAN", "EAN", "UPC");
    const parsedLocation = pickColStr(r, ni, "Location", "Lokasi", "Bin");

    const key = normalizeSkuKey(sku);
    const prevExisting = existingMap.get(key);
    const existingUpload = uploadAccum.get(key);

    if (existingUpload) {
      existingUpload.onHandQty += parsedQty;
      if (!existingUpload.unitPrice && parsedPrice > 0) {
        existingUpload.unitPrice = parsedPrice;
      }
      if (!existingUpload.barcode && parsedBarcode) {
        existingUpload.barcode = parsedBarcode;
      }
      if (parsedLocation) {
        const locs = new Set(existingUpload.locations || []);
        locs.add(parsedLocation);
        existingUpload.locations = Array.from(locs);
      }
      return;
    }

    const rawType = pickColStr(r, ni, "Item Type", "Tipe Item", "Jenis", "Tipe");
    const rawCat = pickColStr(r, ni, "Kategori / LOB", "Kategori", "Category", "LOB");
    const resolvedName = productName || prevExisting?.productName || sku;
    const upperCombo = `${rawType} ${rawCat} ${resolvedName}`.toUpperCase();

    let itemType: "Device" | "Accessory";
    if (stockGroup === "DEVICES") {
      itemType = "Device";
    } else if (stockGroup === "ACCESSORIES") {
      itemType = "Accessory";
    } else if (
      /ACCESSOR|AKSESORIS|CASING|CASE|GLASS|ADAPTER|CHARGER|CABLE|STRAP|SLEEVE|PROTECTOR/i.test(
        upperCombo
      )
    ) {
      itemType = "Accessory";
    } else if (/DEVICE|IPHONE|IPAD|MACBOOK|WATCH|AIRPODS|MBN/i.test(upperCombo)) {
      itemType = "Device";
    } else {
      itemType = prevExisting?.itemType || "Device";
    }

    const rawBrand = pickColStr(r, ni, "Brand / Merek", "Brand", "Merek");
    const normalizedBrand = rawBrand
      ? rawBrand.toUpperCase() === "APPLE"
        ? "Apple"
        : rawBrand
      : prevExisting?.brand || "Apple";

    const parsedUpc = pickColStr(r, ni, "UPC", "S/N / UPC", "EAN");
    const parsedSn = pickColStr(r, ni, "S/N", "Serial Number", "Serial_Number", "SN");
    const record: SohItem = {
      sku: sku.trim(),
      productName: resolvedName,
      category:
        rawCat ||
        prevExisting?.category ||
        (itemType === "Device" ? "Apple Device" : "Aksesoris"),
      itemType,
      brand: normalizedBrand,
      lob:
        itemType === "Device"
          ? detectLob(rawCat, resolvedName)
          : pickColStr(r, ni, "LOB") || prevExisting?.lob || "Universal",
      onHandQty: parsedQty,
      ...(parsedPrice > 0 ? { unitPrice: parsedPrice } : {}),
      ...(parsedBarcode ? { barcode: parsedBarcode } : {}),
      ...(parsedUpc ? { upc: parsedUpc } : {}),
      ...(parsedSn ? { serialNumber: parsedSn } : {}),
      ...(parsedLocation ? { locations: [parsedLocation] } : {}),
      updatedAt: nowIso,
    };

    uploadAccum.set(key, record);
  });

  let matchedCount = 0;
  let newCount = 0;
  const changes: UploadChangeSample[] = [];

  uploadAccum.forEach((record, key) => {
    const prev = existingMap.get(key);
    if (prev) {
      matchedCount++;
      if (prev.onHandQty !== record.onHandQty) {
        changes.push({
          id: record.sku,
          name: `${record.productName} (SOH Qty)`,
          oldPrice: prev.onHandQty,
          newPrice: record.onHandQty,
          kind: "updated",
        });
      }
    } else {
      newCount++;
      changes.push({
        id: record.sku,
        name: `${record.productName} (SOH Qty)`,
        newPrice: record.onHandQty,
        kind: "new",
      });
    }
    targetMap.set(key, record);
  });

  const list = Array.from(targetMap.values());
  const totalQty = list.reduce((s, item) => s + Math.max(0, Number(item.onHandQty || 0)), 0);
  return {
    list,
    matchedCount,
    newCount,
    totalQty,
    changes: changes.slice(0, 8),
  };
}

function parseSohSheetsOnce(sheets:{name:string;rows:Record<string,unknown>[]}[],existing:SohItem[],mode:UploadUpdateMode){
  const seen=new Set<string>();
  const allRows:Record<string,unknown>[]=[];
  for(const sheet of sheets){
    const parsed=parseSohObjects(sheet.rows,[],"replace");
    for(const row of parsed.list){
      const key=normalizeSkuKey(row.sku);
      if(seen.has(key))throw new Error(`SKU ${row.sku} muncul di lebih dari satu tab SOH. Gunakan satu tab laporan resmi, bukan ringkasan duplikat.`);
      seen.add(key);
    }
    allRows.push(...sheet.rows);
  }
  if(!seen.size)throw new Error("Tidak ada SKU SOH yang valid. Stok lama dipertahankan.");
  return parseSohObjects(allRows,existing,mode);
}

function objectsToRawMatrix(rows: Record<string, unknown>[]): unknown[][] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const headerSet = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r || {})) {
      headerSet.add(k);
    }
  }
  const headers = Array.from(headerSet);
  return [
    headers,
    ...rows.map((r) => headers.map((h) => (r ? r[h] : ""))),
  ];
}

export function convertPromoSheetsToStandard(
  sheets: { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[]
): PromoConversionResult {
  const targetSheets = selectTargetPromoSheets(sheets);
  const allRows: StandardPromoTemplateRow[] = [];
  const allErrors: PromoConversionRowIssue[] = [];
  const sheetInfos: PromoSheetDetectionInfo[] = [];
  let maxMappedCols = 0;
  let totalScanned = 0;
  let anyRawConverted = targetSheets.length > 1;

  for (const sh of targetSheets) {
    const matrix =
      Array.isArray(sh.rawMatrix) && sh.rawMatrix.length > 0
        ? sh.rawMatrix
        : objectsToRawMatrix(sh.rows);
    if (matrix.length === 0) continue;

    const res = convertRawPromoMatrix(matrix, sh.name);
    allRows.push(...res.rows);
    allErrors.push(...res.rowErrors);
    sheetInfos.push(...res.sheetInfos);
    maxMappedCols = Math.max(maxMappedCols, res.mappedColumnCount);
    totalScanned += res.totalRowsScanned;
    if (res.isRawConverted) anyRawConverted = true;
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

export function parseActivePromoObjects(
  rows: Record<string, unknown>[],
  existingPromos: ActivePromoRule[] = [],
  updateMode: UploadUpdateMode = "replace",
  options?: { forceScope?: PromoScope }
): {
  list: ActivePromoRule[];
  matchedCount: number;
  newCount: number;
  changes: UploadChangeSample[];
} {
  const buildGroupKey = (
    code: string,
    scope: PromoScope,
    promoType: PromoKind,
    discountType: ActivePromoRule["discountType"],
    discountValue: number,
    title: string,
    reqDeviceSkus: string[]
  ) => {
    const devSig = reqDeviceSkus.map((s) => s.toUpperCase()).sort().join(",");
    return [
      code.trim().toUpperCase(),
      scope,
      promoType,
      discountType,
      String(discountValue),
      title.trim().toUpperCase(),
      devSig,
    ].join("::");
  };

  const existingByCode = new Map<string, ActivePromoRule>();
  const existingByGroup = new Map<string, ActivePromoRule>();
  (Array.isArray(existingPromos) ? existingPromos : []).forEach((p) => {
    if (!p?.id && !p?.code) return;
    const copy = { ...p };
    const codeKey = (p.code || p.id).trim().toUpperCase();
    existingByCode.set(codeKey, copy);
    const gKey = buildGroupKey(
      p.code || p.id,
      p.scope,
      p.promoType,
      p.discountType,
      p.discountValue,
      p.title,
      p.requiredDeviceSkus || []
    );
    existingByGroup.set(gKey, copy);
  });

  const targetMap = new Map<string, ActivePromoRule>();
  if (updateMode !== "replace") {
    for (const p of existingPromos || []) {
      if (!p?.id && !p?.code) continue;
      const gKey = buildGroupKey(
        p.code || p.id,
        p.scope,
        p.promoType,
        p.discountType,
        p.discountValue,
        p.title,
        p.requiredDeviceSkus || []
      );
      targetMap.set(gKey, {
        ...p,
        targetSkus: [...(p.targetSkus || [])],
        targetKeywords: [...(p.targetKeywords || [])],
        ...(p.requiredDeviceSkus ? { requiredDeviceSkus: [...p.requiredDeviceSkus] } : {}),
      });
    }
  }

  let matchedCount = 0;
  let newCount = 0;
  const countedGroups = new Set<string>();
  const changes: UploadChangeSample[] = [];

  rows.forEach((r, idx) => {
    const ni = buildNormalizedRowIndex(r);
    const code = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.code, "ID");
    const title = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.title);
    if ((!code && !title) || isSpreadsheetHeaderOrJunk(code) || isSpreadsheetHeaderOrJunk(title)) {
      return;
    }

    const rawScope = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.scope);
    const rawKind = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.promoType);
    const trimmedScope = rawScope.trim();
    const scopeUpper = `${rawScope} ${rawKind} ${title}`.toUpperCase();
    const scope: PromoScope =
      options?.forceScope
        ? options.forceScope
        : /^(VAS|VALUE ADDED)/i.test(trimmedScope)
        ? "VAS"
        : /^PROVIDER$/i.test(trimmedScope)
        ? "VAS"
        : /^DEVICE$/i.test(trimmedScope)
        ? "Device"
        : /^(ACCESSORY|ACCESSORIES|AKSESORIS)$/i.test(trimmedScope)
        ? "Accessory"
        : /VAS|QOALA|TELKOMSEL|INDOSAT|XL\b|OPERATOR|PROVIDER/i.test(scopeUpper)
        ? "VAS"
        : /^ACCESSOR|^AKSESORIS/i.test(trimmedScope) ||
          (!/^DEVICE$/i.test(trimmedScope) &&
            /ACC|AKSESORIS|PWP|CASING|ADAPTER|TEMPERED|GLASS/i.test(scopeUpper))
        ? "Accessory"
        : "Device";

    const promoType: PromoKind = /PWP/i.test(rawKind || title)
      ? "PWP"
      : /CASHBACK/i.test(rawKind || title)
      ? "CASHBACK"
      : /CICILAN/i.test(rawKind || title)
      ? "CICILAN_0"
      : /BUNDLE|BUNDLING/i.test(rawKind || title)
      ? "BUNDLE"
      : "DISCOUNT";

    const rawDiscountStr = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.discountValue);
    const rawDiscType = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.discountType).toUpperCase();
    const notesStr = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.notes);
    let discountType: ActivePromoRule["discountType"] = "FIXED";
    let discountValue = cleanUploadNum(rawDiscountStr);

    if (
      rawDiscType.includes("FREE_GIFT") ||
      rawDiscType === "FREE" ||
      rawDiscType.includes("GRATIS") ||
      rawDiscType.includes("GIFT") ||
      /^(free|gratis)\b/i.test(rawDiscountStr.trim())
    ) {
      discountType = "FREE_GIFT";
      discountValue = Math.max(0, discountValue || 0);
    } else if (
      rawDiscType.includes("PERCENT") ||
      rawDiscType.includes("PERSEN") ||
      rawDiscountStr.includes("%")
    ) {
      discountType = "PERCENT";
      discountValue = parseFloat(rawDiscountStr.replace(/[^0-9.]/g, "")) || discountValue;
    } else if (rawDiscType.includes("PROMO_PRICE") || rawDiscType.includes("HARGA")) {
      discountType = "PROMO_PRICE";
    }

    if (
      (discountType === "FIXED" || discountType === "PERCENT") &&
      discountValue <= 0
    ) {
      return;
    }
    if (discountType === "PROMO_PRICE" && discountValue < 0) {
      return;
    }
    if (discountType === "FREE_GIFT" && discountValue < 0) {
      discountValue = 0;
    }

    const skuRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.targetSku);
    const kwRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.targetKeyword);
    const splitList = (s: string) =>
      s
        .split(/[,;|]/)
        .map((x) => x.trim())
        .filter(Boolean);

    const reqDeviceRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.requiredWithDevice);
    const reqParts = splitList(reqDeviceRaw);
    const isBoolToken = (v: string) =>
      ["YA", "YES", "TRUE", "1", "TIDAK", "NO", "FALSE", "0"].includes(v.toUpperCase());
    const requiredDeviceSkus = Array.from(
      new Set(
        reqParts
          .filter((p) => !isBoolToken(p))
          .map((p) => p.trim().toUpperCase())
          .filter(Boolean)
      )
    );
    const reqUpper = reqDeviceRaw.trim().toUpperCase();
    const explicitNo = reqUpper === "TIDAK" || reqUpper === "NO" || reqUpper === "FALSE" || reqUpper === "0";
    const requiredWithDevice =
      requiredDeviceSkus.length > 0 ||
      (!explicitNo &&
        (promoType === "PWP" ||
          reqUpper === "YES" ||
          reqUpper === "YA" ||
          reqUpper === "TRUE" ||
          reqUpper === "1"));

    const startRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.startDate);
    const endRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.endDate);
    const periodRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.period);
    const startDate = startRaw ? normalizePromoDateToIso(startRaw) || undefined : undefined;
    const endDate = endRaw ? normalizePromoDateToIso(endRaw) || undefined : undefined;
    const resolvedPeriod =
      periodRaw ||
      (startDate && endDate
        ? startDate === endDate
          ? startDate
          : `${startDate} s/d ${endDate}`
        : startDate
        ? `${startDate} s/d Further Notice`
        : "Promo Berjalan");

    const statusRaw = pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.status).toUpperCase();
    const isActive =
      statusRaw === "NONAKTIF" ||
      statusRaw === "INACTIVE" ||
      statusRaw === "FALSE" ||
      statusRaw === "NO" ||
      statusRaw === "0"
        ? false
        : true;

    const resolvedCode = code || `PRM-${idx + 1}`;
    const resolvedTitle = title || resolvedCode;
    const groupKey = buildGroupKey(
      resolvedCode,
      scope,
      promoType,
      discountType,
      discountValue,
      resolvedTitle,
      requiredDeviceSkus
    );

    const rowSkus = Array.from(
      new Set(
        splitList(skuRaw)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
    );
    const rowKeywords = splitList(kwRaw || (!skuRaw ? resolvedTitle : ""));

    const existingInTarget = targetMap.get(groupKey);
    if (existingInTarget) {
      const skuSet = new Set(existingInTarget.targetSkus);
      rowSkus.forEach((s) => skuSet.add(s));
      existingInTarget.targetSkus = Array.from(skuSet);

      const kwSet = new Set(existingInTarget.targetKeywords);
      rowKeywords.forEach((k) => kwSet.add(k));
      existingInTarget.targetKeywords = Array.from(kwSet);

      if (requiredDeviceSkus.length > 0) {
        const reqSet = new Set(existingInTarget.requiredDeviceSkus || []);
        requiredDeviceSkus.forEach((d) => reqSet.add(d));
        existingInTarget.requiredDeviceSkus = Array.from(reqSet);
      }
      return;
    }

    const prevExisting = existingByGroup.get(groupKey);
    const fallbackCodeExisting =
      !prevExisting &&
      existingByCode.get(resolvedCode.trim().toUpperCase())?.scope === scope
        ? existingByCode.get(resolvedCode.trim().toUpperCase())
        : undefined;

    const candidateRuleId =
      prevExisting?.id ||
      fallbackCodeExisting?.id ||
      `PRM-${resolvedCode}-${idx + 1}`;

    const rule: ActivePromoRule = {
      id: candidateRuleId,
      code: resolvedCode,
      title: resolvedTitle,
      scope,
      promoType,
      targetLob: pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.targetLob) || undefined,
      targetSkus: rowSkus,
      targetKeywords: rowKeywords,
      providerName: pickColStr(r, ni, ...PROMO_COLUMN_SYNONYMS.providerName) || undefined,
      requiredWithDevice,
      ...(requiredDeviceSkus.length > 0 ? { requiredDeviceSkus } : {}),
      discountType,
      discountValue,
      minTransaction: cleanUploadNum(pickCol(r, ni, ...PROMO_COLUMN_SYNONYMS.minTransaction)),
      periodLabel: resolvedPeriod,
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      notes:
        notesStr ||
        (discountType === "FREE_GIFT" ? resolvedTitle : undefined),
      isActive,
    };

    if (!countedGroups.has(groupKey)) {
      countedGroups.add(groupKey);
      if (prevExisting || fallbackCodeExisting) matchedCount++;
      else newCount++;

      changes.push({
        id: rule.code,
        name: `${rule.scope}: ${rule.title}`,
        newPrice: rule.discountValue,
        kind: prevExisting || fallbackCodeExisting ? "updated" : "new",
      });
    }

    targetMap.set(groupKey, rule);
  });

  return {
    list: deduplicateActivePromos(Array.from(targetMap.values())),
    matchedCount,
    newCount,
    changes: changes.slice(0, 8),
  };
}

export function parseWorkbookSheetsBundle(
  sheets: { name: string; rows: Record<string, unknown>[]; rawMatrix?: unknown[][] }[],
  selectedType: UploadDatasetType,
  currentData: {
    devices: MasterDevice[];
    accessories: AccessoryItem[];
    masterVas?: MasterVasItem[];
    qoalaTiers: QoalaTier[];
    bankPromos: BankPromo[];
    bnplProviders: BnplProvider[];
    tradeInDevices: TradeInDevice[];
    sohItems?: SohItem[];
    activePromos?: ActivePromoRule[];
  },
  updateMode: UploadUpdateMode = "merge",
  onProgress?: (event: {
    stage: "READING_SHEET" | "NORMALIZING_SKU" | "MATCHING_MASTER";
    percent: number;
    message: string;
  }) => void
): {
  bundle: ParsedWorkbookBundle | null;
  summary: ParseResultSummary | null;
  errorMsg?: string;
  promoConversion?: PromoConversionResult;
} {
  const hasAnyContent =
    sheets.length > 0 &&
    sheets.some(
      (s) =>
        s.rows.length > 0 ||
        (Array.isArray(s.rawMatrix) && s.rawMatrix.length > 0)
    );
  if (!hasAnyContent) {
    return {
      bundle: null,
      summary: null,
      errorMsg: "File kosong atau format header tidak dikenali.",
    };
  }

  onProgress?.({
    stage: "MATCHING_MASTER",
    percent: 72,
    message: `Mencocokkan ${sheets.length} lembar dengan Master Database...`,
  });

  const findSheetsByName = (keywords: string[]) =>
    sheets.filter((s) =>
      keywords.some((kw) => s.name.toLowerCase().includes(kw.toLowerCase()))
    );

  if (selectedType === "ALL_SHEETS") {
    const bundle: ParsedWorkbookBundle = {};
    const details: string[] = [];
    const samples: UploadChangeSample[] = [];
    let totalMatched = 0;
    let totalPriceChanged = 0;
    let totalNew = 0;
    let totalRows = 0;

    const classified = sheets.map((s) => ({
      sheet: s,
      detected: detectSheetDatasetType(s.name, s.rows, s.rawMatrix),
    }));

    const devSheets = classified
      .filter((c) => c.detected === "DEVICES")
      .map((c) => c.sheet);
    const accSheets = classified
      .filter((c) => c.detected === "ACCESSORIES")
      .map((c) => c.sheet);
    const vasSheets = classified
      .filter((c) => c.detected === "MASTER_VAS")
      .map((c) => c.sheet);
    const qoalaSheets = classified
      .filter((c) => c.detected === "QOALA")
      .map((c) => c.sheet);
    const promoSheets = classified
      .filter((c) => c.detected === "PROMO_CC_BNPL")
      .map((c) => c.sheet);
    const tiSheets = classified
      .filter((c) => c.detected === "TRADE_IN")
      .map((c) => c.sheet);
    const sohSheets = classified
      .filter((c) => c.detected === "SOH")
      .map((c) => c.sheet);
    const activePromoSheets = classified
      .filter((c) => c.detected === "PROMO")
      .map((c) => c.sheet);

    onProgress?.({
      stage: "MATCHING_MASTER",
      percent: 82,
      message: "Memvalidasi kecocokan SKU eksak dan harga Master...",
    });

    if (sohSheets.length > 0) {
      totalRows+=sohSheets.reduce((sum,sh)=>sum+sh.rows.length,0);
      const res=parseSohSheetsOnce(sohSheets,currentData.sohItems||[],updateMode);
      const currSoh=res.list;
      totalMatched+=res.matchedCount;totalNew+=res.newCount;
      samples.push(...res.changes.slice(0,3));
      if (currSoh.length > 0) {
        bundle.sohItems = currSoh;
        details.push(`Stock On Hand (SOH): ${currSoh.length.toLocaleString("id-ID")} SKU`);
      }
    }

    let detectedPromoConversion: PromoConversionResult | undefined;
    if (activePromoSheets.length > 0) {
      const currPromosBase =
        updateMode === "replace" ? [] : [...(currentData.activePromos || [])];
      const conversion = convertPromoSheetsToStandard(activePromoSheets);
      detectedPromoConversion = conversion;
      totalRows += conversion.totalRowsScanned;

      if (conversion.rows.length > 0) {
        const res = parseActivePromoObjects(
          conversion.rows as unknown as Record<string, unknown>[],
          currPromosBase,
          updateMode
        );
        if (res.list.length > 0) {
          bundle.activePromos = res.list;
          totalMatched += res.matchedCount;
          totalNew += res.newCount;
          samples.push(...res.changes.slice(0, 3));
          details.push(
            `Promo Berjalan: ${conversion.rows.length} baris -> ${res.list.length} aturan promo`
          );
        }
      }
    }

    if (devSheets.length > 0) {
      let currDevices = updateMode === "replace" ? [] : [...currentData.devices];
      let devSamples: UploadChangeSample[] = [];
      devSheets.forEach((sh) => {
        totalRows += sh.rows.length;
        const res = parseDeviceObjects(sh.rows, currDevices, updateMode);
        currDevices = res.list;
        totalMatched += res.matchedCount;
        totalPriceChanged += res.priceChangedCount;
        totalNew += res.newCount;
        devSamples = [...res.changes, ...devSamples];
      });
      if (currDevices.length > 0) {
        bundle.devices = currDevices;
        details.push(
          `Devices: ${currDevices.length.toLocaleString("id-ID")} SKU`
        );
        samples.push(...devSamples.slice(0, 4));
      }
    }

    if (accSheets.length > 0) {
      let currAcc = updateMode === "replace" ? [] : [...currentData.accessories];
      let accSamples: UploadChangeSample[] = [];
      accSheets.forEach((sh) => {
        totalRows += sh.rows.length;
        const res = parseAccessoryObjects(sh.rows, currAcc, updateMode);
        currAcc = res.list;
        totalMatched += res.matchedCount;
        totalPriceChanged += res.priceChangedCount;
        totalNew += res.newCount;
        accSamples = [...res.changes, ...accSamples];
      });
      if (currAcc.length > 0) {
        bundle.accessories = currAcc;
        details.push(
          `Accessories: ${currAcc.length.toLocaleString("id-ID")} SKU`
        );
        samples.push(...accSamples.slice(0, 4));
      }
    }

    if (vasSheets.length > 0) {
      let currVas = updateMode === "replace" ? [] : [...(currentData.masterVas || [])];
      let vasSamples: UploadChangeSample[] = [];
      const vasQoalaRows: Record<string, unknown>[] = [];
      vasSheets.forEach((sh) => {
        totalRows += sh.rows.length;
        const res = parseMasterVasObjects(sh.rows, currVas, updateMode);
        currVas = res.list;
        totalMatched += res.matchedCount;
        totalPriceChanged += res.priceChangedCount;
        totalNew += res.newCount;
        vasSamples = [...res.changes, ...vasSamples];
        sh.rows.forEach((r) => {
          if (isQoalaSapRow(r)) vasQoalaRows.push(r);
        });
      });
      if (currVas.length > 0) {
        bundle.masterVas = currVas;
        details.push(
          `Master VAS: ${currVas.length.toLocaleString("id-ID")} layanan`
        );
        samples.push(...vasSamples.slice(0, 4));
      }
      if (vasQoalaRows.length > 0) {
        const qFromVas = parseQoalaObjects(
          vasQoalaRows,
          bundle.qoala || currentData.qoalaTiers
        );
        if (qFromVas.list.length > 0) {
          bundle.qoala = qFromVas.list;
          totalPriceChanged += qFromVas.priceChangedCount;
          if (!details.some((d) => d.startsWith("Qoala:"))) {
            details.push(
              `Qoala: ${qFromVas.list.length} Tier (${qFromVas.list.length * 3} paket)`
            );
          }
          samples.push(...qFromVas.changes.slice(0, 3));
        }
      }
    }

    if (qoalaSheets.length > 0) {
      let currQoala = bundle.qoala || currentData.qoalaTiers;
      let qoalaSamples: UploadChangeSample[] = [];
      let qoalaChanged = 0;
      for (const sh of qoalaSheets) {
        totalRows += sh.rows.length;
        const qRes = parseQoalaObjects(sh.rows, currQoala);
        if (qRes.list.length > 0) {
          currQoala = qRes.list;
          bundle.qoala = qRes.list;
          qoalaChanged += qRes.priceChangedCount;
          qoalaSamples = [...qRes.changes, ...qoalaSamples];
        }
      }
      if (bundle.qoala && bundle.qoala.length > 0) {
        totalMatched += bundle.qoala.length;
        totalPriceChanged += qoalaChanged;
        if (!details.some((d) => d.startsWith("Qoala:"))) {
          details.push(
            `Qoala: ${bundle.qoala.length} Tier (${bundle.qoala.length * 3} paket)`
          );
        }
        samples.push(...qoalaSamples.slice(0, 3));
      }
    }

    if (promoSheets.length > 0) {
      let banks = updateMode === "replace" ? [] : [...currentData.bankPromos];
      let bnpls = updateMode === "replace" ? [] : [...currentData.bnplProviders];
      let anyPromoParsed = false;
      promoSheets.forEach((sh) => {
        totalRows += sh.rows.length;
        const res = parsePromoAndBnplObjects(sh.rows, banks, bnpls, updateMode);
        if (res.bankPromos.length > 0 || res.bnpl.length > 0) {
          banks = res.bankPromos;
          bnpls = res.bnpl;
          totalMatched += res.matchedCount;
          totalNew += res.newCount;
          anyPromoParsed = true;
        }
      });
      if (anyPromoParsed && banks.length > 0) {
        bundle.bankPromos = banks;
        details.push(`Promo Bank CC: ${banks.length} program`);
      }
      if (anyPromoParsed && bnpls.length > 0) {
        bundle.bnpl = bnpls;
        details.push(`BNPL / PayLater: ${bnpls.length} provider`);
      }
    }

    if (tiSheets.length > 0) {
      let currTi =
        updateMode === "replace" ? [] : [...currentData.tradeInDevices];
      tiSheets.forEach((sh) => {
        totalRows += sh.rows.length;
        const res = parseTradeInObjects(sh.rows, currTi, updateMode);
        currTi = res.list;
        totalMatched += res.matchedCount;
        totalPriceChanged += res.priceChangedCount;
        totalNew += res.newCount;
        samples.push(...res.changes.slice(0, 2));
      });
      if (currTi.length > 0) {
        bundle.tradeIn = currTi;
        details.push(`Trade-In: ${currTi.length} tipe device`);
      }
    }

    if (details.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg:
          "Tidak ada tab atau kolom yang cocok dengan struktur Master Database ASCG.",
      };
    }

    return {
      bundle,
      summary: {
        matchedCount: totalMatched,
        priceChangedCount: totalPriceChanged,
        newCount: totalNew,
        totalParsed: totalRows,
        details,
        sampleChanges: samples.slice(0, 14),
        ...(detectedPromoConversion ? { promoConversion: detectedPromoConversion } : {}),
      },
      ...(detectedPromoConversion ? { promoConversion: detectedPromoConversion } : {}),
    };
  }

  // MODE MODUL TUNGGAL (Wajib Tab Index 0 saja untuk Price List Apple Device, Accessories, VAS)
  if (selectedType === "DEVICES") {
    const sheetsToUse = [sheets[0]];
    let currDevices = updateMode === "replace" ? [] : [...currentData.devices];
    let matchedCount = 0;
    let priceChangedCount = 0;
    let newCount = 0;
    let totalRows = 0;
    let sampleChanges: UploadChangeSample[] = [];

    sheetsToUse.forEach((sh) => {
      totalRows += sh.rows.length;
      const res = parseDeviceObjects(sh.rows, currDevices, updateMode);
      currDevices = res.list;
      matchedCount += res.matchedCount;
      priceChangedCount += res.priceChangedCount;
      newCount += res.newCount;
      sampleChanges = [...res.changes, ...sampleChanges];
    });

    if (currDevices.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg: "Tidak ditemukan baris Device dengan SKU dan harga yang valid.",
      };
    }

    return {
      bundle: { devices: currDevices },
      summary: {
        matchedCount,
        priceChangedCount,
        newCount,
        totalParsed: totalRows,
        details: [
          `Total ${currDevices.length.toLocaleString("id-ID")} Master Devices siap diterapkan`,
        ],
        sampleChanges: sampleChanges.slice(0, 14),
      },
    };
  }

  if (selectedType === "ACCESSORIES") {
    const sheetsToUse = [sheets[0]];
    let currAcc = updateMode === "replace" ? [] : [...currentData.accessories];
    let matchedCount = 0;
    let priceChangedCount = 0;
    let newCount = 0;
    let totalRows = 0;
    let sampleChanges: UploadChangeSample[] = [];

    sheetsToUse.forEach((sh) => {
      totalRows += sh.rows.length;
      const res = parseAccessoryObjects(sh.rows, currAcc, updateMode);
      currAcc = res.list;
      matchedCount += res.matchedCount;
      priceChangedCount += res.priceChangedCount;
      newCount += res.newCount;
      sampleChanges = [...res.changes, ...sampleChanges];
    });

    if (currAcc.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg:
          "Tidak ditemukan baris Accessories dengan SKU dan harga yang valid.",
      };
    }

    return {
      bundle: { accessories: currAcc },
      summary: {
        matchedCount,
        priceChangedCount,
        newCount,
        totalParsed: totalRows,
        details: [
          `Total ${currAcc.length.toLocaleString("id-ID")} Master Accessories siap diterapkan`,
        ],
        sampleChanges: sampleChanges.slice(0, 14),
      },
    };
  }

  if (selectedType === "MASTER_VAS") {
    const sheetsToUse = [sheets[0]];
    let currVas = updateMode === "replace" ? [] : [...(currentData.masterVas || [])];
    let matchedCount = 0;
    let priceChangedCount = 0;
    let newCount = 0;
    let totalRows = 0;
    let sampleChanges: UploadChangeSample[] = [];
    const vasQoalaRows: Record<string, unknown>[] = [];

    sheetsToUse.forEach((sh) => {
      totalRows += sh.rows.length;
      const res = parseMasterVasObjects(sh.rows, currVas, updateMode);
      currVas = res.list;
      matchedCount += res.matchedCount;
      priceChangedCount += res.priceChangedCount;
      newCount += res.newCount;
      sampleChanges = [...res.changes, ...sampleChanges];
      sh.rows.forEach((r) => {
        if (isQoalaSapRow(r)) vasQoalaRows.push(r);
      });
    });

    if (currVas.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg: "Tidak ditemukan baris Master VAS yang valid di file ini.",
      };
    }

    let syncedQoala: QoalaTier[] | undefined;
    const details = [
      `Master VAS: ${currVas.length.toLocaleString("id-ID")} layanan`,
    ];
    if (vasQoalaRows.length > 0) {
      const qFromVas = parseQoalaObjects(vasQoalaRows, currentData.qoalaTiers);
      if (qFromVas.list.length > 0) {
        syncedQoala = qFromVas.list;
        priceChangedCount += qFromVas.priceChangedCount;
        details.push(
          `Qoala: ${qFromVas.list.length} Tier (${qFromVas.list.length * 3} paket)`
        );
      }
    }

    return {
      bundle: {
        masterVas: currVas,
        ...(syncedQoala ? { qoala: syncedQoala } : {}),
      },
      summary: {
        matchedCount,
        priceChangedCount,
        newCount,
        totalParsed: totalRows,
        details,
        sampleChanges: sampleChanges.slice(0, 14),
      },
    };
  }

  if (selectedType === "QOALA") {
    const targetSheets = findSheetsByName([
      "proteksi qoala",
      "price list qoala",
      "qoala",
    ]);
    const sheetsToUse = targetSheets.length > 0 ? targetSheets : [sheets[0]];
    let qList: QoalaTier[] = currentData.qoalaTiers;
    let hasParsedQoala = false;
    let qChanges: UploadChangeSample[] = [];
    let priceChangedCount = 0;
    let totalRows = 0;

    for (const sh of sheetsToUse) {
      totalRows += sh.rows.length;
      const parsed = parseQoalaObjects(sh.rows, qList);
      if (parsed.list.length > 0) {
        qList = parsed.list;
        hasParsedQoala = true;
        qChanges = [...parsed.changes, ...qChanges];
        priceChangedCount += parsed.priceChangedCount;
      }
    }

    if (!hasParsedQoala || qList.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg: "Tidak ditemukan baris tier Qoala yang valid di file ini.",
      };
    }

    return {
      bundle: { qoala: qList },
      summary: {
        matchedCount: qList.length,
        priceChangedCount,
        newCount: 0,
        totalParsed: totalRows,
        details: [
          `Qoala: ${qList.length} Tier (${qList.length * 3} paket 12/18/24 bulan)`,
        ],
        sampleChanges: qChanges.slice(0, 14),
      },
    };
  }

  if (selectedType === "PROMO_CC") {
    const targetSheets = findSheetsByName(["promo cc", "bnpl"]);
    const sh = targetSheets[0] || sheets[0];
    const bankRows = sh.rows.filter((r) => {
      const ni = buildNormalizedRowIndex(r);
      const id = pickColStr(r, ni, "Promo ID", "Bank_ID");
      const kat = pickColStr(r, ni, "Kategori Payment", "Metode Pembayaran");
      return !/^BNPL-/i.test(id) && !/PAYLATER|BNPL|MULTIFINANCE/i.test(kat);
    });
    const res = parsePromoAndBnplObjects(
      bankRows,
      currentData.bankPromos,
      [],
      updateMode
    );
    if (res.bankPromos.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg: "Tidak ditemukan data Promo Bank CC yang valid.",
      };
    }
    return {
      bundle: { bankPromos: res.bankPromos },
      summary: {
        matchedCount: res.matchedCount,
        priceChangedCount: 0,
        newCount: res.newCount,
        totalParsed: sh.rows.length,
        details: [`${res.bankPromos.length} Program Bank CC siap diterapkan`],
        sampleChanges: res.bankPromos.slice(0, 6).map((b) => ({
          id: b.Bank_ID,
          name: `${b.Nama_Bank} (${b.Catatan_Promo})`,
          newPrice: b.Min_Transaksi,
        })),
      },
    };
  }

  if (selectedType === "BNPL") {
    const targetSheets = findSheetsByName(["bnpl", "promo cc"]);
    const sh = targetSheets[0] || sheets[0];
    const bnplRows = sh.rows.filter((r) => {
      const ni = buildNormalizedRowIndex(r);
      const id = pickColStr(r, ni, "Promo ID", "BNPL_ID");
      const kat = pickColStr(r, ni, "Kategori Payment", "Metode Pembayaran");
      return !/^CC-/i.test(id) && !/KARTU KREDIT/i.test(kat);
    });
    const res = parsePromoAndBnplObjects(
      bnplRows,
      [],
      currentData.bnplProviders,
      updateMode
    );
    if (res.bnpl.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg: "Tidak ditemukan data provider BNPL yang valid.",
      };
    }
    return {
      bundle: { bnpl: res.bnpl },
      summary: {
        matchedCount: res.matchedCount,
        priceChangedCount: 0,
        newCount: res.newCount,
        totalParsed: sh.rows.length,
        details: [`${res.bnpl.length} Provider BNPL siap diterapkan`],
        sampleChanges: res.bnpl.slice(0, 6).map((p) => ({
          id: p.BNPL_ID,
          name: `${p.Nama_Provider} (${p.Bunga_Bulanan_Pct}%/bln)`,
          newPrice: p.Biaya_Admin,
        })),
      },
    };
  }

  if (selectedType === "SOH") {
    const targetSheets = sheets.filter(
      (s) =>
        ["soh", "stock", "stok"].some((kw) => s.name.toLowerCase().includes(kw)) ||
        detectSheetDatasetType(s.name, s.rows) === "SOH"
    );
    const sheetsToUse = targetSheets.length > 0 ? targetSheets : [sheets[0]];
    const totalRows=sheetsToUse.reduce((sum,sh)=>sum+sh.rows.length,0);
    const res=parseSohSheetsOnce(sheetsToUse,currentData.sohItems||[],updateMode);
    const currSoh=res.list;
    const {matchedCount,newCount,changes:sampleChanges}=res;

    if (currSoh.length === 0) {
      return {
        bundle: null,
        summary: null,
        errorMsg: "Tidak ditemukan baris Stock On Hand (SOH) dengan SKU yang valid.",
      };
    }

    const totalUnits = currSoh.reduce((s, x) => s + Math.max(0, x.onHandQty), 0);
    return {
      bundle: { sohItems: currSoh },
      summary: {
        matchedCount,
        priceChangedCount: 0,
        newCount,
        totalParsed: totalRows,
        details: [
          `${currSoh.length.toLocaleString("id-ID")} SKU SOH (${totalUnits.toLocaleString("id-ID")} total unit on-hand)`,
        ],
        sampleChanges: sampleChanges.slice(0, 8),
      },
    };
  }

  if (selectedType === "PROMO" || selectedType === "PROMO_VAS") {
    const isVasUpload = selectedType === "PROMO_VAS";
    const conversion = convertPromoSheetsToStandard(sheets);
    const allExisting = Array.isArray(currentData.activePromos)
      ? currentData.activePromos
      : [];
    // Jika replace Promo VAS, pertahankan promo Device & Accessory yang sudah aktif, dan sebaliknya
    const preservedOtherPromos =
      updateMode === "replace"
        ? allExisting.filter((p) =>
            isVasUpload
              ? p.scope !== "VAS" && p.scope !== "Provider"
              : p.scope === "VAS" || p.scope === "Provider"
          )
        : allExisting;
    const targetSubsetForMerge =
      updateMode === "replace"
        ? []
        : allExisting.filter((p) =>
            isVasUpload
              ? p.scope === "VAS" || p.scope === "Provider"
              : p.scope !== "VAS" && p.scope !== "Provider"
          );

    const parsedSubset =
      conversion.rows.length > 0
        ? parseActivePromoObjects(
            conversion.rows as unknown as Record<string, unknown>[],
            targetSubsetForMerge,
            updateMode,
            isVasUpload ? { forceScope: "VAS" } : undefined
          )
        : { list: [], matchedCount: 0, newCount: 0, changes: [] };

    const mergedFinalList = deduplicateActivePromos(
      updateMode === "replace"
        ? [...preservedOtherPromos, ...parsedSubset.list]
        : [
            ...allExisting.filter((p) =>
              isVasUpload
                ? p.scope !== "VAS" && p.scope !== "Provider"
                : p.scope === "VAS" || p.scope === "Provider"
            ),
            ...parsedSubset.list,
          ]
    );

    if (conversion.rows.length === 0 || parsedSubset.list.length === 0) {
      return {
        bundle: null,
        summary: null,
        promoConversion: conversion,
        errorMsg:
          conversion.rowErrors.length > 0
            ? `Tidak ada baris ${isVasUpload ? "Promo VAS" : "Promo"} valid yang dapat dikonversi (${conversion.rowErrors.length} baris bermasalah terdeteksi).`
            : `Tidak ditemukan baris ${isVasUpload ? "Promo VAS (Qoala / Telkomsel / Indosat / XL)" : "Promo Berjalan"} yang valid.`,
      };
    }

    return {
      bundle: { activePromos: mergedFinalList },
      promoConversion: conversion,
      summary: {
        matchedCount: parsedSubset.matchedCount,
        priceChangedCount: 0,
        newCount: parsedSubset.newCount,
        totalParsed: conversion.rows.length,
        details: [
          `${conversion.rows.length.toLocaleString("id-ID")} baris template ${isVasUpload ? "Promo VAS" : "standar"}`,
          `${parsedSubset.list.length} aturan ${isVasUpload ? "Promo VAS (Qoala/Telkomsel/Indosat/XL)" : "Promo"} aktif siap diterapkan`,
          ...(conversion.rowErrors.length > 0
            ? [`${conversion.rowErrors.length} baris dilewati (perlu dicek)`]
            : []),
        ],
        sampleChanges: parsedSubset.changes.slice(0, 8),
        promoConversion: conversion,
      },
    };
  }

  // TRADE_IN
  const targetSheets = findSheetsByName(["tradein", "trade-in", "tradein lak6", "laku6", "lak6"]);
  const sh = targetSheets[0] || sheets[0];
  const res = parseTradeInObjects(sh.rows, currentData.tradeInDevices, updateMode);
  if (res.list.length === 0) {
    return {
      bundle: null,
      summary: null,
      errorMsg: "Tidak ditemukan data Trade-In yang valid.",
    };
  }
  return {
    bundle: { tradeIn: res.list },
    summary: {
      matchedCount: res.matchedCount,
      priceChangedCount: res.priceChangedCount,
      newCount: res.newCount,
      totalParsed: sh.rows.length,
      details: [`${res.list.length} Tipe Device Trade-In siap diterapkan`],
      sampleChanges: res.changes,
    },
  };
}

/**
 * Sinkronkan harga & nama item yang sudah berada di Keranjang ETP apabila
 * harga perangkat, aksesoris, atau proteksi Qoala berubah setelah Upload Excel / CSV.
 */
export function syncCartWithMasterData(
  cart: CartItem[],
  data: {
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoalaTiers?: QoalaTier[];
  }
): CartItem[] {
  if (!Array.isArray(cart) || cart.length === 0) return cart;

  const devBySku = new Map<string, MasterDevice>();
  const devById = new Map<string, MasterDevice>();
  (data.devices || []).forEach((d) => {
    for (const cand of getSkuLookupCandidates(d?.SAP_Article)) {
      if (!devBySku.has(cand)) devBySku.set(cand, d);
    }
    if (d?.Device_ID) devById.set(normalizeSkuKey(d.Device_ID), d);
  });

  const accBySku = new Map<string, AccessoryItem>();
  const accById = new Map<string, AccessoryItem>();
  (data.accessories || []).forEach((a) => {
    for (const cand of getSkuLookupCandidates(a?.SAP_Article)) {
      if (!accBySku.has(cand)) accBySku.set(cand, a);
    }
    if (a?.Acc_ID) accById.set(normalizeSkuKey(a.Acc_ID), a);
  });

  const qoalaBySku = new Map<string, { name: string; price: number }>();
  (data.qoalaTiers || []).forEach((q) => {
    if (!q) return;
    if (q.SKU_12_Bln && q.Premi_12_Bln > 0) {
      for (const cand of getSkuLookupCandidates(q.SKU_12_Bln)) {
        qoalaBySku.set(cand, {
          name: `Proteksi Qoala ${q.Kode_Tier} (12 Bulan)`,
          price: q.Premi_12_Bln,
        });
      }
    }
    if (q.SKU_18_Bln && q.Premi_18_Bln > 0) {
      for (const cand of getSkuLookupCandidates(q.SKU_18_Bln)) {
        qoalaBySku.set(cand, {
          name: `Proteksi Qoala ${q.Kode_Tier} (18 Bulan)`,
          price: q.Premi_18_Bln,
        });
      }
    }
    if (q.SKU_24_Bln && q.Premi_24_Bln > 0) {
      for (const cand of getSkuLookupCandidates(q.SKU_24_Bln)) {
        qoalaBySku.set(cand, {
          name: `Proteksi Qoala ${q.Kode_Tier} (24 Bulan)`,
          price: q.Premi_24_Bln,
        });
      }
    }
  });

  return cart.map((item) => {
    const skuCandidates = getSkuLookupCandidates(item.sku);
    const idKey = normalizeSkuKey(item.id);

    if (item.category === "Device") {
      const matched =
        skuCandidates.map((k) => devBySku.get(k)).find(Boolean) || devById.get(idKey);
      if (matched && matched.Harga_SRP_Promo > 0) {
        return {
          ...item,
          name: formatDeviceDisplayName(matched.Model_Varian, matched.Storage),
          segmen: matched.Segmen_Target,
          price: matched.Harga_SRP_Promo,
        };
      }
    }

    if (item.category === "Accessory") {
      const matched =
        skuCandidates.map((k) => accBySku.get(k)).find(Boolean) || accById.get(idKey);
      if (matched && matched.Harga_Promo > 0) {
        return {
          ...item,
          name: matched.Merek
            ? `${matched.Merek} - ${matched.Nama_Produk}`
            : matched.Nama_Produk,
          brand: matched.Merek,
          bestSeller: matched.Label_Best_Seller === "BEST SELLER",
          price: matched.Harga_Promo,
        };
      }
    }

    if (item.category === "Qoala") {
      const matched = skuCandidates.map((k) => qoalaBySku.get(k)).find(Boolean);
      if (matched && matched.price > 0) {
        return {
          ...item,
          name: matched.name,
          price: matched.price,
        };
      }
    }

    return item;
  });
}
