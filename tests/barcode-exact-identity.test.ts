import test from "node:test";
import assert from "node:assert/strict";
import { accessoryBarcodeIdentity, deviceBarcodeIdentity, vasBarcodeIdentity, mergeScanIdentities, resolveExactBarcodeMatches } from "../src/lib/barcodeScanner";

const airtag = accessoryBarcodeIdentity({ SAP_Article: "APPMFE94ID/A", Serial_Number: "195950667288", Barcode_EAN: "APPMFE94ID/A" });
const airpods = accessoryBarcodeIdentity({ SAP_Article: "APPMWW73ID/A", Barcode_EAN: "APPMWW73ID/A" });
const charger = accessoryBarcodeIdentity({ SAP_Article: "LYCLC - 45W", Serial_Number: "8997209183882" });
const casing = accessoryBarcodeIdentity({ SAP_Article: "RATKTS-CSIP17A" });
const partial = accessoryBarcodeIdentity({ SAP_Article: "UNQ195950667288-D" });
const duplicate = deviceBarcodeIdentity({ SAP_Article: "DUPLICATE", UPC: "0195950667288" });
const vas = vasBarcodeIdentity({ sku: "195950667288" });

test("verified UPC takes priority over an identical article and partial SKU", () => {
  assert.deepEqual(resolveExactBarcodeMatches("195950667288",[airtag,airpods,partial,vas]).map(x=>x.key),[airtag.key]);
});
test("exact UPC also matches leading-zero EAN; charger does not resolve to casing", () => {
  assert.deepEqual(resolveExactBarcodeMatches("0195950667288",[airtag,airpods]).map(x=>x.key),[airtag.key]);
  assert.deepEqual(resolveExactBarcodeMatches("8997209183882",[charger,casing]).map(x=>x.key),[charger.key]);
});
test("unknown barcode never matches a substring, article lookup still works", () => {
  assert.equal(resolveExactBarcodeMatches("195950667288",[partial]).length,0);
  assert.equal(resolveExactBarcodeMatches("APPMWW73ID/A",[airtag,airpods])[0].key,airpods.key);
  assert.equal(resolveExactBarcodeMatches("000000000000",[airtag,casing]).length,0);
});
test("duplicate master codes are ambiguous even if stock only contains one product", () => {
  const identities=mergeScanIdentities([airtag,duplicate],[airtag]);
  assert.equal(resolveExactBarcodeMatches("195950667288",identities).length,2);
});
test("master identities take precedence over stale SOH values", () => {
  const identities=mergeScanIdentities([airtag],[{...airtag,barcodeValues:["OLD"]}]);
  assert.equal(resolveExactBarcodeMatches("OLD",identities).length,0);
  assert.equal(resolveExactBarcodeMatches("195950667288",identities)[0].key,airtag.key);
});
