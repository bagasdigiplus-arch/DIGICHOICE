import type { AccessoryItem, MasterDevice } from "@/types/ascg";

/**
 * Potong label produk sebelum tanda kurung pertama `(` jika ada di tengah/akhir string,
 * sehingga dropdown hanya menampilkan nama ringkas tipe/model produk tanpa storage/SKU/UPC/SN.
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

export function formatBarcodeDeviceOptionLabel(
  device: Pick<MasterDevice, "Model_Varian" | "SAP_Article">
): string {
  const base =
    String(device.Model_Varian || "").trim() || String(device.SAP_Article || "").trim();
  return truncateBeforeParenthesis(base);
}

export function formatBarcodeAccOptionLabel(
  acc: Pick<AccessoryItem, "Nama_Produk" | "SAP_Article">
): string {
  const base =
    String(acc.Nama_Produk || "").trim() || String(acc.SAP_Article || "").trim();
  return truncateBeforeParenthesis(base);
}
