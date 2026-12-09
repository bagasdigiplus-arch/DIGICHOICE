import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEtpKasirItemBreakdown,
  deriveMasterAccessoryCascadeMeta,
  deriveMasterDeviceCascadeMeta,
  getMasterAccessoryFilterOptions,
  getMasterDeviceFilterOptions,
  getMasterVasFilterOptions,
} from "./masterPricelistCascade";
import type { CartItem, DetectedPromoMatch, MasterVasItem } from "@/types/ascg";

test("Master Devices 3-level cascading filters group LOB -> Tipe Device -> Warna & Penyimpanan", () => {
  const rows = [
    deriveMasterDeviceCascadeMeta({
      SKU: "DEV-17P-256-NT",
      LOB: "iPhone",
      Model: "iPhone 17 Pro 256GB Natural Titanium",
      Storage: "256GB",
      Warna: "Natural Titanium",
    }),
    deriveMasterDeviceCascadeMeta({
      SKU: "DEV-17P-512-BT",
      LOB: "iPhone",
      Model: "iPhone 17 Pro 512GB Black Titanium",
      Storage: "512GB",
      Warna: "Black Titanium",
    }),
    deriveMasterDeviceCascadeMeta({
      SKU: "DEV-MBA-13-M5",
      LOB: "MacBook",
      Model: 'MacBook Air 13.6" M5 Silver 512GB',
      Storage: "16GB / 512GB",
      Warna: "Silver",
    }),
  ];

  const lvl1 = getMasterDeviceFilterOptions(rows, "Semua", "Semua");
  assert.deepEqual(lvl1.lobs, ["iPhone", "MacBook"]);
  assert.equal(lvl1.deviceTypes.includes("iPhone 17 Pro"), true);

  const lvl2 = getMasterDeviceFilterOptions(rows, "iPhone", "Semua");
  assert.deepEqual(lvl2.deviceTypes, ["iPhone 17 Pro"]);
  assert.equal(lvl2.variants.length, 2);

  const lvl3 = getMasterDeviceFilterOptions(rows, "iPhone", "iPhone 17 Pro");
  assert.ok(lvl3.variants.some((v) => v.includes("Natural Titanium") && v.includes("256 GB")));
  assert.ok(lvl3.variants.some((v) => v.includes("Black Titanium") && v.includes("512 GB")));
});

test("Master Accessories 3-level cascading filters narrow Kategori -> Merk -> Produk Akhir", () => {
  const rows = [
    deriveMasterAccessoryCascadeMeta({
      Tier: "Casing",
      Merk: "Zagg",
      Nama_Produk: "Zagg Crystal Palace Snap MagSafe",
    }),
    deriveMasterAccessoryCascadeMeta({
      Tier: "Casing",
      Merk: "UNIQ",
      Nama_Produk: "UNIQ Combat MagClick Case",
    }),
    deriveMasterAccessoryCascadeMeta({
      Tier: "Adapter & Kabel",
      Merk: "Apple Original",
      Nama_Produk: "Apple 20W USB-C Power Adapter",
    }),
  ];

  const allOpts = getMasterAccessoryFilterOptions(rows, "Semua", "Semua");
  assert.equal(allOpts.categories.includes("Casing"), true);
  assert.equal(allOpts.categories.includes("Adapter & Kabel"), true);

  const casingOnly = getMasterAccessoryFilterOptions(rows, "Casing", "Semua");
  assert.deepEqual(casingOnly.brands, ["UNIQ", "Zagg"]);
  assert.equal(casingOnly.models.length, 2);

  const zaggOnly = getMasterAccessoryFilterOptions(rows, "Casing", "Zagg");
  assert.deepEqual(zaggOnly.models, ["Zagg Crystal Palace Snap MagSafe"]);
});

test("Master VAS 3-level cascading filters narrow Provider -> Kategori VAS -> Durasi/Tenor", () => {
  const vasItems: MasterVasItem[] = [
    {
      sku: "VAS-TSEL-12",
      articleMapemall: "MAP-1",
      provider: "Telkomsel",
      kategoriVas: "Paket Bundling Halo",
      namaLayananVas: "Halo+ iPhone 12 Bulan",
      tipeLayananKuota: "100GB/Bln",
      durasiTenor: "12 Bulan",
      kompatibilitasDevice: "iPhone",
      hargaNormal: 1200000,
      hargaJualAktif: 999000,
      nominalDiskon: 201000,
      keteranganPromoBr: "Promo Bundling",
      statusLayanan: "Active",
      tierHargaVas: "Tier A",
      benefitCakupan: "Kuota + Roaming",
      rekomendasiBundling: "iPhone 17 Series",
    },
    {
      sku: "VAS-QOA-24",
      articleMapemall: "MAP-2",
      provider: "Qoala",
      kategoriVas: "Device Protection",
      namaLayananVas: "Qoala Protection 24 Bulan",
      tipeLayananKuota: "All Risk",
      durasiTenor: "24 Bulan",
      kompatibilitasDevice: "All Apple",
      hargaNormal: 1500000,
      hargaJualAktif: 1315000,
      nominalDiskon: 185000,
      keteranganPromoBr: "-",
      statusLayanan: "Active",
      tierHargaVas: "KLAEMERALD",
      benefitCakupan: "Layar + Cairan",
      rekomendasiBundling: "iPhone Pro",
    },
  ];

  const all = getMasterVasFilterOptions(vasItems, "Semua", "Semua");
  assert.deepEqual(all.providers, ["Qoala", "Telkomsel"]);

  const tsel = getMasterVasFilterOptions(vasItems, "Telkomsel", "Semua");
  assert.deepEqual(tsel.categories, ["Paket Bundling Halo"]);
  assert.deepEqual(tsel.durations, ["12 Bulan"]);
});

test("buildEtpKasirItemBreakdown attaches selected quantities and discounted promo names to cart items", () => {
  const cart: CartItem[] = [
    {
      id: "DEV-1",
      sku: "APPMG8G4ID/A",
      name: "iPhone 17 Pro (256GB)",
      category: "Device",
      price: 23499000,
      qty: 1,
    },
    {
      id: "ACC-1",
      sku: "APPMHJE3ZA/A",
      name: "Apple Original - Apple 20W USB-C Power Adapter",
      category: "Accessory",
      price: 449000,
      qty: 2,
    },
  ];

  const matches: DetectedPromoMatch[] = [
    {
      promo: {
        id: "P1",
        code: "PWP-ADP20",
        title: "PWP Adapter Apple 20W USB-C",
        scope: "Accessory",
        promoType: "PWP",
        targetSkus: ["APPMHJE3ZA/A"],
        targetKeywords: [],
        discountType: "FIXED",
        discountValue: 150000,
        minTransaction: 0,
        periodLabel: "Nov",
        isActive: true,
      },
      matchedSku: "APPMHJE3ZA/A",
      matchedItemName: "Apple Original - Apple 20W USB-C Power Adapter",
      discountAmount: 300000,
      reason: "PWP Adapter",
    },
  ];

  const breakdown = buildEtpKasirItemBreakdown(cart, matches);
  assert.equal(breakdown.itemLabels.length, 2);
  assert.equal(breakdown.itemLabels[0].categoryLabel, "Unit Utama");
  assert.equal(breakdown.itemLabels[0].discountAmount, 0);
  assert.equal(breakdown.itemLabels[1].qty, 2);
  assert.equal(breakdown.itemLabels[1].discountAmount, 300000);
  assert.deepEqual(breakdown.itemLabels[1].discountNames, ["PWP Adapter Apple 20W USB-C"]);
  assert.equal(breakdown.discountedItemLabels.length, 1);
  assert.ok(breakdown.cartSummaryText.includes("3 item"));
});
