import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBaselineSelectionPool,
  changeComparisonLob,
  COMPARISON_SESSION_STORAGE_KEY,
  createInitialComparisonState,
  formatActiveBaselineModelLabel,
  INITIAL_COMPARISON_STATE,
  readComparisonStateFromStorage,
  resetComparisonState,
  sanitizePersistedComparisonState,
  selectComparisonBaselineModel,
  selectComparisonTargetModel,
  switchComparisonBaselineMode,
  writeComparisonStateToStorage,
} from "./comparisonState";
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
