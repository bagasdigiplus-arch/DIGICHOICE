import { normalizeSkuKey } from "./storeOperations";

const IGNORED_HEADER_LINES = new Set([
  "13. PRODUK BEST SELLER",
  "13. PRODUK FOKUS",
  "PRODUK BEST SELLER",
  "DAFTAR PRODUK BEST SELLER",
  "PRODUK BEST SELLER ADALAH BEST SELLER",
  "PRODUK FOKUS",
  "PRODUK FOKUS ADALAH BEST SELLER",
  "ACCESSORIES",
  "AKSESORIS",
  "DEVICE",
  "DEVICES",
  "VAS",
  "BEST SELLER",
  "KATEGORI",
  "BRAND",
  "MERK",
  "SKU",
  "ARTICLE CODE",
  "SKU / ARTICLE CODE",
  "NAMA PRODUK",
  "PRODUCT NAME",
  "NO",
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeToken(raw: string): string {
  return String(raw || "")
    .replace(/\uFEFF/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isIgnoredEntry(value: string): boolean {
  const upper = value.toUpperCase().trim();
  if (!upper || upper === "-" || upper === "N/A") return true;
  if (IGNORED_HEADER_LINES.has(upper)) return true;
  if (
    upper.startsWith("PRODUK BEST SELLER ADALAH") ||
    upper.startsWith("PRODUK FOKUS ADALAH") ||
    upper.startsWith("BEST SELLER ADALAH")
  ) {
    return true;
  }
  if (upper.startsWith("CATATAN:") || upper.startsWith("NOTE:")) return true;
  if (/^\d+$/.test(upper) && upper.length <= 3) return true;
  return false;
}

/**
 * Parses rows from Google Sheets tab `13. Produk Best Seller` (fallback: `13. Produk Fokus`).
 * Supports single-column lists as well as multi-column tables (SKU / Brand / Nama Produk).
 */
export function parseProdukFokusRows(rows: string[][]): string[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const entries: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    for (const rawCell of row) {
      const cell = normalizeToken(rawCell);
      if (!cell || isIgnoredEntry(cell)) continue;
      // Split inline comma/slash lists ONLY if cell doesn't look like an Apple SKU/product name with slash (like MX.../A)
      const upperKey = cell.toUpperCase();
      if (!seen.has(upperKey)) {
        seen.add(upperKey);
        entries.push(cell);
      }
    }
  }

  return entries;
}

export interface ProdukFokusMatchable {
  sku?: string;
  brand?: string;
  name?: string;
  SAP_Article?: string;
  Device_ID?: string;
  Acc_ID?: string;
  Merek?: string;
  Nama_Produk?: string;
  Model_Varian?: string;
  Model?: string;
  Nama_Layanan_VAS?: string;
  namaLayananVas?: string;
  Provider?: string;
  provider?: string;
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  const h = normalizeToken(haystack).toUpperCase();
  const n = normalizeToken(needle).toUpperCase();
  if (!h || !n) return false;
  if (h === n) return true;
  // Build word-boundary regex around needle (supports spaces, e.g. "ARC PULSE")
  const pattern = new RegExp(
    `(?:^|[^A-Z0-9])${escapeRegExp(n)}(?:$|[^A-Z0-9])`,
    "i"
  );
  return pattern.test(h);
}

/**
 * Checks whether an item exclusively matches the curated `13. Produk Best Seller` list
 * by SKU / Article Code, Brand, or Product Name.
 */
export function isItemInProdukFokus(
  item: ProdukFokusMatchable | null | undefined,
  fokusEntries: readonly string[]
): boolean {
  if (!item || !Array.isArray(fokusEntries) || fokusEntries.length === 0) {
    return false;
  }

  const skuCandidates = [
    item.sku,
    item.SAP_Article,
    item.Device_ID,
    item.Acc_ID,
  ]
    .map((v) => normalizeSkuKey(v))
    .filter(Boolean);

  const brandCandidates = [item.brand, item.Merek, item.provider, item.Provider]
    .map((v) => normalizeToken(String(v || "")).toUpperCase())
    .filter(Boolean);

  const nameCandidates = [
    item.name,
    item.Nama_Produk,
    item.Model_Varian,
    item.Model,
    item.namaLayananVas,
    item.Nama_Layanan_VAS,
  ]
    .map((v) => normalizeToken(String(v || "")))
    .filter(Boolean);

  for (const rawEntry of fokusEntries) {
    const entry = normalizeToken(rawEntry);
    if (!entry || isIgnoredEntry(entry)) continue;

    const entrySku = normalizeSkuKey(entry);
    if (entrySku && entrySku.length >= 4 && skuCandidates.includes(entrySku)) {
      return true;
    }

    const entryUpper = entry.toUpperCase();
    if (brandCandidates.some((b) => b === entryUpper)) {
      return true;
    }

    if (nameCandidates.some((n) => containsWholePhrase(n, entry))) {
      return true;
    }
  }

  return false;
}

/**
 * Enforces exclusive BEST SELLER marking driven strictly by `13. Produk Best Seller`.
 * Any static/legacy Label_Best_Seller or isBestSeller not matching `fokusEntries`
 * is cleared to "Regular" / false.
 */
export function applyProdukFokusToAccessory<T extends Record<string, any>>(
  acc: T,
  fokusEntries: readonly string[]
): T & { Label_Best_Seller: "BEST SELLER" | "Regular"; isBestSeller: boolean } {
  const matched = isItemInProdukFokus(acc, fokusEntries);
  return {
    ...acc,
    Label_Best_Seller: matched ? "BEST SELLER" : "Regular",
    isBestSeller: matched,
    ...(typeof acc.labelBestSeller === "string"
      ? { labelBestSeller: matched ? "BEST SELLER" : "Regular" }
      : {}),
  };
}

export function applyProdukFokusToDevice<T extends Record<string, any>>(
  dev: T,
  fokusEntries: readonly string[]
): T & { Label_Best_Seller: "BEST SELLER" | "Regular"; isBestSeller: boolean } {
  const matched = isItemInProdukFokus(dev, fokusEntries);
  return {
    ...dev,
    Label_Best_Seller: matched ? "BEST SELLER" : "Regular",
    isBestSeller: matched,
  };
}
