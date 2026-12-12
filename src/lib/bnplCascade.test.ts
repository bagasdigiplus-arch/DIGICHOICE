import test from "node:test";
import assert from "node:assert/strict";
import {
  groupBnplProvidersByPartner,
  resolveBnplSelection,
  stripBnplPartnerTenorSuffix,
} from "./bnplCascade";

test("stripBnplPartnerTenorSuffix removes parenthesized month suffixes cleanly", () => {
  assert.equal(stripBnplPartnerTenorSuffix("Kredivo (3 Bln)"), "Kredivo");
  assert.equal(stripBnplPartnerTenorSuffix("Indodana (12 Bulan)"), "Indodana");
  assert.equal(stripBnplPartnerTenorSuffix("SPayLater (6/12 Bln)"), "SPayLater");
  assert.equal(stripBnplPartnerTenorSuffix("Home Credit"), "Home Credit");
});

test("groupBnplProvidersByPartner deduplicates partner names and merges tenors sorted ascending", () => {
  const sampleProviders = [
    {
      BNPL_ID: "BNPL-01",
      Nama_Provider: "Kredivo (3 Bln)",
      Tenor_Tersedia: [3],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 0,
    },
    {
      BNPL_ID: "BNPL-02",
      Nama_Provider: "Kredivo (6 Bln)",
      Tenor_Tersedia: [6],
      Bunga_Bulanan_Pct: 1.99,
      Biaya_Admin: 25000,
    },
    {
      BNPL_ID: "BNPL-03",
      Nama_Provider: "Kredivo (12 Bln)",
      Tenor_Tersedia: [12],
      Bunga_Bulanan_Pct: 2.6,
      Biaya_Admin: 50000,
    },
    {
      BNPL_ID: "BNPL-04",
      Nama_Provider: "Indodana (12 Bln)",
      Tenor_Tersedia: [12],
      Bunga_Bulanan_Pct: 1.5,
      Biaya_Admin: 15000,
    },
  ];

  const groups = groupBnplProvidersByPartner(sampleProviders);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].partnerName, "Kredivo");
  assert.deepEqual(groups[0].availableTenors, [3, 6, 12]);
  assert.equal(groups[1].partnerName, "Indodana");
  assert.deepEqual(groups[1].availableTenors, [12]);

  // Selecting Kredivo + 6 Bln picks BNPL-02 with its exact rate & admin fee
  const selKredivo6 = resolveBnplSelection(sampleProviders, "KREDIVO", 6);
  assert.equal(selKredivo6.activeGroup?.partnerName, "Kredivo");
  assert.equal(selKredivo6.effectiveTenor, 6);
  assert.equal(selKredivo6.selectedEntryId, "BNPL-02");
  assert.equal(selKredivo6.selectedEntry?.Bunga_Bulanan_Pct, 1.99);
  assert.equal(selKredivo6.selectedEntry?.Biaya_Admin, 25000);

  // Selecting Indodana with requested tenor 6 falls back cleanly to Indodana's [12]
  const selIndodana = resolveBnplSelection(sampleProviders, "INDODANA", 6);
  assert.equal(selIndodana.activeGroup?.partnerName, "Indodana");
  assert.equal(selIndodana.effectiveTenor, 12);
  assert.equal(selIndodana.selectedEntryId, "BNPL-04");
  assert.equal(selIndodana.selectedEntry?.Biaya_Admin, 15000);
});

test("resolveBnplSelection preserves explicit promo ID when sharing a tenor and exposes partnerPromoOptions", () => {
  const promoProviders = [
    {
      BNPL_ID: "BNPL-TRIPLE0",
      Nama_Provider: "Indodana",
      Nama_Promo: "Triple 0% (Tenor 3/6/12)",
      Tenor_Tersedia: [3, 6, 12],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 0,
      Nominal_Diskon: 300000,
      Min_Transaksi: 5000000,
    },
    {
      BNPL_ID: "BNPL-DOUBLE0",
      Nama_Provider: "Indodana",
      Nama_Promo: "Double 0% (Tenor 6 Bln)",
      Tenor_Tersedia: [6],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 0,
      Nominal_Diskon: 150000,
      Min_Transaksi: 2000000,
    },
  ];

  // Selecting Triple 0 explicitly with tenor 6 must NOT be hijacked by Double 0 [6]
  const selTriple = resolveBnplSelection(promoProviders, "BNPL-TRIPLE0", 6);
  assert.equal(selTriple.selectedEntryId, "BNPL-TRIPLE0");
  assert.equal(selTriple.selectedEntry?.Nama_Promo, "Triple 0% (Tenor 3/6/12)");
  assert.equal(selTriple.partnerPromoOptions.length, 2);
  assert.deepEqual(selTriple.availableTenors, [3, 6, 12]);

  // Switching explicitly to Double 0 keeps Double 0
  const selDouble = resolveBnplSelection(promoProviders, "BNPL-DOUBLE0", 6);
  assert.equal(selDouble.selectedEntryId, "BNPL-DOUBLE0");
  assert.equal(selDouble.selectedEntry?.Nama_Promo, "Double 0% (Tenor 6 Bln)");
});
