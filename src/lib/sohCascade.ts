import type { EffectiveSohItem } from "@/types/ascg";
import {
  getCascadingDeviceLobs,
  getCascadingDeviceTypes,
  getCascadingDeviceVariants,
  normalizeDevicesForCascade,
  type CascadingDeviceProduct,
} from "./deviceCatalogRules";
import {
  getCascadingBrands,
  getCascadingCategories,
  getCascadingProducts,
  normalizeAccessoriesForCascade,
  type CascadingAccessoryProduct,
} from "./essentialBundling";
import { lookupSkuNumber, normalizeSkuKey } from "./storeOperations";

export interface SohDeviceCascadeIndex {
  pool: CascadingDeviceProduct[];
  bySku: Map<string, CascadingDeviceProduct>;
  lobs: string[];
}

export interface SohAccessoryCascadeIndex {
  pool: CascadingAccessoryProduct[];
  bySku: Map<string, CascadingAccessoryProduct>;
  categories: string[];
}

export function buildSohDeviceCascadeIndex(
  items: EffectiveSohItem[],
  masterPriceBySku?: Map<string, number>
): SohDeviceCascadeIndex {
  const deviceRows = items
    .filter((i) => i.itemType === "Device")
    .map((item) => {
      const price =
        lookupSkuNumber(
          masterPriceBySku,
          item.sku,
          item.barcode,
          item.upc,
          item.serialNumber
        ) ||
        item.unitPrice ||
        1;
      return {
        Device_ID: item.sku,
        SAP_Article: item.sku,
        Kategori: item.lob || "",
        Model_Varian: item.productName,
        Harga_SRP_Promo: price,
        MSRP_Normal: price,
      };
    });

  const pool = normalizeDevicesForCascade(deviceRows);
  const bySku = new Map<string, CascadingDeviceProduct>();
  for (const row of pool) {
    bySku.set(normalizeSkuKey(row.sku), row);
  }
  return {
    pool,
    bySku,
    lobs: getCascadingDeviceLobs(pool),
  };
}

export function buildSohAccessoryCascadeIndex(
  items: EffectiveSohItem[],
  masterPriceBySku?: Map<string, number>
): SohAccessoryCascadeIndex {
  const accRows = items
    .filter((i) => i.itemType === "Accessory")
    .map((item) => {
      const price =
        lookupSkuNumber(
          masterPriceBySku,
          item.sku,
          item.barcode,
          item.upc,
          item.serialNumber
        ) ||
        item.unitPrice ||
        1;
      return {
        Acc_ID: item.sku,
        SAP_Article: item.sku,
        Kategori_Aksesoris: item.category || "Aksesoris",
        Merek: item.brand || "APPLE",
        Nama_Produk: item.productName,
        Harga_Promo: price,
        Harga_Normal: price,
      };
    });

  const pool = normalizeAccessoriesForCascade(accRows);
  const bySku = new Map<string, CascadingAccessoryProduct>();
  for (const row of pool) {
    bySku.set(normalizeSkuKey(row.sku), row);
  }
  return {
    pool,
    bySku,
    categories: getCascadingCategories(pool),
  };
}

export function getSohDeviceTypeOptions(
  index: SohDeviceCascadeIndex,
  selectedLob: string
): string[] {
  return getCascadingDeviceTypes(index.pool, selectedLob);
}

export function getSohDeviceVariantOptions(
  index: SohDeviceCascadeIndex,
  selectedLob: string,
  selectedDeviceType: string
): CascadingDeviceProduct[] {
  return getCascadingDeviceVariants(index.pool, selectedLob, selectedDeviceType);
}

export function getSohAccessoryBrandOptions(
  index: SohAccessoryCascadeIndex,
  selectedCategory: string
): string[] {
  return getCascadingBrands(index.pool, selectedCategory);
}

export function getSohAccessoryProductOptions(
  index: SohAccessoryCascadeIndex,
  selectedCategory: string,
  selectedBrand: string
): CascadingAccessoryProduct[] {
  return getCascadingProducts(index.pool, selectedCategory, selectedBrand);
}

export function filterSohItemsWithCascade(params: {
  items: EffectiveSohItem[];
  search: string;
  typeFilter: "ALL" | "Device" | "Accessory";
  statusFilter: "ALL" | "AVAILABLE" | "HOLD" | "EMPTY";
  devLob: string;
  devType: string;
  devSku: string;
  accCategory: string;
  accBrand: string;
  accSku: string;
  deviceIndex: SohDeviceCascadeIndex;
  accessoryIndex: SohAccessoryCascadeIndex;
}): EffectiveSohItem[] {
  const {
    items,
    search,
    typeFilter,
    statusFilter,
    devLob,
    devType,
    devSku,
    accCategory,
    accBrand,
    accSku,
    deviceIndex,
    accessoryIndex,
  } = params;

  const q = search.trim().toLowerCase();

  return items.filter((item) => {
    if (typeFilter !== "ALL" && item.itemType !== typeFilter) return false;
    if (statusFilter === "AVAILABLE" && item.availableQty <= 0) return false;
    if (statusFilter === "HOLD" && item.heldQty <= 0) return false;
    if (statusFilter === "EMPTY" && item.availableQty > 0) return false;

    if (typeFilter === "Device") {
      const normalized = deviceIndex.bySku.get(normalizeSkuKey(item.sku));
      if (devLob) {
        const itemLob = normalized?.lob || item.lob || "";
        if (itemLob !== devLob) return false;
      }
      if (devType) {
        if (!normalized || normalized.deviceType !== devType) return false;
      }
      if (devSku) {
        if (normalizeSkuKey(item.sku) !== normalizeSkuKey(devSku)) return false;
      }
    }

    if (typeFilter === "Accessory") {
      const normalized = accessoryIndex.bySku.get(normalizeSkuKey(item.sku));
      if (accCategory) {
        if (!normalized || normalized.category !== accCategory) return false;
      }
      if (accBrand) {
        if (!normalized || normalized.brand !== accBrand) return false;
      }
      if (accSku) {
        if (normalizeSkuKey(item.sku) !== normalizeSkuKey(accSku)) return false;
      }
    }

    if (q) {
      const hay = `${item.sku} ${item.upc || ""} ${item.serialNumber || ""} ${item.barcode || ""} ${item.productName} ${item.category} ${item.brand || ""} ${item.lob || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
