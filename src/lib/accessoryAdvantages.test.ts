import assert from "node:assert/strict";
import { test } from "node:test";
import source from "../data/accessoryAdvantages.json";
import { makeAccessoryAdvantagesLookup, normalizeBenefitPoints, validateAdvantageRows } from "./accessoryAdvantages";

test("valid real master snapshot and no omitted data",()=>{
 const parsed=validateAdvantageRows(source);
 assert.ok(parsed); assert.equal(parsed.length,512);
 for(const row of parsed) assert.ok(normalizeBenefitPoints(row[4],row[5]).length>0);
});
test("benefits preserve decimal, qualifiers, and a multi-device list",()=>{
 const bullet=normalizeBenefitPoints("Dock 3-in-1 (Qi2.2 25W) untuk iPhone, Apple Watch, dan AirPods, serta proteksi panas.", "Qi2.2");
 assert.deepEqual(bullet,["Dock 3-in-1 (Qi2.2 25W) untuk iPhone, Apple Watch, dan AirPods","Proteksi panas"]);
});
const lookup=makeAccessoryAdvantagesLookup(validateAdvantageRows(source)!);
test("same brand/category, explicit specific series, case-insensitive",()=>{
 const match=lookup({brand:"Anker",category:"Power & Cable",name:"ANKER ZOLO CHARGER 30W PD BLACK"});
 assert.equal(match?.level,"series"); assert.match(match!.label,/Zolo/i);
});
test("skips unknown brand and does not cross categories",()=>{
 assert.equal(lookup({brand:"MUKLAY",category:"Charger",name:"Anker Zolo Charger"}),null);
 assert.equal(lookup({brand:"A.ELEMENTS",category:"Speaker",name:"Mag Model A"}),null);
});
test("unmatched variant gets explicitly category-level reference, not a different variant",()=>{
 const match=lookup({brand:"ANKER",category:"Charger",name:"Unknown Model"});
 assert.equal(match?.level,"category");
 assert.notEqual(match?.label,"Anker Nano Series");
});
test("Apple AirPods 4 explicit ANC series not silently assigned to unspecified SKU",()=>{
 assert.equal(lookup({brand:"APPLE",category:"Earphone",name:"AirPods 4 with ANC"} )?.level,"series");
 assert.notEqual(lookup({brand:"APPLE",category:"Earphone",name:"AirPods 4"})?.level,"series");
});
test("malformed dynamic payload is rejected",()=>{
 assert.equal(validateAdvantageRows([["x"]]),null);
 assert.equal(validateAdvantageRows([]),null);
});

import fs from "node:fs";
import vm from "node:vm";
test("Apps Script uses only configured exact tab, refuses unauthenticated request and is read-only",()=>{
 const headers=["No","Brand","Tipe Aksesoris","Keunggulan Utama (Official Website)","Teknologi / Seri Andalan","Website Resmi","Tipe Grup","Seri / Varian Kunci"];
 const data=["1","Anker","Zolo Charger","Charger ringkas","GaN","https://example.test","Charger","Zolo"];
 let opened=0, reads=0, sourceId="source", sheetId=1525250123;
 const ctx=vm.createContext({
   console,
   PropertiesService:{getScriptProperties:()=>({getProperty:(k:string)=>({SYNC_SECRET:"qa-token",DC_RAW_CATALOG_SPREADSHEET_ID:sourceId,DC_OPS_SPREADSHEET_ID:"ops"}[k])})},
   SpreadsheetApp:{openById:(id:string)=>{
     opened++; assert.equal(id,"source");
     return {getSheetByName:(name:string)=>{
       assert.equal(name,"14. Keunggulan Brand Aksesoris");
       return {getSheetId:()=>sheetId,getLastRow:()=>2,getLastColumn:()=>8,getRange:(r:number,c:number,h:number,w:number)=>{
         assert.deepEqual([r,c,h,w],[1,1,2,8]); reads++; return {getDisplayValues:()=>[headers.slice(),data.slice()]};
       }};
     }};
   }},
   LockService:{getScriptLock:()=>({})},
   ContentService:{MimeType:{JSON:"JSON"},createTextOutput:(v:string)=>({setMimeType:()=>({json:v})})},
 });
 vm.runInContext(fs.readFileSync("google-apps-script/Code.gs","utf8"),ctx);
 const call=(secret:string)=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({action:"getAccessoryAdvantages",secret,workbook:"not-authorized"})}}).json);
 assert.equal(call("").code,"UNAUTHORIZED");assert.equal(opened,0);
 assert.deepEqual(call("qa-token"),{ok:true,rows:[["Anker","Charger","Zolo Charger","Zolo","Charger ringkas","GaN"]]});
 assert.equal(opened,1);assert.equal(reads,1);
 sourceId="ops";
 assert.equal(call("qa-token").code,"RAW_CATALOG_REQUIRED");assert.equal(opened,1);
 sourceId="source";sheetId=999;
 assert.equal(call("qa-token").code,"TAB_NOT_FOUND");assert.equal(reads,1);
});

test("requested Ibacks narration becomes exactly three brief bullets",()=>{
 assert.deepEqual(normalizeBenefitPoints("Casing magnetik bening kristal dan hybrid shockproof yang presisi untuk perangkat Apple dengan aktivasi garansi resmi online.","Mark 3 Crystal / Z1 MagSafe"),["Casing magnetik kristal","Hybrid shockproof yang presisi","Aktivasi garansi resmi online"]);
});
test("source-authored line breaks and numbered bullets remain separate",()=>{
 const rows=validateAdvantageRows([["A","Charger","Charger","","1. Desain ringkas\n2. Daya 30W\n3. Proteksi panas","GaN"]])!;
 assert.deepEqual(normalizeBenefitPoints(rows[0][4],rows[0][5]),["Desain ringkas","Daya 30W","Proteksi panas"]);
});

test("all major accessory classes resolve without confusing audio with its case",()=>{
 const cases=[
  ["ANKER","Power & Cable","ANKER POWERLINEIII USB-C TO USB-C CABLE","series"],
  ["SONY","Audio","SONY WIRELESS HEADPHONES WH-CH520","series"],
  ["PHILIPS","Audio","PHILIPS TRUE WIRELESS HEADPHONES TAT1300","series"],
  ["AULUMU","Audio","AULUMU AIRPODS PRO CASE","category"],
  ["QCY","Audio","QCY MELOBUDS NEO T31","series"],
  ["ELAGO","Audio","ELAGO AIRPODS PRO EARBUDS HOOK COVER","series"],
  ["STM","Aksesoris","STM MAGADAPTER","series"],
  ["QCY","Audio","QCY H3 WIRELESS HEADPHONES","series"],
  ["ANKER","Power & Cable","ANKER POWERWAVE WIRELESS CHARGER STAND","category"],
  ["UNIQ","Casing & Protection","CASESTUDI ROVER CASE",null],
 ] as const;
 for(const [brand,category,name,level] of cases) assert.equal(lookup({brand,category,name})?.level??null,level,brand+" "+name);
 assert.doesNotMatch(lookup({brand:"QCY",category:"Audio",name:"QCY MELOBUDS NEO T31"})?.points.join(" ")||"", /\bANC\b/i);
});
