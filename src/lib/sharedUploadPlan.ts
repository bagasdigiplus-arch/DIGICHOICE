import {SHARED_UPLOAD_MAX_SHEETS,SHARED_UPLOAD_MAX_ROWS} from "./spreadsheetUploadLimits";
import type {StandardPromoTemplateRow} from "./promoImportConverter";
import {blockedCatalogSku,activeQuarantine,type QuarantineEntry} from "./catalogQuarantine";
import type { ActivePromoRule, MasterDevice, AccessoryItem, MasterVasItem } from '@/types/ascg';
import type { LiveQoalaTier } from './qoalaSheetSync';
import { normalizeMasterBundle } from './dataNormalizer';
import { parseDeviceObjects,parseAccessoryObjects,parseMasterVasObjects,convertPromoSheetsToStandard,parseActivePromoObjects,detectSheetDatasetType,isPromoAuditSheetName } from './uploadParser';
import { readWorkbookSheetsFromBuffer,type ParsedSheetData } from './excelParseCore';
import { normalizeSkuKey } from './storeOperations';
import {deduplicateActivePromos} from './promoEngine';
import {UPLOAD_MODES,type SharedUploadMode} from './sharedUploadModes';
export {UPLOAD_MODES,type SharedUploadMode} from './sharedUploadModes';
export type UploadChange={section:string;sku:string;name:string;before:string;after:string};
export type HeldUploadRow={sheet:string;sku:string;reason:string;row?:number};
export type UploadPlan={kind:'catalog'|'promo';master:Record<string,unknown>;promos:ActivePromoRule[];changes:UploadChange[];sections:string[];unchanged:number;warnings:string[];releaseEntries?:QuarantineEntry[];held?:HeldUploadRow[]};
const text=(v:unknown)=>String(v??'').trim();
const key=(v:unknown)=>text(v).toUpperCase();
const header=(v:unknown)=>text(v).toLowerCase().replace(/[^a-z0-9]/g,'');
const skuFields=['SKU / Article Code','SAP Article','SAP_Article','Article Code','Kode SKU','SKU','SKU_ETP'];
const normalFields=['Harga Normal (SRP)','Reference SRP','Normal Price','MSRP_Normal','Harga Normal','Harga_Normal','Harga_Normal_SRP','MSRP','SRP'];
const primaryActiveFields=['Harga Jual Aktif','Harga_SRP_Promo','Harga_Promo','Harga_Jual_Aktif','Harga Promo','Harga Jual','Harga Aktif','Promotion Price','Repricing Cash','Selling Price','Promo Price','Premi Proteksi','Premi'];
const activeFields=[...primaryActiveFields,'Current SRP Cash'];
const remarkFields=['Remarks','Remark','Keterangan Promo','Keterangan_Promo','Keterangan Promo & BR','Keterangan_Promo_BR','Periode & Kode Promo','Keterangan','BR'];
const nameFields=['Nama Produk Lengkap','SAP Description','SAPDescription','Model_Varian','Model Varian','Model','Nama Produk','Nama_Produk','Nama Layanan VAS','Nama_Layanan_VAS','Nama Layanan'];
const normalizedRowHeaders=new WeakMap<Record<string,unknown>,Array<[string,string]>>();
function value(row:Record<string,unknown>,fields:string[],label:string){
 // Rows are freshly parsed and their column names never mutate during planning.
 // Preserve workbook column order and every duplicate value for strict conflict checks.
 let columns=normalizedRowHeaders.get(row);
 if(!columns){columns=Object.keys(row).map(k=>[k,header(k)]);normalizedRowHeaders.set(row,columns);}
 const candidates=new Set(fields.map(header));const vals=columns.filter(([,h])=>candidates.has(h)).map(([k])=>row[k]).filter(v=>{const t=text(v);return t!==''&&t!=='-'&&t!=='—';});
 if(!vals.length)return undefined;
 if(vals.length>1&&new Set(vals.map(v=>text(v))).size>1)throw Error(`${label}: kolom ganda dengan nilai berbeda.`);
 return vals[0];
}
function money(raw:unknown,label:string):number|undefined{
 if(raw===undefined||raw===null||text(raw)==='')return undefined;
 if(typeof raw==='number'){if(Number.isSafeInteger(raw)&&raw>=0)return raw;throw Error(`${label}: nominal tidak valid.`);}
 let v=text(raw).replace(/^(?:Rp|IDR)\s*/i,'').trim().replace(/,-$/,'');if(/^\d{1,3}(\.\d{3})+(,00)?$/.test(v))v=v.replace(/\./g,'').replace(/,00$/,'');else if(/^\d{1,3}(,\d{3})+(\.00)?$/.test(v))v=v.replace(/,/g,'').replace(/\.00$/,'');else if(/^\d+[.,]00$/.test(v))v=v.slice(0,-3);
 if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v)))throw Error(`${label}: nominal tidak valid (${text(raw).slice(0,30)}).`);return Number(v);
}
const skuIndexes=new WeakMap<object,Map<string,number[]>>();
function addIndex<T>(rows:T[],index:number,get:(x:T)=>unknown){const map=skuIndexes.get(rows);if(!map)return;const normalized=normalizeSkuKey(get(rows[index]));const matches=map.get(normalized)||[];matches.push(index);map.set(normalized,matches);}
function exactIndex<T>(rows:T[],rawSku:string,get:(x:T)=>unknown,label:string){
 let map=skuIndexes.get(rows);if(!map){map=new Map();skuIndexes.set(rows,map);rows.forEach((_,i)=>addIndex(rows,i,get));}
 const matches=(map.get(normalizeSkuKey(rawSku))||[]).map(i=>({r:rows[i],i}));
 if(matches.length>1||matches.length===1&&key(get(matches[0].r))!==key(rawSku))throw Error(`${label}: SKU tidak cocok eksak atau ambigu (${rawSku}).`);
 return matches[0]?.i??-1;
}
function prices(row:Record<string,unknown>,label:string,old?:{normal:number;active:number},section='DEVICES'){
 const remarks=Object.entries(row).filter(([k,v])=>remarkFields.map(header).includes(header(k))&&text(v)!=='').map(([,v])=>text(v)).join(' • ');
 const candidateFields=[...normalFields,...activeFields].map(header);
 if(Object.entries(row).some(([k,v])=>candidateFields.includes(header(k))&&/[\r\n]/.test(String(v??''))))throw Error(`${label}: harga bersyarat/multiline belum terverifikasi; gunakan nominal tunggal yang masih berlaku.`);
 const n=money(value(row,normalFields,label),label),reprice=money(value(row,['Repricing Cash'],label),label),explicit=money(value(row,primaryActiveFields.filter(k=>k!=='Repricing Cash'),label),label),current=money(value(row,['Current SRP Cash'],label),label),d=money(value(row,['Nominal Diskon','Nominal_Diskon'],label),label);
 if(reprice&&explicit!==undefined&&explicit!==reprice)throw Error(`${label}: dua kolom harga aktif resmi bertentangan.`);
 const a=explicit??(reprice&&reprice>0?reprice:current);
 const hasOfficialDevicePromo=section==='DEVICES'&&Object.keys(row).some(k=>header(k)==='normalprice')&&Object.keys(row).some(k=>header(k)==='promotionprice');
 const noOfficialDevicePromo=hasOfficialDevicePromo&&(a===undefined||a===0);
 if(n===undefined&&a===undefined)throw Error(`${label}: harga normal / aktif wajib ada di file.`);
 const normal=n??old?.normal,active=noOfficialDevicePromo?normal:a??old?.active;
 const permanent=section!=='DEVICES'&&reprice!==undefined&&reprice===active&&/\brepricing\b/i.test(remarks)&&/\b(?:selamanya|permanen(?:t)?)\b/i.test(remarks);
 if(!normal||!active||!Number.isSafeInteger(normal)||!Number.isSafeInteger(active)||active>normal&&!permanent)throw Error(`${label}: harga normal/aktif belum lengkap atau harga aktif melebihi normal tanpa repricing permanen terverifikasi. Tidak ada estimasi.`);
 if(section==='MASTER_VAS'&&/weekday|weekend|jusami|jumat\s*(?:-|s\.d\.?|sampai)\s*minggu/i.test(remarks)&&!permanent)throw Error(`${label}: periode harga VAS bersyarat (weekday/Jusami) belum dapat dipastikan aktif. Gunakan harga tunggal terbaru.`);
 if(!permanent&&active!==normal&&/weekday|weekend|jusami|\b(?:s\.d\.?|sampai|until|expired|periode|berlaku)\b|\d{1,2}[/-]\d{1,2}(?:[/-]20\d{2})?/i.test(remarks))throw Error(`${label}: harga bersyarat/berperiode belum dapat dijadwalkan; tidak dianggap permanen.`);
 const diskon=Math.max(0,normal-active);if(d!==undefined&&d!==diskon)throw Error(`${label}: nominal diskon tidak cocok dengan selisih harga.`);
 return{normal,active,diskon,permanent,remarks};
}
function qtyPrice(p:{normal:number;active:number}){return `Rp${p.normal} / Rp${p.active}`;}
function strictPriceRows(sh:ParsedSheetData):Record<string,unknown>[]|null{
 const matrix=sh.rawMatrix||[],skus=skuFields.map(header),names=nameFields.map(header),priceFields=[...normalFields,...activeFields].map(header);
 const row=matrix.slice(0,25).findIndex(r=>r.some(c=>skus.includes(header(c)))&&r.some(c=>names.includes(header(c)))&&r.some(c=>priceFields.includes(header(c))));
 if(row<0)return null;
 const headers=matrix[row].map(text),priceOrSku=[...skus,...priceFields];
 for(const h of priceOrSku){if(headers.filter(v=>header(v)===h).length>1)throw Error(`${sh.name}: header SKU/harga ganda; tidak dapat dipastikan.`);}
 return matrix.slice(row+1).filter(r=>r.some(c=>text(c)!=='')).map(r=>Object.fromEntries(headers.flatMap((h,i)=>h?[[h,r[i]]]:[])));
}
function exactQoalaRows(sh:ParsedSheetData){
 const matrix=sh.rawMatrix||[];const raw=matrix.filter(r=>/^KLA[A-Z]+$/i.test(text(r[1]))&&/\s*[-–—]\s*/.test(text(r[0])));
 return raw.length?raw.map(r=>({'Kode_Tier':r[1],'Range_Harga':r[0],'Premi_12_Bln':r[2],'Premi_18_Bln':r[3],'Premi_24_Bln':r[4]})):null;
}
function exactQoalaMatch(tiers:LiveQoalaTier[],sku:string){
 const direct=tiers.flatMap((q,idx)=>([12,18,24] as const).filter(d=>normalizeSkuKey(q[`SKU_${d}_Bln`])===normalizeSkuKey(sku)).map(d=>({idx,d,exact:key(q[`SKU_${d}_Bln`])===key(sku)})));
 if(direct.length)return direct;
 const official=key(sku).match(/^(KLA[A-Z]+)\s*\((12|18|24)-(\d+)\)$/);if(!official)return [];
 return tiers.flatMap((q,idx)=>q.Kode_Tier===official[1]&&q.Max_Harga===Number(official[3])*1000000?[{idx,d:Number(official[2]) as 12|18|24,exact:true}]:[]);
}
const excludedCatalogTab=(name:string)=>/pop[\s-]*up|online.only|e-?commerce|\b(?:non.active|inactive|tamat|old|trade.in|laku6|event|b18g24)\b|^PL Promo$/i.test(name);
function planCatalog(sheets:ParsedSheetData[],mode:SharedUploadMode,base:Record<string,unknown>,promos:ActivePromoRule[],releaseQuarantine=false,partial=false):UploadPlan{
 // Shared master was already verified. Preserve every untouched section and existing metadata.
 const master=structuredClone(base),normalized=normalizeMasterBundle(master),devices=structuredClone(normalized.devices),accessories=structuredClone(normalized.accessories),vas=structuredClone(normalized.masterVas),qoala=structuredClone(normalized.qoalaTiers) as LiveQoalaTier[];
 if(['devices','accessories','masterVas'].some(k=>Array.isArray(master[k])&&(master[k] as unknown[]).length!==normalized[k as 'devices'|'accessories'|'masterVas'].length))throw Error('Master berisi baris tidak valid; upload ditahan agar tidak ada SKU lama yang hilang.');
 const heldRows:HeldUploadRow[]=[],duplicates=new Map<string,number>();
 // Provider workbook has a named full Repricing tab and additional supporting/retired dumps.
 // Do not apply an unidentified Sheet2 price dump to active providers when a full source is present.
 const hasVasRepricing=mode==='MASTER_VAS'&&sheets.some(sh=>/^repricing\s*$/i.test(sh.name)&&strictPriceRows(sh));
 const unidentifiedSupportingTab=(sh:ParsedSheetData)=>hasVasRepricing&&/^sheet\s*\d+$/i.test(sh.name);
 // Detect normalized duplicate articles before any row can change the master. Conservative:
 // all occurrences are withheld even if equal, instead of selecting a first/last price.
 if(partial)for(const sh of sheets){if(isPromoAuditSheetName(sh.name)||excludedCatalogTab(sh.name)||unidentifiedSupportingTab(sh))continue;const det=detectSheetDatasetType(sh.name,sh.rows,sh.rawMatrix);if(det&&mode!=='ALL_SHEETS'&&det!==mode&&!(mode==='MASTER_VAS'&&det==='QOALA')&&!(mode==='QOALA'&&det==='MASTER_VAS'))continue;for(const r of strictPriceRows(sh)||sh.rows){const sku=text(value(r,skuFields,sh.name));if(sku){const k=normalizeSkuKey(sku);duplicates.set(k,(duplicates.get(k)||0)+1);}}}
 const changes:UploadChange[]=[],sections=new Set<string>(),seen=new Map<string,string>(),qPrices=new Map<string,string>(),warnings:string[]=[],releaseEntries:QuarantineEntry[]=[];let unchanged=0,valid=0;
 const recordChange=(section:string,id:string,name:string,before:unknown,after:unknown,displayBefore:string,displayAfter:string)=>{valid++;sections.add(section);if(JSON.stringify(before)===JSON.stringify(after)){unchanged++;return;}changes.push({section,sku:id,name,before:displayBefore,after:displayAfter});};
 for(let sh of sheets){if(isPromoAuditSheetName(sh.name))continue;
  if(excludedCatalogTab(sh.name)||unidentifiedSupportingTab(sh)){if(!partial)throw Error(`Sheet ${sh.name}: channel/status/aturan khusus belum terverifikasi; gunakan preview sebagian untuk menahan tab tersebut.`);heldRows.push({sheet:sh.name,sku:'TAB',reason:'Channel, status lama, promo bersyarat, atau kategori khusus; tab tidak diterapkan.'});continue;}
  const originalRows=strictPriceRows(sh),matrixRows=exactQoalaRows(sh);if(originalRows)sh={...sh,rows:originalRows};
  if(partial&&!originalRows&&!matrixRows){if(sh.rows.length)heldRows.push({sheet:sh.name,sku:'TAB',reason:'Header SKU, nama dan harga resmi tidak terverifikasi; tab tidak diterapkan.'});continue;}
  let detected=detectSheetDatasetType(sh.name,sh.rows,sh.rawMatrix);if(matrixRows&&/qoala|proteksi/i.test(sh.name))detected='QOALA';
  const priceHeader=sh.rows.some(r=>Object.keys(r).some(k=>[...normalFields,...activeFields].map(header).includes(header(k))));
  if(priceHeader&&!/promo|pwp/i.test(sh.name)&&!/(device|accessor|aksesoris|vas|qoala|proteksi)/i.test(sh.name))detected=null;
  if(['SOH','PROMO','TRADE_IN','PROMO_CC_BNPL'].includes(String(detected))){if(partial){heldRows.push({sheet:sh.name,sku:'TAB',reason:'Kategori di luar upload pricelist; tab tidak diterapkan.'});continue;}if(mode==='ALL_SHEETS')throw Error('File mencampur pricelist dengan promo/operasional. Pilih kategori khusus agar tidak terjadi commit sebagian.');continue;}
  let section=detected as string|null;
  if(mode!=='ALL_SHEETS'){
   if(section&&section!==mode&&!(mode==='MASTER_VAS'&&section==='QOALA')&&!(mode==='QOALA'&&section==='MASTER_VAS'))continue;
   section=mode;
  }
  if(!section&&mode==='ALL_SHEETS'&&priceHeader){const first=sh.rows.map(r=>{try{return text(value(r,skuFields,'SKU'));}catch{return '';}}).find(Boolean)||'';const held=blockedCatalogSku(normalized.catalogQuarantine,first);const hits=[devices.some(x=>key(x.SAP_Article)===key(first))?'DEVICES':'',(held?.catalog==='accessory'||accessories.some(x=>key(x.SAP_Article)===key(first)))?'ACCESSORIES':'',(held?.catalog==='vas'||vas.some(x=>key(x.sku)===key(first)))?'MASTER_VAS':''].filter(Boolean);if(hits.length===1)section=hits[0];else throw Error(`Sheet ${sh.name}: kategori belum pasti. Pilih kategori upload yang tepat.`);}
  if(!section||!['DEVICES','ACCESSORIES','MASTER_VAS','QOALA'].includes(section)){if(sh.rows.length&&priceHeader)throw Error(`Sheet ${sh.name}: kategori tidak didukung.`);continue;}
  if(section==='QOALA'&&matrixRows)sh={...sh,rows:matrixRows};
  if(!originalRows&&!matrixRows&&section!=='QOALA'&&section!=='MASTER_VAS')throw Error(`${sh.name}: header SKU, nama produk dan harga tidak terverifikasi.`);
  for(let i=0;i<sh.rows.length;i++){
   const r=sh.rows[i],label=`${sh.name} baris data ${i+1}`,sku=text(value(r,skuFields,label)),name=text(value(r,nameFields,label));
   if(skuFields.map(header).includes(header(sku))&&nameFields.map(header).includes(header(name)))continue;
   if(partial&&sku&&(duplicates.get(normalizeSkuKey(sku))||0)>1){heldRows.push({sheet:sh.name,sku,row:i+1,reason:'SKU ganda/alias ambigu; semua sumber untuk SKU ini ditahan.'});continue;}
   const tierCode=text(value(r,['Kode_Tier','Kode Tier','QOALA Description'],label));
   if(partial&&(section==='QOALA'||section==='MASTER_VAS')&&(tierCode||exactQoalaMatch(qoala,sku).length||/^KLA/i.test(sku))){heldRows.push({sheet:sh.name,sku:sku||tierCode,row:i+1,reason:'Proteksi bertipe tier harus diperiksa dalam upload Qoala ketat agar seluruh tenor dan harga konsisten.'});continue;}
   if(!sku&&(section==='QOALA'||section==='MASTER_VAS')&&tierCode){
    const qidx=qoala.findIndex(q=>key(q.Kode_Tier)===key(tierCode));if(qidx<0||qoala.filter(q=>key(q.Kode_Tier)===key(tierCode)).length!==1)throw Error(`${label}: kode tier proteksi tidak terpetakan eksak.`);const range=text(value(r,['Range_Harga','Harga Unit Gadget'],label));if(range){const parts=range.split(/\s*[-–—]\s*/);if(parts.length!==2||money(parts[0],label)!==qoala[qidx].Min_Harga||money(parts[1],label)!==qoala[qidx].Max_Harga)throw Error(`${label}: rentang harga tier berubah; belum boleh mengganti pemetaan proteksi.`);}
    for(const d of [12,18,24] as const){const prem=money(value(r,[`Premi_${d}_Bln`,`${d} Months`,`${d} Bulan`],label),label),srp=money(value(r,[`SRP_${d}_Bln`,`SRP ${d} Bulan`],label),label);if(prem===undefined&&srp===undefined)continue;const prior=qoala[qidx],qsku=prior[`SKU_${d}_Bln`],declared=text(value(r,[`SKU_${d}_Bln`],label));const held=blockedCatalogSku(normalized.catalogQuarantine,qsku,`${prior.Kode_Tier} (${d}-${prior.Max_Harga/1000000})`);if(held){if(releaseQuarantine)throw Error(`${label}: aktivasi ulang Qoala wajib memakai pricelist SAP dengan SKU persis.`);warnings.push(`${held.sku}: tetap karantina.`);continue;}if(!qsku||declared&&key(declared)!==key(qsku))throw Error(`${label}: SKU tenor berbeda.`);const signature=`QOALA:${key(qsku)}`;if(seen.has(signature))throw Error(`${label}: SKU Qoala ganda.`);seen.set(signature,label);let vi=exactIndex(vas,qsku,x=>x.sku,label);const officialMatches=vas.map((x,i)=>({x,i})).filter(({x})=>exactQoalaMatch(qoala,x.sku).some(q=>q.idx===qidx&&q.d===d&&q.exact));if(vi<0&&officialMatches.length===1)vi=officialMatches[0].i;else if(officialMatches.length>1)throw Error(`${label}: pemetaan SKU VAS Qoala ambigu.`);const v=vas[vi],active=prem??prior[`Premi_${d}_Bln`],normal=srp??prior[`SRP_${d}_Bln`]??v?.hargaNormal;if(!active||srp!==undefined&&active>srp||v&&(!normal||active>normal))throw Error(`${label}: harga premi/SRP tenor belum lengkap atau bertentangan dengan VAS.`);const qPrice=`${normal??''}:${active}`;if(qPrices.has(`${qidx}:${d}`)&&qPrices.get(`${qidx}:${d}`)!==qPrice)throw Error(`${label}: harga Qoala bertentangan antar sheet.`);qPrices.set(`${qidx}:${d}`,qPrice);const next={...prior,[`Premi_${d}_Bln`]:active,...(normal!==undefined?{[`SRP_${d}_Bln`]:normal}:{})};qoala[qidx]=next;recordChange('Proteksi Qoala',qsku,prior.Nama_Paket,prior,next,`Rp${prior[`SRP_${d}_Bln`]??'—'} / Rp${prior[`Premi_${d}_Bln`]}`,`Rp${normal??'—'} / Rp${active}`);if(v&&normal!==undefined){const updated={...v,hargaNormal:normal,hargaJualAktif:active,nominalDiskon:Math.max(0,normal-active)};vas[vi]=updated;recordChange('VAS',qsku,v.namaLayananVas,v,updated,qtyPrice({normal:v.hargaNormal,active:v.hargaJualAktif}),qtyPrice({normal,active}));}}
    continue;
   }
   if(!sku){if(Object.keys(r).some(k=>[...normalFields,...activeFields].map(header).includes(header(k))&&text(r[k])!==''))throw Error(`${label}: ada harga tanpa SKU eksak.`);continue;}
   // Group/heading rows have no price. Do not quietly ignore an article-like row with missing price.
   if(!(section==='MASTER_VAS'||section==='QOALA'?/^[A-Z0-9][A-Z0-9/_. +()-]{1,100}$/i:/^[A-Z0-9][A-Z0-9/_. -]{1,100}$/i).test(sku)){
    if(!text(value(r,normalFields,label))&&!text(value(r,activeFields,label)))continue;
    throw Error(`${label}: SKU tidak valid (${sku}).`);
   }
   if(/\s/.test(sku)&&!text(value(r,normalFields,label))&&!text(value(r,activeFields,label)))continue;
   try {
   if(/non[-\s]?aktif|inactive|discontinued|tamat|draft|closed/i.test(text(value(r,['Status SKU','Status_SKU','Status Layanan','Status_Layanan','Status'],label))))throw Error('Status tidak aktif; tidak memperbarui SKU.');
   if(/pop[\s-]*up|online.only|e-?commerce/i.test(Object.entries(r).filter(([k])=>remarkFields.map(header).includes(header(k))||/channel|store|scope/i.test(k)).map(([,v])=>text(v)).join(' ')))throw Error('Channel khusus belum terverifikasi.');
   const held=blockedCatalogSku(normalized.catalogQuarantine,sku);
   if(held){
    if(!releaseQuarantine){warnings.push(`${held.sku}: tetap karantina (${held.reason}).`);if(partial)heldRows.push({sheet:sh.name,sku,row:i+1,reason:`Karantina aktif: ${held.reason}`});continue;}
    if(key(held.sku)!==key(sku)||(held.catalog==='accessory'?section!=='ACCESSORIES':!['MASTER_VAS','QOALA'].includes(section)))throw Error(`${label}: aktivasi ulang harus memakai SKU dan kategori yang persis.`);
    const status=text(value(r,['Status SKU','Status_SKU','Status Layanan','Status_Layanan','Status'],label));
    if(/non[-\s]?aktif|inactive|discontinued|habis|draft|off|closed/i.test(status)||(held.reason==='RETIRED'&&!/^(active|aktif)$/i.test(status)))throw Error(`${label}: status aktif terbaru harus eksplisit untuk SKU yang dihentikan.`);
    if(!Object.keys(r).some(k=>header(k)==='saparticle')||!Object.keys(r).some(k=>header(k)==='referencesrp')||!Object.keys(r).some(k=>['currentsrpcash','repricingcash'].includes(header(k))))throw Error(`${label}: aktivasi ulang memerlukan pricelist SAP resmi lengkap.`);
    const verification=prices(r,label,undefined,section==='ACCESSORIES'?'ACCESSORIES':'MASTER_VAS');
    if(held.catalog==='vas'&&/\bbundl(?:e|ing)\b|\bpwp\b|wajib\s+device/i.test(`${name} ${verification.remarks}`))throw Error(`${label}: ketentuan bundling/device belum terverifikasi; SKU tetap dikarantina.`);
    const conditional=/weekday|weekend|jusami|berlaku|periode|promo|s\.d\.?|sampai|until|expired|\d{1,2}[/-]\d{1,2}(?:[/-]20\d{2})?/i.test(verification.remarks);
    if(!verification.permanent&&(verification.active!==verification.normal||conditional))throw Error(`${label}: aktivasi ulang hanya untuk harga reguler jelas atau repricing permanen eksplisit; harga promo/berakhir harus tetap dikarantina.`);
    if(releaseEntries.some(x=>x.catalog===held.catalog&&key(x.sku)===key(held.sku)))throw Error(`${label}: aktivasi SKU ganda.`);
    releaseEntries.push(held);changes.push({section:'Aktivasi ulang',sku:held.sku,name:name||held.sku,before:`Karantina • ${held.reason}`,after:'Aktif setelah konfirmasi SPV'});
   }
   const exact=key(sku),signature=`${section}:${exact}`;if(seen.has(signature))throw Error(`${label}: SKU ganda (${sku}); koreksi file sebelum simpan.`);seen.set(signature,label);
   const currentDev=exactIndex(devices,sku,x=>x.SAP_Article,label),currentAcc=exactIndex(accessories,sku,x=>x.SAP_Article,label),currentVas=exactIndex(vas,sku,x=>x.sku,label);
   const qMatches=exactQoalaMatch(qoala,sku);
   if(qMatches.length>1||qMatches.some(x=>!x.exact))throw Error(`${label}: tier Qoala ambigu (${sku}).`);
   if(section==='DEVICES'){
    if(currentAcc>=0||currentVas>=0||qMatches.length)throw Error(`${label}: SKU berada di kategori lain.`);
    const old=devices[currentDev],p=prices(r,label,old?{normal:old.MSRP_Normal,active:old.Harga_SRP_Promo}:undefined);
    const fresh=old?{...old}:parseDeviceObjects([{...r,'SAP Article':sku,'Nama Produk Lengkap':name,'Harga Normal (SRP)':p.normal,'Harga Jual Aktif':p.active}],[],'replace').list[0];
    if(!fresh||(!old&&!name)||key(fresh.SAP_Article)!==exact||(!old&&!/iphone|ipad|macbook|apple watch|airpods/i.test(`${name} ${text(value(r,['Category','Kategori / LOB','Kategori','LOB'],label))}`)))throw Error(`${label}: SKU baru butuh nama dan kategori device yang jelas.`);
    const next:MasterDevice={...fresh,MSRP_Normal:p.normal,Harga_SRP_Promo:p.active,Nominal_Diskon:p.diskon};if(!old){next.Device_ID=sku;devices.push(next);addIndex(devices,devices.length-1,x=>x.SAP_Article);}else devices[currentDev]=next;
    recordChange('Device',sku,next.Model_Varian,old,next,old?qtyPrice({normal:old.MSRP_Normal,active:old.Harga_SRP_Promo}):'SKU baru',qtyPrice(p));
   }else if(section==='ACCESSORIES'){
    if(currentDev>=0||currentVas>=0||qMatches.length)throw Error(`${label}: SKU berada di kategori lain.`);
    const old=accessories[currentAcc],p=prices(r,label,old?{normal:old.Harga_Normal,active:old.Harga_Promo}:undefined,'ACCESSORIES'),brand=text(value(r,['Brand / Merek','Brand','Merek'],label));
    const fresh=old?{...old}:parseAccessoryObjects([{...r,...Object.fromEntries(skuFields.map(k=>[k,sku.replace(/ /g,'')])),'Nama Produk Lengkap':name,'Harga Normal (SRP)':p.normal,'Harga Jual Aktif':p.active}],[],'replace').list[0];
    if(!fresh||(!old&&(!name||!brand))||normalizeSkuKey(fresh.SAP_Article)!==normalizeSkuKey(sku))throw Error(`${label}: SKU baru butuh nama dan brand aksesoris yang jelas.`);
    const next:AccessoryItem={...fresh,Harga_Normal:p.normal,Harga_Promo:p.active,Nominal_Diskon:p.diskon,...(p.permanent?{Keterangan_Promo:p.remarks}:{}),...(held?{Status_SKU:"Active"}:{})};if(p.permanent)warnings.push(`${sku}: repricing permanen terverifikasi; Reference SRP historis dipertahankan, diskon Rp0.`);if(!old){next.Acc_ID=sku;next.SAP_Article=sku;if(next.Barcode_EAN===sku.replace(/ /g,''))next.Barcode_EAN=sku;accessories.push(next);addIndex(accessories,accessories.length-1,x=>x.SAP_Article);}else accessories[currentAcc]=next;
    recordChange('Aksesoris',sku,next.Nama_Produk,old,next,old?qtyPrice({normal:old.Harga_Normal,active:old.Harga_Promo}):'SKU baru',qtyPrice(p));
   }else{
    if(currentDev>=0||currentAcc>=0)throw Error(`${label}: SKU berada di kategori lain.`);
    if(section==='QOALA'&&!qMatches.length)throw Error(`${label}: SKU proteksi belum terpetakan ke tier/tenor master; tidak membuat tier atau harga tak terverifikasi.`);
    const old=vas[currentVas];const q=qMatches[0];
    if(q){const prior=qoala[q.idx],oldActive=prior[`Premi_${q.d}_Bln`],oldNormal=prior[`SRP_${q.d}_Bln`];
     const p=prices(r,label,{normal:oldNormal??old?.hargaNormal??0,active:oldActive},'MASTER_VAS');
     const qPrice=`${p.normal}:${p.active}`;if(qPrices.has(`${q.idx}:${q.d}`)&&qPrices.get(`${q.idx}:${q.d}`)!==qPrice)throw Error(`${label}: harga Qoala bertentangan antar sheet.`);qPrices.set(`${q.idx}:${q.d}`,qPrice);const next={...prior,[`Premi_${q.d}_Bln`]:p.active,[`SRP_${q.d}_Bln`]:p.normal};qoala[q.idx]=next;
     recordChange('Proteksi Qoala',sku,prior.Nama_Paket,prior,next,`Rp${oldNormal??'—'} / Rp${oldActive}`,qtyPrice(p));
     if(old){const v={...old,hargaNormal:p.normal,hargaJualAktif:p.active,nominalDiskon:p.diskon,...(held?{statusLayanan:'Active'}:{})};vas[currentVas]=v;recordChange('VAS',sku,old.namaLayananVas,old,v,qtyPrice({normal:old.hargaNormal,active:old.hargaJualAktif}),qtyPrice(p));}else if(held){const fresh=parseMasterVasObjects([{...r,'SKU / Article Code':sku,'Nama Layanan VAS':name,'Harga Normal (SRP)':p.normal,'Harga Jual Aktif':p.active}],[],'replace').list[0];if(!fresh||key(fresh.sku)!==exact||!name)throw Error(`${label}: artikel proteksi belum lengkap.`);const v={...fresh,hargaNormal:p.normal,hargaJualAktif:p.active,nominalDiskon:p.diskon,statusLayanan:'Active'};vas.push(v);addIndex(vas,vas.length-1,x=>x.sku);recordChange('VAS',sku,v.namaLayananVas,undefined,v,'SKU baru',qtyPrice(p));}
     continue;
    }
    const p=prices(r,label,old?{normal:old.hargaNormal,active:old.hargaJualAktif}:undefined,'MASTER_VAS'),provider=text(value(r,['Provider / Brand','Provider_Brand','Provider','Brand'],label));
    if(!old&&(!Object.keys(r).some(k=>header(k)==='saparticle')||!Object.keys(r).some(k=>header(k)==='referencesrp')||!Object.keys(r).some(k=>['currentsrpcash','repricingcash'].includes(header(k)))))throw Error(`${label}: SKU VAS baru hanya diterima dari pricelist SAP resmi (Reference SRP dan harga aktual).`);
    if(!old&&(!text(value(r,['Kategori VAS','Kategori_VAS'],label))||!text(value(r,['Durasi / Tenor Kontrak','Durasi_Tenor_Kontrak','Durasi','Tenor'],label))||!text(value(r,['Kompatibilitas Device','Kompatibilitas_Device','Kompatibilitas'],label))||/\bbundl(?:e|ing)\b|\bpwp\b|wajib\s+device/i.test(`${name} ${p.remarks}`)))throw Error(`${label}: SKU VAS baru memerlukan kategori, durasi, kompatibilitas resmi dan bukan bundling tanpa rule.`);
    if(/\bbundl(?:e|ing)\b|\bpwp\b|wajib\s+device/i.test(`${name} ${p.remarks}`))throw Error(`${label}: aturan bundling belum terverifikasi.`);
    const fresh=old?{...old}:parseMasterVasObjects([{...r,'SKU / Article Code':sku,'Nama Layanan VAS':name,'Harga Normal (SRP)':p.normal,'Harga Jual Aktif':p.active}],[],'replace').list[0];
    if(!fresh||(!old&&(!name||!provider))||key(fresh.sku)!==exact||(!old&&(/QOALA/i.test(provider)||/^KLA/i.test(sku))))throw Error(`${label}: SKU VAS baru memerlukan provider dan nama; Qoala harus sudah terpetakan.`);
    const next:MasterVasItem={...fresh,hargaNormal:p.normal,hargaJualAktif:p.active,nominalDiskon:p.diskon,...(p.permanent?{keteranganPromoBr:p.remarks}:{}),...(held?{statusLayanan:"Active"}:{})};if(p.permanent)warnings.push(`${sku}: repricing permanen terverifikasi; Reference SRP historis dipertahankan, diskon Rp0.`);if(old)vas[currentVas]=next;else{vas.push(next);addIndex(vas,vas.length-1,x=>x.sku);}
    recordChange('VAS provider & proteksi',sku,next.namaLayananVas,old,next,old?qtyPrice({normal:old.hargaNormal,active:old.hargaJualAktif}):'SKU baru',qtyPrice(p));
   }
   }catch(err){if(!partial)throw err;heldRows.push({sheet:sh.name,sku,row:i+1,reason:err instanceof Error?err.message:'Baris tidak dapat diverifikasi.'});}
  }
 }
 if(!valid&&!heldRows.length)throw Error('Tidak ada SKU dengan harga valid dari kategori ini. Data lama tidak berubah.');
 if(sections.has('Device'))master.devices=devices;if(sections.has('Aksesoris'))master.accessories=accessories;if(sections.has('VAS')||sections.has('VAS provider & proteksi'))master.masterVas=vas;if(sections.has('Proteksi Qoala'))master.qoalaTiers=qoala;
 return{kind:'catalog',master,promos,changes,sections:[...sections],unchanged,warnings,...(releaseEntries.length?{releaseEntries}:{}),...(partial?{held:heldRows}:{})};
}
const ids=(a:string[]|undefined)=>(a||[]).map(key).sort().join('|');
const promoIdentity=(p:ActivePromoRule)=>[key(p.code),p.scope==='Provider'?'VAS':p.scope,p.promoType,ids(p.targetSkus),p.targetSkus.length?'':ids(p.targetKeywords),ids(p.requiredDeviceSkus),Boolean(p.requiredWithDevice),key(p.providerName)].join('::');
const promoDisplay=(p:ActivePromoRule)=>`${p.isActive?'Aktif':'Nonaktif'} • ${p.discountType} ${p.discountValue} • ${p.startDate||p.periodLabel}–${p.endDate||'—'}`;
function planPromo(sheets:ParsedSheetData[],mode:SharedUploadMode,master:Record<string,unknown>,existing:ActivePromoRule[],partial=false):UploadPlan{
 const base=normalizeMasterBundle(master),dev=base.devices.map(x=>key(x.SAP_Article)),acc=base.accessories.map(x=>key(x.SAP_Article)),vas=[...base.masterVas.map(x=>key(x.sku)),...base.qoalaTiers.flatMap(q=>[q.SKU_12_Bln,q.SKU_18_Bln,q.SKU_24_Bln].map(key))];
 const warnings:string[]=[],converted:StandardPromoTemplateRow[]=[],reviewed:string[]=[],skip:string[]=[],held:HeldUploadRow[]=[],blockedCodes=new Set<string>();
 for(const sh of sheets){
  if(isPromoAuditSheetName(sh.name)){skip.push(`${sh.name} (audit)`);continue;}
  if(/pop[\s-]*up|e-?commerce|online.only/i.test(sh.name)){skip.push(`${sh.name} (channel khusus belum terverifikasi)`);if(partial)held.push({sheet:sh.name,sku:'TAB',reason:'Channel khusus belum terverifikasi; tab tidak diterapkan.'});continue;}
  const detected=detectSheetDatasetType(sh.name,sh.rows,sh.rawMatrix);if(['SOH','DEVICES','ACCESSORIES','MASTER_VAS','QOALA','TRADE_IN','PROMO_CC_BNPL'].includes(String(detected))){skip.push(`${sh.name} (kategori ${detected})`);continue;}
  const conversion=convertPromoSheetsToStandard([sh]);
  if(!conversion.rows.length&&detected!=='PROMO'){skip.push(`${sh.name} (format di luar promo yang didukung)`);continue;}
  if(partial&&conversion.rowErrors.length){for(const r of conversion.rows)blockedCodes.add(key(r['Kode Promo']));for(const e of conversion.rowErrors)held.push({sheet:sh.name,sku:'TAB',row:e.rowNumber,reason:e.reason+'; aturan dalam tab ini ditahan karena kelompok promo belum lengkap.'});continue;}
  if(conversion.rowErrors.length)throw Error(`Promo ${sh.name} belum valid: ${conversion.rowErrors.length} baris bermasalah. ${conversion.rowErrors.slice(0,3).map(r=>`#${r.rowNumber}: ${r.reason}`).join('; ')}`);
  if(!conversion.rows.length){skip.push(`${sh.name} (tidak ada aturan promo)`);continue;}
  reviewed.push(sh.name);
  for(const r of conversion.rows){const vasScope=r.Scope==='VAS'||r.Scope==='Provider';if((mode==='PROMO_VAS')!==vasScope){warnings.push(`${sh.name}: aturan kategori lain dipertahankan di master (tidak diimpor).`);continue;}if(/pop[\s-]*up|online.only|e-?commerce/i.test(`${r['Nama Promo']} ${r.Keterangan||''}`)){warnings.push(`${sh.name}: aturan ${r['Kode Promo']} channel khusus tidak diterapkan.`);if(partial){blockedCodes.add(key(r['Kode Promo']));held.push({sheet:sh.name,sku:key(r['Kode Promo']),reason:'Channel khusus belum terverifikasi.'});}continue;}converted.push(r);}
 }
 warnings.push(`${reviewed.length}/${sheets.length} tab promo diperiksa; ${skip.length} tab tidak diterapkan.`);if(skip.length)warnings.push(...skip.map(x=>`Tab dilewati: ${x}`));
 if(!converted.length&&!held.length)throw Error('Tidak ada aturan promo valid untuk kategori ini. '+warnings.slice(0,3).join(' '));
 if(partial){
  const groups=new Map<string,StandardPromoTemplateRow[]>();for(const r of converted){const code=key(r['Kode Promo']);if(!code)throw Error('Kode promo tidak teridentifikasi. Tidak ada perubahan.');const group=groups.get(code)||[];group.push(r);groups.set(code,group);}
  let promos=[...existing],changes:UploadChange[]=[],unchanged=0;
  for(const [code,group] of groups){if(blockedCodes.has(code)){held.push({sheet:'Promo',sku:code,reason:'Kode sama muncul dalam tab bermasalah; kelompok promo dipertahankan.'});continue;}
   try{const p=planPromoRules(group,mode,master,promos,[],true);promos=p.promos;changes.push(...p.changes);unchanged+=p.unchanged;warnings.push(...p.warnings);}catch(e){held.push({sheet:'Promo',sku:code,reason:e instanceof Error?e.message:'Kelompok promo tidak dapat diverifikasi.'});}
  }
  return {kind:'promo',master,promos,changes,sections:['Promo'],unchanged,warnings:[...new Set(warnings)],held};
 }
 return planPromoRules(converted,mode,master,existing,warnings);
}
function planPromoRules(converted:StandardPromoTemplateRow[],mode:SharedUploadMode,master:Record<string,unknown>,existing:ActivePromoRule[],warnings:string[],holdOnQuarantine=false):UploadPlan{
 const base=normalizeMasterBundle(master),dev=base.devices.map(x=>key(x.SAP_Article)),acc=base.accessories.map(x=>key(x.SAP_Article)),vas=[...base.masterVas.map(x=>key(x.sku)),...base.qoalaTiers.flatMap(q=>[q.SKU_12_Bln,q.SKU_18_Bln,q.SKU_24_Bln].map(key))];
 const groupConditions=new Map<string,string>();
 for(const r of converted){const parsedRow=parseActivePromoObjects([r as unknown as Record<string,unknown>],[],'replace').list[0];if(!parsedRow)throw Error(`Promo ${r['Kode Promo']}: aturan tidak dapat diverifikasi; tidak ada perubahan.`);const group=[parsedRow.code,parsedRow.scope,parsedRow.promoType,parsedRow.discountType,parsedRow.discountValue,parsedRow.title,ids(parsedRow.requiredDeviceSkus)].join('|');const condition=JSON.stringify([parsedRow.startDate,parsedRow.endDate,parsedRow.periodLabel,parsedRow.providerName,parsedRow.minTransaction,parsedRow.isActive]);if(groupConditions.has(group)&&groupConditions.get(group)!==condition)throw Error(`Promo ${r['Kode Promo']}: periode/kondisi bertentangan antar tab.`);groupConditions.set(group,condition);}
 const parsed=parseActivePromoObjects(converted as unknown as Record<string,unknown>[],[],'replace').list;
 const newPromos=[...existing],changes:UploadChange[]=[],seen=new Set<string>();let unchanged=0;
 for(const original of parsed){const p={...original,targetKeywords:original.targetSkus.length?[]:original.targetKeywords};const code=key(p.code),identity=promoIdentity(p),isVas=p.scope==='VAS'||p.scope==='Provider';if(p.targetSkus.some(s=>blockedCatalogSku(base.catalogQuarantine,s))||p.requiredDeviceSkus?.some(s=>blockedCatalogSku(base.catalogQuarantine,s))){if(holdOnQuarantine)throw Error('Target SKU karantina; seluruh kelompok promo ditahan.');warnings.push(`Promo ${code}: target karantina; aturan lama dipertahankan.`);continue;}if(!code||!p.targetSkus.length)throw Error(`Promo ${code}: target SKU eksak wajib ada; keyword saja belum aman.`);
  if((mode==='PROMO_VAS')!==isVas)throw Error(`Promo ${code}: kategori salah. Pilih ${isVas?'Promo VAS':'Promo Device & ACC'}.`);
  if(p.targetSkus.some(s=>!(isVas?vas:p.scope==='Device'?dev:acc).includes(key(s)))||p.requiredDeviceSkus?.some(s=>!dev.includes(key(s))))throw Error(`Promo ${code}: SKU target atau device wajib belum terdaftar eksak di master.`);
  if(!Number.isFinite(p.discountValue)||p.discountValue<0||(p.discountType==='PERCENT'&&p.discountValue>100)||(p.discountType==='PROMO_PRICE'&&p.discountValue<=0))throw Error(`Promo ${code}: nominal diskon tidak valid.`);
  if(p.startDate&&p.endDate&&p.startDate>p.endDate)throw Error(`Promo ${code}: periode terbalik.`);
  if(!p.endDate&&/\b(?:\d{1,2}[/-]\d{1,2}|\d{1,2}\s+(?:jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des|dec))\b/i.test(p.periodLabel)&&!/(further notice|selamanya|permanen)/i.test(p.periodLabel))throw Error(`Promo ${code}: akhir periode belum terverifikasi; tidak dianggap permanen.`);
  if(seen.has(identity))throw Error(`Promo ${code}: aturan ganda atau ambigu.`);seen.add(identity);
  const idxs=newPromos.map((x,i)=>({x,i})).filter(x=>promoIdentity(x.x)===identity);
  if(idxs.length>1||newPromos.some(x=>key(x.code)===code&&(x.scope==='Provider'?'VAS':x.scope)===(p.scope==='Provider'?'VAS':p.scope)&&promoIdentity(x)!==identity&&x.targetSkus.some(s=>p.targetSkus.includes(s))))throw Error(`Promo ${code}: target bertumpuk dengan aturan lama. Upload kelompok aturan lengkap dengan identitas sama.`);
  const prev=idxs[0]?.x,updated={...p,id:prev?.id||p.id};if(prev&&JSON.stringify(prev)===JSON.stringify(updated)){unchanged++;continue;}if(prev)newPromos[idxs[0].i]=updated;else newPromos.push(updated);
  changes.push({section:'Promo',sku:code,name:p.title,before:prev?promoDisplay(prev):'Aturan baru',after:promoDisplay(updated)});
 }
 if(!parsed.length)throw Error('Tidak ada aturan promo yang lolos validasi.');
 // Legacy dedup signature does not include targets; refuse if it would silently drop any rule.
 if(deduplicateActivePromos(newPromos).length!==newPromos.length)throw Error('Aturan promo bertumpuk dengan signature lama; tidak ada promo yang ditimpa.');
 return{kind:'promo',master,promos:newPromos,changes,sections:['Promo'],unchanged,warnings:[...new Set(warnings)]};
}
export function planSharedUpload(fileName:string,buffer:ArrayBuffer,mode:SharedUploadMode,master:Record<string,unknown>,promos:ActivePromoRule[],releaseQuarantine=false,partial=false):UploadPlan{
 if(partial&&releaseQuarantine)throw Error('Mode sebagian tidak dapat mengaktifkan kembali SKU karantina. Gunakan upload ketat terpisah.');
 if(!UPLOAD_MODES.includes(mode)||!/[.](xlsx|xls|csv)$/i.test(fileName)||buffer.byteLength<1||buffer.byteLength>4_000_000)throw Error('Gunakan XLSX, XLS atau CSV hingga 4 MB.');
 const {sheets}=readWorkbookSheetsFromBuffer(fileName,buffer,'ALL_SHEETS',undefined,true);if(sheets.length>SHARED_UPLOAD_MAX_SHEETS||sheets.reduce((a,s)=>a+s.rows.length,0)>SHARED_UPLOAD_MAX_ROWS)throw Error('File melebihi batas jumlah baris/lembar. Pisahkan berdasarkan kategori.');
 return mode==='PROMO'||mode==='PROMO_VAS'?planPromo(sheets,mode,master,promos,partial):planCatalog(sheets,mode,master,promos,releaseQuarantine,partial);
}
