import test from "node:test";
import assert from "node:assert/strict";
import {
  SEED_ACTIVE_PROMOS,
  detectApplicableCartPromos,
  detectPwpPromoForAccessory,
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

test("detectApplicableCartPromos computes Device, PWP Accessory (requires Device), and Provider promos", () => {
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

  // With iPhone 17 Pro + 20W Adapter + CC_0 Bank BCA -> all 3 scopes activate automatically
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
  assert.equal(resFull.providerPromoTotal, 500000);
  assert.equal(resFull.totalPromoDiscount, 1400000);
  assert.equal(resFull.matches.length, 3);
});
