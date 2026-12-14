import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  filterActiveUpgradeDevices,
  formatUpgradeSohBadge,
  getAvailableColorsForReadyVariants,
  getAvailableStoragesForColor,
  getSohReadyVariantsForModel,
  groupActiveUpgradeModels,
  isExcludedCatalogStatus,
  pickDefaultUpgradeVariant,
  resolveActiveColorAndStorageSelection,
} from "./upgradeRecommendation";

describe("isExcludedCatalogStatus", () => {
  it("excludes Legacy, EOL, Discontinued, and Inactive statuses", () => {
    assert.equal(isExcludedCatalogStatus("Legacy"), true);
    assert.equal(isExcludedCatalogStatus("EOL"), true);
    assert.equal(isExcludedCatalogStatus("EOL / Discontinued"), true);
    assert.equal(isExcludedCatalogStatus("Non-Aktif"), true);
    assert.equal(isExcludedCatalogStatus("Inactive"), true);
  });

  it("keeps Active, Promo, and empty statuses eligible", () => {
    assert.equal(isExcludedCatalogStatus("Active"), false);
    assert.equal(isExcludedCatalogStatus("Promo"), false);
    assert.equal(isExcludedCatalogStatus(""), false);
    assert.equal(isExcludedCatalogStatus(undefined), false);
  });
});

describe("filterActiveUpgradeDevices", () => {
  it("returns all active units for the selected LOB even when SOH is 0 or missing, while excluding EOL/Legacy", () => {
    const sample = [
      { id: "1", sku: "IPH17P-256", lob: "iPhone", model: "iPhone 17 Pro", statusSku: "Active" },
      { id: "2", sku: "IPH16-128", lob: "iPhone", model: "iPhone 16", statusSku: "Promo" },
      { id: "3", sku: "IPH15-128", lob: "iPhone", model: "iPhone 15", statusSku: "EOL" },
      { id: "4", sku: "IPH13-128", lob: "iPhone", model: "iPhone 13", statusSku: "Legacy" },
      { id: "5", sku: "IPAD-M5", lob: "iPad", model: "iPad Pro 11 (M5)", statusSku: "Active" },
    ];

    const iphoneUpgrades = filterActiveUpgradeDevices(sample, "iPhone");
    assert.deepEqual(
      iphoneUpgrades.map((d) => d.sku),
      ["IPH17P-256", "IPH16-128"]
    );
  });
});

describe("formatUpgradeSohBadge", () => {
  it("formats positive stock as SOH: [jumlah] unit with inStock true", () => {
    assert.deepEqual(formatUpgradeSohBadge(5), {
      qty: 5,
      inStock: true,
      label: "SOH: 5 unit",
    });
    assert.deepEqual(formatUpgradeSohBadge(1.9), {
      qty: 1,
      inStock: true,
      label: "SOH: 1 unit",
    });
  });

  it("formats zero, negative, or missing stock as SOH: 0 with inStock false", () => {
    assert.deepEqual(formatUpgradeSohBadge(0), {
      qty: 0,
      inStock: false,
      label: "SOH: 0",
    });
    assert.deepEqual(formatUpgradeSohBadge(undefined), {
      qty: 0,
      inStock: false,
      label: "SOH: 0",
    });
    assert.deepEqual(formatUpgradeSohBadge(null), {
      qty: 0,
      inStock: false,
      label: "SOH: 0",
    });
  });
});

describe("pickDefaultUpgradeVariant", () => {
  it("prefers the first lowest-priced variant with SOH > 0 if available", () => {
    const variants = [
      { id: "v0", sku: "SKU-0", price: 15000000 },
      { id: "v1", sku: "SKU-1", price: 20000000 },
      { id: "v2", sku: "SKU-2", price: 17000000 },
    ];
    const picked = pickDefaultUpgradeVariant(variants, (v) =>
      v.sku === "SKU-1" ? 3 : v.sku === "SKU-2" ? 2 : 0
    );
    assert.equal(picked?.id, "v2");
  });

  it("falls back to the lowest-priced variant when all variants have SOH 0 or missing", () => {
    const variants = [
      { id: "v0", sku: "SKU-0", price: 19000000 },
      { id: "v1", sku: "SKU-1", price: 15000000 },
    ];
    const picked = pickDefaultUpgradeVariant(variants, () => 0);
    assert.equal(picked?.id, "v1");
  });
});

describe("groupActiveUpgradeModels", () => {
  it("deduplicates color/storage SKU variants per unique model, sums SOH across variants, computes minPrice, and keeps SOH: 0 active models", () => {
    const catalog = [
      {
        id: "ip16-blk-128",
        sku: "IP16-BLK-128",
        lob: "iPhone",
        model: "iPhone 16",
        variant: "Black — 128 GB",
        price: 15499000,
        promoPrice: 13999000,
        segment: "Base/Entry" as const,
        statusSku: "Active",
      },
      {
        id: "ip16-wht-256",
        sku: "IP16-WHT-256",
        lob: "iPhone",
        model: "iPhone 16",
        variant: "White — 256 GB",
        price: 17499000,
        promoPrice: 15999000,
        segment: "Base/Entry" as const,
        statusSku: "Active",
      },
      {
        id: "ip16p-des-256",
        sku: "IP16P-DES-256",
        lob: "iPhone",
        model: "iPhone 16 Pro",
        variant: "Desert Titanium — 256 GB",
        price: 20999000,
        segment: "Pro/Flagship" as const,
        statusSku: "Active",
      },
      {
        id: "ip16p-blk-512",
        sku: "IP16P-BLK-512",
        lob: "iPhone",
        model: "iPhone 16 Pro",
        variant: "Black Titanium — 512 GB",
        price: 24999000,
        segment: "Pro/Flagship" as const,
        statusSku: "Active",
      },
      {
        id: "ip15-eol",
        sku: "IP15-EOL",
        lob: "iPhone",
        model: "iPhone 15",
        price: 12000000,
        statusSku: "EOL",
      },
    ];

    const sohMap = new Map<string, number>([
      ["IP16-BLK-128", 2],
      ["IP16-WHT-256", 4],
      ["IP16P-DES-256", 0],
    ]);

    const grouped = groupActiveUpgradeModels({
      allDevices: catalog,
      selectedLob: "iPhone",
      getSohQty: (item) => sohMap.get(item.sku || ""),
      compareModels: (a, b) => b.localeCompare(a),
    });

    assert.equal(grouped.length, 2);

    const pro = grouped[0];
    assert.equal(pro.model, "iPhone 16 Pro");
    assert.equal(pro.totalSoh, 0);
    assert.deepEqual(pro.badge, { qty: 0, inStock: false, label: "SOH: 0" });
    assert.equal(pro.minPrice, 20999000);
    assert.equal(pro.variants.length, 2);

    const base = grouped[1];
    assert.equal(base.model, "iPhone 16");
    assert.equal(base.totalSoh, 6);
    assert.deepEqual(base.badge, { qty: 6, inStock: true, label: "SOH: 6 unit" });
    assert.equal(base.minPrice, 13999000);
    assert.equal(base.variants.length, 2);
  });
});

describe("getSohReadyVariantsForModel", () => {
  it("filters out all SOH:0 and missing SKUs, deduplicates SKUs, and preserves exact per-variant prices", () => {
    const variants = [
      { sku: "SKU-BLK-512", upc: "UPC-512", variant: "Space Black — 512 GB", price: 24999000 },
      { sku: "SKU-SLV-256", upc: "UPC-256", variant: "Silver — 256 GB", price: 21999000, promoPrice: 20499000 },
      { sku: "SKU-SLV-512", upc: "UPC-SLV512", variant: "Silver — 512 GB", price: 24999000 },
      { sku: "SKU-WHT-1TB", upc: "UPC-1TB", variant: "White — 1 TB", price: 28999000 },
      { sku: "SKU-SLV-256", upc: "UPC-256", variant: "Silver — 256 GB", price: 21999000, promoPrice: 20499000 },
    ];
    const sohMap = new Map<string, number>([
      ["SKU-BLK-512", 2],
      ["SKU-SLV-256", 4],
      ["SKU-SLV-512", 0],
    ]);

    const ready = getSohReadyVariantsForModel({
      variants,
      getSohQty: (v) => sohMap.get(v.sku || ""),
    });

    assert.equal(ready.length, 2);
    assert.deepEqual(
      ready.map((r) => ({
        sku: r.sku,
        upc: r.upc,
        variantLabel: r.variantLabel,
        onHandQty: r.onHandQty,
        activePrice: r.activePrice,
      })),
      [
        {
          sku: "SKU-SLV-256",
          upc: "UPC-256",
          variantLabel: "Silver — 256 GB",
          onHandQty: 4,
          activePrice: 20499000,
        },
        {
          sku: "SKU-BLK-512",
          upc: "UPC-512",
          variantLabel: "Space Black — 512 GB",
          onHandQty: 2,
          activePrice: 24999000,
        },
      ]
    );
  });

  it("returns empty list when all variants have SOH 0 or are missing from SOH map", () => {
    const ready = getSohReadyVariantsForModel({
      variants: [{ sku: "SKU-0", variant: "Black — 256 GB", price: 19999000 }],
      getSohQty: () => 0,
    });
    assert.equal(ready.length, 0);
  });

  it("matches variants against normalized SOH keys ignoring '/', '-', spaces, and letter case, and matches UPC", async () => {
    const { lookupSohQty, normalizeSkuKey } = await import("./storeOperations");
    const sohMap = new Map<string, number>([
      [normalizeSkuKey("APP-MJRP4 ID/A"), 3],
      [normalizeSkuKey("195951412276"), 2],
      [normalizeSkuKey("APPMJRP5ID/A"), 0],
    ]);
    const allDevices: Array<{
      sku: string;
      barcode?: string;
      upc?: string;
      lob: string;
      model: string;
      variant: string;
      color: string;
      storage: string;
      price: number;
    }> = [
      {
        sku: "APPMJRP4ID/A",
        lob: "iPhone",
        model: "IPHONE 18 PRO 256GB SILVER-IND",
        variant: "Silver — 256 GB",
        color: "Silver",
        storage: "256 GB",
        price: 27499000,
      },
      {
        sku: "APPMJRU4ID/A",
        upc: "195951412276",
        lob: "iPhone",
        model: "iPhone 18 Pro 512GB Burgundy",
        variant: "Burgundy — 512 GB",
        color: "Burgundy",
        storage: "512 GB",
        price: 31499000,
      },
      {
        sku: "app mjrp5-id/a",
        lob: "iPhone",
        model: "iPhone 18 Pro",
        variant: "Black — 512 GB",
        color: "Black",
        storage: "512 GB",
        price: 31499000,
      },
      {
        sku: "APPMJXN4ID/A",
        lob: "iPhone",
        model: "iPhone 18 Pro Max",
        variant: "Black — 256 GB",
        color: "Black",
        storage: "256 GB",
        price: 29999000,
      },
    ];
    const ready = getSohReadyVariantsForModel({
      allDevices,
      targetModel: "iPhone 18 Pro",
      selectedLob: "iPhone",
      getSohQty: (v) => lookupSohQty(sohMap, v.sku, v.barcode, v.upc),
    });
    assert.equal(ready.length, 2);
    assert.deepEqual(
      ready.map((r) => ({ sku: r.sku, color: r.color, storage: r.storage, qty: r.onHandQty })),
      [
        { sku: "APPMJRP4ID/A", color: "Silver", storage: "256 GB", qty: 3 },
        { sku: "APPMJRU4ID/A", color: "Burgundy", storage: "512 GB", qty: 2 },
      ]
    );
  });
});

describe("Two-level Color & Storage selector helpers", () => {
  it("strictly lists SOH>0 colors and storages for the active color, sorting capacities naturally and auto-syncing storage when color changes", () => {
    const rawCatalog = [
      { sku: "BLK-256", lob: "iPhone", model: "iPhone 18 Pro Max", color: "Black", storage: "256 GB", price: 29999000 },
      { sku: "BLK-512", lob: "iPhone", model: "iPhone 18 Pro Max", color: "Black", storage: "512 GB", price: 33999000 },
      { sku: "BLK-1TB", lob: "iPhone", model: "iPhone 18 Pro Max", color: "Black", storage: "1 TB", price: 37999000 },
      { sku: "BRG-256", lob: "iPhone", model: "iPhone 18 Pro Max", color: "Burgundy", storage: "256 GB", price: 29999000 },
      { sku: "BRG-1TB", lob: "iPhone", model: "iPhone 18 Pro Max", color: "Burgundy", storage: "1 TB", price: 37999000 },
      { sku: "GLC-512", lob: "iPhone", model: "iPhone 18 Pro Max", color: "Glacier", storage: "512 GB", price: 33999000 },
    ];
    // Burgundy 256GB is SOH 0; Glacier 512GB is SOH 0 -> Glacier must NOT appear, Burgundy only shows 1 TB
    const soh = new Map<string, number>([
      ["BLK-256", 4],
      ["BLK-512", 2],
      ["BLK-1TB", 0],
      ["BRG-256", 0],
      ["BRG-1TB", 3],
      ["GLC-512", 0],
    ]);

    const ready = getSohReadyVariantsForModel({
      allDevices: rawCatalog,
      targetModel: "iPhone 18 Pro Max",
      selectedLob: "iPhone",
      getSohQty: (v) => soh.get(v.sku || ""),
    });

    assert.deepEqual(getAvailableColorsForReadyVariants(ready), ["Black", "Burgundy"]);
    assert.deepEqual(getAvailableStoragesForColor(ready, "Black"), ["256 GB", "512 GB"]);
    assert.deepEqual(getAvailableStoragesForColor(ready, "Burgundy"), ["1 TB"]);

    // Initial selection defaults to Black + 256 GB
    const initial = resolveActiveColorAndStorageSelection(ready, "", "");
    assert.equal(initial.selectedColor, "Black");
    assert.equal(initial.selectedStorage, "256 GB");
    assert.equal(initial.selectedOption?.sku, "BLK-256");

    // Switching Color from Black (256 GB) -> Burgundy auto-syncs Storage to 1 TB!
    const switchedToBurgundy = resolveActiveColorAndStorageSelection(ready, "Burgundy", "256 GB");
    assert.equal(switchedToBurgundy.selectedColor, "Burgundy");
    assert.equal(switchedToBurgundy.selectedStorage, "1 TB");
    assert.equal(switchedToBurgundy.selectedOption?.sku, "BRG-1TB");
    assert.equal(switchedToBurgundy.selectedOption?.activePrice, 37999000);
    assert.equal(switchedToBurgundy.selectedOption?.onHandQty, 3);
  });
});


