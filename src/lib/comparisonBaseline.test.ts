import test from "node:test";
import assert from "node:assert/strict";
import {
  compareDeviceModelsDescending,
  deduplicateAndSortBaselineDevices,
  formatBaselineDeviceTypeLabel,
  mapLobDeviceToComparisonSpec,
  normalizeBaselineDedupKey,
  resolveFallbackSpecsByLob,
  sanitizeComparisonSpecText,
} from "./comparisonBaseline";
import type { LobDevice } from "@/types/ascg";

test("formatBaselineDeviceTypeLabel strips storage, colors, region codes, release year, and (Legacy)", () => {
  assert.equal(formatBaselineDeviceTypeLabel("iPhone 13 Pro Max 256GB Sierra Blue", "iPhone"), "iPhone 13 Pro Max");
  assert.equal(formatBaselineDeviceTypeLabel("iPhone 12 64GB (PRODUCT)RED", "iPhone"), "iPhone 12");
  assert.equal(formatBaselineDeviceTypeLabel("iPhone 12 (128GB) • Rilis 2020", "iPhone"), "iPhone 12");
  assert.equal(formatBaselineDeviceTypeLabel("iPhone 14 Pro (Legacy)", "iPhone"), "iPhone 14 Pro");
  assert.equal(
    formatBaselineDeviceTypeLabel("IPAD PRO 11 WIFI 128GB SPACE GRAY-PAC 5TH 2022", "iPad"),
    'iPad Pro 11" (M2)'
  );
  assert.equal(
    formatBaselineDeviceTypeLabel("IPAD PRO 13 WIFI 2TB SILVER NT-PAC", "iPad"),
    'iPad Pro 13" (M4)'
  );
  assert.equal(
    formatBaselineDeviceTypeLabel("MBA 13.3 SPG/8C CPU/7C GPU/8GB/256GB-IND", "MacBook"),
    'MacBook Air 13" (M1)'
  );
  assert.equal(
    formatBaselineDeviceTypeLabel("MBP 16 SL/M5/MAX/18C/40CGPU/48GB/2T-IND", "MacBook"),
    'MacBook Pro 16" (M5 Max)'
  );
  assert.equal(
    formatBaselineDeviceTypeLabel("APPLE WATCH 10 42 SI AL DN SB ML GPS-CIT", "Apple Watch"),
    "Apple Watch Series 10"
  );
  assert.equal(
    formatBaselineDeviceTypeLabel("APPLE WATCH SE 40 ST AL ST SB SM GPS-IND", "Apple Watch"),
    "Apple Watch SE (Gen 2)"
  );
  assert.equal(
    formatBaselineDeviceTypeLabel("AirPods Pro (Gen 2 — Lightning & USB-C)", "AirPods"),
    "AirPods Pro (Gen 2)"
  );
  assert.equal(formatBaselineDeviceTypeLabel('iPad Air 10.9" (M1) 64GB', "iPad"), 'iPad Air 10.9" (M1)');
});

test("sanitizeComparisonSpecText strips N/A, #N/A, N/A (Audio / Acc), and dashes", () => {
  assert.equal(sanitizeComparisonSpecText("N/A"), "");
  assert.equal(sanitizeComparisonSpecText("#N/A"), "");
  assert.equal(sanitizeComparisonSpecText("N/A (Audio / Acc)"), "");
  assert.equal(sanitizeComparisonSpecText("-"), "");
  assert.equal(sanitizeComparisonSpecText("A19 Pro Chip"), "A19 Pro Chip");
});

test("mapLobDeviceToComparisonSpec eliminates N/A across all 5 LOBs and maps Tab 8 cleanly", () => {
  const tab8Items: LobDevice[] = [
    {
      LOB_ID: "LOB-IP-09",
      Kategori_LOB: "LOB iPhone",
      Seri_atau_Lini: "iPhone 12 Series",
      Model_Varian: "iPhone 12",
      Tahun_Rilis: "2020",
      Opsi_Storage: "64GB, 128GB",
      Layar_atau_Desain: '6.1" Super Retina XDR OLED, 60Hz',
      Chipset_dan_Spec: "A14 Bionic, 4GB RAM",
      Apple_Intelligence: "Tidak Mendukung",
      Fitur_Utama: "Dual 12MP",
      Baterai_dan_Port: "Video 17 jam, Lightning",
      Gap_vs_Seri_Baru_Toko: "60Hz",
      Rekomendasi_Upgrade_Terdekat: "iPhone 17",
    },
    {
      LOB_ID: "LOB-AP-01",
      Kategori_LOB: "LOB AirPods",
      Seri_atau_Lini: "AirPods (Open-Ear)",
      Model_Varian: "AirPods (Gen 1)",
      Tahun_Rilis: "2016",
      Opsi_Storage: "Open-ear",
      Layar_atau_Desain: "N/A",
      Chipset_dan_Spec: "Apple W1",
      Apple_Intelligence: "Tidak Mendukung",
      Fitur_Utama: "",
      Baterai_dan_Port: "N/A",
      Gap_vs_Seri_Baru_Toko: "Tanpa Spatial Audio",
      Rekomendasi_Upgrade_Terdekat: "AirPods 4",
    },
  ];

  const mapped = tab8Items.map((d) => mapLobDeviceToComparisonSpec(d)).filter(Boolean);
  assert.equal(mapped.length, 2);
  for (const item of mapped) {
    assert.ok(item);
    assert.equal(item.isActive, false);
    assert.ok(item.chip && !/n\/a/i.test(item.chip));
    assert.ok(item.display && !/n\/a/i.test(item.display));
    assert.ok(item.refreshRate && !/n\/a/i.test(item.refreshRate));
    assert.ok(item.camera && !/n\/a/i.test(item.camera));
    assert.ok(item.battery && !/n\/a/i.test(item.battery));
    assert.ok(item.port && !/n\/a/i.test(item.port));
  }

  const fbMac = resolveFallbackSpecsByLob("MacBook", 'MacBook Air 13" (M1)', false);
  assert.ok(!/n\/a/i.test(fbMac.camera));
  assert.ok(!/n\/a/i.test(fbMac.display));
  assert.equal(normalizeBaselineDedupKey("iPhone 13 Pro Max 256GB"), normalizeBaselineDedupKey("iPhone 13 Pro Max"));
});

test("deduplicateAndSortBaselineDevices deduplicates colors/storage/combined entries and sorts Revisi 11 descending", () => {
  const iphoneResult = deduplicateAndSortBaselineDevices(
    [
      { model: "iPhone 11 64GB Black" },
      { model: "iPhone SE (Gen 3) 128GB Starlight" },
      { model: "iPhone 14 Pro Max 256GB Deep Purple" },
      { model: "iPhone 12 64GB (PRODUCT)RED" },
      { model: "iPhone 12 128GB Blue" },
      { model: "iPhone 13 mini 128GB Pink" },
      { model: "iPhone SE (Gen 2) 64GB White" },
      { model: "iPhone 14 128GB Midnight" },
      { model: "iPhone XS Max 256GB Gold" },
      { model: "iPhone 13 128GB Blue" },
      { model: "iPhone 14 Pro 128GB Space Black" },
    ],
    "iPhone"
  ).map((d) => d.model);

  assert.deepEqual(iphoneResult, [
    "iPhone 14 Pro Max",
    "iPhone 14 Pro",
    "iPhone 14",
    "iPhone 13",
    "iPhone 13 mini",
    "iPhone SE (Gen 3)",
    "iPhone 12",
    "iPhone 11",
    "iPhone SE (Gen 2)",
    "iPhone XS Max",
  ]);

  const watchResult = deduplicateAndSortBaselineDevices(
    [
      { model: "Apple Watch Series 6" },
      { model: "Apple Watch Ultra 2" },
      { model: "Apple Watch SE (Gen 2)" },
      { model: "Apple Watch Series 10" },
      { model: "Apple Watch Ultra (Gen 1)" },
      { model: "Apple Watch Series 9" },
      { model: "Apple Watch SE (Gen 1)" },
      { model: "Apple Watch Series 8" },
      { model: "Apple Watch Series 5" },
    ],
    "Apple Watch"
  ).map((d) => d.model);

  assert.deepEqual(watchResult, [
    "Apple Watch Series 10",
    "Apple Watch Ultra 2",
    "Apple Watch Series 9",
    "Apple Watch Ultra (Gen 1)",
    "Apple Watch Series 8",
    "Apple Watch SE (Gen 2)",
    "Apple Watch Series 6",
    "Apple Watch SE (Gen 1)",
    "Apple Watch Series 5",
  ]);

  const airpodsSorted = [
    "AirPods (Gen 2)",
    "AirPods 4",
    "AirPods Max (Gen 1)",
    "AirPods Pro 3",
    "AirPods (Gen 3)",
    "AirPods Max (Gen 2 USB-C)",
    "AirPods Pro (Gen 2)",
    "AirPods 5",
  ].sort((a, b) => compareDeviceModelsDescending(a, b, "AirPods"));

  assert.deepEqual(airpodsSorted, [
    "AirPods Pro 3",
    "AirPods 5",
    "AirPods Max (Gen 2 USB-C)",
    "AirPods 4",
    "AirPods Pro (Gen 2)",
    "AirPods (Gen 3)",
    "AirPods Max (Gen 1)",
    "AirPods (Gen 2)",
  ]);
});

test("compareDeviceModelsDescending enforces chip-then-size descending order for Active iPhone, iPad, MacBook, and Watch", () => {
  const activeIphone = [
    "iPhone 15",
    "iPhone 17",
    "iPhone Air",
    "iPhone 17 Pro Max",
    "iPhone 17e",
    "iPhone 16 Pro Max",
    "iPhone 18 Pro Max",
    "iPhone 16e",
  ].sort((a, b) => compareDeviceModelsDescending(a, b, "iPhone"));

  assert.deepEqual(activeIphone, [
    "iPhone 18 Pro Max",
    "iPhone 17 Pro Max",
    "iPhone Air",
    "iPhone 17",
    "iPhone 17e",
    "iPhone 16 Pro Max",
    "iPhone 16e",
    "iPhone 15",
  ]);

  const activeMac = [
    'MacBook Neo 13"',
    'MacBook Air 13" (M4)',
    'MacBook Pro 14" (M5)',
    'MacBook Pro 16" (M5 Max)',
    'MacBook Pro 14" (M5 Pro)',
    'MacBook Pro 16" (M5 Pro)',
    'MacBook Air 15" (M5)',
  ].sort((a, b) => compareDeviceModelsDescending(a, b, "MacBook"));

  assert.deepEqual(activeMac, [
    'MacBook Pro 16" (M5 Max)',
    'MacBook Pro 16" (M5 Pro)',
    'MacBook Pro 14" (M5 Pro)',
    'MacBook Air 15" (M5)',
    'MacBook Pro 14" (M5)',
    'MacBook Air 13" (M4)',
    'MacBook Neo 13"',
  ]);

  const activeIpad = [
    'iPad 11" (Gen 11 / A16)',
    'iPad Air 11" (M3)',
    'iPad Pro 13" (M5)',
    "iPad mini (Gen 7)",
    'iPad Air 13" (M4)',
    'iPad Pro 11" (M5)',
  ].sort((a, b) => compareDeviceModelsDescending(a, b, "iPad"));

  assert.deepEqual(activeIpad, [
    'iPad Pro 13" (M5)',
    'iPad Pro 11" (M5)',
    'iPad Air 13" (M4)',
    'iPad Air 11" (M3)',
    "iPad mini (Gen 7)",
    'iPad 11" (Gen 11 / A16)',
  ]);
});
