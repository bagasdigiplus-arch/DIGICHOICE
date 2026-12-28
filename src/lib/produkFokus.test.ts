import test from "node:test";
import assert from "node:assert/strict";
import {
  applyProdukFokusToAccessory,
  applyProdukFokusToDevice,
  isItemInProdukFokus,
  parseProdukFokusRows,
  parseVerifiedAccessoryBrandRows,
} from "./produkFokus";

test("parseProdukFokusRows extracts curated brands/SKUs and ignores title/section headers including 13. Produk Best Seller", () => {
  const rows = [
    ["13. Produk Best Seller"],
    ["PRODUK BEST SELLER"],
    ["Produk Best Seller adalah Best Seller"],
    ["PRODUK FOKUS"],
    ["Produk Fokus adalah Best Seller"],
    ["Accessories"],
    ["Raptic"],
    ["Arc Pulse"],
    ["Satechi"],
    ["Spigen"],
    ["UAG"],
    ["CASETiFY"],
    ["Mutural"],
    ["UNIQ-OPTIX-01"],
  ];

  const parsed = parseProdukFokusRows(rows);
  assert.deepEqual(parsed, [
    "Raptic",
    "Arc Pulse",
    "Satechi",
    "Spigen",
    "UAG",
    "CASETiFY",
    "Mutural",
    "UNIQ-OPTIX-01",
  ]);
});

test("isItemInProdukFokus matches exclusively by SKU, Brand, or whole-word Product Name", () => {
  const fokus = ["Raptic", "Arc Pulse", "Spigen", "UAG", "SKU-SPECIAL-99"];

  assert.equal(
    isItemInProdukFokus(
      { SAP_Article: "CASE-01", Merek: "Spigen", Nama_Produk: "Spigen Ultra Hybrid" },
      fokus
    ),
    true
  );
  assert.equal(
    isItemInProdukFokus(
      { SAP_Article: "ARC-01", Merek: "Arc", Nama_Produk: "Arc Pulse Aluminum iPhone 17 Pro" },
      fokus
    ),
    true
  );
  assert.equal(
    isItemInProdukFokus(
      { SAP_Article: "sku-special-99", Merek: "Other", Nama_Produk: "Special Lens" },
      fokus
    ),
    true
  );

  // Non-fokus brands like Apple or PanzerGlass must NOT match even if previously hardcoded
  assert.equal(
    isItemInProdukFokus(
      { SAP_Article: "APPMHJE3ZA/A", Merek: "Apple Original", Nama_Produk: "Apple 20W USB-C Adapter" },
      fokus
    ),
    false
  );
  // Word boundary safety: "UAG" must not match "LANGUAGE"
  assert.equal(
    isItemInProdukFokus(
      { SAP_Article: "MISC-1", Merek: "Generic", Nama_Produk: "Multi Language Manual Kit" },
      fokus
    ),
    false
  );
});

test("applyProdukFokusToAccessory & Device clear static hardcoded BEST SELLER labels when not in Produk Fokus", () => {
  const fokus = ["CASETiFY"];
  const clearedAcc = applyProdukFokusToAccessory(
    {
      SAP_Article: "ZAGG-1",
      Merek: "ZAGG",
      Nama_Produk: "ZAGG Crystal Palace",
      Label_Best_Seller: "BEST SELLER",
      isBestSeller: true,
    },
    fokus
  );
  assert.equal(clearedAcc.Label_Best_Seller, "Regular");
  assert.equal(clearedAcc.isBestSeller, false);

  const markedDev = applyProdukFokusToDevice(
    { SAP_Article: "IP17P-256", Model_Varian: "iPhone 17 Pro 256GB" },
    ["IP17P-256"]
  );
  assert.equal(markedDev.isBestSeller, true);
  assert.equal(markedDev.Label_Best_Seller, "BEST SELLER");
});


test("real numbered accessory list is brand-only, handles exact aliases and ignores the instruction",()=>{
  const rows=[["","PRODUK BEST SELLER"],["","Produk Best Seller menjadi produk fokus untuk dijual"],[],["No","Accessories"],["1","Apple"],["2","Nillkin"],["3","Zaag"],["4","Katespade"],["5","Mutuall"],["6","Mutural"]];
  const entries=parseVerifiedAccessoryBrandRows(rows)!;
  assert.deepEqual(entries,["ACCESSORY_BRAND:Apple","ACCESSORY_BRAND:Nillkin","ACCESSORY_BRAND:Zaag","ACCESSORY_BRAND:Katespade","ACCESSORY_BRAND:Mutuall"]);
  assert.deepEqual(parseProdukFokusRows(rows),entries);
  for(const brand of ["APPLE","Nilkin","ZAGG","Kate Spade","MUTURAL","MUTUALL"])
    assert.equal(applyProdukFokusToAccessory({Merek:brand,Nama_Produk:"Plain SKU"},entries).isBestSeller,true);
  for(const brand of ["UNIQ","Apple Care Plus","AULUMU","ELAGO","OTTERBOX","Unknown"])
    assert.equal(applyProdukFokusToAccessory({Merek:brand,Nama_Produk:"Case for Apple iPhone / ZAGG"},entries).isBestSeller,false);
  assert.equal(applyProdukFokusToDevice({Merek:"APPLE",Nama_Produk:"Apple iPhone"},entries).isBestSeller,false);
  assert.equal(applyProdukFokusToAccessory({Merek:"ZAGG",Nama_Produk:"Generic"},["Zaag"]).isBestSeller,true);
  assert.equal(applyProdukFokusToAccessory({Merek:"UNIQ",Nama_Produk:"For Apple"},["Apple"]).isBestSeller,false);
  assert.deepEqual(parseVerifiedAccessoryBrandRows([["No","Accessories"]]),[]);
  assert.equal(parseVerifiedAccessoryBrandRows([["No","Accessories"],["not-number","Apple"]]),null);
  assert.equal(parseVerifiedAccessoryBrandRows([["SKU","Price"],["Apple","200"]]),null);
});
