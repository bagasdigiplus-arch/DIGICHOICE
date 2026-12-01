import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEssentialBundlingPlan,
  getCascadingBrands,
  getCascadingCategories,
  getCascadingProducts,
  normalizeAccessoriesForCascade,
  resolveQoala24TierOption,
} from "./essentialBundling";
import { SEED_ACCESSORIES, SEED_QOALA_TIERS } from "../data/seedData";

test("resolveQoala24TierOption selects 1 tier prioritizing 24 months matched to device price", () => {
  const tier19M = resolveQoala24TierOption(19999000, SEED_QOALA_TIERS);
  assert.equal(tier19M.duration, 24);
  assert.equal(tier19M.tierCode, "KLAEMERALD");
  assert.equal(tier19M.price, 1315000);

  const tier28M = resolveQoala24TierOption(28999000, SEED_QOALA_TIERS);
  assert.equal(tier28M.duration, 24);
  assert.equal(tier28M.tierCode, "KLAPLATINUM");
  assert.equal(tier28M.price, 2645000);
});

test("buildEssentialBundlingPlan outputs multi-option categories, BEST SELLER badges, and includes AirPods for iPhone, MacBook, iPad, Watch", () => {
  for (const lob of ["iPhone", "MacBook", "iPad", "Apple Watch"] as const) {
    const plan = buildEssentialBundlingPlan({
      lob,
      deviceName: `${lob} Flagship Test`,
      devicePrice: 22999000,
      accessories: SEED_ACCESSORIES,
      qoalaTiers: SEED_QOALA_TIERS,
    });

    assert.equal(plan.qoala24.duration, 24);
    assert.ok(plan.groups.some((g) => g.key === "airpods"), `${lob} must include AirPods group`);
    for (const grp of plan.groups) {
      assert.ok(grp.options.length >= 2, `${lob} group ${grp.label} should have multiple options`);
      assert.ok(
        grp.options.some((o) => o.isBestSeller),
        `${lob} group ${grp.label} should expose BEST SELLER badge`
      );
    }
  }
});

test("iPad and MacBook Essential Bundling cover all required categories from revision spec", () => {
  const ipadPlan = buildEssentialBundlingPlan({
    lob: "iPad",
    deviceName: 'iPad Pro 13" M5',
    devicePrice: 23999000,
    accessories: SEED_ACCESSORIES,
    qoalaTiers: SEED_QOALA_TIERS,
  });
  const ipadLabels = ipadPlan.groups.map((g) => g.label);
  for (const required of [
    "Casing / Cover",
    "Screen Protector",
    "Magic Keyboard",
    "Apple Pencil",
    "Adapter",
    "Converter",
    "Memory Eksternal",
    "Powerbank",
    "Buds / Earpods",
    "Aksesoris Pendukung Lainnya",
    "AirPods (Aksesoris Ekosistem)",
  ]) {
    assert.ok(ipadLabels.includes(required), `Missing iPad group: ${required}`);
  }

  const macPlan = buildEssentialBundlingPlan({
    lob: "MacBook",
    deviceName: 'MacBook Pro 14" M4',
    devicePrice: 27999000,
    accessories: SEED_ACCESSORIES,
    qoalaTiers: SEED_QOALA_TIERS,
  });
  const macLabels = macPlan.groups.map((g) => g.label);
  for (const required of [
    "Sleeve",
    "Tas",
    "Screen Protector",
    "Adapter",
    "Converter",
    "Memory Eksternal",
    "Powerbank",
    "Buds / Earpods",
    "Aksesoris Pendukung Lainnya",
    "AirPods (Aksesoris Ekosistem)",
  ]) {
    assert.ok(macLabels.includes(required), `Missing MacBook group: ${required}`);
  }
});

test("3-stage Cascading Dropdown dynamically filters brands strictly inside selected category", () => {
  const pool = normalizeAccessoriesForCascade([
    ...SEED_ACCESSORIES,
    {
      Acc_ID: "T-STYLUS",
      SAP_Article: "TEST-PENCIL",
      Merek: "BrandKhususStylus",
      Nama_Produk: "Test Active Pencil",
      Kategori_Aksesoris: "Stylus",
      Harga_Normal: 1200000,
      Harga_Promo: 1100000,
    },
  ]);

  const categories = getCascadingCategories(pool);
  assert.ok(categories.includes("Stylus / Apple Pencil"));

  const stylusBrands = getCascadingBrands(pool, "Stylus / Apple Pencil");
  assert.ok(stylusBrands.includes("BrandKhususStylus"));
  assert.ok(!stylusBrands.includes("Thule"), "Unrelated bag brand must not appear under Stylus");

  const products = getCascadingProducts(pool, "Stylus / Apple Pencil", "BrandKhususStylus");
  assert.equal(products.length, 1);
  assert.equal(products[0].sku, "TEST-PENCIL");
});
