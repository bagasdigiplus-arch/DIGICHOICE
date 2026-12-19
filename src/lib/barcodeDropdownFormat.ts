import type { AccessoryItem, MasterDevice } from "@/types/ascg";

/**
 * Legacy helper kept for compatibility; dropdown labels must NOT truncate product names.
 */
export function truncateBeforeParenthesis(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const parenIdx = trimmed.indexOf("(");
  if (parenIdx > 0) {
    const before = trimmed.slice(0, parenIdx).trim();
    if (before) return before;
  }
  return trimmed;
}

/**
 * Gabungkan nama model dan kapasitas secara idempoten tanpa menduplikasi kapasitas
 * (misal jika `Model_Varian` sudah berisi `256GB` atau `256 GB`, jangan tambahkan `(256GB)` lagi).
 */
export function formatDeviceDisplayName(
  model: string,
  storage?: string | null
): string {
  const cleanModel = String(model || "").trim();
  const cleanStorage = String(storage || "").trim();
  if (!cleanModel) return cleanStorage && cleanStorage !== "-" ? cleanStorage : "";
  if (!cleanStorage || cleanStorage === "-") return cleanModel;

  const modelUpper = cleanModel.toUpperCase();
  const storageUpper = cleanStorage.toUpperCase();
  if (modelUpper.includes(storageUpper)) return cleanModel;

  const modelCompact = modelUpper.replace(/[^A-Z0-9]/g, "");
  const storageCompact = storageUpper.replace(/[^A-Z0-9]/g, "");
  if (storageCompact && modelCompact.includes(storageCompact)) {
    return cleanModel;
  }

  return `${cleanModel} (${cleanStorage})`;
}

export function formatBarcodeDeviceOptionLabel(
  device: Pick<MasterDevice, "Model_Varian" | "SAP_Article">
): string {
  return (
    String(device.Model_Varian || "").trim() ||
    String(device.SAP_Article || "").trim()
  );
}

export function formatBarcodeAccOptionLabel(
  acc: Pick<AccessoryItem, "Nama_Produk" | "SAP_Article">
): string {
  return (
    String(acc.Nama_Produk || "").trim() ||
    String(acc.SAP_Article || "").trim()
  );
}

/**
 * Jika 2+ produk dalam daftar memiliki nama asli persis sama setelah normalisasi spasi/kapital,
 * tambahkan pembeda hanya pada `<option>` yang kembar:
 * `[Nama Asli Lengkap] — Rp [Harga Aktif] • [Kode SKU]`
 */
export function buildDisambiguatedOptionLabels<T>(
  items: readonly T[],
  accessors: {
    getName: (item: T) => string;
    getPrice: (item: T) => number;
    getSku: (item: T) => string;
  }
): string[] {
  const names = items.map((item) => String(accessors.getName(item) || "").trim());
  const freq = new Map<string, number>();
  for (const name of names) {
    const key = name.replace(/\s+/g, " ").toUpperCase();
    freq.set(key, (freq.get(key) || 0) + 1);
  }

  return items.map((item, idx) => {
    const baseName = names[idx] || String(accessors.getSku(item) || "").trim();
    const key = names[idx].replace(/\s+/g, " ").toUpperCase();
    if ((freq.get(key) || 0) <= 1) {
      return baseName;
    }
    const price = Math.max(0, Math.round(Number(accessors.getPrice(item) || 0)));
    const sku = String(accessors.getSku(item) || "").trim();
    const parts: string[] = [];
    if (price > 0) {
      parts.push(`Rp ${price.toLocaleString("id-ID")}`);
    }
    if (sku) {
      parts.push(sku);
    }
    return parts.length > 0 ? `${baseName} — ${parts.join(" • ")}` : baseName;
  });
}

