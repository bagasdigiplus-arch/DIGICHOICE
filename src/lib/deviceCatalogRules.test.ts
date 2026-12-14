import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyDeviceEligibility,
  cleanUpgradeModelGroupName,
  extractFocusedSeriesQueries,
  extractVariantColorAndStorage,
  filterAccessoriesForFocusedDevice,
  formatSimplifiedVariantLabel,
  getCascadingDeviceLobs,
  getCascadingDeviceTypes,
  getCascadingDeviceVariants,
  normalizeAppleLob,
  normalizeDevicesForCascade,
} from "./deviceCatalogRules";

test("normalizeAppleLob resolves Watch, iPad, AirPods before Mac/MBN", () => {
  assert.equal(normalizeAppleLob("MacBook", "APPLE WATCH 11 46MM JET BLACK"), "Apple Watch");
  assert.equal(normalizeAppleLob("Others", "MBN 13 SLV/8GB/256GB-IND"), "MacBook");
  assert.equal(normalizeAppleLob("Audio", "AIRPODS 4 ANC"), "AirPods");
  assert.equal(normalizeAppleLob("iPad", "11-inch iPad Wi-Fi 128GB"), "iPad");
  assert.equal(normalizeAppleLob("iPhone", "IPHONE 17 PRO MAX 256GB"), "iPhone");
});

test("iPhone eligibility enforces iPhone 15+ in upgrade and 14-below in baseline", () => {
  assert.equal(
    classifyDeviceEligibility({ lob: "iPhone", model: "iPhone 14 Pro Max" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "iPhone", model: "iPhone 13 128GB" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "iPhone", model: "iPhone 15 128GB" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "iPhone", model: "iPhone 17e 256GB" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "iPhone", model: "IPHONE DUO 17 + 16" }),
    "exclude"
  );
});

test("iPad eligibility enforces Gen 11+, Pro M5+, Air terbaru, mini 7+ as upgrade and excludes M4 Pro / Gen 10 from upgrade", () => {
  assert.equal(
    classifyDeviceEligibility({ lob: "iPad", model: 'iPad Pro 13" M4', chip: "Apple M4" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "iPad", model: 'iPad 10.9" (Gen 10)', chip: "A14" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({
      lob: "iPad",
      model: "IPAD AIR 11 WIFI (MUWC3PA/A)",
      chip: "M2",
      sku: "APPMUWC3PA/A",
    }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({
      lob: "iPad",
      model: "11-inch iPad Wi-Fi 128GB - Silver",
      sku: "APPMD3Y4PA/A",
    }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({
      lob: "iPad",
      model: "iPad Pro 13-inch M5 Wi-Fi",
      chip: "Apple M5",
      sku: "APPMDWK4PA/A",
    }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({
      lob: "iPad",
      model: "iPad mini (Gen 7) A17 Pro",
      chip: "Apple A17 Pro",
    }),
    "upgrade"
  );
});

test("MacBook eligibility enforces M4+ and Neo in upgrade, M3 and below in baseline, excludes desktop Macs", () => {
  assert.equal(
    classifyDeviceEligibility({ lob: "MacBook", model: "MBN 13 SLV/8GB/256GB-IND" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "MacBook", model: 'MacBook Air 13" (M4)', chip: "Apple M4" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "MacBook", model: 'MacBook Pro 14" (M3)', chip: "Apple M3" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "MacBook", model: 'MacBook Air 13" (M1)', chip: "Apple M1" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "MacBook", model: "iMac 24-inch M4" }),
    "exclude"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "MacBook", model: "Mac mini M4 Pro" }),
    "exclude"
  );
});

test("Apple Watch & AirPods eligibility strictly enforce generational cutoffs", () => {
  assert.equal(
    classifyDeviceEligibility({ lob: "Apple Watch", model: "Apple Watch Series 10 46mm" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "Apple Watch", model: "Apple Watch SE 2 40mm" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "Apple Watch", model: "Apple Watch Series 11 46mm" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "Apple Watch", model: "Apple Watch SE 3 44mm" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "Apple Watch", model: "Apple Watch Ultra 3 49mm" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "AirPods", model: "AirPods Pro 2" }),
    "baseline"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "AirPods", model: "AirPods 4 ANC" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "AirPods", model: "AirPods Pro 3" }),
    "upgrade"
  );
  assert.equal(
    classifyDeviceEligibility({ lob: "AirPods", model: "AirPods Max (USB-C)", year: 2025 }),
    "upgrade"
  );
});

test("cleanUpgradeModelGroupName strips storage and colors from live SKUs", () => {
  assert.equal(
    cleanUpgradeModelGroupName("IPHONE 17 PRO MAX 512GB COSMIC ORANGE", "iPhone"),
    "iPhone 17 Pro Max"
  );
  assert.equal(
    cleanUpgradeModelGroupName("MBN 13 SLV/8GB/256GB-IND", "MacBook"),
    'MacBook Neo 13"'
  );
  assert.equal(
    cleanUpgradeModelGroupName("MBP 16 SL/M5/MAX/18C/40CGPU/48GB/2T-IND", "MacBook"),
    'MacBook Pro 16" (M5 Max)'
  );
  assert.equal(
    cleanUpgradeModelGroupName("MBP 14 SB/M4/PRO/12C/16CGPU/24GB/512GB-IND", "MacBook"),
    'MacBook Pro 14" (M4 Pro)'
  );
});

test("getCascadingDeviceTypes sorts device types descending newest-to-oldest", () => {
  const pool = normalizeDevicesForCascade([
    {
      Device_ID: "D1",
      SAP_Article: "APP-IP15",
      Kategori: "iPhone",
      Model_Varian: "iPhone 15 128GB Black",
      Harga_SRP_Promo: 11499000,
    },
    {
      Device_ID: "D2",
      SAP_Article: "APP-IP17PM",
      Kategori: "iPhone",
      Model_Varian: "iPhone 17 Pro Max 256GB Cosmic Orange",
      Harga_SRP_Promo: 24999000,
    },
    {
      Device_ID: "D3",
      SAP_Article: "APP-IPAIR",
      Kategori: "iPhone",
      Model_Varian: "iPhone Air 256GB Sky Blue",
      Harga_SRP_Promo: 16999000,
    },
    {
      Device_ID: "D4",
      SAP_Article: "APP-IP16E",
      Kategori: "iPhone",
      Model_Varian: "iPhone 16e 128GB White",
      Harga_SRP_Promo: 8999000,
    },
  ]);

  assert.deepEqual(getCascadingDeviceTypes(pool, "iPhone"), [
    "iPhone 17 Pro Max",
    "iPhone Air",
    "iPhone 16e",
    "iPhone 15",
  ]);
});

test("3-stage Cascading Device Filter resolves LOB -> Tipe Device -> Warna & Penyimpanan", () => {
  const pool = normalizeDevicesForCascade([
    {
      Device_ID: "PL-1",
      SAP_Article: "APPI17PM512CO",
      Kategori: "iPhone",
      Model_Varian: "IPHONE 17 PRO MAX 512GB COSMIC ORANGE",
      Storage: "512GB",
      Harga_SRP_Promo: 28999000,
    },
    {
      Device_ID: "PL-2",
      SAP_Article: "APPMBN13SLV256",
      Kategori: "MacBook",
      Model_Varian: "MBN 13 SLV/8GB/256GB-IND",
      Harga_SRP_Promo: 12799000,
    },
    {
      Device_ID: "PL-3",
      SAP_Article: "APPAW1146JB",
      Kategori: "Apple Watch",
      Model_Varian: "APPLE WATCH 11 46MM JET BLACK AL MI SB SM GPS-IND",
      Harga_SRP_Promo: 7999000,
    },
    {
      Device_ID: "PL-4",
      SAP_Article: "APPMEH34ID/A",
      Kategori: "Apple Watch",
      Model_Varian: "APPLE WATCH SE 3 40 S AL S SB SM GPS-IND",
      Harga_SRP_Promo: 4599000,
    },
    {
      Device_ID: "PL-5",
      SAP_Article: "APPMDWK4PA/A",
      Kategori: "iPad",
      Model_Varian: "iPad Pro  11-inch M5 Wi-Fi 256GB Space Black",
      Storage: "11",
      Warna: "SPB",
      Chipset_AI: "Apple M5",
      Harga_SRP_Promo: 19999000,
    },
  ]);

  const lobs = getCascadingDeviceLobs(pool);
  assert.deepEqual(lobs, ["iPhone", "iPad", "MacBook", "Apple Watch"]);

  const iphoneTypes = getCascadingDeviceTypes(pool, "iPhone");
  assert.deepEqual(iphoneTypes, ["iPhone 17 Pro Max"]);

  const variants = getCascadingDeviceVariants(pool, "iPhone", "iPhone 17 Pro Max");
  assert.equal(variants.length, 1);
  assert.equal(variants[0].variantLabel, "Cosmic Orange • 512GB");

  const macVariants = getCascadingDeviceVariants(pool, "MacBook", 'MacBook Neo 13"');
  assert.equal(macVariants[0].variantLabel, "Silver • 8GB/256GB");

  const watchVariants = getCascadingDeviceVariants(pool, "Apple Watch", "Apple Watch Series 11");
  assert.equal(watchVariants[0].variantLabel, "Jet Black • 46mm • Midnight Sport Band (S/M) • GPS");

  const watchSe3Variants = getCascadingDeviceVariants(pool, "Apple Watch", "Apple Watch SE 3");
  assert.equal(watchSe3Variants[0].variantLabel, "Starlight • 40mm • Starlight Sport Band (S/M) • GPS");

  const ipadVariants = getCascadingDeviceVariants(pool, "iPad", 'iPad Pro 11" (M5)');
  assert.equal(ipadVariants[0].variantLabel, "Space Black • 256GB • Wi-Fi");
});

test("formatSimplifiedVariantLabel outputs only Color and Storage without repeating model name", () => {
  assert.equal(
    formatSimplifiedVariantLabel({
      rawModelName: "IPHONE 17 128GB PINK",
      groupModelName: "iPhone 17",
      storage: "128GB",
      color: "Pink",
      lob: "iPhone",
    }),
    "Pink — 128 GB"
  );
  assert.equal(
    formatSimplifiedVariantLabel({
      rawModelName: "iPhone 17 Pro 256GB Cosmic Orange",
      groupModelName: "iPhone 17 Pro",
      lob: "iPhone",
    }),
    "Cosmic Orange — 256 GB"
  );
});

test("extractVariantColorAndStorage normalizes case and keeps Color + Storage structured", () => {
  assert.deepEqual(
    extractVariantColorAndStorage({
      rawModelName: "IPHONE 18 PRO MAX 512GB GLACIER-IND",
      groupModelName: "iPhone 18 Pro Max",
      color: "GLACIER",
      storage: "512GB",
      lob: "iPhone",
    }),
    { color: "Glacier", storage: "512 GB" }
  );
  assert.deepEqual(
    extractVariantColorAndStorage({
      rawModelName: "IPHONE 18 PRO MAX 256GB BURGUNDY",
      groupModelName: "iPhone 18 Pro Max",
      color: "BURGUNDY",
      storage: "256GB",
      lob: "iPhone",
    }),
    { color: "Burgundy", storage: "256 GB" }
  );
  assert.deepEqual(
    extractVariantColorAndStorage({
      rawModelName: "11-inch iPad Air M4 Cellular 256GB Space Grey",
      groupModelName: 'iPad Air 11" (M4)',
      color: "Space Grey",
      storage: "11",
      lob: "iPad",
    }),
    { color: "Space Gray", storage: "256 GB • Cellular" }
  );
});

test("filterAccessoriesForFocusedDevice prioritizes exact model, then series, then LOB, then falls back cleanly", () => {
  const q = extractFocusedSeriesQueries({
    lob: "iPhone",
    model: "iPhone 17 Pro Max 256GB",
  });
  assert.equal(q.exactPhrase, "iphone 17 pro max");
  assert.equal(q.seriesPhrase, "iphone 17");
  assert.deepEqual(q.lobTerms, ["iphone"]);

  const items = [
    { id: "1", namaProduk: "Case iPhone 17 Pro Max Kevlar", kompatibilitas: "iPhone 17 Pro Max" },
    { id: "2", namaProduk: "Tempered Glass iPhone 17 Series", kompatibilitas: "iPhone 17" },
    { id: "3", namaProduk: "Apple Watch Strap Sport", kompatibilitas: "Apple Watch" },
  ];

  const exactRes = filterAccessoriesForFocusedDevice(items, {
    lob: "iPhone",
    model: "iPhone 17 Pro Max",
  });
  assert.equal(exactRes.matchedBy, "exact");
  assert.deepEqual(exactRes.filtered.map((x) => x.id), ["1"]);

  const seriesRes = filterAccessoriesForFocusedDevice(items.slice(1), {
    lob: "iPhone",
    model: "iPhone 17 Pro Max",
  });
  assert.equal(seriesRes.matchedBy, "series");
  assert.deepEqual(seriesRes.filtered.map((x) => x.id), ["2"]);

  const noneRes = filterAccessoriesForFocusedDevice([items[2]], {
    lob: "iPhone",
    model: "iPhone 17 Pro Max",
  });
  assert.equal(noneRes.matchedBy, "none");
  assert.equal(noneRes.filtered.length, 1);
});


