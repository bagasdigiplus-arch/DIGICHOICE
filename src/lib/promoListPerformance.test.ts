import test from "node:test";
import assert from "node:assert/strict";
import type { ActivePromoRule } from "@/types/ascg";
import {
  filterPromoRulesBySearch,
  groupPromoRulesByProgram,
  paginateList,
} from "./promoListPerformance";

function makePromo(idx: number, overrides?: Partial<ActivePromoRule>): ActivePromoRule {
  return {
    id: `promo-${idx}`,
    code: idx % 2 === 0 ? "PL-DEC-2026" : "ACC-PWP-01",
    title: idx % 2 === 0 ? "Promo Xmas n New Year" : "Promo Apple DG",
    scope: "Accessory",
    promoType: "CASHBACK",
    requiredWithDevice: false,
    targetSkus: [`SKU-${String(idx).padStart(4, "0")}`],
    targetKeywords: [`Case #${idx}`],
    discountType: "FIXED",
    discountValue: 100000 + idx * 1000,
    minTransaction: 0,
    isActive: true,
    periodLabel: "1–31 Des 2026",
    ...overrides,
  };
}

test("filterPromoRulesBySearch scans 100% of 1,300+ rules cleanly by code, title, or SKU", () => {
  const rules = Array.from({ length: 1300 }, (_, i) => makePromo(i + 1));
  const all = filterPromoRulesBySearch(rules, "");
  assert.equal(all.length, 1300);

  const bySku = filterPromoRulesBySearch(rules, "SKU-1299");
  assert.equal(bySku.length, 1);
  assert.equal(bySku[0].id, "promo-1299");

  const byProgram = filterPromoRulesBySearch(rules, "xmas n new year");
  assert.equal(byProgram.length, 650);
});

test("groupPromoRulesByProgram merges matching code+title rules with min-max discount summary without losing rows", () => {
  const rules: ActivePromoRule[] = [
    makePromo(1, { code: "PL-DEC-2026", title: "Promo Xmas n New Year", discountValue: 399000 }),
    makePromo(2, { code: "PL-DEC-2026", title: "Promo Xmas n New Year", discountValue: 10699000 }),
    makePromo(3, { code: "PL-DEC-2026", title: "Promo Xmas n New Year", discountValue: 1200000, isActive: false }),
    makePromo(4, { code: "PWP-01", title: "Bundle Charger", discountValue: 200000 }),
  ];

  const groups = groupPromoRulesByProgram(rules);
  assert.equal(groups.length, 2);

  assert.equal(groups[0].code, "PL-DEC-2026");
  assert.equal(groups[0].ruleCount, 3);
  assert.equal(groups[0].activeCount, 2);
  assert.equal(groups[0].minDiscount, 399000);
  assert.equal(groups[0].maxDiscount, 10699000);
  assert.match(groups[0].benefitSummary, /399\.000/);
  assert.match(groups[0].benefitSummary, /10\.699\.000/);
  assert.equal(groups[0].rules.length, 3);

  assert.equal(groups[1].ruleCount, 1);
  assert.match(groups[1].benefitSummary, /200\.000/);
});

test("paginateList defaults to 24 per page, clamps bounds, and supports Tampilkan 24 Lagi expansion", () => {
  const items = Array.from({ length: 1179 }, (_, i) => i + 1);

  const page1 = paginateList(items, 1, 24);
  assert.equal(page1.items.length, 24);
  assert.equal(page1.startIndex, 1);
  assert.equal(page1.endIndex, 24);
  assert.equal(page1.totalItems, 1179);
  assert.equal(page1.totalPages, 50);

  // Clicking "Tampilkan 24 Lagi" adds 24 more items inline
  const page1Plus24 = paginateList(items, 1, 24, 24);
  assert.equal(page1Plus24.items.length, 48);
  assert.equal(page1Plus24.startIndex, 1);
  assert.equal(page1Plus24.endIndex, 48);

  const lastPage = paginateList(items, 999, 24);
  assert.equal(lastPage.page, 50);
  assert.equal(lastPage.startIndex, 1177);
  assert.equal(lastPage.endIndex, 1179);
  assert.equal(lastPage.items.length, 3);

  const empty = paginateList([], 3, 24);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startIndex, 0);
  assert.equal(empty.endIndex, 0);
});
