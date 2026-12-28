import assert from "node:assert/strict";
import { test } from "node:test";
import source from "../data/accessoryAdvantages.json";
import { makeAccessoryAdvantagesLookup, normalizeBenefitPoints, validateAdvantageRows } from "./accessoryAdvantages";

test("valid real master snapshot and no omitted data",()=>{
 const parsed=validateAdvantageRows(source);
 assert.ok(parsed); assert.equal(parsed.length,1298);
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
 const plain=lookup({brand:"APPLE",category:"Earphone",name:"AirPods 4"});
 assert.equal(plain?.label,"AirPods 4 (varian ANC belum dipastikan)");
 assert.doesNotMatch(plain!.points.join(" "),/Active Noise Cancellation kelas industri|ANC aktif/i);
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

test("abbreviated master models map to exact official series, not neighboring models",()=>{
 const variants=[
 ["Ibacks","Charger","Voltix 35 watt 2 Usb C+A Port white","Voltix 35W"],
 ["Ibacks","Charger","65 watt 3 Usb Port Dual C USB A white","Voltix 65W"],
 ["Ibacks","Power & Cable","Helios travel charger fast charging 30W","Helios 30W"],
 ["Ibacks","Case","IP17 Mark3 Stand Frame Crystal","Mark 3 Stand Frame"],
 ["Ibacks","Case","IP16 mark 3 Crystal magnetic","Mark 3 Crystal"],
 ["MUTURAL","Case","IP18 PRO ICE MGSF CLEAR","Ice MagSafe"],
 ["MUTUALL","Case","IP18 PRO PURE MGSF PUR","Pure MagSafe"],
 ["APPLE","Band","APPLE WATCH 46 NAVY MG ML-FAE","Magnetic Link"],
 ["APPLE","Band","APPLE WATCH 46 CARGO KHAKI NSB M/L-FAE","Nike Sport Band"],
 ["APPLE","Band","APPLE WATCH 49 BLACK NATURAL TI OB-FAE","Ocean Band"],
 ["SONY","Earphone","TRULY WIRELESS WFC510 BLACK","WF-C510"],
 ["JBL","Charger","JBL CHARGE 6 BLKO","Charge 6"],
 ["TORRAS","Case","IP18 Pro Q3air Black","Q3 Air"],
 ["UNIQ","Watch Band","REVIXEVO AWSTRAP 49/45/44/42 OR/WH","Revix Evo"]
 ];
 for (const [brand,category,name,label] of variants) assert.equal(lookup({brand,category,name})?.label,label,name);
 assert.equal(lookup({brand:"MUTUALL",category:"Case",name:"IP16 ICE NON MGSF CLEAR"})?.level,"category");
 assert.equal(lookup({brand:"IBACKS",category:"Case",name:"IP16 PRO PRESIDIO PERFECT CLEAR GRIP"}),null);
 assert.doesNotMatch(lookup({brand:"IBACKS",category:"Case",name:"IP16 Mark 3 Crystal magnetic"})!.points.join(" "),/stand|penyangga/i);
 assert.doesNotMatch(lookup({brand:"SONY",category:"Earphone",name:"TRULY WIRELESS WFC510 BLACK"})!.points.join(" "),/ANC|noise cancel/i);
});
test("additional family aliases preserve exact model distinctions",()=>{
 const cases=[
 ["UNIQ","Case","UNIQ IP Duo Velix CLR","Velix Duo"],
 ["UNIQ","Case","UNIQ IP Duo Elix BLK","Elix Duo"],
 ["UNIQ","Back Screen","UNIQ COVEX IP DUO TG PRIV","Covex Privacy"],
 ["UNIQ","Back Screen","UNIQ COVEX IP DUO TG CLR","Covex Clear"],
 ["MICROPACK","Power & Cable","ADAPTER DUAL PORTS 65W GAN ESSENCE TI","Essence 65W"],
 ["JBL","Earphone","JBL WBUDS BEG","Wave Buds"],
 ["APPLE","Casing & Protection","IPHONE 18 PRO TE CASE BURGUNDY","TechWoven Case"]
 ];
 for(const [brand,category,name,label] of cases)assert.equal(lookup({brand,category,name})?.label,label,name);
 assert.doesNotMatch(lookup({brand:"JBL",category:"Earphone",name:"JBL WBUDS BEG"})!.points.join(" "),/ANC|noise cancelling/i);
});
test("official model references added for broader catalog",()=>{
 const cases=[
 ["CASESTUDI","Case","IP18 ProMax ROVER BLK","Rover"],
 ["ITSKIN","Case","IPAD AIR 13 1ST GEN 24 HYBR R SOL FOL","Hybrid R Solid Folio"],
 ["MONOCOZZI","Casing & Protection","IP17 Pro Lucid Magcase Lens Stand - Cha","Lucid Lens Stand"],
 ["DIVOOM","Speaker","TIIVOO-2 PINK","Tiivoo-2"],
 ["AULUMU","Case","AUM A17 AF IP17 Pro","A17 Aramid Fiber"],
 ["AULUMU","Case","AUM A17 RG IP 17 Pro","A17 Rugged Outdoor"],
 ["SUDIO","Audio","Sudio K2 Pro Wireless Headphone - Black","K2 Pro"],
 ["SUDIO","Audio","Sudio K2 Wireless Headphone - White","K2"],
 ["Baseus","Headphone","INSPIRE XH1 COSBLACK","Inspire XH1"]
 ];
 for(const [brand,category,name,label] of cases)assert.equal(lookup({brand,category,name})?.label,label,name);
 assert.doesNotMatch(lookup({brand:"AULUMU",category:"Case",name:"AUM A17 AF IP17 Pro"})!.points.join(" "),/silikon/i);
});
test("legacy AppleCare Protection Plan is not mixed up with accidental-damage coverage",()=>{
 const legacy=lookup({brand:"Apple Care Plus",category:"Proteksi",name:"APP FOR 13-INCH MACBOOK PRO M2-RSAE"});
 assert.equal(legacy?.level,"category");
 assert.match(legacy!.label,/Protection Plan Mac/);
 assert.doesNotMatch(legacy!.points.join(" "),/biaya layanan per kejadian|kerusakan tak disengaja/i);
});
test("power and connector model aliases retain exact wattage, distinguish suffixes",()=>{
 const cases=[
 ["Belkin","Power & Cable","4-Port GaN Charger 108W","BoostCharge Pro 108W"],
 ["Ugreen","Charger","NEXODE GAN 65W GRAY","Nexode GaN 65W"],
 ["AUKEY","Power & Cable","PA-C1 30W WALL CHARGER USB-C GRAY","PA-C1"],
 ["AUKEY","Powerbank","AUKEY PB-MS07 5000mAh Qi2 MINT BLUE","PB-MS07"],
 ["A.ELEMENTS","Connector","ADAM ELEMENTS MAG 360 QI2 3IN1 GY","Mag 360 Qi2"],
 ["A.ELEMENTS","Power & Cable","CABLE MAGNETIC 100W ILNIO C100 BK","iLinio C100"],
 ["A.ELEMENTS","IOT","TRACKER CARD AVISTAR C02 BLACK","Avistar C02"]
 ];
 for(const [brand,category,name,label] of cases)assert.equal(lookup({brand,category,name})?.label,label,name);
 assert.notEqual(lookup({brand:"AUKEY",category:"Powerbank",name:"PB-MS07A 5000mAh Qi2 CCC GOLD"})?.label,"PB-MS07");
});
test("Apple common vs variant-specific audio and legacy band",()=>{
 assert.equal(lookup({brand:"APPLE",category:"Audio",name:"AIRPODS 5 (WC)"})?.label,"AirPods 5 Wireless Charging");
 assert.equal(lookup({brand:"APPLE",category:"Audio",name:"AIRPODS 5"})?.label,"AirPods 5 USB-C");
 assert.equal(lookup({brand:"APPLE",category:"Band",name:"WATCH 40MM FRST GRN MOD BCKL S-FAE"})?.label,"Legacy Leather Modern Buckle");
 assert.equal(lookup({brand:"APPLE",category:"Power & Cable",name:"APPLE WATCH MAG FAST CHARGER USBC 1M-AME"})?.label,"Apple Watch Magnetic Fast Charger");
});
test("specific accessories across abbreviated master names and explicit cross-brand conflicts",()=>{
 const cases=[
 ["MICROPACK","Watch Band","STRAP WATCH MAG REVERSIB MWS 03 BK","MWS-03"],
 ["MICROPACK","Powerbank","MOK PB WL MAG 1035 10K mAh 35W 3IN1 BK","WPB-1035"],
 ["UNIQ","Back Screen","IP18 P/PM OPTIX LENPRT IRI","Optix AluGuard iPhone 18"],
 ["UNIQ","Case","CYPRUS RE 14 SKY BLUE","Cyprus Ridge Edition"],
 ["UNIQ","Sleeve","VERO MACBOOK NEO - TINTED CITRUS","Vero MacBook Neo"],
 ["PHILIPS","Audio","HEADPHONE BLUETOOTH TAH5209BK","TAH5209"],
 ["PHILIPS","Earphone","TRULY WIRELESS TAT3559WT","TAT3559"],
 ["MONOCOZZI","Connector","USB-C To USB-C 40gbps 240W - Charcoal","Essentials 240W 40Gbps"],
 ["CASESTUDI","Casing & Protection","CaseStudi AirPodsPro 2 Wtrproof Black","Waterproof AirPods Pro"]
 ];
 for(const [brand,category,name,label] of cases)assert.equal(lookup({brand,category,name})?.label,label,name);
 for (const brand of ["ARC Pulse","Ibacks","MACHINO","PHILIPS"])assert.equal(lookup({brand,category:"Case",name:"IP16 PRO PRESIDIO PERFECT CLEAR GRIP"}),null);
 assert.equal(lookup({brand:"MONOCOZZI",category:"Power & Cable",name:"MICROPACK WALL CHARGER 2 PORTS 33W GaN"}),null);
});
test("Sony master article resolves explicit manufacturer model, without fuzzy matching",()=>{
 const a=lookup({brand:"SONY",category:"Power & Cable",name:"TWS NOISE CANCELLING NIRKABEL BLACK",sku:"SNYWF1000XM5/B"});
 assert.equal(a?.label,"WF-1000XM5");
 assert.equal(lookup({brand:"SONY",category:"Audio",name:"Wireless Headphones Black",sku:"SNYWHCH720N/B-D"})?.label,"WH-CH720N");
 assert.equal(lookup({brand:"SONY",category:"Audio",name:"Sony Portable Bluetooth Speaker Gray",sku:"SNYSRSXB100/H"})?.label,"SRS-XB100");
 assert.notEqual(lookup({brand:"SONY",category:"Power & Cable",name:"TWS NOISE CANCELLING NIRKABEL BLACK",sku:"SNYWF1000XM5NOTREAL"})?.label,"WF-1000XM5");
 assert.equal(lookup({brand:"SONY",category:"Audio",name:"WH-1000XM5 Wireless Headphones",sku:"SNYWH1000XM4CB"}),null);
 assert.notEqual(lookup({brand:"PHILIPS",category:"Audio",name:"Wireless Headphones Black",sku:"SNYWHCH720N/B"})?.label,"WH-CH720N");
});
test("manufacturer model SKU crosswalk and related product variants",()=>{
 assert.equal(lookup({brand:"RIVACASE",category:"Casing & Protection",name:"SLEEVE FOR LAPTOP 13.3 INCH - BK",sku:"RIV4260403572252"})?.label,"Suzuka 7703");
 assert.equal(lookup({brand:"RIVACASE",category:"Casing & Protection",name:"SLEEVE FOR LAPTOP 13.3-14 INCH/12 - BK",sku:"RIV4260403575208"})?.label,"Suzuka 7704");
 assert.equal(lookup({brand:"UAG",category:"Case",name:"IP18/17 Pro Plasma XTE360 BK/OR"})?.label,"Plasma XTE 360");
 assert.equal(lookup({brand:"PANZERGLASS",category:"Front screen",name:"IP18 Pro Fender Burgundy"})?.label,"Fender");
 assert.equal(lookup({brand:"AULUMU",category:"Audio",name:"AUM A39 AirPods 3 Black"}),null);
 assert.equal(lookup({brand:"AULUMU",category:"Powerbank",name:"AUM M10 3in1 Gray"})?.label,"M10");
 assert.notEqual(lookup({brand:"ITSKIN",category:"Case",name:"IP14 PROMAX HYB CLR BK TRSP"})?.label,"Hybrid R Clear MagSafe");
});
test("verified new SKU families and storage variants stay distinct",()=>{
 assert.equal(lookup({brand:"PAPERLIKE",category:"Screen Protector",name:"PLK SCREEN PROT IPAD PRO 11 CL",sku:"PKEPL3SS-11-24"})?.label,"Paperlike 3 Single Sheet");
 assert.notEqual(lookup({brand:"PAPERLIKE",category:"Screen Protector",name:"PLK SCREEN PROT IPAD PRO 11 CL",sku:"PKEPL2SS-11-24"})?.label,"Paperlike 3 Single Sheet");
 assert.equal(lookup({brand:"SANDISK",category:"Memory",name:"Creator Phone SSD MagSafe 1000MB/s 1TB"})?.label,"Creator Phone SSD");
 assert.equal(lookup({brand:"SANDISK",category:"Memory",name:"Phone SSD MagSafe 1000MB/s 1TB Black"})?.label,"Phone SSD MagSafe");
 assert.equal(lookup({brand:"Belkin",category:"Connector",name:"PVC C-C 60W 1M BK",sku:"LKNCABO03BT1MBK"})?.label,"BoostCharge USB-C CAB003");
 assert.equal(lookup({brand:"Belkin",category:"Power & Cable",name:"POWERBANK 10K MAH BLUE",sku:"LKNBPB011BTBL"})?.label,"BoostCharge Power Bank 10K BPB011");
 assert.equal(lookup({brand:"KORA",category:"Front screen",name:"Kora for iPhone 15 Plus",sku:"KOATGF-IP15PL"})?.label,"Tempered Glass Full Clear iPhone 15 series");
 assert.equal(lookup({brand:"SPECK",category:"Case",name:"SEK150224-9992"})?.label,"SmartShell MacBook Pro 13 M2 150224");
});
test("Micropack and Philips model code crosswalk requires compatible product name",()=>{
 assert.equal(lookup({brand:"MICROPACK",category:"Case",name:"MOK STYLUS PEN - WHITE",sku:"MOKMSP-T01-WH"})?.label,"MSP-T01");
 assert.equal(lookup({brand:"MICROPACK",category:"Power & Cable",name:"WALL CHARGER DUAL PORTS P65",sku:"MOKMWC-265PD-BK"})?.label,"MWC-265PD");
 assert.notEqual(lookup({brand:"MICROPACK",category:"Power & Cable",name:"POWER BANK 10000MAH",sku:"MOKMWC-265PD-BK"})?.label,"MWC-265PD");
 assert.equal(lookup({brand:"PHILIPS",category:"Audio",name:"True Wireless Headphones Blue",sku:"PHITAT1207BL-D"})?.label,"TAT1207");
 assert.equal(lookup({brand:"PHILIPS",category:"Audio",name:"USB-C Connection Earphone In Ear White",sku:"PHITAE1018WT"})?.label,"TAE1018");
 assert.equal(lookup({brand:"VENTION",category:"Connector",name:"Cotton Braided C to C 0.5m Gray",sku:"VNTTAAHD"})?.label,"TAA USB-C 3.1");
});
test("UNIQ lens variant and identical cross-brand article conflict are isolated",()=>{
 assert.equal(lookup({brand:"UNIQ",category:"Case",name:"OPTIX IPH16PRO/MAX CAMERA LENS BLK",sku:"UNQ8886463690345"})?.label,"Optix AluGuard iPhone 16 Pro Family");
 assert.equal(lookup({brand:"UNIQ",category:"Case",name:"CTU APP 3 GUARDIAN BLACK",sku:"UNQ4895264402143"}),null);
 assert.equal(lookup({brand:"CASESTUDI",category:"Case",name:"CTU APP 3 CAT PAW",sku:"CTU4895264402136"})?.label,"Cast Paws AirPods Pro 3");
});
test("ESR recall match is precise and never creates a sales benefit for model 2G505",()=>{
 assert.equal(lookup({brand:"ESR",category:"Power & Cable",name:"Powerbank Mini Magsafe 10000mah Kstd BL",sku:"ESRPB10BK2G505"}),null);
 assert.notEqual(lookup({brand:"ESR",category:"Power & Cable",name:"Powerbank Mini Magsafe 10000mah Black",sku:"ESR10KBK2G505A"}),null);
 assert.equal(lookup({brand:"ESR",category:"Case",name:"IP18 PRO SET CLEAR",sku:"ESR1A00400101"})?.label,"Classic Hybrid iPhone 18 Pro bundle");
 assert.equal(lookup({brand:"Nilkin",category:"Case",name:"S25 Ultra HC Pro Magnet Green",sku:"NKNSS.SFM.012.003"})?.label,"Super Frosted Shield Pro Magnetic S25");
});
test("legacy Apple models and verified portable accessory series use guarded model crosswalks",()=>{
 assert.equal(lookup({brand:"APPLE",category:"Casing & Protection",name:"AIRPODS WITH CHRG CASE (airpods 2nd gen )",sku:"APPMV7N2ID/A"})?.label,"AirPods 2 with Charging Case");
 assert.equal(lookup({brand:"APPLE",category:"Keyboard",name:"Magic Keybrd IpadPro 11\"/Air 4th gen WH",sku:"APPMJQJ3ZA/A"})?.label,"Magic Keyboard iPad 11 legacy");
 assert.doesNotMatch(lookup({brand:"APPLE",category:"Keyboard",name:"Magic Keybrd IpadPro 11\"/Air 4th gen WH",sku:"APPMJQJ3ZA/A"})!.points.join(" " ),/haptik/i);
 assert.equal(lookup({brand:"KEYBUDZ",category:"Watch Band",name:"KeyBudz Sync+ Watch Strap L - Black",sku:"KYZAW-S7L-CBK"})?.label,"Sync+ Apple Watch 44–49mm");
 assert.equal(lookup({brand:"ANKER",category:"Power & Cable",name:"Charger 45W BK",sku:"ANKA2643G11"})?.label,"A2643 Ace 45W");
 assert.equal(lookup({brand:"PITAKA",category:"Case",name:"IP15 ProMax Black 600D",sku:"PTAKI1501PMA"})?.label,"MagEZ Case 4 600D");
});

test("official old ZAGG model and distinct Vention adapters use exact guarded codes",()=>{
  const z=lookup({brand:"ZAGG",category:"Stylus",name:"STYLUS PENCIL GRAY",sku:"ZAG840056135482"});
  assert.equal(z?.label,"Pro Stylus 109907068");
  assert.equal(lookup({brand:"ZAGG",category:"Case",name:"IP16 ProMax ZAG SANT CRU SNRK FOG BLU",sku:"ZAG702316340"})?.label,"Santa Cruz Snap RKS iPhone 16");
  assert.equal(lookup({brand:"VENTION",category:"Charger",name:"Vention Dash Series 45W",sku:"VNTFCDH0-EU"})?.label,"Dash FCDH0-EU 45W");
  assert.notEqual(lookup({brand:"VENTION",category:"Charger",name:"Vention Dash Series 65W",sku:"VNTFCDH0-EU"})?.label,"Dash FCDH0-EU 45W");
  assert.equal(lookup({brand:"MOFT",category:"Connector",name:"DATA CONVERTER MINI 2 USB-C 4IN1 SL",sku:"MOKMDC-4V-SL"}),null);
  assert.equal(lookup({brand:"MONOCOZZI",category:"Front Screen",name:"SP MB NEO 13 PRIVACY ANTIBLUE LIGHT",sku:"MOKMPF-Neo-13"}),null);
});

test("legacy manufacturer model and regional family aliases stay constrained",()=>{
 assert.equal(lookup({brand:"Nilkin",category:"Front Screen",name:"A57 TG Explosion CP+ Pro Black",sku:"NKNSS.CPP.059.001"})?.label,"Amazing CP+ Pro (seri)");
 assert.equal(lookup({brand:"Nilkin",category:"Front Screen",name:"S27 Ult TG Explotion H+ Pro whi",sku:"NKNSS.XPR.001.080"})?.label,"Amazing H+ Pro (seri)");
 assert.notEqual(lookup({brand:"Nilkin",category:"Front Screen",name:"A57 TG Explosion CP+ Pro Black",sku:"NKNSS.CPP.059.999"})?.label,"Amazing CP+ Pro (seri)");
 assert.equal(lookup({brand:"TORRAS",category:"Case",name:"IP18 Pro O1S Transparant",sku:"T0RLIPH1863PTP1"})?.label,"Ostand O1S Clear iPhone 18 Pro series");
 assert.equal(lookup({brand:"TORRAS",category:"Case",name:"iP17 Pro Max QPro Mag Std dark Blue",sku:"T0RX00RP147E000062"})?.label,"Ostand Q3 Pro RP147E (seri)");
 assert.notEqual(lookup({brand:"TORRAS",category:"Case",name:"iP17 Pro Max QPro Mag Std dark Blue",sku:"T0RX00RP147E999999"})?.label,"Ostand Q3 Pro RP147E (seri)");
 assert.equal(lookup({brand:"CASESTUDI",category:"Case",name:"CTU AP 4 CAT PARTY",sku:"CTU4895264401214"})?.label,"Cast Patterisse AirPods 4");
 assert.equal(lookup({brand:"UNIQ",category:"Case",name:"CTU AP 4 CAT PARTY",sku:"UNQ4895264401214"}),null);
 assert.equal(lookup({brand:"ESR",category:"Case",name:"IP15 FROSTED BLACK",sku:"ESR1A7210103"})?.level,"series");
 assert.equal(lookup({brand:"UGREEN",category:"Connector",name:"CABLE C TO LIGHTNING NYLON WHITE",sku:"UGN70523"})?.level,"series");
});

test("Monocozzi exact shop catalog SKUs and Mutural importer series avoid unrelated variants",()=>{
 assert.equal(lookup({brand:"MONOCOZZI",category:"Casing & Protection",name:"iPad Mini 6 2021 Back Cover Charcoal",sku:"MZILU-MINI6BC-CHA"})?.label,"LUCID Hybrid iPad mini 6");
 assert.equal(lookup({brand:"MUTUALL",category:"Case",name:"IP18 PRO MAX AIR SHIELD MGSF PUR",sku:"MUUMX-IP18PM-AS-PU"})?.label,"Mutural Air Shield iPhone 18 series");
 assert.equal(lookup({brand:"MUTURAL",category:"Case",name:"IP18 PRO CATS MGSF WHT",sku:"MUUM-IP18P-THC-WHT"})?.label,"Mutural The Cat iPhone 18 series");
 assert.equal(lookup({brand:"MUTUALL",category:"Case",name:"IP16 Pro Bumpy Solid Mgsf Blue",sku:"MUUM-IP16P-BS-MB"})?.label,"Mutural Bumpy Solid MagSafe iPhone 16 (seri)");
 assert.notEqual(lookup({brand:"MUTUALL",category:"Case",name:"IP16 Pro Bumpy Clear Mgsf Blue",sku:"MUUM-IP16P-BC-BLU"})?.label,"Mutural Bumpy Solid MagSafe iPhone 16 (seri)");
 assert.notEqual(lookup({brand:"MUTUALL",category:"Case",name:"IP18 PRO MAX AIR SHIELD MGSF PUR",sku:"MUUMX-IP18PM-AS-XX"})?.label,"Mutural Air Shield iPhone 18 series");
 assert.equal(lookup({brand:"Raptic",category:"Case",name:"IP16 ProMax Air Magsafe - Silver",sku:"RPC403191"})?.label,"Raptic Air MagSafe iPhone 16 (seri)");
});

test("exact ITSKINS model crosswalks use verified series without extending to conflicting products",()=>{
 assert.equal(lookup({brand:"ITSKIN", category:"Case", name:"12/12 PRO HYB SILK DEBU", sku:"ITSAP3P-HBURN-DEBU"})?.label,"Spectrum Bold / Silk iPhone 12-12 Pro");
 assert.equal(lookup({brand:"ITSKIN", category:"Case", name:"IP14 PROMAX HYB CLR BK TRSP", sku:"ITS4894465137557"})?.label,"Hybrid R Clear iPhone 14 Pro Max");
 assert.equal(lookup({brand:"ITSKIN", category:"Case", name:"IP14 PROMAX SPR OMB MAG SMOK", sku:"ITS4894465593476"})?.label,"Supreme R Ombre MagSafe iPhone 14 Pro Max");
 assert.equal(lookup({brand:"ITSKIN", category:"Case", name:"PERFORMANCE MESS 360 MBP/MBA 13 BLK", sku:"ITSAPMB-HEMAC-BLCK"}),null);
 assert.notEqual(lookup({brand:"ITSKIN", category:"Case", name:"IP14 PROMAX HYB CLR BK TRSP", sku:"ITS4894465137558"})?.label,"Hybrid R Clear iPhone 14 Pro Max");
});


test("supplier-specific Machino Zark Fortress woven and Philips DLP4327 references",()=>{
 for(const [sku,brand,category,name,label] of [
  ["MHO6979081870977","MACHINO","Case","IP17 Promax ZARK MAG BL","Zark"],
  ["MHO6977248565155","MACHINO","Case","IP16 FORTRESS CASE CLEAR","Fortress"],
  ["MHO6979081871202","MACHINO","Watch Band","AW BAND NL WOV 42-49MM BL","Nylon Woven"],
  ["PHIDLP4327CB","PHILIPS","Charger","GAN PD 30W QC3.0 YELLOW","DLP4327"],
 ]) {
  const match=lookup({sku,brand,category,name});
  assert.equal(match?.level,"series",sku);assert.ok(match?.label.includes(label),sku);
 }
 const p=lookup({sku:"PHIDLP4327CB",brand:"PHILIPS",category:"Charger",name:"GAN PD 30W QC3.0 YELLOW"});
 assert.ok(p?.points.every(x=>!x.includes("30W")&&!x.includes("GaN")));
});


test("exact distributor catalog legacy iLuv, Kate Spade, Ugreen and Nillkin",()=>{
 for(const [sku,brand,category,name,label] of [
  ["IUV639247745773","ILUV","Power & Cable","USB Type-C Charge Cable Black","ICB57"],
  ["KTSKS058334","Kate Spade","Case","IP17 PRO TIED W/ A BOW MGSF","Tied With a Bow"],
  ["UGN90480","Ugreen","Power & Cable","CABLE C TO LIGHTNING COILED 1.5M GRAY","90480"],
  ["NKNSS.CLL.001.003","Nilkin","Case","Z Flip 6 Cam Flip Lather Purple","CamShield Flip Leather"],
  ["PHIDLP5331CW74","PHILIPS","Charger","GAN PD 30W QC3.0 GREEN","DLP5331"],
 ]) {
  const match=lookup({sku,brand,category,name});
  assert.equal(match?.level,"series",sku);assert.ok(match?.label.includes(label),sku);
 }
});


test("legacy floral case and separate Machino screen glass only match identified models",()=>{
 assert.equal(lookup({brand:"Kate Spade",category:"Casing & Protection",name:"AIRPODS PRO CASE RS-GRN-CLR-GLD",sku:"KTSKS052918-05"})?.label,"Multi Floral Rose AirPods Pro");
 assert.equal(lookup({brand:"MACHINO",category:"Screen Protector",name:"IP17 TPGLASS CLEAR",sku:"MHO6977248568613"})?.label,"Clear Tempered Glass iPhone 17 (seri)");
 assert.notEqual(lookup({brand:"MACHINO",category:"Case",name:"IP17 TPGLASS CLEAR",sku:"MHO6977248568613"})?.label,"Clear Tempered Glass iPhone 17 (seri)");
});


test("legacy Micropack distributor catalog exact models avoid different Ethernet-free variants",()=>{
 for(const [sku,category,name,label] of [
  ["MOKMDC-4HP","Connector","USB-C TO HDMI 4K, FHD AND HD","MDC-4HP USB-C HDMI Hub"],
  ["MOKMDC-3AE.GRY","Connector","USB-C TO USB-A HUB W/ ETHERNET","MDC-3AE USB-C Ethernet Hub"],
  ["MOKPB-10000Q3BLACK","Powerbank","PB WITH QUICK CHARGE 3 BLK","PB-10000 Q3"],
  ["MOKPB-10KLPD-BKGY","Power & Cable","POWERBANK 10000KLPD","Discovery Supermulti PB-10KLPD"],
 ]) assert.equal(lookup({brand:"MICROPACK",sku,category,name})?.label,label);
 assert.notEqual(lookup({brand:"MICROPACK",sku:"MOKMDC-3AE.GRY",category:"Connector",name:"USB-C TO 4 USB-A PORTS"})?.label,"MDC-3AE USB-C Ethernet Hub");
});

test("Micropack official shop and SFI legacy exact cases and VGA adapter",()=>{
 for(const [sku,category,name,label] of [
  ["MOKMCS-IP18P-CLR","Case","MICROPACK SNAP IP18/17 PRO CLEAR","Snap Clear iPhone 18/17 Pro dan Pro Max"],
  ["MOKMCS-IP18PM-CLR","Case","MICROPACK SNAP IP18/17 PRO MAX CLEAR","Snap Clear iPhone 18/17 Pro dan Pro Max"],
  ["MOKMCS-IP-CLR","Casing & Protection","MPC CASE IP 13/14/15/16e/17e SNAP CLEAR","MCS-IP-CLR Snap Clear iPhone 13/14/15/16e/17e"],
  ["MOKMDC-351","Connector","MINI DISPLAY TO VGA WHITE","MDC-351 Mini DisplayPort to VGA"],
 ]) assert.equal(lookup({brand:"MICROPACK",sku,category,name})?.label,label);
 assert.notEqual(lookup({brand:"MICROPACK",sku:"MOKMCS-IP18P-CLR",category:"Case",name:"MICROPACK SNAP IP18/17 PRO BLACK"})?.label,"Snap Clear iPhone 18/17 Pro dan Pro Max");
});

test("UNIQ legacy Husk Pro, Camden and Tinsel match supplier verified exact variants",()=>{
 for(const [sku,name,label] of [
  ["UNQ8886463673980","HUSK PRO MACPRO13-2022 MATTE CLEAR","Husk Pro Claro MacBook Pro 13 (2020–2022)"],
  ["UNQ8886463673997","HUSK PRO MACPRO13-2022 MATTE GREY","Husk Pro Claro MacBook Pro 13 (2020–2022)"],
  ["UNQNPDP11-CAMPNK","IPAD PRO 11 PEONY (PINK)","Camden iPad Pro 11 Peony (2020–2021)"],
  ["UNQIP13PHYB-LPXLUC","IP13 ProLIFEPRO XTREME - TINSEL","LifePro Xtreme Tinsel Lucent iPhone 13 Pro"],
 ]) assert.equal(lookup({brand:"UNIQ",sku,category:"Case",name})?.label,label);
 assert.notEqual(lookup({brand:"UNIQ",sku:"UNQNPDP11-CAMPNK",category:"Case",name:"IPAD MINI PEONY (PINK)"})?.label,"Camden iPad Pro 11 Peony (2020–2021)");
});


test("Raptic Air Wallet Stand exact named family and both official colours",()=>{
 for(const [sku,name] of [["RPC498722","RPC Air Magsafe Wallet Stand - Beige"],["RPC498708","RPC Air Magsafe Wallet Stand - Black"]]) assert.equal(lookup({brand:"Raptic",category:"Case",sku,name})?.label,"Air MagSafe Wallet Stand (seri)");
 assert.notEqual(lookup({brand:"Raptic",category:"Case",sku:"RPC498722",name:"RPC Air Magsafe Wallet Stand - Black"})?.label,"Air MagSafe Wallet Stand (seri)");
});


test("Micropack official MFi I-218 black only, divergent barcode and unverified colour excluded",()=>{
 assert.equal(lookup({brand:"MICROPACK",category:"Power & Cable",sku:"MOKI-218BLACK",name:"2 IN 1 CHARGE CABLE 1,8 M BLK"})?.label,"I-218 2-in-1 Black");
 for(const [sku,name] of [["MOKI-218GOLD","2 IN 1 CHARGE CABLE 1,8 M GOLD"],["MOKI-218ROSEGOLD","2 IN 1 CHARGE CABLE 1,8 M RSG"]]) assert.notEqual(lookup({brand:"MICROPACK",category:"Power & Cable",sku,name})?.label,"I-218 2-in-1 Black");
});
