import test from "node:test";
import assert from "node:assert/strict";
import { compareMasterAccessorySelections, compareMasterDeviceSelections } from "./deviceSorting";
import { normalizeDevicesForCascade, getCascadingDeviceTypes } from "./deviceCatalogRules";
import { normalizeAccessoriesForCascade, getCascadingProducts } from "./essentialBundling";

function shuffled<T>(items:T[],seed:number):T[]{
  let state=seed;const out=[...items];
  for(let i=out.length-1;i>0;i--){state=(state*1664525+1013904223)>>>0;const j=state%(i+1);[out[i],out[j]]=[out[j],out[i]];}
  return out;
}
const cases=[
 ["iPhone",["iPhone Duo","iPhone 18 Pro Max","iPhone 18","iPhone 17","iPhone 16","iPhone 15","iPhone 14","iPhone 13"]],
 ["iPad",["iPad Pro 13 M5","iPad Air 11 M3","iPad Pro 11 M4","iPad Air 11 M2","iPad Air 10.9 M1"]],
 ["MacBook",["MacBook Pro 16 M5","MacBook Air 15 M4","MacBook Air 13 M3","MacBook Air 13 M2","MacBook Air 13 M1"]],
 ["Apple Watch",["Apple Watch Ultra 4","Apple Watch Series 12","Apple Watch Ultra 3","Apple Watch Series 11","Apple Watch SE 3","Apple Watch Series 10"]],
 ["AirPods",["AirPods Pro 3","AirPods 5","AirPods 4","AirPods Pro 2","AirPods 3","AirPods 2"]]
] as const;
for(const [lob,names] of cases){
  test(`${lob} picker and cascade are stable for 40 shuffled sources`,()=>{
    const rows=names.map((Model_Varian,i)=>({SAP_Article:"sku"+i,Device_ID:"dev"+i,Kategori:lob,Model_Varian,Harga_SRP_Promo:1000}));
    for(let seed=1;seed<=40;seed++){
      const mixed=shuffled(rows,seed);
      assert.deepEqual([...mixed].sort(compareMasterDeviceSelections).map(r=>r.Model_Varian),names);
      const cascade=normalizeDevicesForCascade(mixed);
      // Group label normalization is independent; compare the ordered product identities.
      const groups=getCascadingDeviceTypes(cascade,lob);
      const rank=groups.map(name=>cascade.find(d=>d.deviceType===name)?.sku);
      assert.deepEqual(rank,rows.map(r=>r.SAP_Article));
    }
  });
}
test("explicit release dates override chip ranking for non-phone device family",()=>{
  const rows=[
    {Kategori:"iPad",Model_Varian:"iPad Pro M1",Tahun_Rilis:"2021"},
    {Kategori:"iPad",Model_Varian:"iPad (A16)",Tahun_Rilis:"2025"},
  ];
  assert.equal(rows.sort(compareMasterDeviceSelections)[0].Model_Varian,"iPad (A16)");
});
test("accessories: metadata first, explicit compatibility then natural names/SKU; unknown wattage is not release",()=>{
  const rows=[
    {Nama_Produk:"Z Charger 100W",SAP_Article:"a"},
    {Nama_Produk:"A Charger 20W",SAP_Article:"b"},
    {Nama_Produk:"Case iPhone 13",SAP_Article:"c"},
    {Nama_Produk:"Case IP18 Pro",SAP_Article:"d"},
    {Nama_Produk:"Case IP Duo",SAP_Article:"e"},
    {Nama_Produk:"Adapter",SAP_Article:"f",Release_Date:"2026-11-03"},
    {Nama_Produk:"Case IP18 Pro",SAP_Article:"g"},
  ].map(a=>({...a,Harga_Promo:1000,Merek:"Brand",Kategori_Aksesoris:"Accessories"}));
  const expected=["f","e","d","g","c","b","a"];
  for(let seed=1;seed<=40;seed++){
    const mixed=shuffled(rows,seed);
    assert.deepEqual([...mixed].sort(compareMasterAccessorySelections).map(a=>a.SAP_Article),expected);
    assert.deepEqual(getCascadingProducts(normalizeAccessoriesForCascade(mixed),"","").map(a=>a.sku),expected);
  }
});
test("undated accessories with explicit iPad, Watch and AirPods compatibility sort within their families",()=>{
  const items=[
    "iPad Pro M2 case","iPad Pro M5 case","Apple Watch Series 10 strap","Apple Watch Series 12 strap",
    "AirPods 3 case","AirPods 4 case","AirPods Pro 3 case",
  ].map((Nama_Produk,i)=>({Nama_Produk,SAP_Article:"sku"+i,Harga_Promo:1000}));
  assert.deepEqual(shuffled(items,12).sort(compareMasterAccessorySelections).map(a=>a.SAP_Article),
  ["sku1","sku0","sku3","sku2","sku6","sku5","sku4"]);
});

test("known generation outranks contradictory legacy date and missing date",()=>{
  const mac=[
    {Kategori:"MacBook",Model_Varian:"MBA 13.3 SPG/8C CPU/7C GPU/8GB/256GB-IND",Tahun_Rilis:"2022 / Legacy"},
    {Kategori:"MacBook",Model_Varian:"MBN 13 SLV/8GB/256GB-IND",Tahun_Rilis:"2022 / Legacy"},
    {Kategori:"MacBook",Model_Varian:"MBA 13 M4",Tahun_Rilis:"2025"},
    {Kategori:"MacBook",Model_Varian:"MBP 16 M5"},
  ];
  assert.deepEqual([...mac].sort(compareMasterDeviceSelections).map(d=>d.Model_Varian),[mac[3],mac[1],mac[2],mac[0]].map(d=>d.Model_Varian));
  const phones=["IPHONE 13 128GB BLACK","IP18 PRO MAX","IPHONE DUO 256GB STAR WHITE"].map(Model_Varian=>({Kategori:"iPhone",Model_Varian}));
  assert.deepEqual(phones.sort(compareMasterDeviceSelections).map(d=>d.Model_Varian),["IPHONE DUO 256GB STAR WHITE","IP18 PRO MAX","IPHONE 13 128GB BLACK"]);
});

test("actual Master iPad mini 8 remains distinct and precedes mini 7 despite placeholder date",()=>{
  const items=[
    {Kategori:"iPad",Model_Varian:"iPad mini 7 Wi-Fi 128GB - Space Grey",Tahun_Rilis:"2024",SAP_Article:"MINI7",Harga_SRP_Promo:1000},
    {Kategori:"iPad",Model_Varian:"IPAD MINI 8 WIFI 128GB MIDNIGHT",Tahun_Rilis:"2022 / Legacy",SAP_Article:"MINI8",Harga_SRP_Promo:1000},
  ];
  assert.equal([...items].sort(compareMasterDeviceSelections)[0].SAP_Article,"MINI8");
  assert.deepEqual(getCascadingDeviceTypes(normalizeDevicesForCascade(items),"iPad"),["iPad mini (Gen 8)","iPad mini (Gen 7)"]);
});
