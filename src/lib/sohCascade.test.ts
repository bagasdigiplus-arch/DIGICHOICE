import test from "node:test";
import assert from "node:assert/strict";
import type { EffectiveSohItem } from "@/types/ascg";
import {
  buildSohAccessoryCascadeIndex,
  buildSohDeviceCascadeIndex,
  filterSohItemsWithCascade,
  getSohAccessoryBrandOptions,
  getSohAccessoryProductOptions,
  getSohDeviceTypeOptions,
  getSohDeviceVariantOptions,
} from "./sohCascade";

const SAMPLE_SOH_ITEMS: EffectiveSohItem[] = [
  {
    sku: "APPMFYN4ID/A",
    productName: "IPHONE 17 PRO MAX 256GB COSMIC ORANGE",
    category: "iPhone",
    itemType: "Device",
    brand: "Apple",
    lob: "iPhone",
    onHandQty: 3,
    heldQty: 0,
    availableQty: 3,
    heldByBatches: [],
    updatedAt: "2026-12-03T00:00:00Z",
  },
  {
    sku: "APPMFYV4ID/A",
    productName: "IPHONE 17 PRO MAX 1TB SILVER",
    category: "iPhone",
    itemType: "Device",
    brand: "Apple",
    lob: "iPhone",
    onHandQty: 1,
    heldQty: 0,
    availableQty: 1,
    heldByBatches: [],
    updatedAt: "2026-12-03T00:00:00Z",
  },
  {
    sku: "APPMD4A4PA/A",
    productName: "IPAD 11TH WI-FI 128GB BLUE",
    category: "iPad",
    itemType: "Device",
    brand: "Apple",
    lob: "iPad",
    onHandQty: 4,
    heldQty: 1,
    availableQty: 3,
    heldByBatches: [],
    updatedAt: "2026-12-03T00:00:00Z",
  },
  {
    sku: "ZAG-17PM",
    productName: "IP18PM/17PM ZAGG CRYSTAL PALACE",
    category: "CASE",
    itemType: "Accessory",
    brand: "ZAGG",
    lob: "Universal",
    onHandQty: 5,
    heldQty: 0,
    availableQty: 5,
    heldByBatches: [],
    updatedAt: "2026-12-03T00:00:00Z",
  },
  {
    sku: "UNIQ-17PM",
    productName: "UNIQ CASE IP 17 PM COMBAT",
    category: "CASE",
    itemType: "Accessory",
    brand: "UNIQ",
    lob: "Universal",
    onHandQty: 2,
    heldQty: 0,
    availableQty: 2,
    heldByBatches: [],
    updatedAt: "2026-12-03T00:00:00Z",
  },
  {
    sku: "ANKER-20W",
    productName: "ANKER NANO 20W USB-C CHARGER",
    category: "CHARGER",
    itemType: "Accessory",
    brand: "ANKER",
    lob: "Universal",
    onHandQty: 6,
    heldQty: 0,
    availableQty: 6,
    heldByBatches: [],
    updatedAt: "2026-12-03T00:00:00Z",
  },
];

test("SOH Device cascading filter progressively filters LOB -> Tipe Device -> Warna & Penyimpanan even without unitPrice", () => {
  const devIndex = buildSohDeviceCascadeIndex(SAMPLE_SOH_ITEMS);
  const accIndex = buildSohAccessoryCascadeIndex(SAMPLE_SOH_ITEMS);

  assert.deepEqual(devIndex.lobs, ["iPhone", "iPad"]);
  assert.deepEqual(getSohDeviceTypeOptions(devIndex, "iPhone"), ["iPhone 17 Pro Max"]);
  assert.deepEqual(getSohDeviceTypeOptions(devIndex, "iPad"), ['iPad 11" (Gen 11 / A16)']);

  const variants = getSohDeviceVariantOptions(devIndex, "iPhone", "iPhone 17 Pro Max");
  assert.equal(variants.length, 2);

  // Stage 1 + Stage 2: iPhone -> iPhone 17 Pro Max -> shows both 256GB & 1TB SKUs
  const filteredStage2 = filterSohItemsWithCascade({
    items: SAMPLE_SOH_ITEMS,
    search: "",
    typeFilter: "Device",
    statusFilter: "ALL",
    devLob: "iPhone",
    devType: "iPhone 17 Pro Max",
    devSku: "",
    accCategory: "",
    accBrand: "",
    accSku: "",
    deviceIndex: devIndex,
    accessoryIndex: accIndex,
  });
  assert.deepEqual(
    filteredStage2.map((x) => x.sku),
    ["APPMFYN4ID/A", "APPMFYV4ID/A"]
  );

  // Stage 3: select exact Warna & Penyimpanan SKU
  const filteredStage3 = filterSohItemsWithCascade({
    items: SAMPLE_SOH_ITEMS,
    search: "",
    typeFilter: "Device",
    statusFilter: "ALL",
    devLob: "iPhone",
    devType: "iPhone 17 Pro Max",
    devSku: "APPMFYV4ID/A",
    accCategory: "",
    accBrand: "",
    accSku: "",
    deviceIndex: devIndex,
    accessoryIndex: accIndex,
  });
  assert.deepEqual(
    filteredStage3.map((x) => x.sku),
    ["APPMFYV4ID/A"]
  );
});

test("SOH Accessory cascading filter progressively filters Kategori Accessories -> Merk -> Produk Akhir", () => {
  const devIndex = buildSohDeviceCascadeIndex(SAMPLE_SOH_ITEMS);
  const accIndex = buildSohAccessoryCascadeIndex(SAMPLE_SOH_ITEMS);

  assert.ok(accIndex.categories.includes("Case / Casing"));
  assert.ok(accIndex.categories.includes("Charger / Power Adapter"));

  const caseBrands = getSohAccessoryBrandOptions(accIndex, "Case / Casing");
  assert.deepEqual(caseBrands, ["UNIQ", "ZAGG"]);

  const zaggProducts = getSohAccessoryProductOptions(accIndex, "Case / Casing", "ZAGG");
  assert.equal(zaggProducts.length, 1);
  assert.equal(zaggProducts[0].sku, "ZAG-17PM");

  const filteredBrandOnly = filterSohItemsWithCascade({
    items: SAMPLE_SOH_ITEMS,
    search: "",
    typeFilter: "Accessory",
    statusFilter: "ALL",
    devLob: "",
    devType: "",
    devSku: "",
    accCategory: "Case / Casing",
    accBrand: "UNIQ",
    accSku: "",
    deviceIndex: devIndex,
    accessoryIndex: accIndex,
  });
  assert.deepEqual(
    filteredBrandOnly.map((x) => x.sku),
    ["UNIQ-17PM"]
  );

  const filteredFinalProduct = filterSohItemsWithCascade({
    items: SAMPLE_SOH_ITEMS,
    search: "",
    typeFilter: "Accessory",
    statusFilter: "ALL",
    devLob: "",
    devType: "",
    devSku: "",
    accCategory: "Case / Casing",
    accBrand: "UNIQ",
    accSku: "UNIQ-17PM",
    deviceIndex: devIndex,
    accessoryIndex: accIndex,
  });
  assert.deepEqual(
    filteredFinalProduct.map((x) => x.sku),
    ["UNIQ-17PM"]
  );
});
