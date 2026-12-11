import test from "node:test";
import assert from "node:assert/strict";
import { resolvePromoUnitDetails } from "./promoUnitResolver";

const sampleDevices = [
  {
    SKU: "APPMG8G4ID/A",
    LOB: "SMARTPHONES",
    Model: "iPhone 17 Pro",
    Storage: "256GB",
    SRP: 23999000,
    Promo: 22999000,
  },
  {
    SKU: "APPMHFA4ID/A",
    LOB: "LAPTOPS",
    Model: "MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND",
    Storage: "512GB",
    SRP: 21499000,
  },
];

const sampleAccessories = [
  {
    SKU: "APPMHJE3ZA/A",
    Merk: "Apple",
    Tier: "Charging & Power",
    Nama_Produk: "Apple 20W USB-C Power Adapter",
    SRP: 499000,
    Promo: 349000,
  },
  {
    SKU: "PANZ-UWP-IP17",
    Merk: "PanzerGlass",
    Tier: "Screen Protector",
    Nama_Produk: "PanzerGlass Ultra-Wide Fit iPhone 17",
    SRP: 599000,
  },
];

test("resolvePromoUnitDetails enriches Device targetSkus with LOB and SRP", () => {
  const rows = resolvePromoUnitDetails(
    {
      id: "promo-1",
      scope: "Device",
      targetLob: "iPhone",
      targetSkus: ["appmg8g4id/a", "UNLISTED-SKU"],
      targetKeywords: ["iPhone 17 Pro"],
    },
    { devices: sampleDevices, accessories: sampleAccessories }
  );

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    key: "promo-1-sku-APPMG8G4ID/A-0",
    sku: "APPMG8G4ID/A",
    itemType: "Device",
    productName: "iPhone 17 Pro (256GB)",
    categoryLabel: "SMARTPHONES",
    unitPrice: 23999000,
    isFallback: false,
  });
  assert.equal(rows[1].sku, "UNLISTED-SKU");
  assert.equal(rows[1].isFallback, true);
  assert.equal(rows[1].itemType, "Device");
});

test("resolvePromoUnitDetails enriches Accessory targetSkus with Merk and SRP", () => {
  const rows = resolvePromoUnitDetails(
    {
      id: "promo-2",
      scope: "Accessory",
      targetLob: "iPhone",
      targetSkus: ["APPMHJE3ZA/A"],
      targetKeywords: ["PANZERGLASS"],
    },
    { devices: sampleDevices, accessories: sampleAccessories }
  );

  assert.equal(rows.length, 2);
  assert.equal(rows[0].sku, "APPMHJE3ZA/A");
  assert.equal(rows[0].itemType, "Accessory");
  assert.equal(rows[0].categoryLabel, "Apple");
  assert.equal(rows[0].unitPrice, 499000);

  assert.equal(rows[1].sku, "PANZ-UWP-IP17");
  assert.equal(rows[1].categoryLabel, "PanzerGlass");
  assert.equal(rows[1].unitPrice, 599000);
});

test("resolvePromoUnitDetails falls back gracefully for unmatched keywords when targetSkus is empty", () => {
  const rows = resolvePromoUnitDetails(
    {
      id: "promo-3",
      scope: "Device",
      targetLob: "TABLETS",
      targetSkus: [],
      targetKeywords: ["iPad Pro M5 Custom"],
    },
    { devices: sampleDevices, accessories: sampleAccessories }
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].sku, "—");
  assert.equal(rows[0].productName, "iPad Pro M5 Custom");
  assert.equal(rows[0].categoryLabel, "TABLETS");
  assert.equal(rows[0].isFallback, true);
});
