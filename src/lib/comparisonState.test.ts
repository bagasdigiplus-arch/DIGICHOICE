import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBaselineSelectionPool,
  calculateVariantBundleSummary,
  changeComparisonLob,
  COMPARISON_SESSION_STORAGE_KEY,
  createInitialComparisonState,
  formatActiveBaselineModelLabel,
  formatStoragePriceCompact,
  getModalStorageOptionsWithPrice,
  INITIAL_COMPARISON_STATE,
  isExcludedActiveBaselineModel,
  readComparisonStateFromStorage,
  resetComparisonState,
  sanitizePersistedComparisonState,
  selectComparisonBaselineModel,
  selectComparisonTargetModel,
  switchComparisonBaselineMode,
  writeComparisonStateToStorage,
} from "./comparisonState";
import { groupActiveUpgradeModels } from "./upgradeRecommendation";
import type { ComparisonSpecDevice } from "./comparisonBaseline";

function createMemoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test("initial comparison state starts empty and defaults to legacy mode", () => {
  const init = createInitialComparisonState();
  assert.equal(init.selectedLob, "iPhone");
  assert.equal(init.baselineMode, "legacy");
  assert.equal(init.selectedBaselineModel, "");
  assert.equal(init.selectedTargetModel, "");
  assert.deepEqual(init, INITIAL_COMPARISON_STATE);
});

test("switching baselineMode resets ONLY baseline selection while keeping target and LOB", () => {
  let state = createInitialComparisonState();
  state = selectComparisonBaselineModel(state, "iPhone 13");
  state = selectComparisonTargetModel(state, "iPhone 17 Pro");
  state = {
    ...state,
    selectedTargetVariantId: "var-256",
    selectedQoalaDuration: 18,
  };

  const switchedToActive = switchComparisonBaselineMode(state, "active");
  assert.equal(switchedToActive.baselineMode, "active");
  assert.equal(switchedToActive.selectedBaselineModel, "");
  assert.equal(switchedToActive.selectedBaselineVariantId, "");
  assert.equal(switchedToActive.selectedTargetModel, "iPhone 17 Pro");
  assert.equal(switchedToActive.selectedTargetVariantId, "var-256");
  assert.equal(switchedToActive.selectedQoalaDuration, 18);

  const selectedActive = selectComparisonBaselineModel(switchedToActive, "iPhone 16");
  const switchedBack = switchComparisonBaselineMode(selectedActive, "legacy");
  assert.equal(switchedBack.baselineMode, "legacy");
  assert.equal(switchedBack.selectedBaselineModel, "");
  assert.equal(switchedBack.selectedTargetModel, "iPhone 17 Pro");
});

test("changeComparisonLob clears selections and preserves baselineMode; resetComparisonState clears all", () => {
  let state = switchComparisonBaselineMode(createInitialComparisonState(), "active");
  state = selectComparisonBaselineModel(state, "iPhone 16");
  state = selectComparisonTargetModel(state, "iPhone 17 Pro");

  const nextLob = changeComparisonLob(state, "MacBook");
  assert.equal(nextLob.selectedLob, "MacBook");
  assert.equal(nextLob.baselineMode, "active");
  assert.equal(nextLob.selectedBaselineModel, "");
  assert.equal(nextLob.selectedTargetModel, "");

  const reset = resetComparisonState();
  assert.deepEqual(reset, INITIAL_COMPARISON_STATE);
});

test("sessionStorage read/write round-trip preserves full comparison state cleanly", () => {
  const storage = createMemoryStorage();
  let state = switchComparisonBaselineMode(createInitialComparisonState(), "active");
  state = {
    ...state,
    selectedLob: "iPad",
    selectedBaselineModel: 'iPad Air 11" (M3)',
    selectedBaselineVariantId: "v-1",
    selectedTargetModel: 'iPad Pro 13" (M5)',
    selectedTargetVariantId: "v-2",
    activeBundleGroupKey: "keyboard",
    selectedBundleOptions: { "ACC-1": true },
    selectedQoalaDuration: 12,
  };

  writeComparisonStateToStorage(state, storage);
  const rawSaved = storage.getItem(COMPARISON_SESSION_STORAGE_KEY);
  assert.ok(rawSaved && rawSaved.includes("iPad Pro 13"));

  const restored = readComparisonStateFromStorage(storage);
  assert.deepEqual(restored, state);

  const corrupted = sanitizePersistedComparisonState({
    selectedLob: "InvalidLOB",
    baselineMode: "weird",
    selectedQoalaDuration: 99,
  });
  assert.equal(corrupted.selectedLob, "iPhone");
  assert.equal(corrupted.baselineMode, "legacy");
  assert.equal(corrupted.selectedQoalaDuration, 24);
});

test("formatActiveBaselineModelLabel strips storage, color, release year, and duplicates", () => {
  assert.equal(
    formatActiveBaselineModelLabel("iPhone 16 Pro Max 256GB Desert Titanium (2024)", "iPhone"),
    "iPhone 16 Pro Max"
  );
  assert.equal(
    formatActiveBaselineModelLabel('MacBook Neo 13" (2026) 256GB Silver', "MacBook"),
    'MacBook Neo 13"'
  );
  assert.equal(
    formatActiveBaselineModelLabel("iPhone 17 Base 128GB Mist Blue • Rilis 2025", "iPhone"),
    "iPhone 17"
  );
});

test("buildBaselineSelectionPool switches cleanly between Tab 8 Legacy and Active Catalog without duplicates", () => {
  const sampleDevices: ComparisonSpecDevice[] = [
    {
      id: "tab8-ip13",
      sku: "LOB-IP-13",
      lob: "iPhone",
      model: "iPhone 13",
      variant: "Legacy",
      year: 2021,
      isActive: false,
      fromLegacyTab: true,
      segment: "Base/Entry",
      price: 0,
      chip: "A15 Bionic",
      chipScore: 62,
      display: '6.1" Super Retina XDR OLED',
      refreshRate: "60Hz",
      camera: "12MP Dual Camera",
      battery: "19 jam",
      port: "Lightning",
      appleIntelligence: false,
      keyHighlights: [],
    },
    {
      id: "fb-ip13",
      sku: "LEG-IP13",
      lob: "iPhone",
      model: "iPhone 13 128GB Blue",
      variant: "Legacy",
      year: 2021,
      isActive: false,
      fromLegacyTab: false,
      segment: "Base/Entry",
      price: 0,
      chip: "Fallback A15",
      chipScore: 62,
      display: '6.1" OLED',
      refreshRate: "60Hz",
      camera: "12MP",
      battery: "19 jam",
      port: "Lightning",
      appleIntelligence: false,
      keyHighlights: [],
    },
    {
      id: "act-ip17p-256",
      sku: "IP17P-256-BLK",
      lob: "iPhone",
      model: "iPhone 17 Pro 256GB Black Titanium",
      variant: "256GB",
      year: 2025,
      isActive: true,
      segment: "Pro/Flagship",
      price: 21999000,
      chip: "A19 Pro",
      chipScore: 97,
      display: '6.3" OLED',
      refreshRate: "120Hz ProMotion",
      camera: "48MP Pro",
      battery: "29 jam",
      port: "USB-C",
      appleIntelligence: true,
      keyHighlights: [],
    },
    {
      id: "act-ip17p-512",
      sku: "IP17P-512-SLV",
      lob: "iPhone",
      model: "iPhone 17 Pro 512GB Silver (2025)",
      variant: "512GB",
      year: 2025,
      isActive: true,
      segment: "Pro/Flagship",
      price: 24999000,
      chip: "A19 Pro",
      chipScore: 97,
      display: '6.3" OLED',
      refreshRate: "120Hz ProMotion",
      camera: "48MP Pro",
      battery: "29 jam",
      port: "USB-C",
      appleIntelligence: true,
      keyHighlights: [],
    },
    {
      id: "act-ip16-128",
      sku: "IP16-128-TEAL",
      lob: "iPhone",
      model: "iPhone 16 128GB Teal",
      variant: "128GB",
      year: 2024,
      isActive: true,
      segment: "Base/Entry",
      price: 14999000,
      chip: "A18",
      chipScore: 88,
      display: '6.1" OLED',
      refreshRate: "60Hz",
      camera: "48MP Fusion",
      battery: "22 jam",
      port: "USB-C",
      appleIntelligence: true,
      keyHighlights: [],
    },
  ];

  const legacyPool = buildBaselineSelectionPool(sampleDevices, "iPhone", "legacy");
  assert.deepEqual(legacyPool.modelOptions, ["iPhone 13"]);
  // Tab 8 entry must take priority over fallback entry
  assert.equal(legacyPool.legacyEntries[0]?.id, "tab8-ip13");

  const activePool = buildBaselineSelectionPool(sampleDevices, "iPhone", "active");
  assert.deepEqual(activePool.modelOptions, ["iPhone 17 Pro", "iPhone 16"]);
});

test("active baseline pool excludes the 5 restricted series while keeping them in Target Upgrade Recommendations", () => {
  const mkDevice = (
    id: string,
    lob: ComparisonSpecDevice["lob"],
    model: string,
    year = 2026
  ): ComparisonSpecDevice => ({
    id,
    sku: `SKU-${id}`,
    lob,
    model,
    variant: "Standard",
    year,
    isActive: true,
    segment: "Pro/Flagship",
    price: 15000000,
    chip: "Apple Silicon",
    chipScore: 95,
    display: "OLED",
    refreshRate: "120Hz",
    camera: "Pro Camera",
    battery: "24 jam",
    port: "USB-C",
    appleIntelligence: true,
    keyHighlights: [],
  });

  const devices: ComparisonSpecDevice[] = [
    // iPhone
    mkDevice("ip18pm", "iPhone", "iPhone 18 Pro Max 256GB Black"),
    mkDevice("ip18p", "iPhone", "iPhone 18 Pro 256GB Burgundy"),
    mkDevice("ip18", "iPhone", "iPhone 18 128GB Blue"),
    mkDevice("ip17p", "iPhone", "iPhone 17 Pro 256GB Silver", 2025),
    mkDevice("ip16", "iPhone", "iPhone 16 128GB Teal", 2024),
    // MacBook
    mkDevice("mbp14m5max", "MacBook", 'MacBook Pro 14" (M5 Max)'),
    mkDevice("mbp16m5max", "MacBook", 'MacBook Pro 16" (M5 Max)'),
    mkDevice("mbpm5max-raw", "MacBook", "MacBook Pro M5 Max 1TB"),
    mkDevice("mbp14m5pro", "MacBook", 'MacBook Pro 14" (M5 Pro)'),
    mkDevice("mbp14m5", "MacBook", 'MacBook Pro 14" (M5)'),
    mkDevice("mba13m5", "MacBook", 'MacBook Air 13" (M5)'),
    mkDevice("mbp14m4", "MacBook", 'MacBook Pro 14" (M4)', 2024),
    // iPad
    mkDevice("ipadpro11m5", "iPad", 'iPad Pro 11" (M5)'),
    mkDevice("ipadpro13m5", "iPad", 'iPad Pro 13" (M5)'),
    mkDevice("ipadprom5raw", "iPad", "iPad Pro M5 Wi-Fi"),
    mkDevice("ipadprom4", "iPad", 'iPad Pro 11" / 13" (M4)', 2024),
    mkDevice("ipadairm3", "iPad", 'iPad Air 11" (M3)', 2025),
    mkDevice("ipadmini7", "iPad", "iPad mini (Gen 7)", 2024),
    mkDevice("ipad11", "iPad", 'iPad 11" (Gen 11 / A16)', 2025),
    // Apple Watch
    mkDevice("aw12-42", "Apple Watch", "Apple Watch Series 12 42mm GPS"),
    mkDevice("aw12-46", "Apple Watch", "Watch Series 12 46mm Cellular"),
    mkDevice("awu4", "Apple Watch", "Apple Watch Ultra 4 49mm"),
    mkDevice("awu4-short", "Apple Watch", "Watch Ultra 4 Cellular"),
    mkDevice("aw11", "Apple Watch", "Apple Watch Series 11", 2025),
    mkDevice("awu3", "Apple Watch", "Apple Watch Ultra 3", 2025),
    mkDevice("awse3", "Apple Watch", "Apple Watch SE 3", 2025),
    // AirPods
    mkDevice("ap5", "AirPods", "AirPods 5"),
    mkDevice("ap5-anc", "AirPods", "AirPods 5 (ANC)"),
    mkDevice("ap5-wc", "AirPods", "AirPods 5 (Wireless Charging)"),
    mkDevice("ap4", "AirPods", "AirPods 4", 2024),
    mkDevice("app3", "AirPods", "AirPods Pro 3", 2025),
    mkDevice("apmax", "AirPods", "AirPods Max (Gen 2 USB-C)", 2024),
  ];

  // Baseline Active Mode excludes the 5 restricted groups
  const iPhoneActive = buildBaselineSelectionPool(devices, "iPhone", "active").modelOptions;
  assert.ok(!iPhoneActive.some((m) => /18\s*Pro/i.test(m)));
  assert.deepEqual(iPhoneActive, ["iPhone 18", "iPhone 17 Pro", "iPhone 16"]);

  const macActive = buildBaselineSelectionPool(devices, "MacBook", "active").modelOptions;
  assert.ok(!macActive.some((m) => /M5\s*Max/i.test(m)));
  assert.ok(macActive.includes('MacBook Pro 14" (M5 Pro)'));
  assert.ok(macActive.includes('MacBook Pro 14" (M5)'));
  assert.ok(macActive.includes('MacBook Air 13" (M5)'));
  assert.ok(macActive.includes('MacBook Pro 14" (M4)'));

  const ipadActive = buildBaselineSelectionPool(devices, "iPad", "active").modelOptions;
  assert.ok(!ipadActive.some((m) => /iPad\s*Pro.*M5/i.test(m)));
  assert.ok(ipadActive.includes('iPad Air 11" (M3)'));
  assert.ok(ipadActive.includes("iPad mini (Gen 7)"));
  assert.ok(ipadActive.includes('iPad 11" (Gen 11 / A16)'));

  const watchActive = buildBaselineSelectionPool(devices, "Apple Watch", "active").modelOptions;
  assert.ok(!watchActive.some((m) => /Series\s*12|Ultra\s*4/i.test(m)));
  assert.ok(watchActive.includes("Apple Watch Series 11"));
  assert.ok(watchActive.includes("Apple Watch Ultra 3"));
  assert.ok(watchActive.includes("Apple Watch SE 3"));

  const airpodsActive = buildBaselineSelectionPool(devices, "AirPods", "active").modelOptions;
  assert.ok(!airpodsActive.some((m) => /AirPods\s*5/i.test(m)));
  assert.ok(airpodsActive.includes("AirPods 4"));
  assert.ok(airpodsActive.includes("AirPods Pro 3"));
  assert.ok(airpodsActive.includes("AirPods Max (Gen 2 USB-C)"));

  // Target Upgrade Recommendations (Right column) MUST STILL keep all 5 groups!
  const targetIPhone = groupActiveUpgradeModels({ allDevices: devices, selectedLob: "iPhone", getSohQty: () => 0 }).map((g) => g.model);
  assert.ok(targetIPhone.some((m) => /iPhone 18 Pro Max/i.test(m)));
  assert.ok(targetIPhone.some((m) => /iPhone 18 Pro(?!\s*Max)/i.test(m)));

  const targetMac = groupActiveUpgradeModels({ allDevices: devices, selectedLob: "MacBook", getSohQty: () => 0 }).map((g) => g.model);
  assert.ok(targetMac.some((m) => /M5\s*Max/i.test(m)));

  const targetIpad = groupActiveUpgradeModels({ allDevices: devices, selectedLob: "iPad", getSohQty: () => 0 }).map((g) => g.model);
  assert.ok(targetIpad.some((m) => /iPad Pro.*M5/i.test(m)));

  const targetWatch = groupActiveUpgradeModels({ allDevices: devices, selectedLob: "Apple Watch", getSohQty: () => 0 }).map((g) => g.model);
  assert.ok(targetWatch.some((m) => /Series\s*12/i.test(m)));
  assert.ok(targetWatch.some((m) => /Ultra\s*4/i.test(m)));

  const targetAirpods = groupActiveUpgradeModels({ allDevices: devices, selectedLob: "AirPods", getSohQty: () => 0 }).map((g) => g.model);
  assert.ok(targetAirpods.some((m) => /AirPods\s*5/i.test(m)));
});

test("sanitizePersistedComparisonState & sessionStorage reset excluded baseline when baselineMode is active", () => {
  assert.equal(isExcludedActiveBaselineModel("iPhone 18 Pro Max", "iPhone"), true);
  assert.equal(isExcludedActiveBaselineModel("iPhone 18", "iPhone"), false);
  assert.equal(isExcludedActiveBaselineModel('MacBook Pro 16" (M5 Max)', "MacBook"), true);
  assert.equal(isExcludedActiveBaselineModel('MacBook Pro 14" (M5)', "MacBook"), false);
  assert.equal(isExcludedActiveBaselineModel('iPad Pro 13" (M5)', "iPad"), true);
  assert.equal(isExcludedActiveBaselineModel('iPad Air 11" (M3)', "iPad"), false);
  assert.equal(isExcludedActiveBaselineModel("Apple Watch Series 12", "Apple Watch"), true);
  assert.equal(isExcludedActiveBaselineModel("Apple Watch Ultra 4", "Apple Watch"), true);
  assert.equal(isExcludedActiveBaselineModel("Apple Watch Ultra 3", "Apple Watch"), false);
  assert.equal(isExcludedActiveBaselineModel("AirPods 5 (ANC)", "AirPods"), true);
  assert.equal(isExcludedActiveBaselineModel("AirPods 4", "AirPods"), false);

  const storage = createMemoryStorage();
  storage.setItem(
    COMPARISON_SESSION_STORAGE_KEY,
    JSON.stringify({
      selectedLob: "iPhone",
      baselineMode: "active",
      selectedBaselineModel: "iPhone 18 Pro Max",
      selectedBaselineVariantId: "var-1",
      selectedTargetModel: "iPhone 18 Pro Max",
      selectedTargetVariantId: "var-2",
    })
  );

  const restored = readComparisonStateFromStorage(storage);
  assert.equal(restored.baselineMode, "active");
  assert.equal(restored.selectedBaselineModel, "");
  assert.equal(restored.selectedBaselineVariantId, "");
  assert.equal(restored.selectedTargetModel, "iPhone 18 Pro Max");
  assert.equal(restored.selectedTargetVariantId, "var-2");

  // Non-excluded model in active mode stays preserved
  const kept = sanitizePersistedComparisonState({
    selectedLob: "AirPods",
    baselineMode: "active",
    selectedBaselineModel: "AirPods 4",
    selectedBaselineVariantId: "ap4-1",
    selectedTargetModel: "AirPods 5",
  });
  assert.equal(kept.selectedBaselineModel, "AirPods 4");
  assert.equal(kept.selectedBaselineVariantId, "ap4-1");
  assert.equal(kept.selectedTargetModel, "AirPods 5");
});

test("getModalStorageOptionsWithPrice returns capacity + price per selected color and calculateVariantBundleSummary computes transparent totals", () => {
  const readyOptions = [
    {
      variant: { id: "v-1" },
      sku: "IP18PM-512-SLV",
      upc: "",
      modelName: "iPhone 18 Pro Max",
      variantLabel: "512 GB Silver",
      color: "Silver",
      storage: "512 GB",
      activePrice: 31499000,
      onHandQty: 2,
    },
    {
      variant: { id: "v-2" },
      sku: "IP18PM-256-SLV",
      upc: "",
      modelName: "iPhone 18 Pro Max",
      variantLabel: "256 GB Silver",
      color: "Silver",
      storage: "256 GB",
      activePrice: 27499000,
      onHandQty: 4,
    },
    {
      variant: { id: "v-3" },
      sku: "IP18PM-1TB-BLK",
      upc: "",
      modelName: "iPhone 18 Pro Max",
      variantLabel: "1 TB Space Black",
      color: "Space Black",
      storage: "1 TB",
      activePrice: 35499000,
      onHandQty: 1,
    },
  ];

  const silverStorages = getModalStorageOptionsWithPrice(readyOptions, "Silver");
  assert.deepEqual(
    silverStorages.map((s) => ({ storage: s.storage, activePrice: s.activePrice, sku: s.sku })),
    [
      { storage: "256 GB", activePrice: 27499000, sku: "IP18PM-256-SLV" },
      { storage: "512 GB", activePrice: 31499000, sku: "IP18PM-512-SLV" },
    ]
  );
  assert.equal(formatStoragePriceCompact(27499000), "Rp 27.499.000");
  assert.equal(formatStoragePriceCompact(0), "Hubungi Staff");

  const bundleSummary = calculateVariantBundleSummary({
    unitPrice: 27499000,
    qoalaPrice: 1799000,
    accessoriesTotal: 1148000,
    includeBundle: true,
  });
  assert.equal(bundleSummary.unitPrice, 27499000);
  assert.equal(bundleSummary.bundlingTotal, 2947000);
  assert.equal(bundleSummary.grandTotal, 30446000);

  const unitOnlySummary = calculateVariantBundleSummary({
    unitPrice: 27499000,
    qoalaPrice: 1799000,
    accessoriesTotal: 1148000,
    includeBundle: false,
  });
  assert.equal(unitOnlySummary.bundlingTotal, 0);
  assert.equal(unitOnlySummary.grandTotal, 27499000);
});

