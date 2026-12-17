import test from "node:test";
import assert from "node:assert/strict";
import {
  BARCODE_DETECTOR_FORMATS,
  buildBarcodeLookupVariants,
  cleanScannedBarcodeValue,
  computeScannerCropRect,
  doesBarcodeMatchRecord,
  REQUIRED_NATIVE_LINEAR_FORMATS,
} from "./barcodeScanner";

test("cleanScannedBarcodeValue removes invisible chars, newlines, and outer whitespace", () => {
  assert.equal(cleanScannedBarcodeValue(" \u200B9202508125426\r\n "), "9202508125426");
  assert.equal(cleanScannedBarcodeValue("\uFEFFAPP-MJXN4 ID/A\t"), "APP-MJXN4 ID/A");
});

test("buildBarcodeLookupVariants generates EAN-13 <-> UPC-A 12/13-digit equivalents and compact SKU keys", () => {
  const eanWithLeadingZero = buildBarcodeLookupVariants("0195951412276");
  assert.equal(eanWithLeadingZero.cleaned, "0195951412276");
  assert.ok(eanWithLeadingZero.compactKeys.includes("0195951412276"));
  assert.ok(eanWithLeadingZero.compactKeys.includes("195951412276"));

  const upc12 = buildBarcodeLookupVariants("195951412276");
  assert.ok(upc12.compactKeys.includes("195951412276"));
  assert.ok(upc12.compactKeys.includes("0195951412276"));

  const sku = buildBarcodeLookupVariants("app-mjxn4/id a");
  assert.ok(sku.compactKeys.includes("APPMJXN4IDA"));
});

test("doesBarcodeMatchRecord matches EAN-13 zero-prefixed scans against UPC-A, slash/dash SKUs, and text", () => {
  const iphoneFields = ["195951412276", "APPMJXN4ID/A", "iPhone 18 Pro Max"];
  // Scanned EAN-13 with leading 0 matches 12-digit UPC-A in catalog
  assert.equal(doesBarcodeMatchRecord("0195951412276", iphoneFields), true);
  // Scanned 12-digit UPC-A matches 13-digit EAN-13 with leading 0 in catalog
  assert.equal(doesBarcodeMatchRecord("195951412276", ["0195951412276", "APPMJXN4ID/A"]), true);
  // Slash vs dash ignored
  assert.equal(doesBarcodeMatchRecord("APPMJXN4ID-A", iphoneFields), true);
  assert.equal(doesBarcodeMatchRecord("app mjxn4 id a", iphoneFields), true);
  // Text substring still works
  assert.equal(doesBarcodeMatchRecord("18 pro max", iphoneFields), true);
  // Non-matching
  assert.equal(doesBarcodeMatchRecord("9999999999999", iphoneFields), false);
});

test("computeScannerCropRect returns centered ROI crop or full frame", () => {
  const roi = computeScannerCropRect(1280, 720, true);
  assert.equal(roi.sw, 1024);
  assert.equal(roi.sh, 317);
  assert.equal(roi.sx, 128);
  assert.equal(roi.sy, 201);

  const full = computeScannerCropRect(1280, 720, false);
  assert.deepEqual(full, { sx: 0, sy: 0, sw: 1280, sh: 720 });
});

test("BARCODE_DETECTOR_FORMATS includes all Apple device & accessory formats", () => {
  for (const fmt of REQUIRED_NATIVE_LINEAR_FORMATS) {
    assert.ok(BARCODE_DETECTOR_FORMATS.includes(fmt));
  }
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("qr_code"));
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("data_matrix"));
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("ean_8"));
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("upc_e"));
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("code_39"));
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("code_93"));
  assert.ok(BARCODE_DETECTOR_FORMATS.includes("itf"));
});
