import * as XLSX from "xlsx";
import {extractAndSanitizeFirstSheetMatrix, isPriceListReplaceDataset, PRICE_LIST_REPLACE_TARGETS, type PriceListReplaceDataset, type SanitizedSheetCell} from "./priceListReplace";
import {normalizeDeviceRows,normalizeAccessoryRows,normalizeMasterVasRows,normalizeMasterBundle} from "./dataNormalizer";
import {normalizeSkuKey} from "./storeOperations";
import type {QoalaTier} from "@/types/ascg";

export const RAW_MASTER_TABS={DEVICES:{raw:"PRICE LIST APPLE DEVICE",rawId:895393787,master:"1. Master Devices",masterId:0,masterCols:21},ACCESSORIES:{raw:"PRICE LIST ACCESSORIES",rawId:1965063687,master:"3. Master Accessories",masterId:101,masterCols:16},MASTER_VAS:{raw:"PRICELIST VAS",rawId:1480781695,master:"12. Master VAS",masterId:1216494634,masterCols:16}} as const;
export type RawMode=PriceListReplaceDataset;
export const isRawMode=isPriceListReplaceDataset;
type Eligible={sku:string;name:string;normal:number;active:number;row:number;sourceSheet?:string;sourceRow?:number};
export type RawHeld={sku:string;row:number;sheet:string;reason:string};
export type RawPlan={mode:RawMode;sourceSheet:string;sourceSheets:string[];duplicateRows?:number;ignoredSheets:string[];values:SanitizedSheetCell[][];rowCount:number;colCount:number;eligible:Eligible[];held:RawHeld[];targetSheet:string;derivedSheet:string;layoutAdjusted?:boolean};
const text=(v:unknown)=>String(v??"").trim();
const head=(v:unknown)=>text(v).toLowerCase().replace(/[^a-z0-9]/g,"");
function money(v:unknown):number|null{
 if(v===""||v===undefined||v===null||v==="-")return 0;
 if(typeof v==="number")return Number.isSafeInteger(v)&&v>=0?v:null;
 let x=text(v).replace(/^(?:Rp|IDR)\s*/i,"");
 if(/^\d{1,3}(,\d{3})+(\.00)?$/.test(x))x=x.replace(/,/g,"").replace(/\.00$/,"");
 else if(/^\d{1,3}(\.\d{3})+(,00)?$/.test(x))x=x.replace(/\./g,"").replace(/,00$/,"");
 if(!/^\d+$/.test(x))return null;
 const n=Number(x);return Number.isSafeInteger(n)?n:null;
}
// ACC RAW has historically used CRO/Category and BR/Zoutn. Select columns by
// their official headings, not workbook position, and keep Master A:J fixed.
const accHeaderAliases=[
 ["brand"],["saparticle"],["articlemapemall"],["sapdescription"],["category","cro"],
 ["referencesrp"],["currentsrpcash"],["repricingcash"],["br","brzoutn"],["remarks"]
];
const accCanonical=["Brand","SAP Article","Article Mapemall","SAP Description","Category","Reference SRP","Current SRP Cash","Repricing Cash","BR/ Zoutn","Remarks"];
function accessoryHeader(row:unknown[]){
 const h=row.map(head),map=accHeaderAliases.map(a=>h.findIndex(v=>a.includes(v)));
 // Missing optional metadata is blank, never reconstructed. Exact official
 // normal/current/repricing headings are required so price semantics stay safe.
 if([0,1,3,5,6,7].some(i=>map[i]<0)||accHeaderAliases.some(a=>h.filter(v=>a.includes(v)).length>1))return null;
 return map;
}
const vasBrand=(v:unknown)=>/indosat|qoala|telkomsel|(?:^|\b)xl(?:\b|$)|xxl|axis|smartfren|tri|by.u|provider/i.test(text(v));
function isPriceLike(row:unknown[]){const h=row.map(head);return h.includes("saparticle")||h.includes("sapdescription")&&h.some(v=>/price|srp|repricing/.test(v));}
function workbookGrid(wb:XLSX.WorkBook,name:string){
 const sheet=wb.Sheets[name];
 if(!sheet?.["!ref"])return null;
 const range=XLSX.utils.decode_range(sheet["!ref"]!);
 if(range.e.r>=10000||range.e.c>=50||(range.e.r+1)*(range.e.c+1)>250000)throw Error('Ukuran sheet "'+name+'" melebihi batas aman.');
 return extractAndSanitizeFirstSheetMatrix({ ...wb,SheetNames:[name] });
}
type AccSource={name:string;row:number};
// A workbook may put Additional PL before PL Nasional. The official national
// layout/preamble must own RAW A1:J5, regardless of the Excel tab order.
// Other recognized accessory sheets still contribute rows after the main sheet.
function accessorySheetPriority(name:string):number{
 const normalized=name.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 if(/\b(nasional|national)\b/.test(normalized)&&!/\b(additional|tambahan|supplement|extra)\b/.test(normalized))return 0;
 if(/\b(additional|tambahan|supplement|extra)\b/.test(normalized))return 2;
 return 1;
}
function mergeAccessories(wb:XLSX.WorkBook){
 const accepted:string[]=[],ignored:string[]=[],sources:AccSource[]=[];
 const output:SanitizedSheetCell[][]=[];
 const extraHeaders:SanitizedSheetCell[]=[];
 const extraIndexes=new Map<string,number>();
 const seen=new Map<string,{signature:string;source:AccSource}>();
 let duplicateRows=0;let primaryHeader:SanitizedSheetCell[]=accCanonical.slice();
 const sortedNames=[...wb.SheetNames].sort((a,b)=>accessorySheetPriority(a)-accessorySheetPriority(b));
 for(const name of sortedNames){
  const isNational=accessorySheetPriority(name)===0;
  const tab=workbookGrid(wb,name);
  if(!tab||tab.nonEmptyRowCount===0){if(isNational)throw Error('Sheet PL Nasional "'+name+'" kosong. RAW lama dipertahankan.');ignored.push(name);continue;}
  const v=tab.values;
  const candidates=v.slice(0,30).map((r,i)=>({i,map:accessoryHeader(r)})).filter(x=>x.map!==null);
  // Other official pricelists are not accessories. A price-looking sheet with
  // a damaged/unknown header is not silently dropped before a full replace.
  if(!candidates.length){
   if(isNational)throw Error('Header PL Nasional "'+name+'" belum dikenali. RAW lama dipertahankan.');
   const wrongCategory=v.slice(0,30).some(r=>{const h=r.map(head);return h.includes("infinitearticle")&&h.includes("saparticle")||h.includes("brand")&&h.includes("saparticle")&&h.includes("referencesrp")&&h.includes("sapdescription")&&!h.includes("articlemapemall")&&h.indexOf("sapdescription")===2;});
   const promoOnly=v.slice(0,30).some(r=>{const h=r.map(head);return h.includes("srppromo")&&h.includes("periode")&&(h.includes("artikel")||h.includes("sku"));});
   if(!wrongCategory&&!promoOnly&&v.slice(0,30).some(isPriceLike))throw Error('Format pricelist sheet "'+name+'" belum dikenali. Cek header sebelum mengganti RAW.');
   if(!wrongCategory&&!promoOnly&&/additional\s*(pl|price)|price\s*list|pricelist/i.test(name)&&v.length>1)throw Error('Sheet "'+name+'" berisi data tetapi header harga belum dikenali. RAW lama dipertahankan.');
   ignored.push(name);continue;
  }
  const {i:headerIndex,map:found}=candidates[0],map=found!;
  if(candidates.some(c=>JSON.stringify(c.map)!==JSON.stringify(map)))throw Error('Satu sheet memiliki beberapa susunan header harga berbeda: "'+name+'". Pisahkan tabel sebelum upload.');
  const skuRows=v.slice(headerIndex+1).map((r,i)=>({r,row:headerIndex+i+2})).filter(x=>{const sku=text(x.r[map[1]]);return sku&&sku!=="-"&&head(sku)!=="saparticle";});
  if(!skuRows.length){if(isNational)throw Error('PL Nasional "'+name+'" tidak berisi SKU. RAW lama dipertahankan.');ignored.push(name);continue;}
  if(skuRows.filter(x=>vasBrand(x.r[map[0]])).length>skuRows.length/2){if(isNational)throw Error('PL Nasional "'+name+'" tampak berupa VAS, bukan aksesori. RAW lama dipertahankan.');ignored.push(name);continue;}
  // Preserve nonstandard columns without shifting canonical A:J. Columns
  // with the same heading/occurrence map to the same extra destination.
  const remap:number[]=[],occurrences=new Map<string,number>();
  const header=v[headerIndex];
  for(let col=0;col<tab.colCount;col++){
   if(map.includes(col))continue;
   if(!skuRows.some(x=>x.r[col]!==""&&x.r[col]!==undefined)&&!text(header[col]))continue;
   const key0=head(header[col])||"unnamed-"+col,occ=(occurrences.get(key0)||0)+1;
   occurrences.set(key0,occ);const key=key0+"#"+occ;
   if(!extraIndexes.has(key)){extraIndexes.set(key,10+extraHeaders.length);extraHeaders.push(header[col]??"");}
   remap[col]=extraIndexes.get(key)!;
  }
  if(!accepted.length){
   for(let i=0;i<4;i++)output.push((headerIndex>=4?v[headerIndex-4+i]:v[i<headerIndex?i:-1])?.slice(0,10)||[]);
   primaryHeader=map.map((col,i)=>col>=0?header[col]??accCanonical[i]:accCanonical[i]);
   output.push(primaryHeader.slice());
  }
  accepted.push(name);
  for(const x of skuRows){
   const row=map.map(col=>col>=0?x.r[col]??"":"");
   for(let col=0;col<remap.length;col++)if(remap[col]!==undefined)row[remap[col]]=x.r[col]??"";
   const key=normalizeSkuKey(text(row[1])),clean=Array.from({length:row.length},(_,i)=>row[i]??"");while(clean.length&&clean[clean.length-1]==="")clean.pop();const signature=JSON.stringify(clean);
   const prior=seen.get(key);
   if(prior&&prior.source.name!==name){
    if(prior.signature!==signature)throw Error('SKU '+text(row[1])+' memiliki data/harga berbeda pada "'+prior.source.name+'" baris '+prior.source.row+' dan "'+name+'" baris '+x.row+'. Perbaiki konflik sebelum upload.');
    duplicateRows++;continue;
   }
   if(!prior)seen.set(key,{signature,source:{name,row:x.row}});
   output.push(row);sources.push({name,row:x.row});
   if(output.length>10000||10+extraHeaders.length>50)throw Error("Gabungan sheet accessories melebihi kapasitas RAW yang aman.");
  }
 }
 if(!accepted.length)throw Error("Tidak ada sheet pricelist accessories dengan header resmi yang valid. RAW lama dipertahankan.");
 output[4]=[...primaryHeader,...extraHeaders];
 const width=Math.max(...output.map(r=>r.length));
 if(output.length>10000||width>50||output.length*width>250000)throw Error("Gabungan sheet accessories melebihi kapasitas RAW yang aman.");
 return {sourceSheetName:accepted.join(", "),sourceSheets:accepted,ignoredSheetNames:ignored,duplicateRows,values:output.map(r=>Array.from({length:width},(_,i)=>r[i]??"")),sources};
}
/** Prevent official RAW from silently taking the older master snapshot path,
 * including when the first tab is Additional/notes or empty. */
export function looksLikeRawFirstSheet(buffer:ArrayBuffer):boolean{
 const wb=XLSX.read(buffer,{type:"array",sheetRows:30});
 return wb.SheetNames.some(name=>{
   const sheet=wb.Sheets[name];if(!sheet)return false;
   for(let r=0;r<30;r++){
    const row=Array.from({length:Math.min(50,sheet["!ref"]?XLSX.utils.decode_range(sheet["!ref"]!).e.c+1:0)},(_,c)=>sheet[XLSX.utils.encode_cell({r,c})]?.v);
    const h=row.map(head);
    if(accessoryHeader(row)||h[1]==="saparticle"&&(h[0]==="infinitearticle"&&h[2]==="sapdescription"||h[0]==="brand"&&(h[3]==="sapdescription"||h[2]==="sapdescription"&&h[3]==="referencesrp")))return true;
   }
   return false;
 });
}
export function inspectRawPricelist(fileName:string,buffer:ArrayBuffer,mode:RawMode):RawPlan{
 if(!isRawMode(mode)||!/[.](xlsx|xls|csv)$/i.test(fileName)||buffer.byteLength<1||buffer.byteLength>4_000_000)throw Error("Gunakan Excel/CSV asli hingga 4 MB.");
 const wb=XLSX.read(buffer,{type:"array",...(mode==="ACCESSORIES"?{}:{sheets:0}),cellDates:false});
 const merged=mode==="ACCESSORIES"?mergeAccessories(wb):null;
 const first=merged||workbookGrid(wb,wb.SheetNames[0]);
 if(!first||!first.values.length)throw Error("Sheet pertama kosong.");
 let values=first.values;
 let layoutAdjusted=false;
 const originalHeader=(values[4]||[]).map(head);
 // Official VAS provider exports can omit Article Mapemall and Category.
 // Insert only empty compatibility columns C/E, not invented values, so the
 // existing Master VAS formula references (B,D,F/G/H,I/J,L/N) stay correct.
 if(mode==="MASTER_VAS"&&originalHeader[0]==="brand"&&originalHeader[1]==="saparticle"&&originalHeader[2]==="sapdescription"&&originalHeader[3]==="referencesrp"&&originalHeader[4]==="currentsrpcash"&&originalHeader[5]==="repricingcash"){
   values=values.map((row,i)=>[...row.slice(0,2),i===4?"Article Mapemall":"",row[2]??"",i===4?"Category":"",...row.slice(3)]);
   layoutAdjusted=true;
 }

 // The existing ARRAYFORMULA references start at row 6 and fixed source columns.
 // Never silently move headers or guess between ACC and VAS.
 const h=(values[4]||[]).map(head);
 const headersOk=mode==="DEVICES"?h[0]==="infinitearticle"&&h[1]==="saparticle"&&h[2]==="sapdescription"&&h[3]==="category"&&h[5]==="normalprice"&&h[6]==="promotionprice":
 h[0]==="brand"&&h[1]==="saparticle"&&h[2]==="articlemapemall"&&h[3]==="sapdescription"&&(h[4]==="category"||mode==="ACCESSORIES"&&h[4]==="cro")&&h[5]==="referencesrp"&&h[6]==="currentsrpcash"&&h[7]==="repricingcash";
 if(!headersOk)throw Error("Header sheet pertama tidak sesuai posisi kolom RAW (baris 5). Tab master bergantung pada susunan ini; file belum diterapkan.");
 const rows=values.slice(5).map((r,i)=>({r,row:i+6,sku:text(r[1]),name:text(r[mode==="DEVICES"?2:3])})).filter(x=>x.sku&&x.sku!=="-"&&head(x.sku)!=="saparticle"&&(mode!=="DEVICES"||/Apple Device/i.test(text(x.r[3]))));
 if(mode==="MASTER_VAS"&&!rows.some(x=>vasBrand(x.r[0])))throw Error("Sheet pertama tidak dapat dikenali sebagai pricelist VAS.");
 if(mode==="ACCESSORIES"&&rows.some(x=>vasBrand(x.r[0]))&&rows.filter(x=>vasBrand(x.r[0])).length>rows.length/2)throw Error("Sheet pertama tampak berupa VAS, bukan pricelist aksesoris.");
 const counts=new Map<string,number>();for(const x of rows){const k=normalizeSkuKey(x.sku);counts.set(k,(counts.get(k)||0)+1)}
 const eligible:Eligible[]=[],held:RawHeld[]=[];
 for(const x of rows){
  const r=x.r,normal=money(r[5]),primary=money(r[6]),repricing=mode==="DEVICES"?0:money(r[7]),active=repricing||primary||normal;
  const remarks=mode==="ACCESSORIES"?[r[9],...r.slice(10)].map(text).join(" "):text(r[mode==="DEVICES"?8:9])+" "+text(r[13]);let reason="";
  if((counts.get(normalizeSkuKey(x.sku))||0)>1)reason="Duplikat/alias SKU pada data RAW.";
  else if(!x.name||normal===null||primary===null||repricing===null||!normal||!active)reason="Nama atau harga resmi tidak valid.";
  else if(active>normal&&!(/repricing/i.test(remarks)&&/selamanya|permanen/i.test(remarks)))reason="Harga aktif di atas SRP tanpa repricing permanen terverifikasi.";
  else if(/weekday|weekend|jusami|strictly.*bundle|khusus.*bundling/i.test(remarks))reason="Harga khusus/bersyarat tidak diterapkan otomatis.";
  const source=merged?.sources[x.row-6];
  if(reason){held.push({sku:x.sku,row:source?.row??x.row,sheet:source?.name??first.sourceSheetName,reason});continue}
  eligible.push({sku:x.sku,name:x.name,normal:normal!,active:active!,row:x.row,...(source?{sourceSheet:source.name,sourceRow:source.row}:{})});
 }
 if(!eligible.length)throw Error("Tidak ada SKU valid pada data RAW. RAW lama dipertahankan.");
 return {mode,sourceSheet:first.sourceSheetName,sourceSheets:merged?.sourceSheets??[first.sourceSheetName],duplicateRows:merged?.duplicateRows,ignoredSheets:merged?.ignoredSheetNames??wb.SheetNames.slice(1),values,rowCount:values.length,colCount:values[0]?.length||0,eligible,held,targetSheet:PRICE_LIST_REPLACE_TARGETS[mode].sheetName,derivedSheet:RAW_MASTER_TABS[mode].master,layoutAdjusted};
}
export type DerivedCatalogResult={bundle:Record<string,unknown>;published:number;held:number};
/** Source of website prices is only the recalculated master tab, never the uploaded raw parser. */
export function buildRawDerivedBundle(mode:RawMode,masterRows:unknown[][],expected:Pick<RawPlan,"eligible"|"held">,base:Record<string,unknown>):DerivedCatalogResult{
 const header=(masterRows[1]||[]).map(text),expectedPriceCols=mode==="ACCESSORIES"?[7,8]:[8,9];
 if(head(header[0])!=="skuarticlecode"||head(header[expectedPriceCols[0]])!=="harganormalsrp"||head(header[expectedPriceCols[1]])!=="hargajualaktif")throw Error("Header tab Master turunan berbeda; raw tidak dipublikasikan.");
 const bySku=new Map<string,unknown[]>();
 for(const row of masterRows.slice(2)){const sku=text(row[0]);if(!sku)continue;if(sku.startsWith("#"))throw Error("Formula Master belum selesai/referensi error.");if(bySku.has(sku))throw Error("Master menghasilkan SKU duplikat.");bySku.set(sku,row);}
 const allowed=new Map(expected.eligible.map(e=>[e.sku,e]));
 const known=new Set([...expected.eligible,...expected.held].map(e=>e.sku));
 if([...bySku.keys()].some(s=>!known.has(s)))throw Error("Master masih mengandung SKU di luar RAW baru; tunggu kalkulasi dan cek formula.");
 const objects:Record<string,unknown>[]=[];
 for(const e of expected.eligible){
  const r=bySku.get(e.sku);
  if(!r||money(r[expectedPriceCols[0]])!==e.normal||money(r[expectedPriceCols[1]])!==e.active)throw Error("Master turunan belum cocok dengan harga resmi RAW (SKU "+e.sku+").");
  const nameIdx=mode==="DEVICES"?4:4;
  if(!text(r[nameIdx])||text(r[nameIdx]).startsWith("#"))throw Error("Nama produk Master tidak valid.");
  objects.push(Object.fromEntries(header.slice(0,RAW_MASTER_TABS[mode].masterCols).map((h,i)=>[h,r[i]??""]).filter(([h])=>h)));
 }
 const normalized=normalizeMasterBundle(base),bundle:Record<string,unknown>={...base};
 const keepIdentity=<T extends {SAP_Article:string}>(fresh:T[],old:T[],key:"Device_ID"|"Acc_ID")=>{const oldMap=new Map(old.map(x=>[x.SAP_Article,x]));return fresh.map(x=>{const prev=oldMap.get(x.SAP_Article) as Record<string,unknown>|undefined;return {...x,[key]:prev?.[key]||"RAW-"+x.SAP_Article}})};
 const check=(rows:{sku:string;normal:number;active:number}[])=>{if(rows.length!==allowed.size||rows.some(r=>{const e=allowed.get(r.sku);return !e||e.normal!==r.normal||e.active!==r.active}))throw Error("Normalisasi Master tidak sesuai SKU/harga terverifikasi.");};
 if(mode==="DEVICES"){const rows=keepIdentity(normalizeDeviceRows(objects),normalized.devices,"Device_ID");check(rows.map(r=>({sku:r.SAP_Article,normal:r.MSRP_Normal,active:r.Harga_SRP_Promo})));bundle.devices=rows;}
 else if(mode==="ACCESSORIES"){const rows=keepIdentity(normalizeAccessoryRows(objects),normalized.accessories,"Acc_ID");check(rows.map(r=>({sku:r.SAP_Article,normal:r.Harga_Normal,active:r.Harga_Promo})));bundle.accessories=rows;}
 else {
  const rows=normalizeMasterVasRows(objects);check(rows.map(r=>({sku:r.sku,normal:r.hargaNormal,active:r.hargaJualAktif})));bundle.masterVas=rows;
  // Protection pricing comes from the same derived VAS rows. An absent or
  // held exact tenor is not offered with an invented or stale premium.
  const vas=new Map(rows.map(r=>[r.sku,r]));
  bundle.qoalaTiers=normalized.qoalaTiers.map(t=>{
   const next={...t} as QoalaTier&Record<string,unknown>;
   for(const d of [12,18,24] as const){const sku=t[`SKU_${d}_Bln`],v=vas.get(sku);next[`Premi_${d}_Bln`]=v?.hargaJualAktif??0;next[`SRP_${d}_Bln`]=v?.hargaNormal??0;if(!v)next[`SKU_${d}_Bln`]="";}
   return next;
  }).filter(t=>[t.SKU_12_Bln,t.SKU_18_Bln,t.SKU_24_Bln].every(Boolean));
 }
 return {bundle,published:allowed.size,held:expected.held.length};
}
