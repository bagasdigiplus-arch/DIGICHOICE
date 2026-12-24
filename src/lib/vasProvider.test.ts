import test from "node:test";
import assert from "node:assert/strict";
import type { MasterVasItem } from "@/types/ascg";
import {
  doesVasMatchQuery,
  filterProviderVasByDeviceContext,
  getAvailableVasDurations,
  getDefaultVasDurationKey,
  getProviderVasItems,
  getVasCascadeOptions,
  getVasEffectivePricing,
  isProviderVasItem,
  normalizeVasDuration,
} from "./vasProvider";

const SAMPLE_VAS: MasterVasItem[] = [
  {
    sku: "QOALA-24M-01",
    articleMapemall: "MAP-Q1",
    provider: "Qoala",
    kategoriVas: "Proteksi Gadget",
    namaLayananVas: "Proteksi Qoala 24 Bulan",
    tipeLayananKuota: "All Risk",
    durasiTenor: "24 Bulan",
    kompatibilitasDevice: "iPhone",
    hargaNormal: 1200000,
    hargaJualAktif: 1200000,
    nominalDiskon: 0,
    keteranganPromoBr: "",
    statusLayanan: "Aktif",
    tierHargaVas: "Tier A",
    benefitCakupan: "Layar pecah",
    rekomendasiBundling: "iPhone 17 Pro",
  },
  {
    sku: "VAS-TSEL-12M",
    articleMapemall: "MAP-TSEL-12",
    provider: "Telkomsel Halo+",
    kategoriVas: "Bundling Operator",
    namaLayananVas: "Halo+ Bold 100GB",
    tipeLayananKuota: "100GB / bln",
    durasiTenor: "12 Bulan",
    kompatibilitasDevice: "iPhone 17 Pro",
    hargaNormal: 1800000,
    hargaJualAktif: 1200000,
    nominalDiskon: 600000,
    keteranganPromoBr: "Cashback eSIM",
    statusLayanan: "Aktif",
    tierHargaVas: "Reguler",
    benefitCakupan: "Kuota + Roaming",
    rekomendasiBundling: "iPhone 17 Pro",
  },
  {
    sku: "VAS-TSEL-24M",
    articleMapemall: "MAP-TSEL-24",
    provider: "Telkomsel Halo+",
    kategoriVas: "Bundling Operator",
    namaLayananVas: "Halo+ Supreme 150GB",
    tipeLayananKuota: "150GB / bln",
    durasiTenor: "2 Tahun",
    kompatibilitasDevice: "Semua iPhone",
    hargaNormal: 3600000,
    hargaJualAktif: 2400000,
    nominalDiskon: 1200000,
    keteranganPromoBr: "Hemat 1.2jt",
    statusLayanan: "Aktif",
    tierHargaVas: "Premium",
    benefitCakupan: "Kuota + Disney+",
    rekomendasiBundling: "iPhone 17 Pro Max",
  },
  {
    sku: "VAS-XL-6M",
    articleMapemall: "MAP-XL-6",
    provider: "XL Prioritas",
    kategoriVas: "eSIM Bundling",
    namaLayananVas: "Prio Gold 6M",
    tipeLayananKuota: "60GB / bln",
    durasiTenor: "6 Bulan",
    kompatibilitasDevice: "iPad",
    hargaNormal: 600000,
    hargaJualAktif: 500000,
    nominalDiskon: 100000,
    keteranganPromoBr: "",
    statusLayanan: "Aktif",
    tierHargaVas: "Entry",
    benefitCakupan: "Kuota nasional",
    rekomendasiBundling: "iPad Air",
  },
  {
    sku: "VAS-ISAT-OFF",
    articleMapemall: "MAP-ISAT-OFF",
    provider: "Indosat IM3",
    kategoriVas: "Bundling Operator",
    namaLayananVas: "IM3 Platinum Discontinued",
    tipeLayananKuota: "50GB / bln",
    durasiTenor: "3 Bulan",
    kompatibilitasDevice: "iPhone",
    hargaNormal: 300000,
    hargaJualAktif: 250000,
    nominalDiskon: 50000,
    keteranganPromoBr: "",
    statusLayanan: "Nonaktif",
    tierHargaVas: "Entry",
    benefitCakupan: "-",
    rekomendasiBundling: "-",
  },
];

test("excludes Qoala/protection items from Provider VAS", () => {
  assert.equal(isProviderVasItem(SAMPLE_VAS[0]), false);
  assert.equal(isProviderVasItem(SAMPLE_VAS[1]), true);
  assert.equal(getProviderVasItems(SAMPLE_VAS).length, 4);
  assert.equal(getProviderVasItems(SAMPLE_VAS, { activeOnly: true }).length, 3);
});

test("normalizes duration labels and selects 1 Tahun (12 Bulan) as default", () => {
  assert.equal(normalizeVasDuration("12 Bulan").key, "12M");
  assert.equal(normalizeVasDuration("1 Tahun").key, "12M");
  assert.equal(normalizeVasDuration("2 Tahun").key, "24M");
  assert.equal(normalizeVasDuration("6 Bulan").key, "6M");

  const active = getProviderVasItems(SAMPLE_VAS, { activeOnly: true });
  const durations = getAvailableVasDurations(active);
  assert.deepEqual(
    durations.map((d) => d.key),
    ["6M", "12M", "24M"]
  );
  assert.equal(getDefaultVasDurationKey(durations), "12M");
  assert.equal(getDefaultVasDurationKey([{ key: "6M", label: "6 Bulan", shortLabel: "6 Bln", months: 6, isPrimaryRecommendation: false }]), "6M");
});

test("cascades provider -> category -> duration filters accurately", () => {
  const level0 = getVasCascadeOptions(SAMPLE_VAS, {});
  assert.deepEqual(level0.providers, ["Indosat IM3", "Telkomsel Halo+", "XL Prioritas"]);

  const level1 = getVasCascadeOptions(SAMPLE_VAS, { provider: "Telkomsel Halo+" });
  assert.deepEqual(level1.categories, ["Bundling Operator"]);
  assert.deepEqual(
    level1.durations.map((d) => d.key),
    ["12M", "24M"]
  );

  const level3 = getVasCascadeOptions(SAMPLE_VAS, {
    provider: "Telkomsel Halo+",
    kategori: "Bundling Operator",
    durationKey: "24M",
  });
  assert.equal(level3.filteredItems.length, 1);
  assert.equal(level3.filteredItems[0].sku, "VAS-TSEL-24M");
});

test("prioritizes device-compatible Provider VAS items and supports query search", () => {
  const ranked = filterProviderVasByDeviceContext(SAMPLE_VAS, {
    lob: "iPhone",
    model: "iPhone 17 Pro",
  });
  assert.equal(ranked[0].sku, "VAS-TSEL-12M");
  assert.equal(ranked.some((v) => v.sku === "VAS-XL-6M"), false);
  assert.equal(doesVasMatchQuery(SAMPLE_VAS[1], "MAP-TSEL-12"), true);
  assert.equal(doesVasMatchQuery(SAMPLE_VAS[1], "vas-tsel-12m"), true);
  assert.deepEqual(getVasEffectivePricing(SAMPLE_VAS[1]), {
    normalPrice: 1800000,
    activePrice: 1200000,
    discountAmount: 600000,
  });
});
