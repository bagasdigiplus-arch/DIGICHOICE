import test from "node:test";
import assert from "node:assert/strict";
import {
  SEED_ACTIVE_PROMOS,
  deduplicateActivePromos,
  detectApplicableCartPromos,
  detectBestStandalonePromoDiscount,
  detectPwpPromoForAccessory,
  isPromoRuleCurrentlyValid,
  parsePromoBoundaryWibMs,
  parsePromoDateSafe,
} from "./promoEngine";
import type { CartItem } from "@/types/ascg";

test("detectPwpPromoForAccessory identifies PWP accessory promos for bundling", () => {
  const adpPromo = detectPwpPromoForAccessory({
    sku: "APPMHJE3ZA/A",
    name: "Apple - Apple 20W USB-C Power Adapter",
    price: 449000,
    deviceLob: "iPhone",
    activePromos: SEED_ACTIVE_PROMOS,
  });

  assert.ok(adpPromo);
  assert.equal(adpPromo.discountAmount, 150000);
  assert.equal(adpPromo.promoPrice, 299000);
  assert.match(adpPromo.badgeText, /PWP/);

  const glassPromo = detectPwpPromoForAccessory({
    sku: "PANZ-UWP-IP17",
    name: "PanzerGlass - Ultra-Wide Fit Tempered Glass",
    price: 599000,
    deviceLob: "iPhone",
    activePromos: SEED_ACTIVE_PROMOS,
  });
  assert.ok(glassPromo);
  assert.equal(glassPromo.discountAmount, Math.round(599000 * 0.2));
});

test("detectApplicableCartPromos computes Device, PWP Accessory (requires Device), and VAS promos (Qoala & Operator)", () => {
  const accessoryOnly: CartItem[] = [
    {
      id: "ACC-ADP",
      sku: "APPMHJE3ZA/A",
      name: "Apple - Apple 20W USB-C Power Adapter",
      category: "Accessory",
      price: 449000,
      qty: 1,
    },
  ];

  // Without a Device in cart, requiredWithDevice PWP must NOT activate
  const resNoDevice = detectApplicableCartPromos({
    items: accessoryOnly,
    activePromos: SEED_ACTIVE_PROMOS,
    paymentMethod: "FULL",
  });
  assert.equal(resNoDevice.accessoryPromoTotal, 0);
  assert.equal(resNoDevice.totalPromoDiscount, 0);

  // With iPhone 17 Pro + 20W Adapter -> built-in seed has Device + Accessory (no built-in Bank/Provider promo)
  const fullCart: CartItem[] = [
    {
      id: "DEV-1",
      sku: "APPMG8G4ID/A",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      price: 23499000,
      qty: 1,
    },
    ...accessoryOnly,
  ];

  const resFull = detectApplicableCartPromos({
    items: fullCart,
    activePromos: SEED_ACTIVE_PROMOS,
    paymentMethod: "CC_0",
    selectedBank: { Bank_ID: "BCA-0", Nama_Bank: "BCA" },
  });

  assert.equal(resFull.devicePromoTotal, 750000);
  assert.equal(resFull.accessoryPromoTotal, 150000);
  assert.equal(resFull.vasPromoTotal, 0);
  assert.equal(resFull.providerPromoTotal, 0);
  assert.equal(resFull.totalPromoDiscount, 900000);
  assert.equal(resFull.matches.length, 2);

  // With VAS promo (Qoala / Telkomsel / Indosat / XL) -> vasPromoTotal activates
  const vasPromos = [
    ...SEED_ACTIVE_PROMOS,
    {
      id: "PRM-VAS-QOALA",
      code: "VAS-QOALA-24",
      title: "Potongan VAS Proteksi Qoala 24 Bulan",
      scope: "VAS" as const,
      promoType: "DISCOUNT" as const,
      targetLob: "Universal",
      targetSkus: ["KLAGOLD-24M"],
      targetKeywords: ["QOALA", "TELKOMSEL", "INDOSAT", "XL"],
      requiredWithDevice: true,
      discountType: "FIXED" as const,
      discountValue: 150000,
      minTransaction: 0,
      periodLabel: "2026-12-01 s/d 2026-12-31",
      isActive: true,
    },
  ];

  const resWithVas = detectApplicableCartPromos({
    items: [
      ...fullCart,
      {
        id: "QOA-1",
        sku: "KLAGOLD-24M",
        name: "Proteksi Qoala Gold (24 Bulan)",
        category: "Qoala",
        price: 1500000,
        qty: 1,
      },
    ],
    activePromos: vasPromos,
    paymentMethod: "FULL",
  });

  assert.equal(resWithVas.vasPromoTotal, 150000);
  assert.equal(resWithVas.totalPromoDiscount, 1050000);
  assert.equal(resWithVas.matches.length, 3);
});

test("detectPwpPromoForAccessory & detectApplicableCartPromos honor requiredDeviceSkus when present", () => {
  const scopedRule = {
    id: "PRM-SCOPED-96205",
    code: "96205 V.1",
    title: "PWP Case 50% Khusus iPhone 18 Pro",
    scope: "Accessory" as const,
    promoType: "PWP" as const,
    targetSkus: ["APPMK8T4FE/A"],
    targetKeywords: ["IPHONE 18 PRO SI CASE"],
    requiredWithDevice: true,
    requiredDeviceSkus: ["APPMJRP4ID/A"],
    discountType: "FIXED" as const,
    discountValue: 649500,
    minTransaction: 0,
    periodLabel: "2026-11-18 s/d 2027-01-13",
    isActive: true,
  };

  // Matches qualifying device SKU
  const matchedPwp = detectPwpPromoForAccessory({
    sku: "APPMK8T4FE/A",
    name: "Apple IPHONE 18 PRO SI CASE",
    price: 1299000,
    deviceLob: "iPhone",
    deviceSku: "APPMJRP4ID/A",
    activePromos: [scopedRule],
  });
  assert.ok(matchedPwp);
  assert.equal(matchedPwp.discountAmount, 649500);

  // Does NOT match non-qualifying device SKU
  const unmatchedPwp = detectPwpPromoForAccessory({
    sku: "APPMK8T4FE/A",
    name: "Apple IPHONE 18 PRO SI CASE",
    price: 1299000,
    deviceLob: "iPhone",
    deviceSku: "APPMG8G4ID/A",
    activePromos: [scopedRule],
  });
  assert.equal(unmatchedPwp, null);
});

test("isPromoRuleCurrentlyValid enforces WIB operationalDateKey bounds and deduplicateActivePromos collapses duplicates", () => {
  const datedRule = {
    id: "PRM-DATED",
    code: "DATED-12",
    title: "Promo Desember",
    scope: "Device" as const,
    promoType: "DISCOUNT" as const,
    targetSkus: ["APPMG8G4ID/A"],
    targetKeywords: ["IPHONE 17 PRO"],
    requiredWithDevice: false,
    discountType: "FIXED" as const,
    discountValue: 1000000,
    minTransaction: 0,
    periodLabel: "2026-12-01 s/d 2026-12-10",
    startDate: "2026-12-01",
    endDate: "2026-12-10",
    isActive: true,
  };

  assert.equal(isPromoRuleCurrentlyValid(datedRule, "2026-11-30"), false);
  assert.equal(isPromoRuleCurrentlyValid(datedRule, "2026-12-01"), true);
  assert.equal(isPromoRuleCurrentlyValid(datedRule, "2026-12-10"), true);
  assert.equal(isPromoRuleCurrentlyValid(datedRule, "2026-12-11"), false);

  // Cart promo calculation respects operationalDateKey
  const expiredCheck = detectApplicableCartPromos({
    items: [
      {
        id: "DEV-1",
        sku: "APPMG8G4ID/A",
        name: "iPhone 17 Pro 256GB",
        category: "Device",
        price: 23499000,
        qty: 1,
      },
    ],
    activePromos: [datedRule],
    paymentMethod: "FULL",
    operationalDateKey: "2026-12-15",
  });
  assert.equal(expiredCheck.totalPromoDiscount, 0);

  // Empty start/end date stays active when isActive is true
  assert.equal(
    isPromoRuleCurrentlyValid({ ...datedRule, startDate: "", endDate: "" }, "2026-12-15"),
    true
  );

  // Deduplication collapses identical promo signature & ensures unique IDs when titles differ
  const deduped = deduplicateActivePromos([
    datedRule,
    { ...datedRule, id: "PRM-DATED-DUP" },
    { ...datedRule, id: "PRM-DATED", title: "Promo Berbeda" },
  ]);
  assert.equal(deduped.length, 2);
  assert.notEqual(deduped[0].id, deduped[1].id);
});

test("detectApplicableCartPromos enforces maxPromos=1 (no double promo) and supports promoDisabled (Hapus Promo)", () => {
  const multiCart: CartItem[] = [
    {
      id: "DEV-1",
      sku: "APPMG8G4ID/A",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      price: 23499000,
      qty: 1,
    },
    {
      id: "ACC-ADP",
      sku: "APPMHJE3ZA/A",
      name: "Apple - Apple 20W USB-C Power Adapter",
      category: "Accessory",
      price: 449000,
      qty: 1,
    },
  ];

  // With maxPromos: 1, only the single highest-value promo (750k Device, not 750k + 150k) applies
  const singleRes = detectApplicableCartPromos({
    items: multiCart,
    activePromos: SEED_ACTIVE_PROMOS,
    paymentMethod: "FULL",
    maxPromos: 1,
  });
  assert.equal(singleRes.matches.length, 1);
  assert.equal(singleRes.matches[0].promo.scope, "Device");
  assert.equal(singleRes.totalPromoDiscount, 750000);

  // When promoDisabled: true (user clicked Hapus Promo), discount and matches clear to 0
  const clearedRes = detectApplicableCartPromos({
    items: multiCart,
    activePromos: SEED_ACTIVE_PROMOS,
    paymentMethod: "FULL",
    maxPromos: 1,
    promoDisabled: true,
  });
  assert.equal(clearedRes.matches.length, 0);
  assert.equal(clearedRes.totalPromoDiscount, 0);
});

test("detectBestStandalonePromoDiscount matches normalized SKUs and ignores requiredWithDevice PWP rules", () => {
  const resDevice = detectBestStandalonePromoDiscount({
    sku: " appmg8g4id/a ",
    name: "iPhone 17 Pro",
    scope: "Device",
    basePrice: 23499000,
    activePromos: SEED_ACTIVE_PROMOS,
  });
  assert.ok(resDevice);
  assert.equal(resDevice.discountAmount, 750000);
  assert.equal(resDevice.promoPrice, 22749000);

  // Accessory rule with requiredWithDevice=true must not leak as standalone discount
  const resAccPwpOnly = detectBestStandalonePromoDiscount({
    sku: "APPMHJE3ZA/A",
    name: "Apple 20W USB-C Power Adapter",
    scope: "Accessory",
    basePrice: 449000,
    activePromos: SEED_ACTIVE_PROMOS,
  });
  assert.equal(resAccPwpOnly, null);
});

test("parsePromoDateSafe & parsePromoBoundaryWibMs parse cross-browser formats deterministically", () => {
  assert.equal(parsePromoDateSafe("2026-11-23"), "2026-11-23");
  assert.equal(parsePromoDateSafe("2026-11-23 14:30:00"), "2026-11-23");
  assert.equal(parsePromoDateSafe("23/11/2026"), "2026-11-23");
  assert.equal(parsePromoDateSafe("23 Nov 2026"), "2026-11-23");
  assert.equal(parsePromoDateSafe("6 Des 2026"), "2026-12-06");
  assert.equal(parsePromoDateSafe("17 Agustus 2026"), "2026-08-17");
  assert.equal(parsePromoDateSafe("Nov 23, 2026"), "2026-11-23");
  assert.equal(parsePromoDateSafe("Forever"), "");
  assert.equal(parsePromoDateSafe("-"), "");
  assert.equal(parsePromoDateSafe(""), "");

  const startMs = parsePromoBoundaryWibMs("6 Des 2026", "start");
  const endMs = parsePromoBoundaryWibMs("6 Des 2026", "end");
  assert.equal(startMs, Date.parse("2026-12-06T00:00:00+07:00"));
  assert.equal(endMs, Date.parse("2026-12-06T23:59:59+07:00"));

  const safariTrickyRule = {
    id: "PRM-SAFARI-DATE",
    code: "SAFARI-06",
    title: "Promo Safari & Mobile WebView",
    scope: "Device" as const,
    promoType: "DISCOUNT" as const,
    targetSkus: ["APPMG8G4ID/A"],
    targetKeywords: ["IPHONE 17 PRO"],
    requiredWithDevice: false,
    discountType: "FIXED" as const,
    discountValue: 500000,
    minTransaction: 0,
    periodLabel: "23 Nov 2026 s/d 6 Des 2026",
    startDate: "23 Nov 2026",
    endDate: "6 Des 2026",
    isActive: true,
  };
  assert.equal(isPromoRuleCurrentlyValid(safariTrickyRule, "2026-11-22"), false);
  assert.equal(isPromoRuleCurrentlyValid(safariTrickyRule, "2026-11-23"), true);
  assert.equal(isPromoRuleCurrentlyValid(safariTrickyRule, "2026-12-06"), true);
  assert.equal(isPromoRuleCurrentlyValid(safariTrickyRule, "2026-12-07"), false);
});



