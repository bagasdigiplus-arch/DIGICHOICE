import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDisambiguatedOptionLabels,
  formatBarcodeAccOptionLabel,
  formatBarcodeDeviceOptionLabel,
  formatDeviceDisplayName,
} from "./barcodeDropdownFormat";

test("formatDeviceDisplayName prevents duplicate capacity suffixes like (256GB)", () => {
  assert.equal(
    formatDeviceDisplayName("IPHONE 18 PRO MAX 256GB BLACK", "256GB"),
    "IPHONE 18 PRO MAX 256GB BLACK"
  );
  assert.equal(
    formatDeviceDisplayName("IPHONE 18 PRO MAX 256 GB BLACK", "256GB"),
    "IPHONE 18 PRO MAX 256 GB BLACK"
  );
  assert.equal(
    formatDeviceDisplayName("iPhone 17 Pro", "256GB"),
    "iPhone 17 Pro (256GB)"
  );
  assert.equal(
    formatDeviceDisplayName("AirPods 4", "-"),
    "AirPods 4"
  );
});

test("formatBarcodeDeviceOptionLabel & formatBarcodeAccOptionLabel preserve full original product names", () => {
  const devLabel = formatBarcodeDeviceOptionLabel({
    Model_Varian: "MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND (512GB)",
    SAP_Article: "APPM1234ID/A",
  });
  assert.equal(devLabel, "MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND (512GB)");

  const airpodsA = formatBarcodeAccOptionLabel({
    Nama_Produk: "AIRPODS 4 (USB-C)",
    SAP_Article: "APPMXP63ID/A",
  });
  const airpodsB = formatBarcodeAccOptionLabel({
    Nama_Produk: "AIRPODS 4 (ANC)",
    SAP_Article: "APPMXP93ID/A",
  });
  assert.equal(airpodsA, "AIRPODS 4 (USB-C)");
  assert.equal(airpodsB, "AIRPODS 4 (ANC)");
  assert.notEqual(airpodsA, airpodsB);
});

test("buildDisambiguatedOptionLabels leaves unique names clean and disambiguates exact duplicates only", () => {
  const labels = buildDisambiguatedOptionLabels(
    [
      { name: "AIRPODS 5", price: 2499000, sku: "AP-5A" },
      { name: "AIRPODS 5", price: 2999000, sku: "AP-5B" },
      { name: "AIRPODS MAX USB-C", price: 8999000, sku: "AP-MAX" },
    ],
    {
      getName: (x) => x.name,
      getPrice: (x) => x.price,
      getSku: (x) => x.sku,
    }
  );
  assert.deepEqual(labels, [
    "AIRPODS 5 — Rp 2.499.000 • AP-5A",
    "AIRPODS 5 — Rp 2.999.000 • AP-5B",
    "AIRPODS MAX USB-C",
  ]);
});

