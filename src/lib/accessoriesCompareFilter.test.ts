import test from "node:test";
import assert from "node:assert/strict";
import {
  assignCompareSlot,
  assignNextEmptyCompareSlot,
  buildCascadingAccessoryFilterOptions,
  EMPTY_COMPARE_SLOTS,
  filterCompareAccessories,
  formatCompareOptionLabel,
  getSlotSelectOptions,
  INITIAL_COMPARE_FILTER_STATE,
  toggleCompareSlotItem,
  updateCompareFilterLevel,
  type CompareAccessoryCandidate,
} from "./accessoriesCompareFilter";

const SAMPLE_ACCESSORIES: CompareAccessoryCandidate[] = [
  {
    sku: "APP-20W-ADPT",
    upc: "194253000111",
    serialNumber: "SN-20W-01",
    brand: "Apple Original",
    namaProduk: "20W USB-C Power Adapter",
    kategori: "Adapter & Charger",
    kompatibilitas: "Universal USB-C",
    hargaNormal: 499000,
    hargaAktif: 499000,
    nominalDiskon: 0,
  },
  {
    sku: "ANK-30W-NANO",
    upc: "848061000222",
    brand: "Anker",
    namaProduk: "Anker Nano 30W Fast Charger",
    kategori: "Adapter & Charger",
    kompatibilitas: "iPhone 16 & USB-C",
    hargaNormal: 349000,
    hargaAktif: 299000,
    nominalDiskon: 50000,
  },
  {
    sku: "MUT-CASE-IP16",
    upc: "899000111333",
    brand: "Mutural",
    namaProduk: "Mutural Clear MagSafe Case",
    kategori: "Case & Cover",
    kompatibilitas: "iPhone 16",
    hargaNormal: 299000,
    hargaAktif: 249000,
    nominalDiskon: 50000,
  },
  {
    sku: "UAG-CASE-IP18PM",
    upc: "840283999444",
    brand: "UAG",
    namaProduk: "UAG Monarch Pro Kevlar MagSafe",
    kategori: "Case & Cover",
    kompatibilitas: "iPhone 18 Pro Max",
    hargaNormal: 1299000,
    hargaAktif: 1299000,
    nominalDiskon: 0,
  },
  {
    sku: "APP-CASE-IP18PM",
    upc: "195949555666",
    brand: "Apple Original",
    namaProduk: "Silicone Case with MagSafe",
    kategori: "Case & Cover",
    kompatibilitas: "iPhone 18 Pro Max",
    hargaNormal: 899000,
    hargaAktif: 899000,
    nominalDiskon: 0,
  },
  {
    sku: "ZAG-TG-IP17P",
    upc: "840056777888",
    brand: "Zagg",
    namaProduk: "Glass XTR4 Anti-Reflective Screen Protector",
    kategori: "Screen & Lens Protector",
    kompatibilitas: "iPhone 17 Pro",
    hargaNormal: 599000,
    hargaAktif: 599000,
    nominalDiskon: 0,
  },
];

test("3-level cascading filter options narrow dynamically by Category -> Brand -> Compatibility", () => {
  const allOpts = buildCascadingAccessoryFilterOptions(SAMPLE_ACCESSORIES, {
    category: "ALL",
    brand: "ALL",
  });
  assert.deepEqual(allOpts.categories, [
    "Adapter & Charger",
    "Case & Cover",
    "Screen & Lens Protector",
  ]);
  assert.deepEqual(allOpts.brands, [
    "Anker",
    "Apple Original",
    "Mutural",
    "UAG",
    "Zagg",
  ]);

  // Select Level 1 = Case & Cover -> Brand dropdown narrows to Case brands only
  const caseOpts = buildCascadingAccessoryFilterOptions(SAMPLE_ACCESSORIES, {
    category: "Case & Cover",
    brand: "ALL",
  });
  assert.deepEqual(caseOpts.brands, ["Apple Original", "Mutural", "UAG"]);
  assert.deepEqual(caseOpts.compatibilities, ["iPhone 16", "iPhone 18 Pro Max"]);

  // Select Level 2 = Mutural -> Compatibility dropdown narrows to iPhone 16 only
  const muturalOpts = buildCascadingAccessoryFilterOptions(SAMPLE_ACCESSORIES, {
    category: "Case & Cover",
    brand: "Mutural",
  });
  assert.deepEqual(muturalOpts.compatibilities, ["iPhone 16"]);
});

test("cascading filter reset rules reset child levels on parent change", () => {
  let state = {
    category: "Case & Cover",
    brand: "UAG",
    compatibility: "iPhone 18 Pro Max",
    searchQuery: "Kevlar",
  };

  // Changing brand resets compatibility to ALL but preserves category & search
  state = updateCompareFilterLevel(state, "brand", "Mutural");
  assert.equal(state.category, "Case & Cover");
  assert.equal(state.brand, "Mutural");
  assert.equal(state.compatibility, "ALL");
  assert.equal(state.searchQuery, "Kevlar");

  // Changing category resets both brand & compatibility to ALL
  state = updateCompareFilterLevel(
    { ...state, compatibility: "iPhone 16" },
    "category",
    "Adapter & Charger"
  );
  assert.equal(state.category, "Adapter & Charger");
  assert.equal(state.brand, "ALL");
  assert.equal(state.compatibility, "ALL");
});

test("multi-column search matches Name, Brand, Category, Compatibility, SKU, UPC and combines AND with cascading filters", () => {
  // Search by wattage / name
  assert.deepEqual(
    filterCompareAccessories(SAMPLE_ACCESSORIES, {
      ...INITIAL_COMPARE_FILTER_STATE,
      searchQuery: "20W",
    }).map((a) => a.sku),
    ["APP-20W-ADPT"]
  );

  // Search by UPC
  assert.deepEqual(
    filterCompareAccessories(SAMPLE_ACCESSORIES, {
      ...INITIAL_COMPARE_FILTER_STATE,
      searchQuery: "840283999444",
    }).map((a) => a.sku),
    ["UAG-CASE-IP18PM"]
  );

  // Search by SKU (case-insensitive)
  assert.deepEqual(
    filterCompareAccessories(SAMPLE_ACCESSORIES, {
      ...INITIAL_COMPARE_FILTER_STATE,
      searchQuery: "zag-tg-ip17p",
    }).map((a) => a.sku),
    ["ZAG-TG-IP17P"]
  );

  // Search by compatibility ("iPhone 16") across categories
  assert.deepEqual(
    filterCompareAccessories(SAMPLE_ACCESSORIES, {
      ...INITIAL_COMPARE_FILTER_STATE,
      searchQuery: "iPhone 16",
    }).map((a) => a.sku),
    ["ANK-30W-NANO", "MUT-CASE-IP16"]
  );

  // Combined AND: Category = Case & Cover + Search = MagSafe + Brand = Apple Original
  assert.deepEqual(
    filterCompareAccessories(SAMPLE_ACCESSORIES, {
      category: "Case & Cover",
      brand: "Apple Original",
      compatibility: "ALL",
      searchQuery: "MagSafe",
    }).map((a) => a.sku),
    ["APP-CASE-IP18PM"]
  );
});

test("slot assignment preserves existing selected slots when filter changes and assigns quick-pick sequentially", () => {
  let slots = EMPTY_COMPARE_SLOTS;

  // Quick pick "+ Bandingkan" fills #1 -> #2 -> #3 sequentially
  slots = assignNextEmptyCompareSlot(slots, "APP-20W-ADPT");
  assert.deepEqual(slots, ["APP-20W-ADPT", "", ""]);

  slots = assignNextEmptyCompareSlot(slots, "MUT-CASE-IP16");
  assert.deepEqual(slots, ["APP-20W-ADPT", "MUT-CASE-IP16", ""]);

  // Assigning explicitly to slot #3 (index 2) keeps #1 and #2 intact
  slots = assignCompareSlot(slots, 2, "ZAG-TG-IP17P");
  assert.deepEqual(slots, ["APP-20W-ADPT", "MUT-CASE-IP16", "ZAG-TG-IP17P"]);

  // Moving an already-selected item to slot #2 removes duplicate from slot #1 without shifting slot #3
  slots = assignCompareSlot(slots, 1, "APP-20W-ADPT");
  assert.deepEqual(slots, ["", "APP-20W-ADPT", "ZAG-TG-IP17P"]);

  // Next empty quick pick fills slot #1 again
  slots = assignNextEmptyCompareSlot(slots, "UAG-CASE-IP18PM");
  assert.deepEqual(slots, ["UAG-CASE-IP18PM", "APP-20W-ADPT", "ZAG-TG-IP17P"]);

  // Pinned slot option keeps previously selected item when filter narrows to unrelated category
  const filteredOnlyProtector = filterCompareAccessories(SAMPLE_ACCESSORIES, {
    ...INITIAL_COMPARE_FILTER_STATE,
    category: "Screen & Lens Protector",
  });
  const slot1Opts = getSlotSelectOptions(
    filteredOnlyProtector,
    SAMPLE_ACCESSORIES,
    "APP-20W-ADPT"
  );
  assert.equal(slot1Opts.pinnedSelected?.sku, "APP-20W-ADPT");
  assert.deepEqual(
    slot1Opts.filtered.map((a) => a.sku),
    ["ZAG-TG-IP17P"]
  );

  // Toggle removes existing SKU from its slot without collapsing others
  const afterToggle = toggleCompareSlotItem(slots, "APP-20W-ADPT");
  assert.deepEqual(afterToggle, ["UAG-CASE-IP18PM", "", "ZAG-TG-IP17P"]);
});

test("formatCompareOptionLabel outputs clean Nama — Brand • Harga (SOH: N) format", () => {
  const fmt = (n: number) =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(n);

  const label = formatCompareOptionLabel(SAMPLE_ACCESSORIES[0], 4, fmt);
  assert.equal(label, "20W USB-C Power Adapter — Apple Original • Rp 499.000 (SOH: 4)");
});

test("context-scoped pool narrows cascading options while preserving already-chosen compare slots on context reset", () => {
  // Simulate context pool for iPhone 18 Pro Max (only universal adapter + iPhone 18 Pro Max items)
  const iphone18PmPool = SAMPLE_ACCESSORIES.filter(
    (a) => a.kompatibilitas.includes("Universal") || a.kompatibilitas.includes("iPhone 18 Pro Max")
  );
  const ctxCascade = buildCascadingAccessoryFilterOptions(iphone18PmPool, {
    category: "ALL",
    brand: "ALL",
  });
  assert.deepEqual(ctxCascade.categories, ["Adapter & Charger", "Case & Cover"]);
  assert.ok(!ctxCascade.brands.includes("Mutural"), "iPhone 16 only Mutural case must be excluded");

  // User picks slot #1 from context pool, then resets context back to full SAMPLE_ACCESSORIES
  let slots = assignNextEmptyCompareSlot(EMPTY_COMPARE_SLOTS, "UAG-CASE-IP18PM");
  assert.deepEqual(slots, ["UAG-CASE-IP18PM", "", ""]);

  // User also picks slot #2 from a narrower filter; switching context keeps pinned slot accessible
  const narrowedPool = filterCompareAccessories(iphone18PmPool, {
    ...INITIAL_COMPARE_FILTER_STATE,
    category: "Adapter & Charger",
  });
  const slot1Opts = getSlotSelectOptions(narrowedPool, SAMPLE_ACCESSORIES, slots[0]);
  assert.equal(slot1Opts.pinnedSelected?.sku, "UAG-CASE-IP18PM");

  // Resetting context restores full catalog in cascading options while slots remain intact
  const resetCascade = buildCascadingAccessoryFilterOptions(SAMPLE_ACCESSORIES, {
    category: "ALL",
    brand: "ALL",
  });
  assert.equal(resetCascade.categories.length, 3);
  assert.deepEqual(slots, ["UAG-CASE-IP18PM", "", ""]);
});

