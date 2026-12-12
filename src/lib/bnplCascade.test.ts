import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBnplProgramId,
  computeBnplMonthlyInstallment,
  formatBnplAdminLabel,
  groupBnplProvidersByPartner,
  resolveBnplAdminMeta,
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

test("resolveBnplSelection preserves explicit promo ID, deduplicates colliding IDs, and filters filteredPromoOptions by tenor", () => {
  const promoProviders = [
    {
      BNPL_ID: "Double 0",
      Nama_Provider: "SPayLater",
      Nama_Promo: "Double 0",
      Tenor_Tersedia: [6],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 6,
    },
    {
      BNPL_ID: "Double 0",
      Nama_Provider: "SPayLater",
      Nama_Promo: "Double 0",
      Tenor_Tersedia: [6],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 9,
    },
    {
      BNPL_ID: "Double 0",
      Nama_Provider: "SPayLater",
      Nama_Promo: "Double 0",
      Tenor_Tersedia: [12],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 7,
    },
    {
      BNPL_ID: "Triple 0",
      Nama_Provider: "SPayLater",
      Nama_Promo: "Triple 0",
      Tenor_Tersedia: [12],
      Bunga_Bulanan_Pct: 0,
      Biaya_Admin: 0,
    },
  ];

  // Even when input BNPL_ID collides ("Double 0"), each row gets a strictly unique ID
  const sel6 = resolveBnplSelection(promoProviders, "SPAYLATER", 6);
  const allIds = sel6.partnerPromoOptions.map((p) => p.id);
  assert.equal(new Set(allIds).size, 4);

  // filteredPromoOptions for 6 Bln must ONLY contain the 2 rows supporting 6 Bln
  assert.equal(sel6.filteredPromoOptions.length, 2);
  assert.equal(
    sel6.filteredPromoOptions.every((o) => o.tenors.includes(6)),
    true
  );

  // Selecting the second 6 Bln row explicitly highlights ONLY that row ID
  const secondId = sel6.filteredPromoOptions[1].id;
  const selSecond = resolveBnplSelection(promoProviders, secondId, 6);
  assert.equal(selSecond.selectedEntryId, secondId);
  assert.notEqual(selSecond.selectedEntryId, sel6.filteredPromoOptions[0].id);

  // Switching to 12 Bln filters strictly to the 2 programs for 12 Bln
  const sel12 = resolveBnplSelection(promoProviders, "SPAYLATER", 12);
  assert.equal(sel12.filteredPromoOptions.length, 2);
  assert.equal(
    sel12.filteredPromoOptions.every((o) => o.tenors.includes(12)),
    true
  );

  assert.equal(
    buildBnplProgramId({
      provider: "SPayLater",
      programName: "Reguler",
      tenors: [12],
      adminPct: 7,
      rowIndex: 0,
    }),
    "bnpl-spaylater-reguler-12-7-0"
  );
});

test("formatBnplAdminLabel & computeBnplMonthlyInstallment normalize small admin numbers (<=100) as percentages instead of Rp", () => {
  assert.equal(formatBnplAdminLabel("0%"), "Bebas Admin");
  assert.equal(formatBnplAdminLabel(0), "Bebas Admin");
  assert.equal(formatBnplAdminLabel("1.0%"), "Admin 1%");
  assert.equal(formatBnplAdminLabel("1.5%"), "Admin 1.5%");
  assert.equal(formatBnplAdminLabel(1), "Admin 1%");
  assert.equal(formatBnplAdminLabel(7), "Admin 7%");
  assert.equal(formatBnplAdminLabel({ Biaya_Admin: 9 }), "Admin 9%");
  assert.equal(formatBnplAdminLabel({ Biaya_Admin: 12, Admin_Type: "PERCENT" }), "Admin 12%");
  assert.equal(formatBnplAdminLabel("Rp499,000"), "Admin Rp 499.000");
  assert.equal(formatBnplAdminLabel(50000), "Admin Rp 50.000");

  const metaPct = resolveBnplAdminMeta({ Biaya_Admin: 7 });
  assert.equal(metaPct.adminType, "PERCENT");
  assert.equal(metaPct.adminPercent, 7);
  assert.equal(metaPct.adminFlat, 0);

  // 10,000,000 * (1 + 0) + 7% admin (700,000) / 12 = 10,700,000 / 12 = 891,666.67
  const monthlyPct = computeBnplMonthlyInstallment({
    financedAmount: 10000000,
    tenor: 12,
    entry: { Bunga_Bulanan_Pct: 0, Biaya_Admin: 7 },
  });
  assert.equal(Math.round(monthlyPct), 891667);

  // Fixed flat admin Rp 499,000 -> (10,000,000 + 499,000) / 12 = 874,916.67
  const monthlyFlat = computeBnplMonthlyInstallment({
    financedAmount: 10000000,
    tenor: 12,
    entry: { Bunga_Bulanan_Pct: 0, Biaya_Admin: 499000 },
  });
  assert.equal(Math.round(monthlyFlat), 874917);
});
