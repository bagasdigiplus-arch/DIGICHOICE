import * as XLSX from "xlsx";
import {extractAndSanitizeFirstSheetMatrix, isPriceListReplaceDataset, PRICE_LIST_REPLACE_TARGETS, type PriceListReplaceDataset, type SanitizedSheetCell} from "./priceListReplace";
import {normalizeDeviceRows,normalizeAccessoryRows,normalizeMasterVasRows,normalizeMasterBundle} from "./dataNormalizer";
import {normalizeSkuKey} from "./storeOperations";
import type {QoalaTier} from "@/types/ascg";

export const RAW_MASTER_TABS={DEVICES:{raw:"PRICE LIST APPLE DEVICE",rawId:895393787,master:"1. Master Devices",masterId:0,masterCols:21},ACCESSORIES:{raw:"PRICE LIST ACCESSORIES",rawId:1965063687,master:"3. Master Accessories",masterId:101,masterCols:16},MASTER_VAS:{raw:"PRICELIST VAS",rawId:1480781695,master:"12. Master VAS",masterId:1216494634,masterCols:16}} as const;
export type RawMode=PriceListReplaceDataset;
export const isRawMode=isPriceListReplaceDataset;
type Eligible={sku:string;name:string;normal:number;active:number;row:number};
export type RawHeld={sku:string;row:number;sheet:string;reason:string};
export type RawPlan={mode:RawMode;sourceSheet:string;ignoredSheets:string[];values:SanitizedSheetCell[][];rowCount:number;colCount:number;eligible:Eligible[];held:RawHeld[];targetSheet:string;derivedSheet:string;layoutAdjusted?:boolean};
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
/** Prevent an official RAW file from silently taking the old multi-tab snapshot path. */
export function looksLikeRawFirstSheet(buffer:ArrayBuffer):boolean{
 const wb=XLSX.read(buffer,{type:"array",sheets:0,sheetRows:5});
 const sheet=wb.Sheets[wb.SheetNames[0]];
 if(!sheet)return false;
 const cell=(c:number)=>head(sheet[XLSX.utils.encode_cell({r:4,c})]?.v);
 return cell(1)==="saparticle"&&(cell(0)==="infinitearticle"&&cell(2)==="sapdescription"||cell(0)==="brand"&&(cell(3)==="sapdescription"||cell(2)==="sapdescription"&&cell(3)==="referencesrp"));
}
export function inspectRawPricelist(fileName:string,buffer:ArrayBuffer,mode:RawMode):RawPlan{
 if(!isRawMode(mode)||!/[.](xlsx|xls|csv)$/i.test(fileName)||buffer.byteLength<1||buffer.byteLength>4_000_000)throw Error("Gunakan Excel/CSV asli hingga 4 MB.");
 const wb=XLSX.read(buffer,{type:"array",sheets:0,cellDates:false});
 const sheet=wb.Sheets[wb.SheetNames[0]];
 if(!sheet?.["!ref"])throw Error("Sheet pertama kosong.");
 const range=XLSX.utils.decode_range(sheet["!ref"]!);
 if(range.e.r>=10000||range.e.c>=50||(range.e.r+1)*(range.e.c+1)>250000)throw Error("Ukuran sheet pertama melebihi batas aman.");
 const first=extractAndSanitizeFirstSheetMatrix(wb);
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
 const vasBrand=(v:unknown)=>/indosat|qoala|telkomsel|(?:^|\b)xl(?:\b|$)|xxl|axis|smartfren|tri|by.u|provider/i.test(text(v));
 if(mode==="MASTER_VAS"&&!rows.some(x=>vasBrand(x.r[0])))throw Error("Sheet pertama tidak dapat dikenali sebagai pricelist VAS.");
 if(mode==="ACCESSORIES"&&rows.some(x=>vasBrand(x.r[0]))&&rows.filter(x=>vasBrand(x.r[0])).length>rows.length/2)throw Error("Sheet pertama tampak berupa VAS, bukan pricelist aksesoris.");
 const counts=new Map<string,number>();for(const x of rows){const k=normalizeSkuKey(x.sku);counts.set(k,(counts.get(k)||0)+1)}
 const eligible:Eligible[]=[],held:RawHeld[]=[];
 for(const x of rows){
  const r=x.r,normal=money(r[5]),primary=money(r[6]),repricing=mode==="DEVICES"?0:money(r[7]),active=repricing||primary||normal;
  const remarks=text(r[mode==="DEVICES"?8:9])+" "+text(r[13]);let reason="";
  if((counts.get(normalizeSkuKey(x.sku))||0)>1)reason="Duplikat/alias SKU pada sheet pertama.";
  else if(!x.name||normal===null||primary===null||repricing===null||!normal||!active)reason="Nama atau harga resmi tidak valid.";
  else if(active>normal&&!(/repricing/i.test(remarks)&&/selamanya|permanen/i.test(remarks)))reason="Harga aktif di atas SRP tanpa repricing permanen terverifikasi.";
  else if(/weekday|weekend|jusami|strictly.*bundle|khusus.*bundling/i.test(remarks))reason="Harga khusus/bersyarat tidak diterapkan otomatis.";
  if(reason){held.push({sku:x.sku,row:x.row,sheet:first.sourceSheetName,reason});continue}
  eligible.push({sku:x.sku,name:x.name,normal:normal!,active:active!,row:x.row});
 }
 if(!eligible.length)throw Error("Tidak ada SKU valid pada sheet pertama. Raw lama dipertahankan.");
 return {mode,sourceSheet:first.sourceSheetName,ignoredSheets:first.ignoredSheetNames,values,rowCount:values.length,colCount:values[0]?.length||0,eligible,held,targetSheet:PRICE_LIST_REPLACE_TARGETS[mode].sheetName,derivedSheet:RAW_MASTER_TABS[mode].master,layoutAdjusted};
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
