import test from "node:test";
import assert from "node:assert/strict";
import {
  formatBarcodeAccOptionLabel,
  formatBarcodeDeviceOptionLabel,
  truncateBeforeParenthesis,
} from "./barcodeDropdownFormat";

test("truncateBeforeParenthesis strips trailing parenthetical text cleanly", () => {
  assert.equal(
    truncateBeforeParenthesis("MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND (13.6)"),
    "MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND"
  );
  assert.equal(
    truncateBeforeParenthesis("AEL CASA HUB 360 USB-C 8 IN 1 GY (USB-C)"),
    "AEL CASA HUB 360 USB-C 8 IN 1 GY"
  );
  assert.equal(
    truncateBeforeParenthesis("(Promo) iPhone 17 Pro"),
    "(Promo) iPhone 17 Pro"
  );
});

test("formatBarcodeDeviceOptionLabel omits storage, SKU, and UPC from option text", () => {
  const label = formatBarcodeDeviceOptionLabel({
    Model_Varian: "MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND (512GB)",
    SAP_Article: "APPM1234ID/A",
  });
  assert.equal(label, "MBA 13.6 SLV/M5/8C GP/16 GB/512GB-IND");
  assert.equal(label.includes("SKU"), false);
  assert.equal(label.includes("UPC"), false);
  assert.equal(label.includes("("), false);
});

test("formatBarcodeAccOptionLabel omits brand prefix, SKU, and S/N from option text", () => {
  const label = formatBarcodeAccOptionLabel({
    Nama_Produk: "AEL CASA HUB 360 USB-C 8 IN 1 GY (Space Gray)",
    SAP_Article: "AELCASA360",
  });
  assert.equal(label, "AEL CASA HUB 360 USB-C 8 IN 1 GY");
  assert.equal(label.includes("SKU"), false);
  assert.equal(label.includes("SN"), false);
  assert.equal(label.includes("—"), false);
  assert.equal(label.includes("("), false);
});
