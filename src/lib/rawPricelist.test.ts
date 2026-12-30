import {test} from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {inspectRawPricelist,looksLikeRawFirstSheet,buildRawDerivedBundle,RAW_MASTER_TABS,type RawMode} from "./rawPricelist";
import {QA_DEVICES,QA_ACCESSORIES,QA_QOALA,qaMaster} from "./qaDemo";
const dHeader=["Infinite Article","SAP Article","SAPDescription","Category","","Normal Price","Promotion Price","Diskon","Remarks"];
const aHeader=["Brand","SAP Article","Article Mapemall","SAP Description","Category","Reference SRP","Current SRP Cash","Repricing Cash","BR","Remarks"];
const first=(h:string[],rows:unknown[][])=>[["PT QA"],["Price List"],[],["Update"],h,...rows];
function file(a:unknown[][],b:unknown[][]){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(a),"RAW FIRST");XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(b),"WRONG SECOND");return XLSX.write(wb,{type:"array",bookType:"xlsx"}) as ArrayBuffer;}
const base={devices:QA_DEVICES,accessories:QA_ACCESSORIES,masterVas:[],qoalaTiers:QA_QOALA,bankPromos:[],bnplProviders:[],tradeInDevices:[],lobDevices:[],produkFokus:[]};
test("device multi-sheet ignores all data in second tab; preserves A1 coordinates and selects exact raw + master",()=>{
 const b=file(first(dHeader,[["","QA-IP18PM-BLK","iPhone 18 Pro Max 256GB Black","Apple Device - iPhone","",29999000,28999000]]),first(dHeader,[["","WRONG","iPhone Wrong","Apple Device - iPhone","",1,1]]));
 const p=inspectRawPricelist("store.xlsx",b,"DEVICES");
 assert.equal(p.sourceSheet,"RAW FIRST");assert.deepEqual(p.ignoredSheets,["WRONG SECOND"]);assert.equal(p.targetSheet,"PRICE LIST APPLE DEVICE");assert.equal(p.derivedSheet,"1. Master Devices");assert.equal(p.values[4][1],"SAP Article");assert.equal(p.values[2].every(x=>x===""),true);assert.equal(p.eligible.length,1);assert.equal(p.eligible[0].active,28999000);assert.ok(!JSON.stringify(p.values).includes("WRONG"));
 const master=[["MASTER"],["SKU / Article Code","Clean SKU / MPN","S/N / UPC","Kategori / LOB","Nama Produk Lengkap","Model Series","Kapasitas / Ukuran","Warna / Finish","Harga Normal (SRP)","Harga Jual Aktif"],["QA-IP18PM-BLK","QA-IP18PM-BLK","UPC1","iPhone","MASTER iPhone","iPhone 18","256GB","Black",29999000,28999000]];
 const result=buildRawDerivedBundle("DEVICES",master,p,base);
 assert.equal((result.bundle.devices as typeof QA_DEVICES).length,1);assert.equal((result.bundle.devices as typeof QA_DEVICES)[0].Model_Varian,"MASTER iPhone");assert.equal((result.bundle.devices as typeof QA_DEVICES)[0].Harga_SRP_Promo,28999000);assert.deepEqual(result.bundle.accessories,base.accessories);
 assert.throws(()=>buildRawDerivedBundle("DEVICES",[...master.slice(0,2),[...master[2].slice(0,9),1]],p,base),/belum cocok/);
 assert.throws(()=>buildRawDerivedBundle("DEVICES",[...master,["STALE"]],p,base),/luar RAW/);
});
test("ACC and VAS map fixed source/destination, hold duplicate SKU; VAS retains strict first-sheet semantics",()=>{
 const acc=first(aHeader,[["Apple","QA-ACC-USB","QA-ACC-USB","USB-C Adapter","Charger",499000,449000,449000],["Apple","DUP","DUP","A","Charger",100,100,100],["Apple","DUP","DUP","B","Charger",100,80,80]]);
 const vas=first(aHeader,[["INDOSAT","QA-PROVIDER-DEMO","QA-PROVIDER-DEMO","Paket Data Demo","Provider",150000,140000,140000]]);
 const p=inspectRawPricelist("acc.xlsx",file(acc,vas),"ACCESSORIES");assert.equal(p.eligible.length,1);assert.equal(p.held.length,2);assert.equal(p.targetSheet,"PRICE LIST ACCESSORIES");assert.equal(p.derivedSheet,"3. Master Accessories");
 const v=inspectRawPricelist("vas.xlsx",file(vas,acc),"MASTER_VAS");assert.equal(v.targetSheet,"PRICELIST VAS");assert.equal(v.derivedSheet,"12. Master VAS");
 assert.throws(()=>inspectRawPricelist("wrong.xlsx",file(acc,vas),"MASTER_VAS"),/VAS/);
 assert.throws(()=>inspectRawPricelist("bad.xlsx",file([["junk"]],vas),"MASTER_VAS"),/Header/);
 const clean=acc.slice(0,6);const shifted=inspectRawPricelist("shift.xlsx",file([[],...clean],clean),"ACCESSORIES");assert.equal(shifted.eligible.length,1);assert.equal(shifted.sourceSheets.length,2);
 const rows=[["MASTER"],["SKU / Article Code","S/N","Brand / Merek","Kategori Aksesoris","Nama Produk Lengkap","Kompatibilitas Device","Varian / Spesifikasi Singkat","Harga Normal (SRP)","Harga Jual Aktif"],["QA-ACC-USB","","Apple","Charger","Derived Adapter","Universal","20W",499000,449000],["DUP","","Apple","Charger","Held","Universal","",100,100]];
 const res=buildRawDerivedBundle("ACCESSORIES",rows,p,base);assert.equal((res.bundle.accessories as typeof QA_ACCESSORIES).length,1);assert.equal((res.bundle.accessories as typeof QA_ACCESSORIES)[0].Nama_Produk,"Derived Adapter");
 const vrows=[["MASTER"],["SKU / Article Code","Article Mapemall","Provider / Brand","Kategori VAS","Nama Layanan VAS","Tipe Layanan & Kuota","Durasi / Tenor Kontrak","Kompatibilitas Device","Harga Normal (SRP)","Harga Jual Aktif"],["QA-PROVIDER-DEMO","QA-PROVIDER-DEMO","Indosat IM3","Postpaid Telco Plan","Derived Service","Data","1 Bulan","Universal",150000,140000]];
 const vr=buildRawDerivedBundle("MASTER_VAS",vrows,v,base);assert.equal((vr.bundle.masterVas as any)[0].hargaJualAktif,140000);assert.equal((vr.bundle.qoalaTiers as any[]).length,0);
});

test("actual-format CRO header and compact 12-column VAS preserve imported values while aligning two empty columns",()=>{
 const cro=aHeader.slice();cro[4]="CRO";
 const a=inspectRawPricelist("acc.xlsx",file(first(cro,[["Apple","ACC","ACC","Adapter","Charger",1000,900,900]]),[["ignored"]]),"ACCESSORIES");
 assert.equal(a.values[4][4],"CRO");assert.equal(a.eligible[0].active,900);
 const short=["Brand","SAP Article","SAP Description","Reference SRP","Current SRP Cash","Repricing Cash","BR","Remarks","","Bundling Promo","BR","Remarks"];
 const v=inspectRawPricelist("vas.xlsx",file(first(short,[["INDOSAT","VAS1","Data Package",1000,900,900,"BR1","note","","", "", ""]]),[["ignored"]]),"MASTER_VAS");
 assert.equal(v.layoutAdjusted,true);assert.deepEqual(v.values[4].slice(0,10),["Brand","SAP Article","Article Mapemall","SAP Description","Category","Reference SRP","Current SRP Cash","Repricing Cash","BR","Remarks"]);
 assert.deepEqual(v.values[5].slice(0,10),["INDOSAT","VAS1","","Data Package","",1000,900,900,"BR1","note"]);assert.equal(v.eligible[0].active,900);
});


function multiFile(sheets:[string,unknown[][]][]){const wb=XLSX.utils.book_new();for(const [name,rows] of sheets)XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),name);return XLSX.write(wb,{type:"array",bookType:"xlsx"}) as ArrayBuffer;}
const accRow=(sku:string,price=900)=>["Brand",sku,sku,sku+" Adapter","Charger",1000,price,price,"",""];
test("ACC prioritizes PL Nasional even when Additional PL is first; keeps RAW A:J and merges future valid sheets",()=>{
 const nationalHeader=[...aHeader];nationalHeader[4]="CRO";nationalHeader[8]="BR/ Zoutn";
 const national=[["PT. MAP ZONA ADIPERKASA"],["Digimap/ Digiplus Price"],[],["Update 30 Desember"],nationalHeader,accRow("MAIN"),accRow("DUP")];
 const b=multiFile([["Additional PL",[["Additional Price List"],aHeader,accRow("ADD"),accRow("DUP")]],["New ACC",first(aHeader,[accRow("THIRD")])],["PL Nasional",national],["Notes",[["Info saja"]]]]);
 const p=inspectRawPricelist("acc.xlsx",b,"ACCESSORIES");
 assert.deepEqual(p.sourceSheets,["PL Nasional","New ACC","Additional PL"]);assert.deepEqual(p.ignoredSheets,["Notes"]);assert.equal(p.duplicateRows,1);
 assert.deepEqual(p.values.slice(0,5).map(r=>r.slice(0,10)),national.slice(0,5).map(r=>Array.from({length:10},(_,i)=>r[i]??"")));
 assert.deepEqual(p.eligible.map(x=>x.sku),["MAIN","DUP","THIRD","ADD"]);assert.deepEqual(p.eligible.map(x=>x.sourceSheet),["PL Nasional","PL Nasional","New ACC","Additional PL"]);
 assert.equal(p.values[4][1],"SAP Article");assert.equal(p.values[4][5],"Reference SRP");assert.equal(p.values[4][7],"Repricing Cash");assert.equal(p.values.length,9);assert.equal(p.eligible[0].sourceRow,6);
 // Both external REF_ACC!B:H and Master Accessories use these positions.
 for(const item of p.eligible){const raw=p.values[item.row-1];assert.equal(raw[1],item.sku);assert.equal(raw[7],item.active);assert.equal(raw[5],item.normal);}
});
test("ACC generic main sheet wins over Additional and National-only single sheet keeps national metadata",()=>{
 const main=first(aHeader,[accRow("MAIN")]);const p=inspectRawPricelist("acc.xlsx",multiFile([["Additional PL",first(aHeader,[accRow("ADD")])],["Sheet2",main]]),"ACCESSORIES");
 assert.deepEqual(p.sourceSheets,["Sheet2","Additional PL"]);assert.deepEqual(p.eligible.map(x=>x.sku),["MAIN","ADD"]);
 const single=inspectRawPricelist("acc.xlsx",multiFile([["PL Nasional",main]]),"ACCESSORIES");assert.equal(single.rowCount,6);assert.deepEqual(single.values[4],aHeader);assert.equal(single.eligible[0].active,900);
});
test("named PL Nasional cannot be skipped in favor of Additional if malformed, empty or wrong category",()=>{
 const add=first(aHeader,[accRow("ADD")]);
 for(const broken of [[],[["Wrong format"]],first(aHeader,[]),first(aHeader,[["INDOSAT","VAS","VAS","Paket", "Provider",1000,900,900]])]){
  assert.throws(()=>inspectRawPricelist("acc.xlsx",multiFile([["Additional PL",add],["PL Nasional",broken]]),"ACCESSORIES"),/PL Nasional/);
 }
});
test("ACC discovers second valid sheet after empty/notes, preserves fixed RAW columns even when additional columns move",()=>{
 const h=[aHeader[1],aHeader[3],aHeader[0],aHeader[5],aHeader[6],aHeader[7],aHeader[4],aHeader[2],aHeader[9]];
 const b=multiFile([["Information",[["Read only notes"]]],["Main PL",first(aHeader,[accRow("MAIN")])],["Additional PL",[h,["ADDITIONAL","35W Adapter","iBacks",1000,900,800,"Charger","ADDITIONAL","note"]]]]);
 assert.equal(looksLikeRawFirstSheet(b),true);
 const p=inspectRawPricelist("acc.xlsx",b,"ACCESSORIES");assert.deepEqual(p.sourceSheets,["Main PL","Additional PL"]);assert.deepEqual(p.ignoredSheets,["Information"]);assert.deepEqual(p.values[6].slice(0,10),["iBacks","ADDITIONAL","ADDITIONAL","35W Adapter","Charger",1000,900,800,"","note"]);assert.equal(p.eligible[1].active,800);
});
test("cross-tab conflicting SKU or unrecognized plausible price sheet prevents all RAW writes before preview",()=>{
 assert.throws(()=>inspectRawPricelist("acc.xlsx",multiFile([["Additional PL",first(aHeader,[accRow("DUP",900)])],["Main",first(aHeader,[accRow("DUP",800)])]]),"ACCESSORIES"),/DUP.*berbeda/);
 assert.throws(()=>inspectRawPricelist("acc.xlsx",multiFile([["Additional PL",[["SAP Article","Price"],["SKU",500]]],["Main",first(aHeader,[accRow("MAIN")])]]),"ACCESSORIES"),/Additional PL.*belum dikenali/);
 const p=inspectRawPricelist("acc.xlsx",multiFile([["Single",first(aHeader,[accRow("ONE")])]]),"ACCESSORIES");assert.equal(p.eligible.length,1);assert.deepEqual(p.sourceSheets,["Single"]);
});

 test("ACC ignores explicitly promotional-only tab without confusing promo price for official SRP",()=>{
 const p=inspectRawPricelist("acc.xlsx",multiFile([["Additional PL",[["Product Name","ARTIKEL","SRP Promo","Remarks","Periode"],["Promo Adapter","P",500,"Promo Pop Up","27 Desember"]]],["Main",first(aHeader,[accRow("MAIN")])]]),"ACCESSORIES");assert.deepEqual(p.ignoredSheets,["Additional PL"]);assert.deepEqual(p.eligible.map(e=>e.sku),["MAIN"]);
 });
