import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEssentialBundlingPlan,
  doesAccessoryMatchDevice,
  doesEssentialBundleMatchContext,
  extractIphoneVariantKeys,
  filterEssentialBundlesForContext,
  getBundlingBrandPriorityRank,
  getCascadingBrands,
  getCascadingCategories,
  getCascadingProducts,
  normalizeAccessoriesForCascade,
  resolveCompatibleAccessoriesForContext,
  resolveQoala24TierOption,
  resolveQoalaOptionsForPrice,
} from "./essentialBundling";
import { SEED_ACCESSORIES, SEED_ESSENTIAL_BUNDLES, SEED_QOALA_TIERS } from "../data/seedData";

test("resolveQoala24TierOption and resolveQoalaOptionsForPrice return 12, 18, and recommended 24 months", () => {
  const tier19M = resolveQoala24TierOption(19999000, SEED_QOALA_TIERS);
  assert.equal(tier19M.duration, 24);
  assert.equal(tier19M.tierCode, "KLAEMERALD");
  assert.equal(tier19M.price, 1315000);
  assert.equal(tier19M.isRecommended, true);

  const opts19M = resolveQoalaOptionsForPrice(19999000, SEED_QOALA_TIERS);
  assert.deepEqual(
    opts19M.options.map((o) => o.duration),
    [12, 18, 24]
  );
  assert.equal(opts19M.option12.tierCode, "KLAEMERALD");
  assert.equal(opts19M.option18.tierCode, "KLAEMERALD");
  assert.equal(opts19M.recommended24.tierCode, "KLAEMERALD");
  assert.equal(opts19M.option12.isRecommended, false);
  assert.equal(opts19M.option18.isRecommended, false);
  assert.equal(opts19M.recommended24.isRecommended, true);
  assert.ok(opts19M.option12.price > 0);
  assert.ok(opts19M.option18.price > opts19M.option12.price);
  assert.ok(opts19M.recommended24.price > opts19M.option18.price);

  const tier28M = resolveQoala24TierOption(28999000, SEED_QOALA_TIERS);
  assert.equal(tier28M.duration, 24);
  assert.equal(tier28M.tierCode, "KLAPLATINUM");
  assert.equal(tier28M.price, 2645000);
});

test("extractIphoneVariantKeys parses multi-gen slash notation and distinguishes Pro vs Pro Max vs Air vs e", () => {
  assert.deepEqual(extractIphoneVariantKeys("iPhone 17 Pro Max"), ["17pm"]);
  assert.deepEqual(extractIphoneVariantKeys("MICROPACK SNAP IP18/17 PRO MAX CLEAR"), ["18pm", "17pm"]);
  assert.deepEqual(extractIphoneVariantKeys("IP18/17 PRO ZAGG CRYSTAL PALACE"), ["18p", "17p"]);
  assert.deepEqual(extractIphoneVariantKeys("IPHONE AIR BUMPER TAN-FAE"), ["17air"]);
  assert.deepEqual(extractIphoneVariantKeys("UNIQ BS IP18 PRO PM LENS ALUGUARD SLV"), ["18p", "18pm"]);
});

test("iPhone 17 Pro Max Essential Bundling strictly excludes other iPhone models and never pads stock", () => {
  const sampleSohAccessories = [
    // Matching 17 Pro Max Casing (2 items)
    {
      SAP_Article: "CASE-17PM-1",
      Merek: "Apple",
      Nama_Produk: "IPHONE 17 PRO MAX SI CASE - BLACK",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 949000,
      Harga_Normal: 949000,
    },
    {
      SAP_Article: "CASE-17PM-2",
      Merek: "ZAGG",
      Nama_Produk: "IP18PM/17PM ZAGG CRYSTAL PALACE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 699000,
      Harga_Normal: 699000,
    },
    // Non-17PM Cases that MUST NOT appear
    {
      SAP_Article: "CASE-17P-ONLY",
      Merek: "ZAGG",
      Nama_Produk: "IP18/17 PRO ZAGG CRYSTAL PALACE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 699000,
      Harga_Normal: 699000,
    },
    {
      SAP_Article: "CASE-17-BASE",
      Merek: "UNIQ",
      Nama_Produk: "UNIQ COMBAT CASE IPHONE 17 CLEAR",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 499000,
      Harga_Normal: 499000,
    },
    {
      SAP_Article: "CASE-17AIR",
      Merek: "UNIQ",
      Nama_Produk: "IPHONE 17 AIR BUMPER CASE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 499000,
      Harga_Normal: 499000,
    },
    {
      SAP_Article: "CASE-16PM",
      Merek: "Apple",
      Nama_Produk: "IPHONE 16 PRO MAX SILICONE CASE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 799000,
      Harga_Normal: 799000,
    },
    {
      SAP_Article: "WALLET-NOT-CASE",
      Merek: "Apple",
      Nama_Produk: "IPHONE FINEWOVEN WALLET MAGSAFE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 999000,
      Harga_Normal: 999000,
    },
    // Only 1 matching Screen Protector -> must show ONLY 1 option, never backfill to 3!
    {
      SAP_Article: "KOATGF-IP17PM",
      Merek: "KORA",
      Nama_Produk: "TEMPERED GLASS 2.5D FOR IP17 PROMAX",
      Kategori_Aksesoris: "Frontscreen Protector",
      Harga_Promo: 299000,
      Harga_Normal: 299000,
    },
    {
      SAP_Article: "SP-17P",
      Merek: "KORA",
      Nama_Produk: "TEMPERED GLASS FOR IP17 PRO",
      Kategori_Aksesoris: "Frontscreen Protector",
      Harga_Promo: 299000,
      Harga_Normal: 299000,
    },
    // Lens protector for wrong generation (18 Pro / 18 PM) -> lens category must be omitted cleanly!
    {
      SAP_Article: "LENS-18",
      Merek: "UNIQ",
      Nama_Produk: "UNIQ BS IP18 PRO PM LENS ALUGUARD SLV",
      Kategori_Aksesoris: "Backscreen Protector",
      Harga_Promo: 249000,
      Harga_Normal: 249000,
    },
    // Zero-stock item that must be filtered out when sohQtyBySku has 0
    {
      SAP_Article: "CASE-17PM-ZERO",
      Merek: "UNIQ",
      Nama_Produk: "UNIQ HYBRID IPHONE 17 PRO MAX ZERO STOCK",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 399000,
      Harga_Normal: 399000,
    },
    // Demo item that must always be excluded
    {
      SAP_Article: "CASE-17PM-D",
      Merek: "Apple",
      Nama_Produk: "IPHONE 17 PRO MAX DEMO CASE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 100000,
      Harga_Normal: 100000,
    },
  ];

  const sohMap = new Map<string, number>([
    ["CASE-17PM-1", 4],
    ["CASE-17PM-2", 2],
    ["CASE-17P-ONLY", 10],
    ["CASE-17-BASE", 10],
    ["CASE-17AIR", 5],
    ["CASE-16PM", 5],
    ["WALLET-NOT-CASE", 5],
    ["KOATGF-IP17PM", 3],
    ["SP-17P", 8],
    ["LENS-18", 9],
    ["CASE-17PM-ZERO", 0],
    ["CASE-17PM-D", 2],
  ]);

  const plan = buildEssentialBundlingPlan({
    lob: "iPhone",
    deviceName: "iPhone 17 Pro Max",
    devicePrice: 25749000,
    accessories: sampleSohAccessories,
    qoalaTiers: SEED_QOALA_TIERS,
    sohQtyBySku: sohMap,
  });

  const casingGroup = plan.groups.find((g) => g.key === "casing");
  assert.ok(casingGroup, "Casing group should exist with 2 matching in-stock items");
  assert.equal(casingGroup.options.length, 2, "Must show ONLY the 2 in-stock 17PM cases without padding to 3");
  assert.deepEqual(
    casingGroup.options.map((o) => o.sku).sort(),
    ["CASE-17PM-1", "CASE-17PM-2"]
  );

  const spGroup = plan.groups.find((g) => g.key === "screen_protector");
  assert.ok(spGroup, "Screen Protector group should exist");
  assert.equal(spGroup.options.length, 1, "Must show ONLY 1 option when only 1 compatible screen protector is in stock");
  assert.equal(spGroup.options[0].sku, "KOATGF-IP17PM");

  const lensGroup = plan.groups.find((g) => g.key === "lens_protector");
  assert.equal(lensGroup, undefined, "Lens Protector group with 0 compatible stock must be omitted cleanly");
});

test("buildEssentialBundlingPlan returns empty groups when accessory stock pool is empty (no fake hardcoded fallbacks)", () => {
  const plan = buildEssentialBundlingPlan({
    lob: "iPhone",
    deviceName: "iPhone 17 Pro Max",
    devicePrice: 25749000,
    accessories: [],
    qoalaTiers: SEED_QOALA_TIERS,
  });

  assert.equal(plan.groups.length, 0);
  assert.equal(plan.qoala24.duration, 24);
  assert.equal(plan.qoalaOptions.length, 3);
});

test("Apple Watch, iPad, and MacBook strict device matchers prevent cross-size and cross-model mismatches", () => {
  // Apple Watch SAP naming ("APPLE WATCH 12 42 ..." vs "46mm" / "49mm")
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "UNIQ STROVA APPLE WATCH 40/41/42MM STRAP" },
      "Apple Watch",
      "APPLE WATCH 12 42 SG AL NB SB SM GPS-IND",
      "strap"
    ),
    true
  );
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "UNIQ ASPEN APPLE WATCH 44/45/46/49MM BAND" },
      "Apple Watch",
      "APPLE WATCH 12 42 SG AL NB SB SM GPS-IND",
      "strap"
    ),
    false
  );
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "APPLE WATCH ULTRA 49MM ALPINE LOOP" },
      "Apple Watch",
      "APPLE WATCH ULTRA3 49 BK TI BK ALP M-IND",
      "strap"
    ),
    true
  );

  // iPad 11th Gen vs iPad Pro 13"
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "APPLE SMART FOLIO IPAD PRO 13 INCH" },
      "iPad",
      'iPad Pro 13" (M5)',
      "casing_cover"
    ),
    true
  );
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "APPLE SMART FOLIO IPAD AIR 11 INCH" },
      "iPad",
      'iPad Pro 13" (M5)',
      "casing_cover"
    ),
    false
  );

  // MacBook Neo 13" vs MacBook Pro 16"
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "UNIQ VERO MACBOOK NEO 13 SLEEVE" },
      "MacBook",
      "MBN 13 CIT/8GB/256GB-IND",
      "sleeve"
    ),
    true
  );
  assert.equal(
    doesAccessoryMatchDevice(
      { name: "UNIQ VERO MACBOOK NEO 13 SLEEVE" },
      "MacBook",
      'MacBook Pro 16" (M5 Pro)',
      "sleeve"
    ),
    false
  );
});

test("buildEssentialBundlingPlan builds compatible groups from SEED_ACCESSORIES across LOBs", () => {
  const ipadPlan = buildEssentialBundlingPlan({
    lob: "iPad",
    deviceName: 'iPad Pro 13" (M5)',
    devicePrice: 23999000,
    accessories: SEED_ACCESSORIES,
    qoalaTiers: SEED_QOALA_TIERS,
  });
  assert.ok(ipadPlan.groups.length > 0);
  assert.ok(ipadPlan.groups.some((g) => g.key === "airpods"));

  const macPlan = buildEssentialBundlingPlan({
    lob: "MacBook",
    deviceName: 'MacBook Pro 14" (M4)',
    devicePrice: 27999000,
    accessories: SEED_ACCESSORIES,
    qoalaTiers: SEED_QOALA_TIERS,
  });
  assert.ok(macPlan.groups.length > 0);
  assert.ok(macPlan.groups.some((g) => g.key === "airpods"));
});

test("3-stage Cascading Dropdown dynamically filters brands strictly inside selected category without forcing category rewrites", () => {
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
    {
      Acc_ID: "T-AIRPODS-AUDIO",
      SAP_Article: "APPMXP63ID/A",
      Merek: "APPLE",
      Nama_Produk: "AIRPODS 4 (USB-C)",
      Kategori_Aksesoris: "Audio",
      Harga_Normal: 2499000,
      Harga_Promo: 2199000,
    },
  ]);

  const categories = getCascadingCategories(pool);
  assert.ok(categories.includes("Stylus"));
  assert.ok(categories.includes("Audio"));
  assert.equal(categories.includes("AirPods (Aksesoris Audio)"), false);

  const stylusBrands = getCascadingBrands(pool, "Stylus");
  assert.ok(stylusBrands.includes("BrandKhususStylus"));
  assert.ok(!stylusBrands.includes("Thule"), "Unrelated bag brand must not appear under Stylus");

  const products = getCascadingProducts(pool, "Stylus", "BrandKhususStylus");
  assert.equal(products.length, 1);
  assert.equal(products[0].sku, "TEST-PENCIL");
});

test("Essential Bundling mandates at least 1 in-stock Apple accessory alongside non-Apple brands and filters AirPods (Apple Ekosistem) strictly", () => {
  const mixedAccessories = [
    // 3 cheaper 3rd-party cases + 1 pricier Apple case for iPhone 17 Pro
    {
      SAP_Article: "CASE-3P-1",
      Merek: "Skinarma",
      Nama_Produk: "SKINARMA IPHONE 17 PRO CLEAR CASE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 299000,
      Harga_Normal: 299000,
    },
    {
      SAP_Article: "CASE-3P-2",
      Merek: "UNIQ",
      Nama_Produk: "UNIQ IPHONE 17 PRO HYBRID CASE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 349000,
      Harga_Normal: 349000,
    },
    {
      SAP_Article: "CASE-3P-3",
      Merek: "ZAGG",
      Nama_Produk: "ZAGG CRYSTAL IPHONE 17 PRO",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 449000,
      Harga_Normal: 449000,
    },
    {
      SAP_Article: "CASE-APPLE-1",
      Merek: "APPLE",
      Nama_Produk: "IPHONE 17 PRO SILICONE CASE MAGSAFE",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 949000,
      Harga_Normal: 949000,
    },
    // Genuine Apple AirPods audio units (including Charging Case unit name)
    {
      SAP_Article: "APP-AP4-UNIT",
      Merek: "Apple",
      Nama_Produk: "AirPods 4 (USB-C Charging Case)",
      Kategori_Aksesoris: "Audio",
      Harga_Promo: 2249000,
      Harga_Normal: 2499000,
    },
    {
      SAP_Article: "APP-AP-PRO3",
      Merek: "APPLE",
      Nama_Produk: "AirPods Pro 3 USB-C",
      Kategori_Aksesoris: "Audio",
      Harga_Promo: 4299000,
      Harga_Normal: 4499000,
    },
    // Items that MUST BE EXCLUDED from AirPods (Apple Ekosistem)
    {
      SAP_Article: "KYZAPP3-CASE",
      Merek: "KEYBUDZ",
      Nama_Produk: "KEYBUDZ ElementProof AirPods Pro 3rd Green",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 399000,
      Harga_Normal: 399000,
    },
    {
      SAP_Article: "APP-AP-CASE",
      Merek: "APPLE",
      Nama_Produk: "Apple AirPods Pro Silicone Case",
      Kategori_Aksesoris: "CASE",
      Harga_Promo: 499000,
      Harga_Normal: 499000,
    },
    {
      SAP_Article: "SUDIO-TWS",
      Merek: "SUDIO",
      Nama_Produk: "Sudio TWS AirPods Style Earbuds",
      Kategori_Aksesoris: "Audio",
      Harga_Promo: 699000,
      Harga_Normal: 699000,
    },
  ];

  const plan = buildEssentialBundlingPlan({
    lob: "iPhone",
    deviceName: "iPhone 17 Pro",
    devicePrice: 21999000,
    accessories: mixedAccessories,
    qoalaTiers: SEED_QOALA_TIERS,
  });

  const casingGroup = plan.groups.find((g) => g.key === "casing");
  assert.ok(casingGroup);
  assert.equal(casingGroup.options.length, 3);
  assert.ok(
    casingGroup.options.some((o) => o.sku === "CASE-APPLE-1"),
    "Apple accessory must not be crowded out by cheaper 3rd-party items"
  );
  assert.ok(
    casingGroup.options.some((o) => o.brand !== "APPLE"),
    "Non-Apple brands should still sit alongside Apple option"
  );

  const airpodsGroup = plan.groups.find((g) => g.key === "airpods");
  assert.ok(airpodsGroup);
  assert.equal(airpodsGroup.label, "AirPods (Apple Ekosistem)");
  assert.deepEqual(
    airpodsGroup.options.map((o) => o.sku).sort(),
    ["APP-AP-PRO3", "APP-AP4-UNIT"]
  );
});

test("Essential Bundling prioritizes Apple > Mutuall Best Seller > Ibacks Best Seller > other Best Seller and resolves multi-category context", () => {
  assert.equal(getBundlingBrandPriorityRank("APPLE", false), 0);
  assert.equal(getBundlingBrandPriorityRank("MUTUALL", true), 1);
  assert.equal(getBundlingBrandPriorityRank("MUTURAL", true), 1);
  assert.equal(getBundlingBrandPriorityRank("IBACKS", true), 2);
  assert.equal(getBundlingBrandPriorityRank("UNIQ", true), 3);
  assert.equal(getBundlingBrandPriorityRank("UNIQ", false), 5);

  const prioritizedAccs = [
    {
      SAP_Article: "CASE-UNIQ-BS",
      Merek: "UNIQ",
      Nama_Produk: "UNIQ Combat Case iPhone 17 Pro",
      Kategori_Aksesoris: "Casing",
      Kompatibilitas_Segmen: "iPhone 17 Pro",
      Label_Best_Seller: "BEST SELLER",
      Harga_Promo: 399000,
      Harga_Normal: 399000,
    },
    {
      SAP_Article: "CASE-IBACKS-BS",
      Merek: "IBACKS",
      Nama_Produk: "iBacks Clear Case iPhone 17 Pro",
      Kategori_Aksesoris: "Casing",
      Kompatibilitas_Segmen: "iPhone 17 Pro",
      Label_Best_Seller: "BEST SELLER",
      Harga_Promo: 299000,
      Harga_Normal: 299000,
    },
    {
      SAP_Article: "CASE-MUTUALL-BS",
      Merek: "MUTUALL",
      Nama_Produk: "Mutuall Shield Case iPhone 17 Pro",
      Kategori_Aksesoris: "Casing",
      Kompatibilitas_Segmen: "iPhone 17 Pro",
      Label_Best_Seller: "BEST SELLER",
      Harga_Promo: 249000,
      Harga_Normal: 249000,
    },
    {
      SAP_Article: "CASE-APPLE-MAG",
      Merek: "APPLE",
      Nama_Produk: "iPhone 17 Pro Silicone Case MagSafe",
      Kategori_Aksesoris: "Casing",
      Kompatibilitas_Segmen: "iPhone 17 Pro",
      Harga_Promo: 949000,
      Harga_Normal: 949000,
    },
    {
      SAP_Article: "ADP-APPLE-20W",
      Merek: "APPLE",
      Nama_Produk: "Apple 20W USB-C Power Adapter",
      Kategori_Aksesoris: "Power Adapter",
      Kompatibilitas_Segmen: "Universal Apple",
      Harga_Promo: 449000,
      Harga_Normal: 449000,
    },
    {
      SAP_Article: "PB-ANKER-10K",
      Merek: "ANKER",
      Nama_Produk: "Anker MagGo Powerbank 10000mAh Qi2",
      Kategori_Aksesoris: "Powerbank",
      Kompatibilitas_Segmen: "Universal iPhone MagSafe",
      Label_Best_Seller: "BEST SELLER",
      Harga_Promo: 999000,
      Harga_Normal: 999000,
    },
    {
      SAP_Article: "SP-PANZ-17P",
      Merek: "PANZERGLASS",
      Nama_Produk: "PanzerGlass Tempered Glass iPhone 17 Pro",
      Kategori_Aksesoris: "Screen Protector",
      Kompatibilitas_Segmen: "iPhone 17 Pro",
      Harga_Promo: 499000,
      Harga_Normal: 499000,
    },
    {
      SAP_Article: "AP-PRO3-UNIT",
      Merek: "APPLE",
      Nama_Produk: "AirPods Pro 3 USB-C",
      Kategori_Aksesoris: "Audio",
      Kompatibilitas_Segmen: "Universal Apple",
      Harga_Promo: 4899000,
      Harga_Normal: 4899000,
    },
  ];

  const plan = buildEssentialBundlingPlan({
    lob: "iPhone",
    deviceName: "iPhone 17 Pro",
    devicePrice: 23499000,
    accessories: prioritizedAccs,
    qoalaTiers: SEED_QOALA_TIERS,
  });

  const casingGroup = plan.groups.find((g) => g.key === "casing");
  assert.ok(casingGroup);
  assert.deepEqual(
    casingGroup.options.map((o) => o.sku),
    ["CASE-APPLE-MAG", "CASE-MUTUALL-BS", "CASE-IBACKS-BS"]
  );

  // Context recommendation must include ALL compatible categories (not only Casing!)
  const ctxRes = resolveCompatibleAccessoriesForContext(prioritizedAccs, {
    lob: "iPhone",
    model: "iPhone 17 Pro",
  });
  assert.equal(ctxRes.matchedBy, "multi_category");
  assert.ok(ctxRes.filtered.some((x) => x.SAP_Article === "CASE-APPLE-MAG"));
  assert.ok(ctxRes.filtered.some((x) => x.SAP_Article === "ADP-APPLE-20W"));
  assert.ok(ctxRes.filtered.some((x) => x.SAP_Article === "PB-ANKER-10K"));
  assert.ok(ctxRes.filtered.some((x) => x.SAP_Article === "SP-PANZ-17P"));
  assert.ok(ctxRes.filtered.some((x) => x.SAP_Article === "AP-PRO3-UNIT"));
  assert.ok(ctxRes.matchedCategories.length >= 4);

  // When a non-empty store SOH map is provided, absent or zero-qty SKUs must be excluded
  const sohStrictMap = new Map<string, number>([
    ["CASE-APPLE-MAG", 2],
    ["ADP-APPLE-20W", 0],
    ["8888888888", 3], // barcode lookup for AP-PRO3-UNIT
  ]);
  const ctxWithSoh = resolveCompatibleAccessoriesForContext(
    prioritizedAccs.map((item) =>
      item.SAP_Article === "AP-PRO3-UNIT" ? { ...item, Barcode_EAN: "8888888888" } : item
    ),
    { lob: "iPhone", model: "iPhone 17 Pro" },
    sohStrictMap
  );
  assert.deepEqual(
    ctxWithSoh.filtered.map((x) => x.SAP_Article).sort(),
    ["AP-PRO3-UNIT", "CASE-APPLE-MAG"]
  );
});

test("filterEssentialBundlesForContext filters SEED_ESSENTIAL_BUNDLES accurately per LOB/segment/size and prioritizes Apple > Mutural BS > Ibacks BS", () => {
  const normalizedBundles = SEED_ESSENTIAL_BUNDLES.map((raw) => ({
    bundleId: raw.Bundle_ID,
    bundleCategory: raw.Kategori_Blok,
    namaPaket: raw.Nama_Item,
    itemAksesoris: raw.Nama_Item,
    targetDevice: `${raw.LOB_Target} ${raw.Segmen_Target}`.trim(),
    lobTarget: raw.LOB_Target,
    segmentTarget: raw.Segmen_Target,
    sapArticleAksesoris: raw.SAP_Article,
    hargaPaketPromo: raw.Harga_Cash,
    benefitPelanggan: raw.Alasan_Rekomendasi,
    brand: raw.Merek,
    isBestSeller: raw.Label_Best_Seller === "BEST SELLER",
  }));

  // 1. No context -> all 7 bundles
  assert.equal(filterEssentialBundlesForContext(normalizedBundles, null).length, 7);

  // 2. iPhone 18 Pro Max -> matches BND-PRO-01 (3 items), Apple adapter prioritized first
  const proRes = filterEssentialBundlesForContext(normalizedBundles, {
    lob: "iPhone",
    model: "iPhone 18 Pro Max",
  });
  assert.equal(proRes.length, 3);
  assert.ok(proRes.every((b) => b.bundleId === "BND-PRO-01"));
  assert.equal(proRes[0].brand, "Apple Original");

  // 3. iPhone 17 (Base) -> matches BND-BASE-01 (3 items), Apple > Mutural BS > PanzerGlass BS
  const baseRes = filterEssentialBundlesForContext(normalizedBundles, {
    lob: "iPhone",
    model: "iPhone 17",
  });
  assert.equal(baseRes.length, 3);
  assert.ok(baseRes.every((b) => b.bundleId === "BND-BASE-01"));
  assert.deepEqual(
    baseRes.map((b) => b.brand),
    ["Apple Original", "Mutural", "PanzerGlass"]
  );

  // 4. MacBook Air 13" (M5) -> matches BND-MAC-ENTRY (13"-14" sleeve)
  const mac13Res = filterEssentialBundlesForContext(normalizedBundles, {
    lob: "MacBook",
    model: 'MacBook Air 13" (M5)',
  });
  assert.equal(mac13Res.length, 1);
  assert.equal(mac13Res[0].bundleId, "BND-MAC-ENTRY");

  // 5. MacBook Pro 16" (M5 Max) -> excludes Base/Entry 13"-14" sleeve
  assert.equal(
    doesEssentialBundleMatchContext(normalizedBundles[6], {
      lob: "MacBook",
      model: 'MacBook Pro 16" (M5 Max)',
    }),
    false
  );

  // 6. Custom synthetic bundles verify Apple -> Mutural BS -> Ibacks BS -> Others order
  const priorityTest = filterEssentialBundlesForContext(
    [
      {
        bundleId: "B1",
        bundleCategory: "Casing",
        namaPaket: "UAG Case",
        itemAksesoris: "UAG Case",
        targetDevice: "iPhone Pro/Flagship",
        lobTarget: "iPhone",
        segmentTarget: "Pro/Flagship",
        sapArticleAksesoris: "UAG-1",
        hargaPaketPromo: 799000,
        benefitPelanggan: "Drop test",
        brand: "UAG",
        isBestSeller: true,
      },
      {
        bundleId: "B2",
        bundleCategory: "Casing",
        namaPaket: "Ibacks Shield",
        itemAksesoris: "Ibacks Shield",
        targetDevice: "iPhone Pro/Flagship",
        lobTarget: "iPhone",
        segmentTarget: "Pro/Flagship",
        sapArticleAksesoris: "IB-1",
        hargaPaketPromo: 349000,
        benefitPelanggan: "Clear",
        brand: "Ibacks",
        isBestSeller: true,
      },
      {
        bundleId: "B3",
        bundleCategory: "Casing",
        namaPaket: "Mutural Crystal",
        itemAksesoris: "Mutural Crystal",
        targetDevice: "iPhone Pro/Flagship",
        lobTarget: "iPhone",
        segmentTarget: "Pro/Flagship",
        sapArticleAksesoris: "MUT-1",
        hargaPaketPromo: 399000,
        benefitPelanggan: "Anti-yellowing",
        brand: "Mutural",
        isBestSeller: true,
      },
      {
        bundleId: "B4",
        bundleCategory: "Casing",
        namaPaket: "Apple Silicone Case",
        itemAksesoris: "Apple Silicone Case",
        targetDevice: "iPhone Pro/Flagship",
        lobTarget: "iPhone",
        segmentTarget: "Pro/Flagship",
        sapArticleAksesoris: "APP-1",
        hargaPaketPromo: 949000,
        benefitPelanggan: "Official Apple",
        brand: "Apple Original",
        isBestSeller: false,
      },
    ],
    { lob: "iPhone", model: "iPhone 17 Pro" }
  );
  assert.deepEqual(
    priorityTest.map((b) => b.sapArticleAksesoris),
    ["APP-1", "MUT-1", "IB-1", "UAG-1"]
  );
});



test("POS and Sales Workspace share curated badge decisions after brand crosswalk, even on stale labels",async()=>{
  const {applyProdukFokusToAccessory,parseVerifiedAccessoryBrandRows}=await import("./produkFokus");
  const focus=parseVerifiedAccessoryBrandRows([["No","Accessories"],["1","Zaag"],["2","Nillkin"],["3","Katespade"]])!;
  const raw=[
    {SAP_Article:"QA-ZAGG",Merek:"ZAGG",Nama_Produk:"ZAGG Case iPhone 17 Pro",Kategori_Aksesoris:"Casing",Kompatibilitas_Segmen:"iPhone 17 Pro",Harga_Promo:600000,Label_Best_Seller:"Regular"},
    {SAP_Article:"QA-NILKIN",Merek:"Nilkin",Nama_Produk:"Nillkin Case iPhone 17 Pro",Kategori_Aksesoris:"Casing",Kompatibilitas_Segmen:"iPhone 17 Pro",Harga_Promo:500000,Label_Best_Seller:"Regular"},
    {SAP_Article:"QA-KATE",Merek:"Kate Spade",Nama_Produk:"Kate Spade Case iPhone 17 Pro",Kategori_Aksesoris:"Casing",Kompatibilitas_Segmen:"iPhone 17 Pro",Harga_Promo:700000,Label_Best_Seller:"Regular"},
    {SAP_Article:"QA-UNIQ",Merek:"UNIQ",Nama_Produk:"Case for Apple iPhone 17 Pro",Kategori_Aksesoris:"Casing",Kompatibilitas_Segmen:"iPhone 17 Pro",Harga_Promo:200000,Label_Best_Seller:"BEST SELLER"},
  ].map(a=>applyProdukFokusToAccessory(a,focus));
  const plan=buildEssentialBundlingPlan({lob:"iPhone",deviceName:"iPhone 17 Pro",devicePrice:19999000,accessories:raw,qoalaTiers:[]});
  const group=plan.groups.find(g=>g.key==="casing");
  assert.ok(group);
  assert.equal(group.options.length,3);
  assert.ok(group.options.every(o=>o.isBestSeller));
  assert.deepEqual(new Set(group.options.map(o=>o.sku)),new Set(["QA-ZAGG","QA-NILKIN","QA-KATE"]));
  assert.equal(raw.find(a=>a.SAP_Article==="QA-UNIQ")?.isBestSeller,false);
});
