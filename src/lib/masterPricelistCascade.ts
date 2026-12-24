import type { AppleLobCategory, CartItem, DetectedPromoMatch, MasterVasItem } from "@/types/ascg";
import {
  classifyDeviceEligibility,
  extractCascadeDeviceTypeLabel,
  formatSimplifiedVariantLabel,
  normalizeAppleLob,
} from "./deviceCatalogRules";
import { normalizeAccessoryCategoryLabel } from "./essentialBundling";

export interface MasterDeviceFilterInput {
  SKU: string;
  LOB: string;
  Model: string;
  Storage?: string;
  Warna?: string;
  Segmen?: string;
}

export interface MasterDeviceCascadeMeta {
  lob: AppleLobCategory | "Lainnya";
  deviceType: string;
  variantLabel: string;
}

const ORDERED_LOBS: AppleLobCategory[] = [
  "iPhone",
  "iPad",
  "MacBook",
  "Apple Watch",
  "AirPods",
];

export function deriveMasterDeviceCascadeMeta(
  row: MasterDeviceFilterInput
): MasterDeviceCascadeMeta {
  const detectedLob = normalizeAppleLob(String(row.LOB || ""), String(row.Model || ""));
  const lob: AppleLobCategory | "Lainnya" = detectedLob === "Other" ? "Lainnya" : detectedLob;

  if (lob === "Lainnya") {
    const cleanModel = String(row.Model || row.SKU || "Lainnya").trim();
    const storage = String(row.Storage || "").trim();
    const color = String(row.Warna || "").trim();
    const variantLabel =
      [color, storage && storage !== "-" ? storage : ""].filter(Boolean).join(" — ") ||
      "Standar";
    return { lob, deviceType: cleanModel, variantLabel };
  }

  const eligibility = classifyDeviceEligibility({
    sku: row.SKU,
    lob,
    model: row.Model,
    variant: row.Storage,
  });
  const isUpgrade = eligibility === "upgrade";
  const deviceType =
    extractCascadeDeviceTypeLabel(row.Model, lob, isUpgrade, "", "") ||
    String(row.Model || row.SKU).trim();
  const variantLabel = formatSimplifiedVariantLabel({
    rawModelName: String(row.Model || ""),
    groupModelName: deviceType,
    storage: row.Storage,
    color: row.Warna,
    lob,
  });

  return {
    lob,
    deviceType,
    variantLabel: variantLabel || "Standar",
  };
}

export function getMasterDeviceFilterOptions<
  T extends MasterDeviceCascadeMeta
>(
  items: T[],
  selectedLob: string,
  selectedType: string
): {
  lobs: string[];
  deviceTypes: string[];
  variants: string[];
} {
  const presentLobs = new Set(items.map((i) => i.lob));
  const lobs: string[] = ORDERED_LOBS.filter((l) => presentLobs.has(l));
  if (presentLobs.has("Lainnya")) lobs.push("Lainnya");

  const byLob =
    selectedLob && selectedLob !== "Semua"
      ? items.filter((i) => i.lob === selectedLob)
      : items;

  const deviceTypes = Array.from(
    new Set(byLob.map((i) => i.deviceType).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byType =
    selectedType && selectedType !== "Semua"
      ? byLob.filter((i) => i.deviceType === selectedType)
      : byLob;

  const variants = Array.from(
    new Set(byType.map((i) => i.variantLabel).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "id"));

  return { lobs, deviceTypes, variants };
}

export interface MasterAccessoryFilterInput {
  Tier?: string;
  Merk?: string;
  Nama_Produk: string;
}

export interface MasterAccessoryCascadeMeta {
  accCategory: string;
  accBrand: string;
  accModel: string;
}

export function deriveMasterAccessoryCascadeMeta(
  row: MasterAccessoryFilterInput
): MasterAccessoryCascadeMeta {
  const rawTier = String(row.Tier || "").trim();
  const accCategory =
    rawTier && rawTier !== "-"
      ? rawTier
      : normalizeAccessoryCategoryLabel("", String(row.Nama_Produk || ""));
  const accBrand = String(row.Merk || "-").trim() || "-";
  const accModel = String(row.Nama_Produk || "-").trim() || "-";
  return { accCategory, accBrand, accModel };
}

export function getMasterAccessoryFilterOptions<
  T extends MasterAccessoryCascadeMeta
>(
  items: T[],
  selectedCategory: string,
  selectedBrand: string
): {
  categories: string[];
  brands: string[];
  models: string[];
} {
  const categories = Array.from(
    new Set(items.map((i) => i.accCategory).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byCategory =
    selectedCategory && selectedCategory !== "Semua"
      ? items.filter((i) => i.accCategory === selectedCategory)
      : items;

  const brands = Array.from(
    new Set(byCategory.map((i) => i.accBrand).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byBrand =
    selectedBrand && selectedBrand !== "Semua"
      ? byCategory.filter((i) => i.accBrand === selectedBrand)
      : byCategory;

  const models = Array.from(
    new Set(byBrand.map((i) => i.accModel).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "id"));

  return { categories, brands, models };
}

export function getMasterVasFilterOptions(
  items: MasterVasItem[],
  selectedProvider: string,
  selectedCategory: string
): {
  providers: string[];
  categories: string[];
  durations: string[];
} {
  const providers = Array.from(
    new Set(items.map((v) => String(v.provider || "").trim()).filter((v) => v && v !== "-"))
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byProvider =
    selectedProvider && selectedProvider !== "Semua"
      ? items.filter((v) => String(v.provider || "").trim() === selectedProvider)
      : items;

  const categories = Array.from(
    new Set(byProvider.map((v) => String(v.kategoriVas || "").trim()).filter((v) => v && v !== "-"))
  ).sort((a, b) => a.localeCompare(b, "id"));

  const byCategory =
    selectedCategory && selectedCategory !== "Semua"
      ? byProvider.filter((v) => String(v.kategoriVas || "").trim() === selectedCategory)
      : byProvider;

  const durations = Array.from(
    new Set(byCategory.map((v) => String(v.durasiTenor || "").trim()).filter((v) => v && v !== "-"))
  ).sort((a, b) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a.localeCompare(b, "id");
  });

  return { providers, categories, durations };
}

export interface EtpKasirItemLabel {
  id: string;
  sku: string;
  name: string;
  qty: number;
  categoryLabel: string;
  lineTotal: number;
  discountAmount: number;
  discountNames: string[];
}

export function buildEtpKasirItemBreakdown(
  items: CartItem[],
  promoMatches: DetectedPromoMatch[]
): {
  itemLabels: EtpKasirItemLabel[];
  discountedItemLabels: EtpKasirItemLabel[];
  cartSummaryText: string;
} {
  const categoryLabelMap: Record<CartItem["category"], string> = {
    Device: "Unit Utama",
    Accessory: "Aksesoris",
    Qoala: "Proteksi/VAS",
    VAS: "VAS Provider",
    Manual: "Manual/VAS",
  };

  const itemLabels: EtpKasirItemLabel[] = (Array.isArray(items) ? items : []).map((item) => {
    const skuKey = String(item.sku || "").trim().toUpperCase();
    const itemNameKey = String(item.name || "").trim().toUpperCase();
    const itemMatches = (Array.isArray(promoMatches) ? promoMatches : []).filter((m) => {
      const mSku = String(m.matchedSku || "").trim().toUpperCase();
      const mName = String(m.matchedItemName || "").trim().toUpperCase();
      if (mSku && skuKey && mSku === skuKey) return true;
      if (mName && itemNameKey && mName === itemNameKey) return true;
      return false;
    });
    const discountAmount = itemMatches.reduce((s, m) => s + Number(m.discountAmount || 0), 0);
    const discountNames = itemMatches.map((m) => m.promo.title).filter(Boolean);
    const isVasByName =
      item.category === "Manual" &&
      /(TELKOMSEL|INDOSAT|XL|QOALA|VAS|PROTEKSI|PAKET)/i.test(`${item.sku} ${item.name}`);

    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      qty: Number(item.qty || 1),
      categoryLabel: isVasByName ? "Layanan VAS" : categoryLabelMap[item.category] || item.category,
      lineTotal: Number(item.price || 0) * Number(item.qty || 1),
      discountAmount,
      discountNames,
    };
  });

  const discountedItemLabels = itemLabels.filter(
    (it) => it.discountAmount > 0 || it.discountNames.length > 0
  );

  const totalQty = itemLabels.reduce((s, it) => s + it.qty, 0);
  const cartSummaryText =
    itemLabels.length > 0
      ? `${totalQty} item (${itemLabels.map((it) => `${it.name} x${it.qty}`).join(", ")})`
      : "Belum ada item dipilih";

  return {
    itemLabels,
    discountedItemLabels,
    cartSummaryText,
  };
}
