// src/utils/csvParser.ts
import Papa from "papaparse";
import {
  GOOGLE_SHEET_CSV_URLS,
  SHEETS_FETCH_MAX_RETRIES,
  SHEETS_FETCH_TIMEOUT_MS,
  getSheetCsvUrlCandidatesByKey,
  getSheetTabDisplayName,
  type SheetCsvSourceType,
  type SheetCsvUrlCandidate,
} from "@/config/sheets";
import {
  fetchWithTimeoutRetry,
  formatFriendlySyncError,
} from "@/lib/fetchWithRetry";
import {
  AccessoryCategory5,
  AccessoryItem,
  AppleLobCategory,
  BankPromo,
  BnplProvider,
  ComparisonItem,
  EssentialBundleItem,
  LobDevice,
  MasterDevice,
  MasterVasItem,
  PricelistAccessoryRow,
  PricelistDeviceRow,
  PromoCcBnplTable,
  QoalaTier,
  SegmenTarget,
  TradeInDevice,
} from "@/types/ascg";
import { normalizeAppleLob } from "@/lib/deviceCatalogRules";
import {
  applyProdukFokusToAccessory,
  applyProdukFokusToDevice,
  parseProdukFokusRows,
  parseVerifiedAccessoryBrandRows,
} from "@/lib/produkFokus";
import { parseStaffDirectoryRows } from "@/lib/staffAuth";
import { buildBnplProgramId, resolveBnplAdminMeta } from "@/lib/bnplCascade";

// ============================================================================
// 1. MASTER DATA PROTEKSI QOALA (8 TIER RESMI TERBARU)
// ============================================================================
export const DEFAULT_QOALA_TIERS: QoalaTier[] = [
  {
    Tier_ID: "QOA-01",
    Kode_Tier: "KLABRONZE",
    Nama_Paket: "Qoala Bronze (Rp 0 – Rp 3 Jt)",
    Min_Harga: 0,
    Max_Harga: 3000000,
    Premi_12_Bln: 200000,
    Premi_18_Bln: 250000,
    Premi_24_Bln: 280000,
    SKU_12_Bln: "KLABRONZE-12M",
    SKU_18_Bln: "KLABRONZE-18M",
    SKU_24_Bln: "KLABRONZE-24M",
    Deductible: "10% dari nilai klaim (min. Rp 250.000)",
    Cakupan: "Kerusakan tidak disengaja (layar pecah, cairan) & pencurian dengan kekerasan",
  },
  {
    Tier_ID: "QOA-02",
    Kode_Tier: "KLASILVER",
    Nama_Paket: "Qoala Silver (> Rp 3 Jt – Rp 5 Jt)",
    Min_Harga: 3000001,
    Max_Harga: 5000000,
    Premi_12_Bln: 350000,
    Premi_18_Bln: 435000,
    Premi_24_Bln: 490000,
    SKU_12_Bln: "KLASILVER-12M",
    SKU_18_Bln: "KLASILVER-18M",
    SKU_24_Bln: "KLASILVER-24M",
    Deductible: "10% dari nilai klaim (min. Rp 350.000)",
    Cakupan: "Proteksi layar retak, terkena cairan, & kerusakan fisik tidak terduga",
  },
  {
    Tier_ID: "QOA-03",
    Kode_Tier: "KLAGOLD",
    Nama_Paket: "Qoala Gold (> Rp 5 Jt – Rp 10 Jt)",
    Min_Harga: 5000001,
    Max_Harga: 10000000,
    Premi_12_Bln: 500000,
    Premi_18_Bln: 625000,
    Premi_24_Bln: 700000,
    SKU_12_Bln: "KLAGOLD-12M",
    SKU_18_Bln: "KLAGOLD-18M",
    SKU_24_Bln: "KLAGOLD-24M",
    Deductible: "10% dari nilai klaim (min. Rp 500.000)",
    Cakupan: "Full Protection: Accidental damage, liquid damage, & total loss",
  },
  {
    Tier_ID: "QOA-04",
    Kode_Tier: "KLAEMERALD",
    Nama_Paket: "Qoala Emerald (> Rp 10 Jt – Rp 20 Jt)",
    Min_Harga: 10000001,
    Max_Harga: 20000000,
    Premi_12_Bln: 940000,
    Premi_18_Bln: 1175000,
    Premi_24_Bln: 1315000,
    SKU_12_Bln: "KLAEMERALD-12M",
    SKU_18_Bln: "KLAEMERALD-18M",
    SKU_24_Bln: "KLAEMERALD-24M",
    Deductible: "10% dari nilai klaim (min. Rp 750.000)",
    Cakupan: "Full Protection untuk iPhone Base / iPad / MacBook Entry",
  },
  {
    Tier_ID: "QOA-05",
    Kode_Tier: "KLADIAMOND",
    Nama_Paket: "Qoala Diamond (> Rp 20 Jt – Rp 25 Jt)",
    Min_Harga: 20000001,
    Max_Harga: 25000000,
    Premi_12_Bln: 1410000,
    Premi_18_Bln: 1760000,
    Premi_24_Bln: 1975000,
    SKU_12_Bln: "KLADIAMOND-12M",
    SKU_18_Bln: "KLADIAMOND-18M",
    SKU_24_Bln: "KLADIAMOND-24M",
    Deductible: "10% dari nilai klaim (min. Rp 1.000.000)",
    Cakupan: "Full Protection untuk iPhone Pro / MacBook Air",
  },
  {
    Tier_ID: "QOA-06",
    Kode_Tier: "KLAPLATINUM",
    Nama_Paket: "Qoala Platinum (> Rp 25 Jt – Rp 35 Jt)",
    Min_Harga: 25000001,
    Max_Harga: 35000000,
    Premi_12_Bln: 1890000,
    Premi_18_Bln: 2360000,
    Premi_24_Bln: 2645000,
    SKU_12_Bln: "KLAPLATINUM-12M",
    SKU_18_Bln: "KLAPLATINUM-18M",
    SKU_24_Bln: "KLAPLATINUM-24M",
    Deductible: "10% dari nilai klaim (min. Rp 1.250.000)",
    Cakupan: "Full Protection untuk iPhone Pro Max / iPad Pro / MacBook Pro",
  },
  {
    Tier_ID: "QOA-07",
    Kode_Tier: "KLATITANIUM",
    Nama_Paket: "Qoala Titanium (> Rp 35 Jt – Rp 50 Jt)",
    Min_Harga: 35000001,
    Max_Harga: 50000000,
    Premi_12_Bln: 2670000,
    Premi_18_Bln: 3335000,
    Premi_24_Bln: 3735000,
    SKU_12_Bln: "KLATITANIUM-12M",
    SKU_18_Bln: "KLATITANIUM-18M",
    SKU_24_Bln: "KLATITANIUM-24M",
    Deductible: "10% dari nilai klaim (min. Rp 1.500.000)",
    Cakupan: "Full Protection Flagship High-Capacity & MacBook Pro M4/M5",
  },
  {
    Tier_ID: "QOA-08",
    Kode_Tier: "KLAVVIP",
    Nama_Paket: "Qoala VVIP (> Rp 50 Jt – Rp 65 Jt+)",
    Min_Harga: 50000001,
    Max_Harga: 150000000,
    Premi_12_Bln: 3620000,
    Premi_18_Bln: 4525000,
    Premi_24_Bln: 5065000,
    SKU_12_Bln: "KLAVVIP-12M",
    SKU_18_Bln: "KLAVVIP-18M",
    SKU_24_Bln: "KLAVVIP-24M",
    Deductible: "10% dari nilai klaim (min. Rp 2.000.000)",
    Cakupan: "Ultra-Premium Full Protection untuk perangkat > Rp 50 Juta",
  },
];

// ============================================================================
// 2. HELPER UTILITIES
// ============================================================================
export function parseCurrency(raw: unknown): number {
  if (typeof raw === "number") return isNaN(raw) ? 0 : Math.round(raw);
  if (!raw) return 0;
  let str = String(raw).trim();
  if (!str || str === "-" || str.startsWith("#")) return 0;
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(str)) {
    return Math.round(Number(str));
  }
  const isNegative = (str.startsWith("(") && str.endsWith(")")) || str.startsWith("-");
  str = str.replace(/rp|idr/gi, "").replace(/\s+/g, "").replace(/[()]/g, "");
  str = str.replace(/,-$/, "").replace(/[.,]00$/, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(str)) {
    str = str.replace(/,\d{1,2}$/, "").replace(/\./g, "");
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(str)) {
    str = str.replace(/\.\d{1,2}$/, "").replace(/,/g, "");
  } else if (/^-?\d+([.,]\d{1,2})?$/.test(str)) {
    const normalized = str.replace(",", ".");
    const parsedSimple = parseFloat(normalized);
    if (!isNaN(parsedSimple)) {
      return Math.round(isNegative ? -Math.abs(parsedSimple) : parsedSimple);
    }
  }
  const cleaned = str.replace(/[^0-9.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "");
  const val = parseFloat(cleaned);
  if (isNaN(val)) return 0;
  return Math.round(isNegative ? -Math.abs(val) : val);
}

export function normalizeLob(rawCat: string, desc = ""): AppleLobCategory {
  const resolved = normalizeAppleLob(rawCat, desc);
  if (resolved !== "Other") return resolved;
  const combined = `${rawCat} ${desc}`.toUpperCase();
  if (combined.includes("WATCH")) return "Apple Watch";
  if (combined.includes("MAC")) return "MacBook";
  if (combined.includes("IPAD")) return "iPad";
  if (combined.includes("IPHONE") || combined.includes("SMARTPHONE")) return "iPhone";
  return "AirPods";
}

export function detectSegmenTarget(lob: AppleLobCategory, text: string): SegmenTarget {
  const u = text.toUpperCase();
  if (lob === "Apple Watch" || lob === "AirPods") return "Ecosystem";
  if (u.includes("PRO") || u.includes("MAX") || u.includes("ULTRA") || u.includes("STUDIO")) {
    return "Pro/Flagship";
  }
  return "Base/Entry";
}

export function extractStorage(desc: string): string {
  const m = desc.match(/\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB|4TB|8TB|38MM|40MM|41MM|42MM|44MM|45MM|46MM|49MM)\b/i);
  return m ? m[1].toUpperCase() : "-";
}

export function extractCleanModelName(desc: string): string {
  return desc
    .replace(/-IND25|-IND|-PAC|-SOA|-CIT/gi, "")
    .replace(/\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB|4TB|8TB)\b/gi, "")
    .replace(
      /\b(BLACK TITANIUM|WHITE TITANIUM|NATURAL TITANIUM|DESERT TITANIUM|COSMIC ORANGE|DEEP BLUE|MIST BLUE|NIGHT SKY|STAR WHITE|BURGUNDY|GLACIER|ULTRAMARINE|TEAL|STARLIGHT|MIDNIGHT|SPACE GREY|SPACE GRAY|SPACE BLACK|SILVER|GOLD|ROSE GOLD|SKY BLUE|BLUE|PINK|PURPLE|GREEN|SAGE|LAVENDER|YELLOW|BLACK|WHITE)\b/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
}

export function getQoalaTierForPrice(
  price: number,
  tiers: QoalaTier[] = DEFAULT_QOALA_TIERS
): QoalaTier {
  const deviceBracketTiers = tiers.filter((t) => {
    const code = String(t?.Kode_Tier || "").toUpperCase();
    return !code.includes("ACCY") && code !== "KLADUO";
  });
  const pool = deviceBracketTiers.length > 0 ? deviceBracketTiers : tiers;
  const sorted = [...pool].sort((a, b) => a.Min_Harga - b.Min_Harga);
  return sorted.find((t) => price >= t.Min_Harga && price <= t.Max_Harga) || sorted[sorted.length - 1];
}

export type SheetSyncTabState = "ok" | "fallback_gid" | "empty" | "failed" | "skipped";

export interface SheetTabSyncStatus {
  key: string;
  tabName: string;
  status: SheetSyncTabState;
  rowCount: number;
  source?: SheetCsvSourceType;
  usedFallbackGid?: boolean;
  error?: string;
}

export type SheetSyncMode = "quick" | "full";

export function isHtmlOrInvalidCsvPayload(text: string): boolean {
  const trimmed = String(text || "").trim();
  if (!trimmed) return true;
  if (/^\s*(?:<!doctype\s+html|<html\b|<head\b|<body\b|<script\b|<\?xml)/i.test(trimmed)) {
    return true;
  }
  // Google Sheets login/interstitial HTML pages sometimes start with comments before <html>
  if (/^<!--[\s\S]*-->\s*<(?:!doctype|html)/i.test(trimmed)) {
    return true;
  }
  return false;
}

function hasAnyNonEmptyCsvCell(rows: string[][]): boolean {
  return rows.some((row) =>
    Array.isArray(row) && row.some((cell) => String(cell ?? "").trim() !== "")
  );
}

export async function fetchSheetCsvRowsWithFallback(
  candidatesOrUrl: string | SheetCsvUrlCandidate[],
  meta?: { key?: string; tabName?: string }
): Promise<{ rows: string[][]; status: SheetTabSyncStatus }> {
  const candidates: SheetCsvUrlCandidate[] = Array.isArray(candidatesOrUrl)
    ? candidatesOrUrl.filter((c) => Boolean(c && c.url && c.url.trim()))
    : String(candidatesOrUrl || "").trim()
    ? [{ url: String(candidatesOrUrl).trim(), source: "custom" }]
    : [];

  const key = meta?.key || "CUSTOM";
  const tabName = meta?.tabName || key;

  if (candidates.length === 0) {
    return {
      rows: [],
      status: {
        key,
        tabName,
        status: "skipped",
        rowCount: 0,
        error: "URL belum dikonfigurasi",
      },
    };
  }

  let sawNonEmptyError = false;
  let lastError = "";

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    try {
      const res = await fetchWithTimeoutRetry(
        candidate.url,
        { cache: "no-store" },
        {
          timeoutMs: SHEETS_FETCH_TIMEOUT_MS,
          maxRetries: SHEETS_FETCH_MAX_RETRIES,
        }
      );
      if (!res.ok) {
        sawNonEmptyError = true;
        lastError = formatFriendlySyncError({
          statusCode: res.status,
          context: "sheets",
        });
        continue;
      }

      const contentType = String(res.headers?.get?.("content-type") || "").toLowerCase();
      const text = await res.text();
      if (contentType.includes("text/html") || isHtmlOrInvalidCsvPayload(text)) {
        sawNonEmptyError = true;
        lastError = contentType.includes("text/html") || /<html|<!doctype/i.test(text)
          ? "Respons HTML (bukan CSV)"
          : "CSV kosong";
        continue;
      }

      const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
      const rows = Array.isArray(parsed.data) ? parsed.data : [];
      if (!hasAnyNonEmptyCsvCell(rows)) {
        lastError = "Tidak ada baris data";
        continue;
      }

      if (
        key !== "PRICE_LIST_APPLE_DEVICE" &&
        key !== "PRICE_LIST_ACCESSORIES" &&
        key !== "MASTER_DEVICES"
      ) {
        const sampleHead = rows
          .slice(0, 6)
          .flat()
          .join(" ")
          .toUpperCase();
        if (
          sampleHead.includes("INFINITE ARTICLE") &&
          sampleHead.includes("DIGIMAP PRICE LIST")
        ) {
          sawNonEmptyError = true;
          lastError = "Respons fallback tab utama (nama tab tidak cocok)";
          continue;
        }
        if (key === "PRODUK_FOKUS") {
          const looksLikeWrongTab =
            sampleHead.includes("INFINITE ARTICLE") ||
            (sampleHead.includes("SAPDESCRIPTION") && sampleHead.includes("NORMAL PRICE")) ||
            (sampleHead.includes("ARTICLE MAPEMALL") && sampleHead.includes("CURRENT SRP CASH")) ||
            (sampleHead.includes("DEVICE_ID") && sampleHead.includes("MODEL_VARIAN")) ||
            (sampleHead.includes("ACC_ID") && sampleHead.includes("NAMA_PRODUK")) ||
            (sampleHead.includes("PROMO ID") && sampleHead.includes("KATEGORI PAYMENT")) ||
            sampleHead.includes("TRADEIN ID");
          if (looksLikeWrongTab || (parseProdukFokusRows(rows).length === 0 && parseVerifiedAccessoryBrandRows(rows) === null)) {
            sawNonEmptyError = true;
            lastError = "Header/isi tab bukan 13. Produk Best Seller";
            continue;
          }
        }
      }

      const usedFallbackGid = i > 0 && candidate.source === "gid";
      if (usedFallbackGid) {
        const sampleHead = rows
          .slice(0, 8)
          .flat()
          .join(" ")
          .toUpperCase();
        const headerChecks: Record<string, string[]> = {
          MASTER_DEVICES: ["DEVICE_ID", "SAP_ARTICLE", "MODEL_VARIAN", "HARGA"],
          MASTER_ACCESSORIES: ["ACC_ID", "SAP_ARTICLE", "NAMA_PRODUK", "HARGA", "NORMAL PRICE", "SRP"],
          MASTER_PROMO_ACC: ["KODE PROMO", "NAMA PROMO", "TARGET SKU", "NOMINAL DISKON", "PROMO TYPE"],
          MASTER_VAS: ["SKU", "VAS", "QOALA", "LAYANAN", "HARGA"],
          PROTEKSI_QOALA: ["QOALA", "KLA", "PREMI", "PROTEKSI", "HARGA UNIT"],
          PROMO_CC_BNPL: ["BANK", "BNPL", "CICILAN", "PROMO", "TENOR", "DISKON"],
          TRADEIN_LAKU6: ["TRADEIN", "GRADE", "MODEL", "TIPE", "LAKU6"],
        };
        const requiredHints = headerChecks[key];
        if (
          requiredHints &&
          !requiredHints.some((hint) => sampleHead.includes(hint))
        ) {
          sawNonEmptyError = true;
          lastError = `Header tab fallback GID tidak cocok untuk ${tabName}`;
          continue;
        }
      }

      const nonEmptyRowCount = rows.filter(
        (r) => Array.isArray(r) && r.some((cell) => String(cell ?? "").trim() !== "")
      ).length;

      return {
        rows,
        status: {
          key,
          tabName,
          status: usedFallbackGid ? "fallback_gid" : "ok",
          rowCount: nonEmptyRowCount,
          source: candidate.source,
          usedFallbackGid,
        },
      };
    } catch (err) {
      sawNonEmptyError = true;
      const isTimeout =
        err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      lastError = formatFriendlySyncError({
        statusCode: 0,
        context: "sheets",
        isTimeout,
        isNetwork: !isTimeout,
      });
    }
  }

  return {
    rows: [],
    status: {
      key,
      tabName,
      status: sawNonEmptyError ? "failed" : "empty",
      rowCount: 0,
      error: lastError || "Data kosong",
    },
  };
}

export async function fetchSheetCsvRows(
  csvUrl: string | SheetCsvUrlCandidate[]
): Promise<string[][]> {
  const { rows } = await fetchSheetCsvRowsWithFallback(csvUrl);
  return rows;
}

// ============================================================================
// 3. PARSER PER TAB MASTER DATABASE (SESUAI INTERFACE src/types/ascg.ts)
// ============================================================================

const HEADER_OR_JUNK_RE =
  /DIGIMAP\s+PRICE\s+LIST|PRICE\s+LIST|MASTER\s+DATABASE|PT\.?\s*MAP|SKEMA\s+PROTEKSI|RATA-RATA|TOTAL\s+PROMO|SKU\s*\/\s*ARTICLE\s*CODE|^SAP\s*ARTICLE$|^INFINITE\s+ARTICLE$|^SAPDESCRIPTION$|^METODE\s+PEMBAYARAN$|^KATEGORI\s+PAYMENT$|^TRADEIN\s+ID$|^PLAN\s+ID$|^PROMO\s+ID$|^#(ERROR|REF|N\/A|VALUE|DIV|NAME)/i;

export function isSpreadsheetHeaderOrJunk(text: string): boolean {
  const s = String(text || "").trim();
  if (!s || s === "0" || s.startsWith("#")) return true;
  if (HEADER_OR_JUNK_RE.test(s)) return true;
  if (/^Update\s+\d{1,2}\s+\w+\s+\d{4}$/i.test(s)) return true;
  return false;
}

export function parsePricelistDevicesRows(rows: string[][]): PricelistDeviceRow[] {
  const list: PricelistDeviceRow[] = [];
  let currentGroup = "";

  for (const row of rows) {
    const col0 = (row[0] || "").trim();
    const article = (row[1] || "").trim();
    const desc = (row[2] || "").trim();
    const rawCat = (row[3] || "").trim();
    const cleanSku = (row[4] || "").trim();

    if (!article && col0) {
      if (!isSpreadsheetHeaderOrJunk(col0)) {
        currentGroup = col0;
      }
      continue;
    }

    if (!article || isSpreadsheetHeaderOrJunk(article)) {
      continue;
    }

    const normal = parseCurrency(row[5]);
    const promo = parseCurrency(row[6]) || normal;

    // Baris section header di kolom B (mis. "Macbook Air 2021", "MBA M2 15", "iMAC NPI 2024") tidak punya deskripsi & harga 0
    if (!desc && normal <= 0 && promo <= 0) {
      currentGroup = article;
      continue;
    }

    if (normal <= 0 && promo <= 0) {
      continue;
    }

    const remarks = (row[8] || "").trim();
    const statusCol = `${row[14] || ""} ${row[12] || ""} ${row[11] || ""}`.trim().toUpperCase();
    const lob = normalizeLob(rawCat, desc);

    list.push({
      SAP_Article: article,
      SAP_Description: desc || article,
      Category: lob,
      Barcode_EAN: cleanSku || article.replace(/\//g, "-"),
      Seri_Group: currentGroup || extractCleanModelName(desc),
      Normal_Price: normal || promo,
      Promotion_Price: promo,
      Nominal_Diskon: Math.max(0, (normal || promo) - promo),
      Remarks: remarks,
      Status: statusCol.includes("EOL") ? "EOL" : promo < normal ? "Promo" : "Active",
    });
  }
  return list;
}

export function parseMergedMasterDevices(
  masterRows: string[][],
  pricelistRows: string[][]
): MasterDevice[] {
  const bySku = new Map<string, MasterDevice>();
  const pricelistItems = parsePricelistDevicesRows(pricelistRows);

  // Tahap 1: Masukkan seluruh article dari PRICE LIST APPLE DEVICE
  pricelistItems.forEach((pl, idx) => {
    const segmen = detectSegmenTarget(pl.Category, pl.SAP_Description);
    bySku.set(pl.SAP_Article.toUpperCase(), {
      Device_ID: `PL-DEV-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: pl.SAP_Article,
      Barcode_EAN: pl.Barcode_EAN || pl.SAP_Article.replace(/\//g, "-"),
      Kategori: pl.Category,
      Seri_Keluarga: pl.Seri_Group,
      Model_Varian: pl.SAP_Description,
      Segmen_Target: segmen,
      Storage: extractStorage(pl.SAP_Description),
      MSRP_Normal: pl.Normal_Price,
      Harga_SRP_Promo: pl.Promotion_Price,
      Nominal_Diskon: pl.Nominal_Diskon,
      Periode_Promo: pl.Remarks,
      Status_SKU: pl.Status,
      Casing_Compatibility_Tier: segmen === "Pro/Flagship" ? "Pro Series" : "Base Series",
      Layar_Refresh_Rate: "-",
      Chipset_AI: "-",
      Kamera_Utama: "-",
      Baterai_Port: "-",
      Material: "-",
      Remarks: pl.Remarks,
    });
  });

  // Tahap 2: Gabungkan & perkaya dengan data spesifikasi dari 1. Master Devices (deteksi header dinamis agar kolom tambahan spt S/N tidak menggeser kolom)
  let headerRowIdx = -1;
  const colIndexMap = new Map<string, number>();
  for (let i = 0; i < Math.min(12, masterRows.length); i++) {
    const r = masterRows[i] || [];
    const normalizedCells = r.map((c, cIdx) => {
      let s = String(c || "").replace(/\s+/g, " ").trim();
      if (cIdx === 0 && /SKU\s*\/\s*Article Code/i.test(s)) {
        const m = s.match(/(SKU\s*\/\s*Article Code)$/i);
        if (m) s = m[1];
      }
      return s.toLowerCase();
    });
    if (
      normalizedCells.some(
        (c) =>
          c === "sku / article code" ||
          c === "sap article" ||
          c === "nama produk lengkap"
      )
    ) {
      headerRowIdx = i;
      normalizedCells.forEach((cell, colIdx) => {
        if (cell && !colIndexMap.has(cell)) colIndexMap.set(cell, colIdx);
      });
      break;
    }
  }

  const findMasterDevCol = (aliases: string[], fallbackIdx: number): number => {
    for (const alias of aliases) {
      const exact = colIndexMap.get(alias);
      if (exact !== undefined) return exact;
      for (const [hdr, idx] of Array.from(colIndexMap.entries())) {
        if (hdr.includes(alias)) return idx;
      }
    }
    return fallbackIdx;
  };

  const hasHeader = headerRowIdx >= 0;
  const hasSnShiftNoHeader =
    !hasHeader &&
    masterRows.some((r) => {
      if (!r || r.length < 21) return false;
      const c0 = String(r[0] || "").trim();
      const c3 = String(r[3] || "").trim();
      return (
        c0 !== "" &&
        !isSpreadsheetHeaderOrJunk(c0) &&
        /^(iphone|ipad|macbook|apple\s*watch|airpods|mac\s*&?\s*watch)$/i.test(c3)
      );
    });
  const shift = hasSnShiftNoHeader ? 1 : 0;

  const idxSku = hasHeader ? findMasterDevCol(["sku / article code", "sap article"], 0) : 0;
  const idxCleanSku = hasHeader ? findMasterDevCol(["clean sku / mpn", "clean sku", "barcode"], 1) : 1;
  const idxUpc = hasHeader ? findMasterDevCol(["s/n / upc", "upc", "ean"], 2) : 2;
  const idxLob = hasHeader ? findMasterDevCol(["kategori / lob", "kategori", "lob"], 3) : 2 + shift;
  const idxNama = hasHeader ? findMasterDevCol(["nama produk lengkap", "model_varian", "sapdescription"], 4) : 3 + shift;
  const idxSeri = hasHeader ? findMasterDevCol(["model series", "seri_keluarga"], 5) : 4 + shift;
  const idxStorage = hasHeader ? findMasterDevCol(["kapasitas / ukuran", "kapasitas", "storage"], 6) : 5 + shift;
  const idxWarna = hasHeader ? findMasterDevCol(["warna / finish", "warna"], 7) : 6 + shift;
  const idxNormal = hasHeader ? findMasterDevCol(["harga normal (srp)", "harga normal", "current srp cash", "normal price", "msrp"], 8) : 7 + shift;
  const idxPromo = hasHeader ? findMasterDevCol(["harga jual aktif", "harga promo", "promotion price", "repricing cash", "promo price"], 9) : 8 + shift;
  const idxDiskon = hasHeader ? findMasterDevCol(["nominal diskon", "diskon", "hemat", "selisih"], 10) : 9 + shift;
  const idxPeriode = hasHeader ? findMasterDevCol(["periode & kode promo", "periode"], 11) : 10 + shift;
  const idxStatus = hasHeader ? findMasterDevCol(["status sku", "status"], 12) : 11 + shift;
  const idxTahun = hasHeader ? findMasterDevCol(["tahun rilis"], 13) : 12 + shift;
  const idxLayar = hasHeader ? findMasterDevCol(["layar & refresh rate", "layar"], 14) : 13 + shift;
  const idxChip = hasHeader ? findMasterDevCol(["chipset", "chipset_ai"], 15) : 14 + shift;
  const idxKamera = hasHeader ? findMasterDevCol(["kamera utama", "kamera"], 16) : 15 + shift;
  const idxBaterai = hasHeader ? findMasterDevCol(["baterai & port", "baterai"], 17) : 16 + shift;
  const idxMaterial = hasHeader ? findMasterDevCol(["material"], 18) : 17 + shift;
  const idxKsp = hasHeader ? findMasterDevCol(["key selling points"], 19) : 18 + shift;
  const idxBundling = hasHeader ? findMasterDevCol(["rekomendasi bundling"], 20) : 19 + shift;

  masterRows.forEach((row, idx) => {
    if (hasHeader && idx <= headerRowIdx) return;
    const sku = (row[idxSku] || "").trim();
    if (!sku || isSpreadsheetHeaderOrJunk(sku)) return;

    const existing = bySku.get(sku.toUpperCase());
    const rawNama = (row[idxNama] || "").trim();
    const namaProduk = rawNama || existing?.Model_Varian || sku;
    if (isSpreadsheetHeaderOrJunk(namaProduk)) return;

    const lob = normalizeLob((row[idxLob] || "").trim(), namaProduk);
    const segmen = detectSegmenTarget(lob, namaProduk);
    const normal = parseCurrency(row[idxNormal]) || existing?.MSRP_Normal || 0;
    const rawPromoParsed = parseCurrency(row[idxPromo]);
    const explicitDiskon = Math.abs(parseCurrency(row[idxDiskon]));
    const promo =
      rawPromoParsed > 0
        ? rawPromoParsed
        : explicitDiskon > 0 && normal > explicitDiskon
        ? normal - explicitDiskon
        : existing?.Harga_SRP_Promo || normal;
    if (normal <= 0 && promo <= 0) return;

    const rawCleanSku = (row[idxCleanSku] || "").trim();
    const rawUpc = idxUpc >= 0 ? (row[idxUpc] || "").trim() : "";

    bySku.set(sku.toUpperCase(), {
      Device_ID: existing?.Device_ID || `MD-DEV-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: sku,
      Barcode_EAN: rawCleanSku || existing?.Barcode_EAN || sku.replace(/\//g, "-"),
      ...(rawUpc || existing?.UPC ? { UPC: rawUpc || existing?.UPC } : {}),
      Kategori: lob,
      Seri_Keluarga: (row[idxSeri] || "").trim() || existing?.Seri_Keluarga || extractCleanModelName(namaProduk),
      Model_Varian: namaProduk,
      Segmen_Target: segmen,
      Storage: (row[idxStorage] || "").trim() || existing?.Storage || extractStorage(namaProduk),
      Warna: (row[idxWarna] || "").trim() || existing?.Warna,
      MSRP_Normal: normal || promo,
      Harga_SRP_Promo: promo,
      Nominal_Diskon: explicitDiskon > 0 ? explicitDiskon : Math.max(0, (normal || promo) - promo),
      Periode_Promo: (row[idxPeriode] || "").trim() || existing?.Periode_Promo,
      Status_SKU: (row[idxStatus] || "").trim() || existing?.Status_SKU || "Active",
      Tahun_Rilis: (row[idxTahun] || "").trim(),
      Casing_Compatibility_Tier: segmen === "Pro/Flagship" ? "Pro Series" : "Base Series",
      Layar_Refresh_Rate: (row[idxLayar] || "").trim() || existing?.Layar_Refresh_Rate || "-",
      Chipset_AI: (row[idxChip] || "").trim() || existing?.Chipset_AI || "-",
      Kamera_Utama: (row[idxKamera] || "").trim() || existing?.Kamera_Utama || "-",
      Baterai_Port: (row[idxBaterai] || "").trim() || existing?.Baterai_Port || "-",
      Material: (row[idxMaterial] || "").trim() || existing?.Material || "-",
      Key_Selling_Points: (row[idxKsp] || "").trim(),
      Rekomendasi_Bundling: (row[idxBundling] || "").trim(),
      Remarks: (row[idxPeriode] || "").trim() || existing?.Remarks,
    });
  });

  return Array.from(bySku.values());
}

export function parsePricelistAccessoriesRows(rows: string[][]): PricelistAccessoryRow[] {
  const list: PricelistAccessoryRow[] = [];
  for (const row of rows) {
    const brand = (row[0] || "").trim();
    const article = (row[1] || "").trim();
    const mapemall = (row[2] || "").trim();
    const desc = (row[3] || "").trim();
    const cat = (row[4] || "").trim();

    if (
      !article ||
      isSpreadsheetHeaderOrJunk(article) ||
      isSpreadsheetHeaderOrJunk(brand) ||
      brand.includes("PT. MAP") ||
      brand.includes("Digimap")
    ) {
      continue;
    }

    const refSrp = parseCurrency(row[5]);
    const currSrp = parseCurrency(row[6]) || refSrp;
    const repricing = parseCurrency(row[7]) || currSrp;
    if (refSrp <= 0 && currSrp <= 0 && repricing <= 0) continue;

    const remarks = `${row[8] || ""} ${row[9] || ""}`.trim();

    list.push({
      Brand: brand || "APPLE",
      SAP_Article: article,
      Article_Mapemall: mapemall,
      SAP_Description: desc || article,
      Category: cat || "Accessories",
      Reference_SRP: refSrp || repricing,
      Current_SRP_Cash: currSrp || repricing,
      Repricing_Cash: repricing,
      Remarks: remarks,
    });
  }
  return list;
}

export function parseMergedMasterAccessories(
  masterRows: string[][],
  pricelistRows: string[][]
): AccessoryItem[] {
  const bySku = new Map<string, AccessoryItem>();
  const pricelistItems = parsePricelistAccessoriesRows(pricelistRows);

  // Tahap 1: Masukkan seluruh 4.200+ article dari PRICE LIST ACCESSORIES
  pricelistItems.forEach((pl, idx) => {
    const hargaAktif = pl.Repricing_Cash > 0 ? pl.Repricing_Cash : pl.Current_SRP_Cash;
    const hargaNormal = pl.Reference_SRP || hargaAktif;

    bySku.set(pl.SAP_Article.toUpperCase(), {
      Acc_ID: `PL-ACC-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: pl.SAP_Article,
      Barcode_EAN: pl.Article_Mapemall || pl.SAP_Article,
      Kategori_Aksesoris: pl.Category,
      LOB_Target: detectAccessoryLob(pl.SAP_Description),
      Tier_Casing:
        hargaAktif <= 550000
          ? "Entry / Value Tier"
          : hargaAktif <= 900000
          ? "Mid Protection Tier"
          : "Premium / Original Tier",
      Merek: pl.Brand,
      Nama_Produk: pl.SAP_Description,
      Label_Best_Seller: "Regular",
      Tag_Value_Utama: [pl.Category, pl.Brand].filter(Boolean),
      Kompatibilitas_Segmen: detectAccessoryCompatibility(pl.SAP_Description),
      Harga_Normal: hargaNormal,
      Harga_Promo: hargaAktif,
      Nominal_Diskon: Math.max(0, hargaNormal - hargaAktif),
      Keterangan_Promo: pl.Remarks,
      Status_SKU: pl.Remarks.toUpperCase().includes("ZOUT") && hargaAktif === 0 ? "EOL" : "Active",
      Material_Proteksi: "-",
    });
  });

  // Tahap 2: Gabungkan & perkaya dengan data kurasi dari 3. Master Accessories (deteksi header dinamis agar kolom S/N tidak menggeser kolom)
  let accHeaderRowIdx = -1;
  const accColMap = new Map<string, number>();
  for (let i = 0; i < Math.min(12, masterRows.length); i++) {
    const r = masterRows[i] || [];
    const normalizedCells = r.map((c, cIdx) => {
      let s = String(c || "").replace(/\s+/g, " ").trim();
      if (cIdx === 0 && /SKU\s*\/\s*Article Code/i.test(s)) {
        const m = s.match(/(SKU\s*\/\s*Article Code)$/i);
        if (m) s = m[1];
      }
      return s.toLowerCase();
    });
    if (
      normalizedCells.some(
        (c) =>
          c === "sku / article code" ||
          c === "sap article" ||
          c === "nama produk lengkap"
      )
    ) {
      accHeaderRowIdx = i;
      normalizedCells.forEach((cell, colIdx) => {
        if (colIdx < 18 && cell && !accColMap.has(cell)) accColMap.set(cell, colIdx);
      });
      break;
    }
  }

  const findAccCol = (aliases: string[], fallbackIdx: number): number => {
    for (const alias of aliases) {
      const exact = accColMap.get(alias);
      if (exact !== undefined) return exact;
      for (const [hdr, idx] of Array.from(accColMap.entries())) {
        if (hdr.includes(alias)) return idx;
      }
    }
    return fallbackIdx;
  };

  const hasAccHeader = accHeaderRowIdx >= 0;
  const hasAccSnShiftNoHeader =
    !hasAccHeader &&
    masterRows.some((r) => {
      if (!r || r.length < 16) return false;
      const c0 = String(r[0] || "").trim();
      const c1 = String(r[1] || "").trim();
      const c7 = parseCurrency(r[7]);
      const c8 = parseCurrency(r[8]);
      return c0 !== "" && !isSpreadsheetHeaderOrJunk(c0) && (c1 === "" || /^\d+$/.test(c1)) && (c7 > 0 || c8 > 0);
    });
  const accShift = hasAccSnShiftNoHeader ? 1 : 0;

  const idxAccSku = hasAccHeader ? findAccCol(["sku / article code", "sap article"], 0) : 0;
  const idxAccSn = hasAccHeader ? findAccCol(["s/n", "serial number", "sn"], 1) : accShift ? 1 : -1;
  const idxAccBrand = hasAccHeader ? findAccCol(["brand / merek", "brand", "merek"], 2) : 1 + accShift;
  const idxAccKat = hasAccHeader ? findAccCol(["kategori aksesoris", "kategori"], 3) : 2 + accShift;
  const idxAccNama = hasAccHeader ? findAccCol(["nama produk lengkap", "nama produk"], 4) : 3 + accShift;
  const idxAccKompat = hasAccHeader ? findAccCol(["kompatibilitas device", "kompatibilitas"], 5) : 4 + accShift;
  const idxAccVarian = hasAccHeader ? findAccCol(["varian / spesifikasi", "varian"], 6) : 5 + accShift;
  const idxAccNormal = hasAccHeader ? findAccCol(["harga normal (srp)", "harga normal"], 7) : 6 + accShift;
  const idxAccPromo = hasAccHeader ? findAccCol(["harga jual aktif", "harga promo"], 8) : 7 + accShift;
  const idxAccDiskon = hasAccHeader ? findAccCol(["nominal diskon"], 9) : 8 + accShift;
  const idxAccKetPromo = hasAccHeader ? findAccCol(["keterangan promo"], 10) : 9 + accShift;
  const idxAccStatus = hasAccHeader ? findAccCol(["status sku", "status"], 11) : 10 + accShift;
  const idxAccTier = hasAccHeader ? findAccCol(["tier harga", "tier"], 12) : 11 + accShift;
  const idxAccMaterial = hasAccHeader ? findAccCol(["material & fitur", "material"], 13) : 12 + accShift;
  const idxAccProfil = hasAccHeader ? findAccCol(["profil customer", "profil"], 14) : 13 + accShift;
  const idxAccPrioritas = hasAccHeader ? findAccCol(["prioritas bundling", "prioritas"], 15) : 14 + accShift;

  masterRows.forEach((row, idx) => {
    if (hasAccHeader && idx <= accHeaderRowIdx) return;
    const sku = (row[idxAccSku] || "").trim();
    if (!sku || isSpreadsheetHeaderOrJunk(sku)) return;

    const existing = bySku.get(sku.toUpperCase());
    const nama = (row[idxAccNama] || "").trim() || existing?.Nama_Produk || sku;
    if (isSpreadsheetHeaderOrJunk(nama)) return;

    const normal = parseCurrency(row[idxAccNormal]) || existing?.Harga_Normal || 0;
    const promo = parseCurrency(row[idxAccPromo]) || existing?.Harga_Promo || normal;
    if (normal <= 0 && promo <= 0) return;

    const rawSn = idxAccSn >= 0 ? (row[idxAccSn] || "").trim() : "";
    const prioritas = (row[idxAccPrioritas] || "").trim();
    const rawKat = String(row[idxAccKat] || "").trim();
    const kat = (rawKat && rawKat !== "-" ? rawKat : "") || existing?.Kategori_Aksesoris || "Aksesoris";
    const rawTier = String(row[idxAccTier] || "").trim();
    const tier = (rawTier && rawTier !== "-" ? rawTier : "") || existing?.Tier_Casing || "Mid Protection Tier";

    bySku.set(sku.toUpperCase(), {
      Acc_ID: existing?.Acc_ID || `MA-ACC-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: sku,
      Barcode_EAN: existing?.Barcode_EAN || sku,
      ...(rawSn || existing?.Serial_Number
        ? { Serial_Number: rawSn || existing?.Serial_Number }
        : {}),
      Kategori_Aksesoris: kat,
      LOB_Target: detectAccessoryLob(nama),
      Tier_Casing: tier,
      Merek: (row[idxAccBrand] || "").trim() || existing?.Merek || "APPLE",
      Nama_Produk: nama,
      Varian: (row[idxAccVarian] || "").trim() || existing?.Varian,
      Label_Best_Seller: "Regular",
      Tag_Value_Utama: [kat, tier].filter(Boolean),
      Kompatibilitas_Segmen:
        (row[idxAccKompat] || "").trim() || existing?.Kompatibilitas_Segmen || detectAccessoryCompatibility(nama),
      Harga_Normal: normal,
      Harga_Promo: promo,
      Nominal_Diskon: Math.abs(parseCurrency(row[idxAccDiskon])) || Math.max(0, normal - promo),
      Keterangan_Promo: (row[idxAccKetPromo] || "").trim() || existing?.Keterangan_Promo,
      Status_SKU: (row[idxAccStatus] || "").trim() || existing?.Status_SKU || "Active",
      Material_Proteksi: (row[idxAccMaterial] || "").trim() || existing?.Material_Proteksi || "-",
      Profil_Customer: (row[idxAccProfil] || "").trim(),
      Prioritas_Bundling: prioritas,
    });
  });

  return Array.from(bySku.values());
}

function detectAccessoryLob(desc: string): AppleLobCategory | "Universal" {
  const u = desc.toUpperCase();
  if (u.includes("IPHONE") || u.includes("IP17") || u.includes("IP18") || u.includes("IP16") || u.includes("IP15")) {
    return "iPhone";
  }
  if (u.includes("IPAD")) return "iPad";
  if (u.includes("MACBOOK") || u.includes("MBA") || u.includes("MBP")) return "MacBook";
  if (u.includes("WATCH") || u.includes("49MM") || u.includes("46MM") || u.includes("45MM")) {
    return "Apple Watch";
  }
  if (u.includes("AIRPODS")) return "AirPods";
  return "Universal";
}

function detectAccessoryCompatibility(desc: string): string {
  const u = desc.toUpperCase();
  if (u.includes("18 PRO MAX") || u.includes("IP18PM")) return "iPhone 18 Pro Max";
  if (u.includes("18 PRO") || u.includes("IP18P")) return "iPhone 18 Pro";
  if (u.includes("IP 18") || u.includes("IPHONE 18")) return "iPhone 18";
  if (u.includes("17 PRO MAX") || u.includes("IP17PM")) return "iPhone 17 Pro Max";
  if (u.includes("17 PRO") || u.includes("IP17P")) return "iPhone 17 Pro";
  if (u.includes("17 AIR") || u.includes("IPHONE AIR")) return "iPhone Air / 17 Air";
  if (u.includes("17E")) return "iPhone 17e";
  if (u.includes("IP 17") || u.includes("IPHONE 17")) return "iPhone 17";
  if (u.includes("16 PRO MAX") || u.includes("IP16PM")) return "iPhone 16 Pro Max";
  if (u.includes("16 PRO") || u.includes("IP16P")) return "iPhone 16 Pro";
  if (u.includes("16E")) return "iPhone 16e";
  if (u.includes("IP 16") || u.includes("IPHONE 16")) return "iPhone 16";
  if (u.includes("IPAD PRO 13")) return "iPad Pro 13-inch";
  if (u.includes("IPAD PRO 11")) return "iPad Pro 11-inch";
  if (u.includes("IPAD AIR")) return "iPad Air";
  if (u.includes("IPAD MINI")) return "iPad mini";
  if (u.includes("MACBOOK")) return "MacBook";
  if (u.includes("WATCH")) return "Apple Watch";
  if (u.includes("AIRPODS")) return "AirPods";
  return "Universal Apple";
}

export function parseQoalaTiersRows(rows: string[][]): QoalaTier[] {
  const byCode = new Map<string, QoalaTier>();
  for (const row of rows) {
    const col0 = (row[0] || "").trim();
    const col1 = (row[1] || "").trim();
    const joined = row.join(" ").toUpperCase();

    // Hentikan/lewati tabel kedua ("SKEMA PROTEKSI PERANGKAT", "QOA-12M-...", "RATA-RATA")
    if (
      /SKEMA PROTEKSI|PLAN ID|RATA-RATA/i.test(joined) ||
      /^QOA-/i.test(col0)
    ) {
      continue;
    }

    const base = DEFAULT_QOALA_TIERS.find((d) => {
      const shortName = d.Kode_Tier.replace(/^KLA/, "");
      return (
        col1.toUpperCase() === d.Kode_Tier ||
        joined.includes(d.Kode_Tier) ||
        new RegExp(`\\b${shortName}\\b`).test(joined)
      );
    });
    if (!base || byCode.has(base.Kode_Tier)) continue;

    // Abaikan sel rentang harga unit (misal "Rp 5.000.001 - Rp 10.000.000") agar tidak terbaca sebagai premi
    const candidates = row
      .filter((c) => {
        const s = String(c || "").trim();
        return s && !s.includes("-");
      })
      .map((c) => parseCurrency(c))
      .filter((n) => n >= 100000 && n < 10000000)
      .sort((a, b) => a - b);

    byCode.set(base.Kode_Tier, {
      ...base,
      Premi_12_Bln: candidates[0] || base.Premi_12_Bln,
      Premi_18_Bln: candidates.length >= 3 ? candidates[1] : base.Premi_18_Bln,
      Premi_24_Bln:
        candidates.length >= 2 ? candidates[candidates.length - 1] : base.Premi_24_Bln,
    });
  }

  if (byCode.size === 0) return DEFAULT_QOALA_TIERS;
  return DEFAULT_QOALA_TIERS.map((def) => byCode.get(def.Kode_Tier) || def);
}

function cleanLobSpecCell(raw: unknown): string {
  const txt = String(raw || "").trim();
  if (!txt) return "";
  if (/^(?:#?n\/?a|#error!|#ref!|#value!|-+|—|none|null|undefined)$/i.test(txt)) {
    return "";
  }
  return txt;
}

export function parseLobDevicesRows(rows: string[][]): LobDevice[] {
  const results: LobDevice[] = [];
  const blocks: {
    kategori: LobDevice["Kategori_LOB"];
    startCol: number;
  }[] = [
    { kategori: "LOB iPhone", startCol: 0 },
    { kategori: "LOB iPad", startCol: 16 },
    { kategori: "LOB MacBook", startCol: 30 },
    { kategori: "LOB Apple Watch", startCol: 44 },
    { kategori: "LOB AirPods", startCol: 57 },
  ];

  for (const row of rows) {
    for (const blk of blocks) {
      const c = blk.startCol;
      const lobId = (row[c] || "").trim();
      if (!lobId || lobId === "LOB ID" || !lobId.startsWith("LOB-")) continue;

      const seri = cleanLobSpecCell(row[c + 1]);
      const modelVarian = cleanLobSpecCell(row[c + 2]);
      if (!modelVarian) continue;
      const tahun = cleanLobSpecCell(row[c + 3]);

      if (blk.kategori === "LOB iPhone") {
        const camRear = cleanLobSpecCell(row[c + 8]);
        const camFront = cleanLobSpecCell(row[c + 9]);
        const kameraCombined =
          camRear && camFront
            ? `${camRear} | Depan: ${camFront}`
            : camRear || (camFront ? `Depan: ${camFront}` : "");
        const batPort = cleanLobSpecCell(row[c + 10]);

        results.push({
          LOB_ID: lobId,
          Kategori_LOB: blk.kategori,
          Seri_atau_Lini: seri,
          Model_Varian: modelVarian,
          Tahun_Rilis: tahun,
          Opsi_Storage: cleanLobSpecCell(row[c + 4]),
          Layar_atau_Desain: cleanLobSpecCell(row[c + 5]),
          Chipset_dan_Spec: cleanLobSpecCell(row[c + 6]),
          Apple_Intelligence: cleanLobSpecCell(row[c + 7]) || "Tidak Mendukung",
          Fitur_Utama: kameraCombined,
          Baterai_dan_Port: batPort,
          Kamera_Sensor: kameraCombined,
          Port_dan_Koneksi: /usb-c/i.test(batPort)
            ? "USB-C, MagSafe & 5G"
            : /lightning/i.test(batPort)
            ? "Lightning"
            : batPort,
          Baterai: batPort,
          Gap_vs_Seri_Baru_Toko: cleanLobSpecCell(row[c + 13]),
          Rekomendasi_Upgrade_Terdekat: cleanLobSpecCell(row[c + 14]),
        });
      } else if (blk.kategori === "LOB iPad") {
        const pencil = cleanLobSpecCell(row[c + 8]);
        const portKb = cleanLobSpecCell(row[c + 9]);
        const camAudio = cleanLobSpecCell(row[c + 10]);

        results.push({
          LOB_ID: lobId,
          Kategori_LOB: blk.kategori,
          Seri_atau_Lini: seri,
          Model_Varian: modelVarian,
          Tahun_Rilis: tahun,
          Opsi_Storage: cleanLobSpecCell(row[c + 4]),
          Layar_atau_Desain: cleanLobSpecCell(row[c + 5]),
          Chipset_dan_Spec: cleanLobSpecCell(row[c + 6]),
          Apple_Intelligence: cleanLobSpecCell(row[c + 7]) || "Tidak Mendukung",
          Fitur_Utama: [camAudio, pencil].filter(Boolean).join(" • "),
          Baterai_dan_Port: portKb || "Hingga 10 jam",
          Kamera_Sensor: camAudio || "12MP Wide Camera",
          Port_dan_Koneksi: portKb || "USB-C / Smart Connector",
          Baterai: "Hingga 10 jam penggunaan nirkabel",
          Gap_vs_Seri_Baru_Toko: cleanLobSpecCell(row[c + 11]),
          Rekomendasi_Upgrade_Terdekat: cleanLobSpecCell(row[c + 12]),
        });
      } else if (blk.kategori === "LOB MacBook") {
        const cooling = cleanLobSpecCell(row[c + 8]);
        const portDisplay = cleanLobSpecCell(row[c + 9]);
        const bateraiBobot = cleanLobSpecCell(row[c + 10]);

        results.push({
          LOB_ID: lobId,
          Kategori_LOB: blk.kategori,
          Seri_atau_Lini: seri,
          Model_Varian: modelVarian,
          Tahun_Rilis: tahun,
          Opsi_Storage: cleanLobSpecCell(row[c + 4]),
          Layar_atau_Desain: cleanLobSpecCell(row[c + 5]),
          Chipset_dan_Spec: cleanLobSpecCell(row[c + 6]),
          Apple_Intelligence: cleanLobSpecCell(row[c + 7]) || "Mendukung Penuh",
          Fitur_Utama: cooling,
          Baterai_dan_Port: [bateraiBobot, portDisplay].filter(Boolean).join(" • "),
          Kamera_Sensor: /m3|m2\s*pro|14|16|15/i.test(modelVarian)
            ? "1080p FaceTime HD Camera"
            : "720p / 1080p FaceTime HD",
          Port_dan_Koneksi: portDisplay || "Thunderbolt / USB 4",
          Baterai: bateraiBobot || "Hingga 18 jam",
          Gap_vs_Seri_Baru_Toko: cleanLobSpecCell(row[c + 11]),
          Rekomendasi_Upgrade_Terdekat: cleanLobSpecCell(row[c + 12]),
        });
      } else if (blk.kategori === "LOB Apple Watch") {
        const ukuranMat = cleanLobSpecCell(row[c + 4]);
        const layar = cleanLobSpecCell(row[c + 5]);
        const chipSip = cleanLobSpecCell(row[c + 6]);
        const sensor = cleanLobSpecCell(row[c + 7]);
        const ketahanan = cleanLobSpecCell(row[c + 8]);
        const batCharge = cleanLobSpecCell(row[c + 9]);

        results.push({
          LOB_ID: lobId,
          Kategori_LOB: blk.kategori,
          Seri_atau_Lini: seri,
          Model_Varian: modelVarian,
          Tahun_Rilis: tahun,
          Opsi_Storage: ukuranMat,
          Layar_atau_Desain: layar || ukuranMat,
          Chipset_dan_Spec: chipSip,
          Apple_Intelligence: "Tidak Mendukung",
          Fitur_Utama: [sensor, ketahanan].filter(Boolean).join(" • "),
          Baterai_dan_Port: batCharge,
          Kamera_Sensor: [sensor, ketahanan].filter(Boolean).join(" • "),
          Port_dan_Koneksi: /fast charge/i.test(batCharge)
            ? "Magnetic Fast Charger + Bluetooth"
            : "Magnetic Charger + Bluetooth",
          Baterai: batCharge || "Hingga 18 jam",
          Gap_vs_Seri_Baru_Toko: cleanLobSpecCell(row[c + 10]),
          Rekomendasi_Upgrade_Terdekat: cleanLobSpecCell(row[c + 11]),
        });
      } else {
        // LOB AirPods
        const desainFit = cleanLobSpecCell(row[c + 4]);
        const chipAudio = cleanLobSpecCell(row[c + 5]);
        const anc = cleanLobSpecCell(row[c + 6]);
        const spatialSensor = cleanLobSpecCell(row[c + 7]);
        const ipRating = cleanLobSpecCell(row[c + 8]);
        const batCase = cleanLobSpecCell(row[c + 9]);

        results.push({
          LOB_ID: lobId,
          Kategori_LOB: blk.kategori,
          Seri_atau_Lini: seri,
          Model_Varian: modelVarian,
          Tahun_Rilis: tahun,
          Opsi_Storage: desainFit,
          Layar_atau_Desain: desainFit || "Desain Audio Apple",
          Chipset_dan_Spec: chipAudio || "Apple Audio Chip",
          Apple_Intelligence: "Tidak Mendukung",
          Fitur_Utama: [anc, spatialSensor, ipRating].filter(Boolean).join(" • "),
          Baterai_dan_Port: batCase,
          Kamera_Sensor: [anc, spatialSensor].filter(Boolean).join(" • "),
          Port_dan_Koneksi: /usb-c/i.test(batCase) && /lightning/i.test(batCase)
            ? "Lightning / USB-C + Bluetooth"
            : /usb-c/i.test(batCase)
            ? "USB-C + MagSafe / Bluetooth"
            : "Lightning + Bluetooth",
          Baterai: batCase || "Hingga 24 jam (dengan case)",
          Gap_vs_Seri_Baru_Toko: cleanLobSpecCell(row[c + 10]),
          Rekomendasi_Upgrade_Terdekat: cleanLobSpecCell(row[c + 11]),
        });
      }
    }
  }
  return results;
}

export function parseEssentialBundlesRows(rows: string[][]): EssentialBundleItem[] {
  const results: EssentialBundleItem[] = [];
  const blocks: { blok: AccessoryCategory5; startCol: number }[] = [
    { blok: "Casing", startCol: 0 },
    { blok: "Adapter & Kabel", startCol: 11 },
    { blok: "Screen Protector", startCol: 22 },
    { blok: "Lens Protector", startCol: 33 },
    { blok: "Apple Watch Strap", startCol: 44 },
  ];

  for (const row of rows) {
    for (const b of blocks) {
      const c = b.startCol;
      const bundleId = (row[c] || "").trim();
      if (!bundleId || bundleId === "Bundle ID" || bundleId.includes("BUNDLING")) continue;

      const target = (row[c + 2] || "").trim();
      const lob = normalizeLob(target, target);
      const segmen = detectSegmenTarget(lob, target);

      results.push({
        Bundle_ID: bundleId,
        Kategori_Blok: b.blok,
        Segmen_Target: segmen,
        LOB_Target: lob,
        SAP_Article: (row[c + 3] || "").trim(),
        Merek: ((row[c + 4] || "").split(" ")[0] || "APPLE").toUpperCase(),
        Nama_Item: (row[c + 4] || row[c + 1] || "").trim(),
        Tier_Casing: segmen === "Pro/Flagship" ? "Premium / Original Tier" : "Mid Protection Tier",
        Label_Best_Seller: "Regular",
        Tag_Value: [b.blok, target].filter(Boolean),
        Harga_Cash: parseCurrency(row[c + 6]) || parseCurrency(row[c + 8]),
        Alasan_Rekomendasi: (row[c + 9] || "").trim(),
      });
    }
  }
  return results;
}

export function parseComparisonMatrixRows(rows: string[][]): ComparisonItem[] {
  const list: ComparisonItem[] = [];
  for (const row of rows) {
    const groupId = (row[0] || "").trim();
    if (!groupId || groupId === "Compare_Group_ID" || !groupId.startsWith("CMP-")) continue;

    const normal = parseCurrency(row[6]);
    const promo = parseCurrency(row[7]) || normal;

    list.push({
      Compare_Group_ID: groupId,
      Kategori_Komparasi: (row[1] || "").trim(),
      Device_ID: (row[2] || "").trim(),
      SAP_Article: (row[3] || "").trim(),
      Seri_Model_Varian: (row[4] || "").trim(),
      Segmen_Target: ((row[5] || "Base/Entry").trim() as SegmenTarget) || "Base/Entry",
      Harga_SRP_Normal: normal,
      Harga_Promo_Cash: promo,
      Upgrade_Delta_Cash: parseCurrency(row[8]),
      Kebutuhan_Utama_Tags: (row[9] || "").trim(),
      What_You_Gain_1: (row[10] || "").trim(),
      What_You_Gain_2: (row[11] || "").trim(),
      What_You_Gain_3: (row[12] || "").trim(),
      Layar_dan_Refresh_Rate: (row[13] || "").trim(),
      Chipset_dan_Apple_Intelligence: (row[14] || "").trim(),
      Sistem_Kamera_dan_Video: (row[15] || "").trim(),
      Baterai_dan_Konektivitas: (row[16] || "").trim(),
      Material_dan_Ketahanan: (row[17] || "").trim(),
      Best_For_Profile: (row[18] || "").trim(),
      Rekomendasi_Casing_Tier: (row[19] || "").trim(),
      Rekomendasi_Bundle_ID: (row[20] || "").trim(),
    });
  }
  return list;
}

export function parseBankAndBnplRows(
  rows: string[][],
  options?: { forceMode?: "BANK" | "BNPL" }
): {
  bankPromos: BankPromo[];
  bnplProviders: BnplProvider[];
} {
  const bankPromos: BankPromo[] = [];
  const bnplProviders: BnplProvider[] = [];
  const usedBnplIds = new Set<string>();
  let isExtendedSchema = false;

  let colMap = {
    promoId: 0,
    kategori: 1,
    provider: 2,
    namaPromo: -1,
    tenor: 3,
    bunga: 4,
    admin: 5,
    minTrx: 6,
    cashback: 7,
    freeCicilan: -1,
    voucher: 8,
    kuota: 9,
    syarat: -1,
  };

  rows.forEach((row, idx) => {
    const col0 = (row[0] || "").trim();
    const col1 = (row[1] || "").trim();
    const col2 = (row[2] || "").trim();

    const cells = row.map((c) => String(c || "").replace(/\s+/g, " ").trim());
    const cellsLower = cells.map((c, cIdx) => {
      if (cIdx === 0 && /Promo\s*ID/i.test(c) && c.length > 15) {
        const m = c.match(/(Promo\s*ID)$/i);
        if (m) return m[1].toLowerCase();
      }
      return c.toLowerCase();
    });

    if (
      isExtendedSchema &&
      !col0 &&
      !col1 &&
      !col2 &&
      cellsLower.some((c) => /cashback|free\s*cicilan|bebas\s*cicilan/i.test(c))
    ) {
      const cbIdx = cellsLower.findIndex((c) => /cashback/i.test(c));
      const fcIdx = cellsLower.findIndex((c) => /free\s*cicilan|bebas\s*cicilan/i.test(c));
      if (cbIdx >= 0) colMap.cashback = cbIdx;
      if (fcIdx >= 0) colMap.freeCicilan = fcIdx;
      return;
    }

    if (!col0 && !col1 && !col2) return;
    const joinedUpper = cells.join(" ").toUpperCase();

    const isHeaderRow =
      cellsLower.some((c) => /^promo\s*id$/i.test(c) || c === "id" || c === "bnpl_id" || c === "bank_id") &&
      cellsLower.some((c) => /kategori\s*payment|provider\s*partner|metode\s*pembayaran/i.test(c));

    if (
      isHeaderRow ||
      col0 === "Promo ID" ||
      col1 === "Kategori Payment" ||
      col2 === "Provider Partner"
    ) {
      isExtendedSchema = true;
      const findCol = (...patterns: RegExp[]) =>
        cellsLower.findIndex((c) => patterns.some((p) => p.test(c)));
      const idIdx = findCol(/^promo\s*id$/i, /^bnpl_id$/i, /^bank_id$/i, /^id$/i);
      const katIdx = findCol(/kategori\s*payment/i, /metode\s*pembayaran/i, /^kategori$/i);
      const provIdx = findCol(/provider\s*partner/i, /^provider$/i, /^nama\s*(?:provider|bank)/i);
      const namaPromoIdx = findCol(
        /nama\s*program/i,
        /nama\s*promo/i,
        /program\s*promo/i,
        /skema\s*promo/i,
        /benefit\s*\/?\s*(?:program|promo)/i,
        /^benefit$/i,
        /^program$/i
      );
      const tenorIdx = findCol(/tenor/i);
      const bungaIdx = findCol(/suku\s*bunga/i, /bunga/i, /interest/i);
      const adminIdx = findCol(/biaya\s*(?:layanan|admin)/i, /admin\s*fee/i, /^admin$/i);
      const minTrxIdx = findCol(/min(?:imal)?\.?\s*transaksi/i, /min_transaksi/i);
      const cashbackIdx = findCol(
        /diskon\s*cashback/i,
        /promo\s*cashback/i,
        /cashback/i,
        /nominal\s*diskon/i,
        /potongan/i
      );
      const freeCicilanIdx = findCol(/free\s*cicilan/i, /bebas\s*cicilan/i, /gratis\s*cicilan/i);
      const voucherIdx = findCol(/kode\s*voucher/i, /voucher/i);
      const kuotaIdx = findCol(/kuota\s*status/i, /^status(?:\s*promo)?$/i, /^kuota$/i);
      const syaratIdx = findCol(/syarat/i, /ketentuan/i, /s&k/i);

      colMap = {
        promoId: idIdx >= 0 ? idIdx : 0,
        kategori: katIdx >= 0 ? katIdx : 1,
        provider: provIdx >= 0 ? provIdx : 2,
        namaPromo: namaPromoIdx,
        tenor: tenorIdx >= 0 ? tenorIdx : 3,
        bunga: bungaIdx >= 0 ? bungaIdx : 4,
        admin: adminIdx >= 0 ? adminIdx : 5,
        minTrx: minTrxIdx >= 0 ? minTrxIdx : 6,
        cashback: cashbackIdx >= 0 ? cashbackIdx : 7,
        freeCicilan: freeCicilanIdx,
        voucher: voucherIdx >= 0 ? voucherIdx : 8,
        kuota: kuotaIdx >= 0 ? kuotaIdx : 9,
        syarat: syaratIdx,
      };
      return;
    }

    if (
      col0 === "Metode Pembayaran" ||
      isSpreadsheetHeaderOrJunk(col0) ||
      /MASTER SKEMA|MATRIKS OPSI|RATA-RATA|TOTAL PROMO|PARTNER FINANSIAL/i.test(joinedUpper)
    ) {
      return;
    }

    // Skema resmi Google Sheet 11. Promo CC & BNPL (dinamis sesuai header atau 10-kolom fallback)
    if (isExtendedSchema || /^(CC|BNPL)-/i.test(col0)) {
      const promoId = (row[colMap.promoId] || "").trim();
      const kategori = (row[colMap.kategori] || "").trim();
      const provider = (row[colMap.provider] || "").trim();
      if (!provider && !kategori) return;
      const effectiveProvider = provider || kategori;

      const tenorCell = colMap.tenor >= 0 ? row[colMap.tenor] || "" : "";
      const tenorNums = ((tenorCell || "3, 6, 12, 24").match(/\d+/g) || ["12"])
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0);
      const rawBunga = String(colMap.bunga >= 0 ? row[colMap.bunga] || "" : "").trim();
      const bungaPct = rawBunga
        ? parseFloat(rawBunga.replace(/[^0-9.]/g, "")) || 0
        : 0;
      const rawAdminCell = colMap.admin >= 0 ? String(row[colMap.admin] || "").trim() : "";
      const adminMeta = resolveBnplAdminMeta(rawAdminCell);
      const adminPct = adminMeta.adminPercent;
      const adminFee = adminMeta.adminFlat;
      const minTrxRaw = colMap.minTrx >= 0 ? parseCurrency(row[colMap.minTrx]) : 0;
      const minTrx = minTrxRaw > 0 ? minTrxRaw : 0;
      const cashback = colMap.cashback >= 0 ? parseCurrency(row[colMap.cashback]) : 0;
      const freeCicilan =
        colMap.freeCicilan >= 0 ? (row[colMap.freeCicilan] || "").trim() : "";
      const voucher = colMap.voucher >= 0 ? (row[colMap.voucher] || "").trim() : "";
      const kuota = colMap.kuota >= 0 ? (row[colMap.kuota] || "").trim() : "";
      const syarat = colMap.syarat >= 0 ? (row[colMap.syarat] || "").trim() : "";
      const isExplicitCodeId = /^(?:CC|BNPL|BANK)-\w+/i.test(promoId);
      const namaPromoFromCol =
        colMap.namaPromo >= 0 ? (row[colMap.namaPromo] || "").trim() : "";
      const namaPromoRaw =
        namaPromoFromCol || (!isExplicitCodeId && promoId && promoId !== "-" ? promoId : "");

      const explicitBank = /^CC-/i.test(promoId) || /KARTU KREDIT|\bCC\b/i.test(kategori);
      const explicitBnpl =
        /^BNPL-/i.test(promoId) ||
        /BNPL|PAYLATER|MULTIFINANCE|KREDIVO|INDODANA|SPAYLATER|SHOPEEPAY|HOME CREDIT|ATOME|AKULAKU/i.test(
          `${kategori} ${effectiveProvider} ${namaPromoRaw}`
        );

      const isBnpl =
        options?.forceMode === "BNPL"
          ? !explicitBank
          : options?.forceMode === "BANK"
          ? false
          : explicitBnpl;

      if (isBnpl) {
        const cleanVoucher = voucher && voucher !== "-" ? voucher : "";
        const cleanFreeCicilan = freeCicilan && freeCicilan !== "-" && freeCicilan !== "0" ? freeCicilan : "";
        const derivedPromoName =
          namaPromoRaw ||
          (bungaPct === 0 && adminFee === 0 && adminPct === 0 && cleanFreeCicilan
            ? "Triple 0"
            : bungaPct === 0 && adminFee === 0 && adminPct === 0
            ? "Double 0 (Bunga 0% & Bebas Admin)"
            : bungaPct === 0
            ? "Cicilan Bunga 0%"
            : "");
        const displayName =
          derivedPromoName || effectiveProvider.includes("(") || tenorNums.length !== 1
            ? effectiveProvider
            : `${effectiveProvider} (${tenorNums[0]} Bln)`;

        const resolvedTenors = tenorNums.length > 0 ? tenorNums : [3, 6, 12];
        let bnplId =
          isExplicitCodeId && !usedBnplIds.has(promoId)
            ? promoId
            : buildBnplProgramId({
                provider: effectiveProvider,
                programName: derivedPromoName || "Reguler",
                tenors: resolvedTenors,
                adminFee,
                adminPct,
                rowIndex: idx,
              });
        if (usedBnplIds.has(bnplId)) {
          bnplId = `${bnplId}-${idx + 1}`;
        }
        usedBnplIds.add(bnplId);

        const combinedSyarat = [syarat, kuota].filter((s) => s && s !== "-").join(" • ");

        bnplProviders.push({
          BNPL_ID: bnplId,
          Nama_Provider: displayName,
          ...(derivedPromoName ? { Nama_Promo: derivedPromoName, Benefit: derivedPromoName } : {}),
          Tenor_Tersedia: resolvedTenors,
          Bunga_Bulanan_Pct: bungaPct,
          Biaya_Admin: adminFee,
          ...(adminPct > 0 ? { Biaya_Admin_Pct: adminPct } : {}),
          ...(adminMeta.adminType !== "FREE" ? { Admin_Type: adminMeta.adminType } : {}),
          Min_DP_Pct: 0,
          Min_Transaksi: minTrx,
          ...(cashback > 0 ? { Nominal_Diskon: cashback } : {}),
          ...(cleanFreeCicilan ? { Free_Cicilan: cleanFreeCicilan } : {}),
          ...(cleanVoucher ? { Kode_Voucher: cleanVoucher } : {}),
          ...(combinedSyarat ? { Syarat_Ketentuan: combinedSyarat } : {}),
          ...(kuota && kuota !== "-" ? { Status_Promo: kuota } : {}),
        });
      } else {
        const resolvedMinTrx = minTrx > 0 ? minTrx : 1000000;
        const promoNotes = [
          namaPromoRaw,
          tenorNums.length ? `${tenorNums.join("/")} Bln` : "",
          cashback > 0 ? `Cashback Rp ${cashback.toLocaleString("id-ID")}` : "Cicilan 0%",
          voucher && voucher !== "-" ? `Kode: ${voucher}` : "",
          syarat && syarat !== "-" ? syarat : "",
          kuota && kuota !== "-" ? kuota : "",
        ]
          .filter(Boolean)
          .join(" • ");

        bankPromos.push({
          Bank_ID: promoId || `BANK-${idx + 1}`,
          Nama_Bank: effectiveProvider,
          Tenor_Tersedia: tenorNums.length > 0 ? tenorNums : [3, 6, 12, 24],
          Bunga_Pct: bungaPct,
          Min_Transaksi: resolvedMinTrx,
          Catatan_Promo: promoNotes || "Cicilan 0%",
          ...(cashback > 0 ? { Nominal_Diskon: cashback, Cashback: cashback } : {}),
          ...(voucher && voucher !== "-" ? { Kode_Voucher: voucher } : {}),
          ...(syarat || kuota ? { Syarat_Ketentuan: [syarat, kuota].filter(Boolean).join(" • ") } : {}),
        } as BankPromo);
      }
      return;
    }

    // Skema 5-kolom sederhana
    const metode = col0;
    const nama = col1;
    if (!metode || !nama) return;
    if (/^\d{6,}$/.test(nama) || /^(?:INFINITE\s+ARTICLE|SAP\s*ARTICLE|DIGIMAP\s+PRICE\s+LIST)/i.test(`${metode} ${nama}`)) {
      return;
    }
    if (
      /^(?:IPHONE|IPAD|MACBOOK|IMAC|MAC\s+(?:MINI|STUDIO|PRO)|APPLE\s+WATCH|AIRPODS)\b/i.test(metode) &&
      !/BNPL|PAYLATER|KARTU\s+KREDIT|\bCC\b/i.test(metode)
    ) {
      return;
    }

    const tenors = ((row[2] || "3, 6, 12, 24").match(/\d+/g) || ["3", "6", "12", "24"]).map(
      Number
    );
    const minTrx = parseCurrency(row[3]) || 1000000;
    const detail = (row[4] || "").trim();
    const isBnplSimple =
      options?.forceMode === "BNPL"
        ? !/KARTU KREDIT|\bCC\b/i.test(metode)
        : options?.forceMode === "BANK"
        ? false
        : metode.toUpperCase().includes("BNPL") ||
          metode.toUpperCase().includes("PAYLATER") ||
          /KREDIVO|INDODANA|SPAYLATER|SHOPEEPAY|HOME CREDIT|ATOME|AKULAKU/i.test(nama);

    if (isBnplSimple) {
      let simpleId = buildBnplProgramId({
        provider: nama,
        programName: detail || "Reguler",
        tenors,
        adminFee: 0,
        adminPct: 0,
        rowIndex: idx,
      });
      if (usedBnplIds.has(simpleId)) {
        simpleId = `${simpleId}-${idx + 1}`;
      }
      usedBnplIds.add(simpleId);
      bnplProviders.push({
        BNPL_ID: simpleId,
        Nama_Provider: nama,
        ...(detail ? { Nama_Promo: detail, Benefit: detail } : {}),
        Tenor_Tersedia: tenors,
        Bunga_Bulanan_Pct: /0%|TANPA BUNGA|TRIPLE\s*0|DOUBLE\s*0/i.test(`${nama} ${detail}`)
          ? 0
          : 1.99,
        Biaya_Admin: 0,
        Min_DP_Pct: 0,
        Min_Transaksi: minTrx,
        ...(detail ? { Syarat_Ketentuan: detail } : {}),
      });
    } else {
      bankPromos.push({
        Bank_ID: `BANK-${idx + 1}`,
        Nama_Bank: nama,
        Tenor_Tersedia: tenors,
        Bunga_Pct: 0,
        Min_Transaksi: minTrx,
        Catatan_Promo: detail || "Cicilan 0%",
      });
    }
  });

  return { bankPromos, bnplProviders };
}

export function parseTradeInRows(rows: string[][]): TradeInDevice[] {
  const list: TradeInDevice[] = [];
  let isExtendedSchema = false;
  let colMap = {
    id: 0,
    model: 1,
    brand: 2,
    kategori: -1,
    storage: -1,
    gradeA: 3,
    gradeB: 4,
    gradeC: 5,
  };

  rows.forEach((row, idx) => {
    const col0 = (row[0] || "").trim();
    const col1 = (row[1] || "").trim();
    const cells = row.map((c) => String(c || "").trim());
    const cellsLower = cells.map((c) => c.toLowerCase());
    const joinedUpper = cells.join(" ").toUpperCase();

    const looksLikeTradeInHeader =
      /(^|\s)TRADEIN\s+ID$/i.test(col0) ||
      col0 === "SKU/ID" ||
      col1 === "Brand Tipe Lama" ||
      cellsLower.some(
        (c) =>
          c === "brand tipe lama" ||
          c === "estimasi harga grade a" ||
          c === "harga grade a" ||
          c === "harga_grade_a"
      );

    if (looksLikeTradeInHeader) {
      isExtendedSchema = true;
      const findCol = (...patterns: RegExp[]) =>
        cellsLower.findIndex((c) => patterns.some((p) => p.test(c)));
      const idIdx = findCol(/tradein\s*_?id$/i, /^sku\s*\/?\s*id$/i, /^id$/i);
      const modelIdx = findCol(/brand\s+tipe\s+lama/i, /tipe[_\s]+device/i, /produk\s*\/?\s*model/i, /^produk$/i, /^model$/i);
      const brandIdx = findCol(/^brand$/i, /^merek$/i);
      const katIdx = findCol(/^kategori(\s+device)?$/i);
      const storageIdx = findCol(/^penyimpanan$/i, /^kapasitas$/i, /^storage$/i);
      const gAIdx = findCol(/grade\s*_?a$/i, /estimasi\s+harga\s+grade\s+a/i, /harga\s+grade\s+a/i);
      const gBIdx = findCol(/grade\s*_?b$/i, /estimasi\s+harga\s+grade\s+b/i, /harga\s+grade\s+b/i);
      const gCIdx = findCol(/grade\s*_?c$/i, /estimasi\s+harga\s+grade\s+c/i, /harga\s+grade\s+c/i);

      colMap = {
        id: idIdx >= 0 ? idIdx : 0,
        model: modelIdx >= 0 ? modelIdx : 1,
        brand: brandIdx >= 0 ? brandIdx : 2,
        kategori: katIdx,
        storage: storageIdx,
        gradeA: gAIdx >= 0 ? gAIdx : 3,
        gradeB: gBIdx >= 0 ? gBIdx : 4,
        gradeC: gCIdx >= 0 ? gCIdx : 5,
      };
      return;
    }

    if (
      !col0 ||
      isSpreadsheetHeaderOrJunk(col0) ||
      /MASTER BUYBACK|TABEL NILAI|RATA-RATA|TIPE SMARTPHONE/i.test(joinedUpper)
    ) {
      return;
    }

    if (isExtendedSchema || /^TI-/i.test(col0)) {
      const idVal = (row[colMap.id] || col0).trim();
      const modelVal = (row[colMap.model] || col1).trim();
      const gradeA = parseCurrency(row[colMap.gradeA]);
      if (!modelVal || gradeA <= 0) return;
      const gradeB = colMap.gradeB >= 0 ? parseCurrency(row[colMap.gradeB]) : 0;
      const gradeC = colMap.gradeC >= 0 ? parseCurrency(row[colMap.gradeC]) : 0;
      const brandVal = colMap.brand >= 0 ? (row[colMap.brand] || "").trim() : "";
      const katVal = colMap.kategori >= 0 ? (row[colMap.kategori] || "").trim() : "";
      const storageVal = colMap.storage >= 0 ? (row[colMap.storage] || "").trim() : "";

      list.push({
        TradeIn_ID: idVal || `TI-${idx + 1}`,
        Tipe_Device_Lama: modelVal,
        ...(brandVal ? { Brand: brandVal } : {}),
        ...(katVal ? { Kategori: katVal } : {}),
        ...(storageVal ? { Storage: storageVal } : {}),
        Harga_Grade_A: gradeA,
        ...(gradeB > 0 ? { Harga_Grade_B: gradeB } : {}),
        ...(gradeC > 0 ? { Harga_Grade_C: gradeC } : {}),
        Bonus_TopUp: 0,
      });
      return;
    }

    const gradeA = parseCurrency(row[2]);
    if (gradeA <= 0) return;

    list.push({
      TradeIn_ID: `TI-${idx + 1}`,
      Tipe_Device_Lama: `${col0} ${col1}`.trim(),
      Harga_Grade_A: gradeA,
      Bonus_TopUp: 0,
    });
  });
  return list;
}

export function parseActiveStaffRows(rows: string[][]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let nameColIdx = -1;
  let statusColIdx = -1;

  for (const row of rows) {
    if (!Array.isArray(row) || row.length === 0) continue;
    const joined = row.map((c) => String(c || "").trim());
    if (!joined.some(Boolean)) continue;

    const lowerCells = joined.map((c) => c.toLowerCase());
    const lowerJoined = lowerCells.join(" ");

    // Detect header row to pinpoint exact name & status column indices
    const headerNameIdx = lowerCells.findIndex(
      (c) =>
        c === "salesperson name" ||
        c === "nama sales" ||
        c === "nama staff" ||
        c === "nama staf" ||
        c === "staff name" ||
        c === "nama lengkap" ||
        (c.includes("nama") && !c.includes("no"))
    );
    if (headerNameIdx >= 0) {
      nameColIdx = headerNameIdx;
      statusColIdx = lowerCells.findIndex((c) => c === "status" || c.includes("status"));
      continue;
    }

    if (
      /\b(nama|salesperson|staff|staf|employee)\b/i.test(lowerJoined) &&
      (/\bstatus\b/i.test(lowerJoined) || /\bno\.?\b/i.test(lowerJoined))
    ) {
      continue;
    }

    // Check if row is marked inactive
    const statusCell = statusColIdx >= 0 ? joined[statusColIdx] || "" : "";
    const inactive =
      /^(inactive|non[\s-]?aktif|resign|off)$/i.test(statusCell) ||
      joined.some((cell) => /^(inactive|non[\s-]?aktif|resign|off)$/i.test(cell));
    if (inactive) continue;

    let candidate = nameColIdx >= 0 ? joined[nameColIdx] || "" : "";
    if (!candidate) {
      // Pick first non-numeric cell containing letters that is not a status token
      candidate =
        joined.find(
          (cell) =>
            cell !== "" &&
            !/^\d+$/.test(cell) &&
            !/^(EMP|SLS|ID)[-\d]*$/i.test(cell) &&
            !/^(active|inactive|non[\s-]?aktif|resign|off)$/i.test(cell) &&
            /[A-Za-z]/.test(cell)
        ) || "";
    }

    const clean = candidate.replace(/\s+/g, " ").trim();
    if (
      !clean ||
      /^\d+$/.test(clean) ||
      !/[A-Za-z]/.test(clean) ||
      /^(active|inactive|status|no)$/i.test(clean) ||
      isSpreadsheetHeaderOrJunk(clean)
    ) {
      continue;
    }
    const key = clean.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function parseMasterVasRows(rows: string[][]): MasterVasItem[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  let headerRowIdx = -1;
  const colMap = new Map<string, number>();

  for (let i = 0; i < Math.min(12, rows.length); i++) {
    const r = rows[i] || [];
    const normalized = r.map((rawCell, cIdx) => {
      let s = String(rawCell || "").replace(/\s+/g, " ").trim();
      if (cIdx === 0 && /SKU\s*\/\s*Article Code/i.test(s)) {
        const m = s.match(/(SKU\s*\/\s*Article Code)$/i);
        if (m) s = m[1];
      }
      return s.toLowerCase();
    });

    if (
      normalized.some(
        (c) =>
          c === "sku / article code" ||
          c === "nama layanan vas" ||
          c === "kategori vas"
      )
    ) {
      headerRowIdx = i;
      normalized.forEach((cell, cIdx) => {
        if (cell && !colMap.has(cell)) colMap.set(cell, cIdx);
      });
      break;
    }
  }

  const findCol = (aliases: string[], fallbackIdx: number): number => {
    for (const a of aliases) {
      const exact = colMap.get(a);
      if (exact !== undefined) return exact;
      for (const [hdr, idx] of Array.from(colMap.entries())) {
        if (hdr.includes(a)) return idx;
      }
    }
    return fallbackIdx;
  };

  const hasHdr = headerRowIdx >= 0;
  const idxSku = hasHdr ? findCol(["sku / article code", "sku", "article code"], 0) : 0;
  const idxMapemall = hasHdr ? findCol(["article mapemall", "mapemall"], 1) : 1;
  const idxProvider = hasHdr ? findCol(["provider / brand", "provider", "brand"], 2) : 2;
  const idxKat = hasHdr ? findCol(["kategori vas", "kategori"], 3) : 3;
  const idxNama = hasHdr ? findCol(["nama layanan vas", "nama layanan"], 4) : 4;
  const idxTipe = hasHdr ? findCol(["tipe layanan", "kuota"], 5) : 5;
  const idxDurasi = hasHdr ? findCol(["durasi / tenor kontrak", "durasi", "tenor"], 6) : 6;
  const idxKompat = hasHdr ? findCol(["kompatibilitas device", "kompatibilitas"], 7) : 7;
  const idxNormal = hasHdr ? findCol(["harga normal (srp)", "harga normal"], 8) : 8;
  const idxAktif = hasHdr ? findCol(["harga jual aktif", "harga jual"], 9) : 9;
  const idxDiskon = hasHdr ? findCol(["nominal diskon", "diskon"], 10) : 10;
  const idxKetPromo = hasHdr ? findCol(["keterangan promo & br", "keterangan promo"], 11) : 11;
  const idxStatus = hasHdr ? findCol(["status layanan", "status"], 12) : 12;
  const idxTier = hasHdr ? findCol(["tier harga vas", "tier harga"], 13) : 13;
  const idxBenefit = hasHdr ? findCol(["benefit & cakupan layanan", "benefit"], 14) : 14;
  const idxBundling = hasHdr ? findCol(["rekomendasi bundling store", "rekomendasi bundling"], 15) : 15;

  const list: MasterVasItem[] = [];
  const seen = new Set<string>();

  rows.forEach((row, idx) => {
    if (hasHdr && idx <= headerRowIdx) return;
    if (!Array.isArray(row) || row.length === 0) return;

    const sku = String(row[idxSku] || "").trim();
    const nama = String(row[idxNama] || "").trim();
    const provider = String(row[idxProvider] || "").trim();
    const kat = String(row[idxKat] || "").trim();
    if (!sku && !nama) return;
    if (isSpreadsheetHeaderOrJunk(sku) || isSpreadsheetHeaderOrJunk(nama)) return;
    if (/^(sku \/ article code|master database)/i.test(sku)) return;

    const normal = parseCurrency(row[idxNormal]);
    const aktif = parseCurrency(row[idxAktif]) || normal;
    const diskonRaw = parseCurrency(row[idxDiskon]);
    const diskon = diskonRaw > 0 ? diskonRaw : Math.max(0, normal - aktif);

    const dedupeKey = `${sku || nama}::${provider}`.toUpperCase();
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    list.push({
      sku: sku || `VAS-${idx + 1}`,
      articleMapemall: String(row[idxMapemall] || "").trim() || "-",
      provider: provider || "-",
      kategoriVas: kat || "VAS",
      namaLayananVas: nama || sku,
      tipeLayananKuota: String(row[idxTipe] || "").trim() || "-",
      durasiTenor: String(row[idxDurasi] || "").trim() || "-",
      kompatibilitasDevice: String(row[idxKompat] || "").trim() || "Universal Apple",
      hargaNormal: normal || aktif,
      hargaJualAktif: aktif || normal,
      nominalDiskon: diskon,
      keteranganPromoBr: String(row[idxKetPromo] || "").trim() || "-",
      statusLayanan: String(row[idxStatus] || "").trim() || "Active",
      tierHargaVas: String(row[idxTier] || "").trim() || "-",
      benefitCakupan: String(row[idxBenefit] || "").trim() || "-",
      rekomendasiBundling: String(row[idxBundling] || "").trim() || "-",
    });
  });

  return list;
}

export function parsePromoCcBnplTableRows(rows: string[][]): PromoCcBnplTable {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { headers: [], rows: [] };
  }

  let headerIdx = -1;
  let headers: string[] = [];

  for (let i = 0; i < Math.min(12, rows.length); i++) {
    const r = rows[i] || [];
    const cleaned = r.map((raw, colIdx) => {
      let s = String(raw || "").replace(/\s+/g, " ").trim();
      if (colIdx === 0 && /Promo\s*ID/i.test(s) && s.length > 15) {
        const m = s.match(/(Promo\s*ID)$/i);
        if (m) s = m[1];
      }
      return s;
    });

    if (
      cleaned.some((c) => /^Promo ID$/i.test(c)) &&
      cleaned.some((c) => /Kategori Payment|Provider Partner/i.test(c))
    ) {
      headerIdx = i;
      // Slice trailing empty header columns while keeping internal headers intact
      let lastNonEmpty = -1;
      for (let c = cleaned.length - 1; c >= 0; c--) {
        if (cleaned[c]) {
          lastNonEmpty = c;
          break;
        }
      }
      headers = cleaned.slice(0, lastNonEmpty + 1);
      break;
    }
  }

  if (headerIdx < 0 || headers.length === 0) {
    return { headers: [], rows: [] };
  }

  const colCount = headers.length;
  const outRows: string[][] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const rawRow = rows[i] || [];
    const slice = Array.from({ length: colCount }, (_, idx) =>
      String(rawRow[idx] ?? "").replace(/\s+/g, " ").trim()
    );
    const nonEmptyCount = slice.filter(Boolean).length;
    if (nonEmptyCount === 0) continue;

    const joinedUpper = slice.join(" ").toUpperCase();
    if (
      /^(MASTER SKEMA|MATRIKS OPSI|RATA-RATA|TOTAL PROMO|PARTNER FINANSIAL)/i.test(
        slice[0] || ""
      ) ||
      /RATA-RATA|TOTAL PROMO|MASTER SKEMA/i.test(joinedUpper)
    ) {
      continue;
    }

    // Keep row as long as Kategori Payment (col 1) or Provider Partner (col 2) or Promo ID (col 0) is present
    if (!slice[0] && !slice[1] && !slice[2]) continue;
    outRows.push(slice);
  }

  return { headers, rows: outRows };
}

// ============================================================================
// 4. LOADER TERPADU SELURUH MASTER DATABASE
// ============================================================================
export async function loadAllAscgSheetData(options?: {
  mode?: SheetSyncMode;
  promoBankUrl?: string;
  bnplUrl?: string;
}) {
  const mode: SheetSyncMode = options?.mode === "quick" ? "quick" : "full";
  const isFull = mode === "full";

  const bankSheetUrl = String(
    options?.promoBankUrl ?? GOOGLE_SHEET_CSV_URLS.PROMO_BANK ?? ""
  ).trim();
  const customBnplUrl = String(
    options?.bnplUrl ?? GOOGLE_SHEET_CSV_URLS.BNPL_PROMO ?? ""
  ).trim();

  const fetchTabByKey = async (
    key: keyof typeof GOOGLE_SHEET_CSV_URLS,
    enabled: boolean,
    customOverrideUrl?: string
  ): Promise<{ rows: string[][]; status: SheetTabSyncStatus }> => {
    const tabName = getSheetTabDisplayName(key);
    if (!enabled) {
      return {
        rows: [],
        status: {
          key,
          tabName,
          status: "skipped",
          rowCount: 0,
        },
      };
    }
    if(process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production") {
      const response=await fetch("/api/catalog?key="+encodeURIComponent(key),{cache:"no-store"});
      const payload=await response.json();
      if(!response.ok||!payload.ok||!Array.isArray(payload.rows))return {rows:[],status:{key,tabName,status:"failed",rowCount:0,error:"Tab katalog privat tidak tersedia."}};
      return {rows:payload.rows,status:{key,tabName,status:"ok",rowCount:payload.rows.length}};
    }
    const candidates = getSheetCsvUrlCandidatesByKey(key, customOverrideUrl);
    return fetchSheetCsvRowsWithFallback(candidates, { key, tabName });
  };

  const emptyTabFallback = (
    key: keyof typeof GOOGLE_SHEET_CSV_URLS,
    reason: unknown,
    overrideTabName?: string
  ): { rows: string[][]; status: SheetTabSyncStatus } => ({
    rows: [],
    status: {
      key,
      tabName: overrideTabName || getSheetTabDisplayName(key),
      status: "failed",
      rowCount: 0,
      error: formatFriendlySyncError({
        statusCode: 0,
        context: "sheets",
        isTimeout:
          reason instanceof Error &&
          (reason.name === "AbortError" || reason.name === "TimeoutError"),
        isNetwork: true,
      }),
    },
  });

  const settledResults = await Promise.allSettled([
    fetchTabByKey("PRICE_LIST_APPLE_DEVICE", isFull),
    fetchTabByKey("PRICE_LIST_ACCESSORIES", isFull),
    fetchTabByKey("PRICE_LIST_QOALA", isFull),
    fetchTabByKey("MASTER_DEVICES", isFull),
    fetchTabByKey("COMPARISON_MATRIX", isFull),
    fetchTabByKey("MASTER_ACCESSORIES", isFull),
    fetchTabByKey("ESSENTIAL_BUNDLES", isFull),
    fetchTabByKey("PROTEKSI_QOALA", isFull),
    bankSheetUrl
      ? fetchSheetCsvRowsWithFallback(
          [{ url: bankSheetUrl, source: "custom" }],
          { key: "PROMO_BANK", tabName: "Promo Bank (2B)" }
        )
      : Promise.resolve({
          rows: [] as string[][],
          status: {
            key: "PROMO_BANK",
            tabName: "Promo Bank (2B)",
            status: "skipped" as const,
            rowCount: 0,
          },
        }),
    fetchTabByKey("PROMO_CC_BNPL", true, customBnplUrl || undefined),
    fetchTabByKey("TRADEIN_LAKU6", true),
    fetchTabByKey("LEGACY_APPLE_DEVICES", true),
    fetchTabByKey("STAFF_SALES", process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT !== "production"),
    fetchTabByKey("MASTER_PROMO_ACC", true),
    fetchTabByKey("MASTER_VAS", isFull),
    fetchTabByKey("PRODUK_FOKUS", true),
  ]);

  const unwrapSettled = (
    idx: number,
    key: keyof typeof GOOGLE_SHEET_CSV_URLS,
    overrideTabName?: string
  ): { rows: string[][]; status: SheetTabSyncStatus } => {
    const settled = settledResults[idx];
    if (settled && settled.status === "fulfilled") {
      return settled.value;
    }
    return emptyTabFallback(
      key,
      settled && settled.status === "rejected" ? settled.reason : null,
      overrideTabName
    );
  };

  const plDeviceRes = unwrapSettled(0, "PRICE_LIST_APPLE_DEVICE");
  const plAccRes = unwrapSettled(1, "PRICE_LIST_ACCESSORIES");
  const plQoalaRes = unwrapSettled(2, "PRICE_LIST_QOALA");
  const masterDevRes = unwrapSettled(3, "MASTER_DEVICES");
  const compMatrixRes = unwrapSettled(4, "COMPARISON_MATRIX");
  const masterAccRes = unwrapSettled(5, "MASTER_ACCESSORIES");
  const bundlesRes = unwrapSettled(6, "ESSENTIAL_BUNDLES");
  const proteksiQoalaRes = unwrapSettled(7, "PROTEKSI_QOALA");
  const bankPromoRes = unwrapSettled(8, "PROMO_BANK", "Promo Bank (2B)");
  const bnplSheetRes = unwrapSettled(9, "PROMO_CC_BNPL");
  const tradeInRes = unwrapSettled(10, "TRADEIN_LAKU6");
  const legacyRes = unwrapSettled(11, "LEGACY_APPLE_DEVICES");
  const staffRes = unwrapSettled(12, "STAFF_SALES");
  const masterPromoAccRes = unwrapSettled(13, "MASTER_PROMO_ACC");
  const masterVasRes = unwrapSettled(14, "MASTER_VAS");
  const produkFokusRes = unwrapSettled(15, "PRODUK_FOKUS");

  const plDeviceRows = plDeviceRes.rows;
  const plAccRows = plAccRes.rows;
  const plQoalaRows = plQoalaRes.rows;
  const masterDevRows = masterDevRes.rows;
  const compMatrixRows = compMatrixRes.rows;
  const masterAccRows = masterAccRes.rows;
  const bundlesRows = bundlesRes.rows;
  const proteksiQoalaRows = proteksiQoalaRes.rows;
  const bankPromoRows = bankPromoRes.rows;
  const bnplSheetRows = bnplSheetRes.rows;
  const tradeInRows = tradeInRes.rows;
  const legacyRows = legacyRes.rows;
  const staffRows = staffRes.rows;
  const masterPromoAccRows = masterPromoAccRes.rows;
  const masterVasRows = masterVasRes.rows;
  const produkFokusRows = produkFokusRes.rows;

  const tabStatuses: SheetTabSyncStatus[] = [
    masterDevRes.status,
    plDeviceRes.status,
    masterAccRes.status,
    plAccRes.status,
    compMatrixRes.status,
    bundlesRes.status,
    proteksiQoalaRes.status,
    plQoalaRes.status,
    masterVasRes.status,
    legacyRes.status,
    masterPromoAccRes.status,
    bnplSheetRes.status,
    produkFokusRes.status,
    tradeInRes.status,
    staffRes.status,
    ...(bankSheetUrl ? [bankPromoRes.status] : []),
  ];

  const qoalaRows = proteksiQoalaRows.length > 0 ? proteksiQoalaRows : plQoalaRows;
  // Promo Bank: bila Google Spreadsheet Promo Bank kosong / belum terhubung -> 0 promo bank
  const bankPromos = bankSheetUrl
    ? parseBankAndBnplRows(bankPromoRows, { forceMode: "BANK" }).bankPromos
    : [];
  const bnplProviders = parseBankAndBnplRows(
    bnplSheetRows,
    customBnplUrl ? { forceMode: "BNPL" } : undefined
  ).bnplProviders;

  const produkFokus = parseProdukFokusRows(produkFokusRows);
  const rawDevices = isFull ? parseMergedMasterDevices(masterDevRows, plDeviceRows) : [];
  const rawAccessories = isFull ? parseMergedMasterAccessories(masterAccRows, plAccRows) : [];
  const masterDevices =
    (produkFokusRes.status.status === "ok" || produkFokusRes.status.status === "fallback_gid")
      ? rawDevices.map((d) => applyProdukFokusToDevice(d, produkFokus))
      : rawDevices;
  const masterAccessories =
    (produkFokusRes.status.status === "ok" || produkFokusRes.status.status === "fallback_gid")
      ? rawAccessories.map((a) => applyProdukFokusToAccessory(a, produkFokus))
      : rawAccessories;
  const ccBnplTable = parsePromoCcBnplTableRows(bnplSheetRows);
  const masterVas = isFull ? parseMasterVasRows(masterVasRows) : [];

  if (isFull && typeof console !== "undefined") {
    const discountedAcc = masterAccessories.filter((a) => Number(a.Nominal_Diskon || 0) > 0);
    const discountedDev = masterDevices.filter((d) => Number(d.Nominal_Diskon || 0) > 0);
    console.debug("[DigiChoice Promo Audit — Google Sheets]", {
      masterDevicesWithDiscount: discountedDev.length,
      masterAccessoriesWithDiscount: discountedAcc.length,
      sampleDiscountedAccessorySkus: discountedAcc.slice(0, 3).map((a) => ({
        sku: a.SAP_Article,
        nama: a.Nama_Produk,
        hargaNormal: a.Harga_Normal,
        hargaPromo: a.Harga_Promo,
        nominalDiskon: a.Nominal_Diskon,
      })),
      masterPromoAccRawRows: Math.max(0, masterPromoAccRows.length - 1),
    });
  }

  return {
    syncMode: mode,
    tabStatuses,
    masterDevices,
    pricelistDevices: isFull ? parsePricelistDevicesRows(plDeviceRows) : [],
    comparisonItems: isFull ? parseComparisonMatrixRows(compMatrixRows) : [],
    lobDevices: parseLobDevicesRows(legacyRows),
    masterAccessories,
    pricelistAccessories: isFull ? parsePricelistAccessoriesRows(plAccRows) : [],
    essentialBundles: isFull ? parseEssentialBundlesRows(bundlesRows) : [],
    qoalaTiers: isFull ? parseQoalaTiersRows(qoalaRows) : [],
    bankPromos,
    bnplProviders,
    ccBnplTable,
    masterVas,
    produkFokus,
    tradeInDevices: parseTradeInRows(tradeInRows),
    staffNames: parseActiveStaffRows(staffRows),
    staffDirectory: parseStaffDirectoryRows(staffRows),
    masterPromoAccMatrix: masterPromoAccRows,
  };
}
