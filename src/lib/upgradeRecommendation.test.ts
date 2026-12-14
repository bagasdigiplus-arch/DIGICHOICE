import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  filterActiveUpgradeDevices,
  formatUpgradeSohBadge,
  groupActiveUpgradeModels,
  isExcludedCatalogStatus,
  pickDefaultUpgradeVariant,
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
