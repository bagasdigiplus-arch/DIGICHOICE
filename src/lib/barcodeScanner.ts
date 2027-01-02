import { normalizeSkuKey } from "./storeOperations";

export const BARCODE_DETECTOR_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "code_93",
  "itf",
  "qr_code",
  "data_matrix",
] as const;

export type SupportedBarcodeFormat = (typeof BARCODE_DETECTOR_FORMATS)[number];

export const REQUIRED_NATIVE_LINEAR_FORMATS: readonly SupportedBarcodeFormat[] = [
  "ean_13",
  "upc_a",
  "code_128",
];

/**
 * Membersihkan hasil scan mentah dari spasi berlebih dan karakter kontrol / tak terlihat.
 */
export function cleanScannedBarcodeValue(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u200B-\u200D\uFEFF\u00A0\r\n\t\x00-\x1F\x7F]/g, "")
    .trim();
}

/**
 * Menghasilkan variasi kunci pencarian untuk satu kode barcode / SKU / SN:
 * - Bentuk bersih asli (case-insensitive)
 * - Bentuk kompak tanpa spasi, `/` atau `-`
 * - Kesetaraan EAN-13 (13 digit awalan '0') <-> UPC-A (12 digit)
 */
export function buildBarcodeLookupVariants(raw: unknown): {
  cleaned: string;
  compactKeys: string[];
} {
  const cleaned = cleanScannedBarcodeValue(raw);
  if (!cleaned) {
    return { cleaned: "", compactKeys: [] };
  }

  const keys = new Set<string>();
  const primaryCompact = normalizeSkuKey(cleaned);
  if (primaryCompact) {
    keys.add(primaryCompact);
  }

  const digitsOnly = cleaned.replace(/[\s-]+/g, "");
  if (/^\d{13}$/.test(digitsOnly) && digitsOnly.startsWith("0")) {
    // EAN-13 diawali 0 -> cocokkan juga versi UPC-A 12 digit
    keys.add(digitsOnly.slice(1));
  } else if (/^\d{12}$/.test(digitsOnly)) {
    // UPC-A 12 digit -> cocokkan juga versi EAN-13 awalan 0
    keys.add(`0${digitsOnly}`);
  }

  return {
    cleaned,
    compactKeys: Array.from(keys),
  };
}

/**
 * Mencocokkan query / hasil scan barcode terhadap kumpulan kolom identitas produk
 * (UPC, EAN, Serial Number, SAP Article, ID, Nama/Model) dengan normalisasi penuh.
 */
export function doesBarcodeMatchRecord(
  query: unknown,
  candidateFields: readonly unknown[]
): boolean {
  const { cleaned, compactKeys } = buildBarcodeLookupVariants(query);
  if (!cleaned) return false;

  const lowerQ = cleaned.toLowerCase();
  const compactQ = normalizeSkuKey(cleaned);

  for (const field of candidateFields) {
    if (field === null || field === undefined) continue;
    const rawStr = cleanScannedBarcodeValue(field);
    if (!rawStr) continue;

    if (rawStr.toLowerCase().includes(lowerQ)) {
      return true;
    }

    const fieldVariants = buildBarcodeLookupVariants(rawStr);
    for (const qKey of compactKeys) {
      if (!qKey) continue;
      for (const fKey of fieldVariants.compactKeys) {
        if (fKey === qKey || (qKey.length >= 4 && fKey.includes(qKey))) {
          return true;
        }
      }
    }

    if (compactQ && compactQ.length >= 4 && normalizeSkuKey(rawStr).includes(compactQ)) {
      return true;
    }
  }

  return false;
}


/** Exact, category-wide matching. Never guess from part of an article or product name. */
export interface BarcodeIdentity {
  key: string;
  barcodeValues: readonly unknown[];
  articleValues: readonly unknown[];
}

export function exactBarcodeMatch(query: unknown, fields: readonly unknown[]): boolean {
  const keys = new Set(buildBarcodeLookupVariants(query).compactKeys);
  return keys.size > 0 && fields.some(field =>
    buildBarcodeLookupVariants(field).compactKeys.some(key => keys.has(key))
  );
}

export function createExactBarcodeResolver(identities: readonly BarcodeIdentity[]) {
  const primary = new Map<string, Map<string, BarcodeIdentity>>();
  const articles = new Map<string, Map<string, BarcodeIdentity>>();
  function indexFields(index: Map<string, Map<string, BarcodeIdentity>>, row: BarcodeIdentity, fields: readonly unknown[]) {
    for (const field of fields) for (const variant of buildBarcodeLookupVariants(field).compactKeys) {
      if (!index.has(variant)) index.set(variant, new Map());
      index.get(variant)!.set(row.key, row);
    }
  }
  for (const row of identities) {
    if (!row.key.split(":")[1]) continue;
    indexFields(primary, row, row.barcodeValues);
    indexFields(articles, row, row.articleValues);
  }
  return (query: unknown): BarcodeIdentity[] => {
    const variants = buildBarcodeLookupVariants(query).compactKeys;
    function find(index: Map<string, Map<string, BarcodeIdentity>>) {
      const results = new Map<string, BarcodeIdentity>();
      for (const variant of variants) for (const [key, row] of index.get(variant) ?? []) results.set(key, row);
      return [...results.values()];
    }
    const exact = find(primary);
    return exact.length ? exact : find(articles);
  };
}
export function resolveExactBarcodeMatches(query: unknown, identities: readonly BarcodeIdentity[]): BarcodeIdentity[] {
  return createExactBarcodeResolver(identities)(query);
}

export function deviceBarcodeIdentity(d: { SAP_Article?: unknown; Device_ID?: unknown; UPC?: unknown; Barcode_EAN?: unknown }): BarcodeIdentity {
  return { key: "DEVICE:" + normalizeSkuKey(d.SAP_Article || d.Device_ID),
    barcodeValues: [d.UPC, !exactBarcodeMatch(d.Barcode_EAN, [d.SAP_Article, d.Device_ID]) ? d.Barcode_EAN : undefined], articleValues: [d.SAP_Article, d.Device_ID] };
}
export function accessoryBarcodeIdentity(a: {SAP_Article?: unknown; Acc_ID?: unknown; Serial_Number?: unknown; Barcode_EAN?: unknown}): BarcodeIdentity {
  return { key: "ACC:" + normalizeSkuKey(a.SAP_Article || a.Acc_ID),
    barcodeValues: [a.Serial_Number, !exactBarcodeMatch(a.Barcode_EAN, [a.SAP_Article, a.Acc_ID]) ? a.Barcode_EAN : undefined], articleValues: [a.SAP_Article, a.Acc_ID] };
}
export function vasBarcodeIdentity(v: {sku?: unknown; articleMapemall?: unknown}): BarcodeIdentity {
  return { key: "VAS:" + normalizeSkuKey(v.sku || v.articleMapemall),
    barcodeValues: [], articleValues: [v.sku, v.articleMapemall] };
}
/** Full master first; SOH-only additions fill missing products, never replace master codes. */
export function mergeScanIdentities(master: readonly BarcodeIdentity[], available: readonly BarcodeIdentity[]): BarcodeIdentity[] {
  const known = new Set(master.map(x => x.key));
  return [...master, ...available.filter(x => !known.has(x.key))];
}

export interface ScannerCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Menghitung area crop Region-of-Interest (kotak hijau tengah) untuk mempercepat
 * & menajamkan deteksi barcode 1D (EAN-13 / Code 128), atau full-frame saat fallback.
 */
export function computeScannerCropRect(
  videoWidth: number,
  videoHeight: number,
  useRoi: boolean
): ScannerCropRect {
  const vw = Math.max(1, Math.floor(Number(videoWidth) || 0));
  const vh = Math.max(1, Math.floor(Number(videoHeight) || 0));

  if (!useRoi) {
    return { sx: 0, sy: 0, sw: vw, sh: vh };
  }

  const sw = Math.max(1, Math.min(vw, Math.round(vw * 0.8)));
  const sh = Math.max(1, Math.min(vh, Math.round(vh * 0.44)));
  const sx = Math.max(0, Math.floor((vw - sw) / 2));
  const sy = Math.max(0, Math.floor((vh - sh) / 2));

  return { sx, sy, sw, sh };
}
