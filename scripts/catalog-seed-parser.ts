// Editor-only seed helper: exact Revisi17 parsing + strict source reconciliation.
import {isSpreadsheetHeaderOrJunk,parsePricelistDevicesRows,parsePricelistAccessoriesRows,parseMergedMasterDevices,parseMergedMasterAccessories,parseMasterVasRows,parseQoalaTiersRows,parseBankAndBnplRows,parsePromoCcBnplTableRows,parseTradeInRows,parseLobDevicesRows} from '../src/utils/csvParser';
import {applyProdukFokusToAccessory,applyProdukFokusToDevice,parseProdukFokusRows} from '../src/lib/produkFokus';
import {normalizeMasterBundle} from '../src/lib/dataNormalizer';
import {MASTER_CACHE_SCHEMA_VERSION} from '../src/lib/masterStorage';
export const requiredKeys=['PRICE_LIST_APPLE_DEVICE','PRICE_LIST_ACCESSORIES','MASTER_DEVICES','MASTER_ACCESSORIES','PROTEKSI_QOALA','PRICE_LIST_QOALA','PRICELIST_VAS','MASTER_VAS','PROMO_CC_BNPL','TRADEIN_LAKU6','LEGACY_APPLE_DEVICES','PRODUK_FOKUS'] as const;
type Rows=string[][];type Catalog=Record<string,Rows>;
type Price={sku:string;normal:number;active:number;description:string};
const text=(v:unknown)=>String(v??'').trim();
const key=(v:string)=>v.trim().toUpperCase().replace(/[\s/-]+/g,'');
const skuOk=(s:string,vas=false)=>vas?/^[a-z0-9][a-z0-9/_. +()-]{2,100}$/i.test(s):/^[a-z0-9][a-z0-9/_. -]{2,100}$/i.test(s);
// Only explicit integer IDR, conventional thousands separators; do not silently strip arbitrary chars.
function money(raw:unknown,allowBlank=false){const original=text(raw),s=original.replace(/^(?:rp|idr)\s*/i,'').replace(/\s+/g,'').replace(/,-$/,'');if(allowBlank&&(!s||s==='-'||s==='—'))return 0;if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+,00|\d{1,3}(?:,\d{3})+\.00|\d+[.,]00)$/.test(s))throw Error('PRICE_FORMAT');const clean=s.replace(/[.,]00$/,'').replace(/[.,]/g,'');const n=Number(clean);if(!Number.isSafeInteger(n)||n<0)throw Error('PRICE_FORMAT');return n;}
function percent(raw:unknown){const s=text(raw);if(!/^\d+(?:[.,]\d+)?\s*%?$/.test(s))throw Error('PERCENT_FORMAT');const n=Number(s.replace('%','').replace(',','.'));if(!Number.isFinite(n)||n<0||n>100)throw Error('PERCENT_FORMAT');return n;}
function issue(issues:Record<string,number>,name:string){issues[name]=(issues[name]||0)+1;}
function priceMap(rows:Rows,kind:'device'|'accessory'|'vas',issues:Record<string,number>){const map=new Map<string,Price>();const error=(s:string)=>issue(issues,kind+'_'+s);
 for(const r of rows){const sku=text(r[1]),desc=text(r[kind==='device'?2:3]);if(!sku||isSpreadsheetHeaderOrJunk(sku))continue;if(kind!=='device'&&(isSpreadsheetHeaderOrJunk(text(r[0]))||/PT\. MAP|Digimap/i.test(text(r[0]))))continue;
  // Explicit section heading has no description and no price cells. Nonempty malformed data is not dropped.
  const priceCells=kind==='device'?[r[5],r[6]]:[r[5],r[6],r[7]];if(!desc&&priceCells.every(x=>!text(x)||text(x)==='-'||text(x)==='0'))continue;
  try{if(!skuOk(sku,kind==='vas')||!desc)throw Error('SKU_FORMAT');const normal=money(r[5]);if(!normal)throw Error('PRICE_MISSING');let active:number;if(kind==='device'){active=money(r[6],true)||normal;}else{const current=money(r[6],true);if(/\n/.test(text(r[7])))throw Error('CONDITIONAL_PRICE_NOT_VERIFIED');const reprice=money(r[7],true);if(!current&&!reprice)throw Error('PRICE_MISSING');active=reprice||current;}if(active<=0||(active>normal&&!(kind!=='device'&&money(r[7],true)===active&&/repricing/i.test(text(r[9]))&&/selamanya|permanen(?:t)?/i.test(text(r[9])))))throw Error('PRICE_CONFLICT');const k=key(sku),p={sku:sku.toUpperCase(),normal,active,description:desc};const old=map.get(k);if(old&&(old.sku!==p.sku||old.normal!==p.normal||old.active!==p.active||old.description!==p.description))throw Error('DUPLICATE_CONFLICT');map.set(k,p);}catch(e){error(e instanceof Error?e.message:'PRICE_FORMAT');}
 }
 if(!map.size)error('EMPTY');return map;}
function reconcile<T>(rows:T[],official:Map<string,Price>,kind:string,sku:(r:T)=>string,normal:(r:T)=>number,active:(r:T)=>number,issues:Record<string,number>){const seen=new Set<string>();for(const r of rows){const k=key(sku(r)),p=official.get(k);if(seen.has(k))issue(issues,kind+'_DUPLICATE_MERGED');seen.add(k);if(!p)issue(issues,kind+'_NOT_IN_OFFICIAL_PL');else if(p.sku!==sku(r).trim().toUpperCase()||normal(r)!==p.normal||active(r)!==p.active)issue(issues,kind+'_PRICE_MISMATCH');}for(const k of official.keys())if(!seen.has(k))issue(issues,kind+'_OFFICIAL_SKU_MISSING');}
function strictHeader(rows:Rows,aliases:RegExp[]){for(let i=0;i<Math.min(rows.length,15);i++){const hs=rows[i].map(c=>text(c));const indexes=aliases.map(a=>hs.findIndex(h=>a.test(h)));if(indexes.every(x=>x>=0)&&new Set(indexes).size===indexes.length)return {i,indexes};}throw Error('HEADER_NOT_VERIFIED');}
function validateVas(rows:Rows,issues:Record<string,number>){const list=parseMasterVasRows(rows),map=new Map<string,Price>();try{const h=strictHeader(rows,[/^(?:sku\s*\/\s*article code|sku|article code)$/i,/nama layanan/i,/harga normal/i,/harga jual aktif|harga jual$/i]);for(const r of rows.slice(h.i+1)){const [si,di,ni,ai]=h.indexes,sku=text(r[si]),desc=text(r[di]);if(!sku&&!desc)continue;if(isSpreadsheetHeaderOrJunk(sku)&&sku)continue;try{if(!skuOk(sku,true)||!desc)throw Error('SKU_FORMAT');const normal=money(r[ni]),active=money(r[ai],true)||normal;if(!normal||!active||active>normal)throw Error('PRICE_CONFLICT');const k=key(sku);if(map.has(k))throw Error('DUPLICATE_CONFLICT');map.set(k,{sku:sku.toUpperCase(),description:desc,normal,active});}catch(e){issue(issues,'vas_'+(e instanceof Error?e.message:'PRICE_FORMAT'));}}}catch{issue(issues,'vas_HEADER_NOT_VERIFIED');}reconcile(list,map,'vas',r=>r.sku,r=>r.hargaNormal,r=>r.hargaJualAktif,issues);if(!list.length)issue(issues,'vas_EMPTY');return list;}
function validateQoala(rows:Rows,alternateRows:Rows,issues:Record<string,number>){const result=parseQoalaTiersRows(rows),codes=new Set<string>();
 const source=(values:Rows)=>{const map=new Map<string,{low:number;high:number;prices:number[]}>();for(const r of values){const code=text(r[1]).toUpperCase();if(!/^KLA[A-Z]+$/.test(code)||/^QOA-/i.test(text(r[0])))continue;try{if(map.has(code))throw Error('TIER_CONFLICT');const range=text(r[0]).split(/\s*[-–—]\s*/);if(range.length!==2)throw Error('RANGE_NOT_VERIFIED');const low=money(range[0]),high=money(range[1]),prices=[money(r[2]),money(r[3]),money(r[4])];if(low<0||high<=low||prices.some(n=>n<=0))throw Error('RANGE_NOT_VERIFIED');map.set(code,{low,high,prices});}catch(e){issue(issues,'qoala_'+(e instanceof Error?e.message:'TIER_CONFLICT'));}}return map;};
 const first=source(rows),second=source(alternateRows);for(const tier of result){const exact=first.get(tier.Kode_Tier),other=second.get(tier.Kode_Tier);if(!exact||!other){issue(issues,'qoala_MISSING_EXPLICIT_TIER');continue;}if(JSON.stringify(exact)!==JSON.stringify(other)){issue(issues,'qoala_OFFICIAL_SOURCE_CONFLICT');continue;}if(exact.prices[0]!==tier.Premi_12_Bln||exact.prices[1]!==tier.Premi_18_Bln||exact.prices[2]!==tier.Premi_24_Bln){issue(issues,'qoala_PREMIUM_NOT_VERIFIED');continue;}tier.Min_Harga=exact.low;tier.Max_Harga=exact.high;codes.add(tier.Kode_Tier);}
 const ordered=[...result].sort((a,b)=>a.Min_Harga-b.Min_Harga);if(!ordered.length||ordered[0].Min_Harga!==0||ordered.some((t,i)=>i>0&&t.Min_Harga!==ordered[i-1].Max_Harga+1))issue(issues,'qoala_RANGE_GAP_OR_OVERLAP');if(codes.size!==result.length||first.size!==result.length||second.size!==result.length||!result.length)issue(issues,'qoala_MISSING_EXPLICIT_TIER');return result;
}
function validateFinance(rows:Rows,issues:Record<string,number>){
 const canonical:Rows=[['Promo ID','Kategori Payment','Provider Partner','Nama Program','Tenor Bulan','Suku Bunga Pct','Biaya Layanan Admin','Min Transaksi','Diskon Cashback Nominal','Free Cicilan','Kode Voucher','Syarat Ketentuan','Kuota Status']];
 const byId=new Map<string,{terms:number[];interest:number;min:number;cash:number;admin:number;adminPct:boolean}>();
 try{const h=strictHeader(rows,[/^promo\s*id$/i,/kategori\s*payment/i,/provider\s*partner|^provider$/i,/tenor/i,/suku\s*bunga|^bunga/i,/biaya\s*(?:layanan|admin)|^admin$/i,/min(?:imal)?\.?\s*transaksi/i]);const hr=rows[h.i],sub=rows[h.i+1]||[],find=(rx:RegExp)=>hr.findIndex(x=>rx.test(text(x))),cashCol=find(/cashback|nominal\s*diskon/i)>=0?find(/cashback|nominal\s*diskon/i):sub.findIndex(x=>/^cashback$/i.test(text(x))),freeCol=find(/free\s*cicilan/i)>=0?find(/free\s*cicilan/i):sub.findIndex(x=>/^free\s*cicilan$/i.test(text(x))),voucherCol=find(/kode\s*voucher/i),termsCol=find(/syarat|ketentuan/i),isSub=cashCol>=0&&/^cashback$/i.test(text(sub[cashCol]));if(cashCol<0)throw Error('HEADER_NOT_VERIFIED');
 for(let row=h.i+1+(isSub?1:0);row<rows.length;row++){const r=rows[row];const [ii,ki,pi,ti,bi,ai,mi]=h.indexes,rawId=text(r[ii]),category=text(r[ki]),provider=text(r[pi]);if(!rawId&&!category&&!provider)continue;if(/TOTAL|RATA-RATA/i.test(rawId)||/TOTAL|RATA-RATA/i.test(category))continue;
 try{const bank=/^kartu kredit$/i.test(category),bnpl=/^paylater & multifinance$/i.test(category);if(!bank&&!bnpl||!provider)throw Error('PAYMENT_CATEGORY');const tenor=text(r[ti]);if(!/^\d+(?:\s*[,/;]\s*\d+)*(?:\s*bulan)?$/i.test(tenor))throw Error('TENOR_NOT_VERIFIED');const terms=(tenor.match(/\d+/g)||[]).map(Number);if(terms.some(n=>!Number.isSafeInteger(n)||n<=0))throw Error('TENOR_NOT_VERIFIED');const interest=percent(r[bi]),min=money(r[mi]),cash=money(r[cashCol]),rawAdmin=text(r[ai]),adminPct=rawAdmin.includes('%'),admin=adminPct?percent(rawAdmin):money(rawAdmin);if(!min||bank&&admin!==0)throw Error('PAYMENT_AMOUNT_NOT_VERIFIED');
 const explicit=/^(?:CC|BNPL)-[A-Z0-9-]+$/i.test(rawId),id=explicit?rawId:(bank?'CC':'BNPL')+'-CAT-'+String(row+1).padStart(4,'0');if(byId.has(id))throw Error('PROGRAM_ID_DUPLICATE');byId.set(id,{terms,interest,min,cash,admin,adminPct});const free=freeCol<0?'':text(r[freeCol]);if(free&&!/^(?:0|\d+\s*x|-|—)$/i.test(free))throw Error('FREE_INSTALLMENT_NOT_VERIFIED');canonical.push([id,category,provider,explicit?'':rawId,tenor,text(r[bi]),rawAdmin,String(min),String(cash),free,voucherCol<0?'':text(r[voucherCol]),termsCol<0?'':text(r[termsCol]),'']);
 }catch(e){issue(issues,'finance_'+(e instanceof Error?e.message:'PAYMENT_CATEGORY'));}}
 }catch{issue(issues,'finance_HEADER_NOT_VERIFIED');}
 const list=parseBankAndBnplRows(canonical);if(!byId.size||byId.size!==list.bankPromos.length+list.bnplProviders.length)issue(issues,'finance_PROGRAM_COUNT');
 for(const b of list.bankPromos){const p=byId.get(b.Bank_ID);if(!p||b.Bunga_Pct!==p.interest||b.Min_Transaksi!==p.min||Number((b as any).Nominal_Diskon||0)!==p.cash||JSON.stringify(b.Tenor_Tersedia)!==JSON.stringify(p.terms))issue(issues,'finance_BANK_MISMATCH');}
 for(const b of list.bnplProviders){const p=byId.get(b.BNPL_ID);if(!p||b.Bunga_Bulanan_Pct!==p.interest||b.Min_Transaksi!==p.min||(b.Nominal_Diskon||0)!==p.cash||JSON.stringify(b.Tenor_Tersedia)!==JSON.stringify(p.terms)||(p.adminPct?(b.Biaya_Admin_Pct||0)!==p.admin:b.Biaya_Admin!==p.admin))issue(issues,'finance_BNPL_MISMATCH');}
 return list;
}
function validateTradeIn(rows:Rows,issues:Record<string,number>){const list=parseTradeInRows(rows);try{const h=strictHeader(rows,[/tradein\s*_?id$|^sku\s*\/?\s*id$/i,/brand\s+tipe\s+lama|tipe[_\s]+device|^model$/i,/grade\s*_?a$/i,/grade\s*_?b$/i,/grade\s*_?c$/i]);const seen=new Set<string>();for(const r of rows.slice(h.i+1)){const [ii,mi,ai,bi,ci]=h.indexes,id=text(r[ii]);if(!id||isSpreadsheetHeaderOrJunk(id)||/TOTAL|RATA-RATA/i.test(id))continue;try{if(!/^TI-[A-Z0-9-]+$/i.test(id)||!text(r[mi])||seen.has(id))throw Error('TRADEIN_ID');seen.add(id);const a=money(r[ai]),b=money(r[bi]),c=money(r[ci]),v=list.find(t=>t.TradeIn_ID===id);if(!v||!a||a<b||b<c||v.Harga_Grade_A!==a||(v.Harga_Grade_B||0)!==b||(v.Harga_Grade_C||0)!==c)throw Error('GRADE_MISMATCH');}catch(e){issue(issues,'tradein_'+(e instanceof Error?e.message:'TRADEIN_ID'));}}if(seen.size!==list.length||!seen.size)issue(issues,'tradein_COUNT');}catch{issue(issues,'tradein_HEADER_NOT_VERIFIED');}return list;}
export function prepareSeed(catalog:Catalog){const issues:Record<string,number>={};for(const k of requiredKeys)if(!Array.isArray(catalog[k])||!catalog[k].length)issue(issues,'MISSING_'+k);if(Object.keys(issues).length)return{ok:false,issues,counts:{}};
 const d=priceMap(catalog.PRICE_LIST_APPLE_DEVICE,'device',issues),a=priceMap(catalog.PRICE_LIST_ACCESSORIES,'accessory',issues);
 for(const k of d.keys())if(a.has(k))issue(issues,'CROSS_CATEGORY_SKU_COLLISION');
 const plD=parsePricelistDevicesRows(catalog.PRICE_LIST_APPLE_DEVICE),plA=parsePricelistAccessoriesRows(catalog.PRICE_LIST_ACCESSORIES);reconcile(plD,d,'device_pl',r=>r.SAP_Article,r=>r.Normal_Price,r=>r.Promotion_Price,issues);reconcile(plA,a,'accessory_pl',r=>r.SAP_Article,r=>r.Reference_SRP,r=>r.Repricing_Cash,issues);
 const focus=parseProdukFokusRows(catalog.PRODUK_FOKUS),devices=parseMergedMasterDevices(catalog.MASTER_DEVICES,catalog.PRICE_LIST_APPLE_DEVICE).map(r=>applyProdukFokusToDevice(r,focus)),accessories=parseMergedMasterAccessories(catalog.MASTER_ACCESSORIES,catalog.PRICE_LIST_ACCESSORIES).map(r=>applyProdukFokusToAccessory(r,focus));
 const masterVas=validateVas(catalog.MASTER_VAS,issues),officialVas=priceMap(catalog.PRICELIST_VAS,'vas',issues),qoalaTiers=validateQoala(catalog.PROTEKSI_QOALA,catalog.PRICE_LIST_QOALA,issues),finance=validateFinance(catalog.PROMO_CC_BNPL,issues),tradeInDevices=validateTradeIn(catalog.TRADEIN_LAKU6,issues);
 for(const k of officialVas.keys())if(d.has(k)||a.has(k))issue(issues,'CROSS_CATEGORY_VAS_SKU_COLLISION');
 reconcile(masterVas,officialVas,'vas_official',r=>r.sku,r=>r.hargaNormal,r=>r.hargaJualAktif,issues);
 for(const v of masterVas){const m=v.sku.trim().toUpperCase().match(/^(KLA[A-Z]+)\s*\((12|18|24)-(\d+)\)$/);if(!m)continue;const q=qoalaTiers.find(t=>t.Kode_Tier===m[1]);if(q&&q.Max_Harga===Number(m[3])*1000000){const p=m[2]==='12'?q.Premi_12_Bln:m[2]==='18'?q.Premi_18_Bln:q.Premi_24_Bln;if(p!==v.hargaJualAktif)issue(issues,'qoala_VAS_PREMIUM_CONFLICT');}}
 const bundle=normalizeMasterBundle({devices,accessories,masterVas,qoalaTiers,bankPromos:finance.bankPromos,bnplProviders:finance.bnplProviders,tradeInDevices,lobDevices:parseLobDevicesRows(catalog.LEGACY_APPLE_DEVICES),produkFokus:focus,ccBnplTable:parsePromoCcBnplTableRows(catalog.PROMO_CC_BNPL)});
 reconcile(bundle.devices,d,'device_final',r=>r.SAP_Article,r=>r.MSRP_Normal,r=>r.Harga_SRP_Promo,issues);reconcile(bundle.accessories,a,'accessory_final',r=>r.SAP_Article,r=>r.Harga_Normal,r=>r.Harga_Promo,issues);for(const r of bundle.accessories)if(r.Harga_Promo>r.Harga_Normal&&Number(r.Nominal_Diskon||0)!==0)issue(issues,'accessory_REPRICE_DISCOUNT_CONFLICT');
 for(const row of masterVas){const found=bundle.masterVas.find(v=>key(v.sku)===key(row.sku));if(!found||found.hargaNormal!==row.hargaNormal||found.hargaJualAktif!==row.hargaJualAktif)issue(issues,'vas_NORMALIZATION_MISMATCH');}
 for(const row of finance.bankPromos){const found=bundle.bankPromos.find(v=>v.Bank_ID===row.Bank_ID);if(!found||found.Bunga_Pct!==row.Bunga_Pct||found.Min_Transaksi!==row.Min_Transaksi||JSON.stringify(found.Tenor_Tersedia)!==JSON.stringify(row.Tenor_Tersedia)||Number((found as any).Nominal_Diskon||0)!==Number((row as any).Nominal_Diskon||0))issue(issues,'finance_BANK_NORMALIZATION_MISMATCH');}
 for(const row of finance.bnplProviders){const found=bundle.bnplProviders.find(v=>v.BNPL_ID===row.BNPL_ID);if(!found||found.Bunga_Bulanan_Pct!==row.Bunga_Bulanan_Pct||found.Biaya_Admin!==row.Biaya_Admin||(found.Biaya_Admin_Pct||0)!==(row.Biaya_Admin_Pct||0)||found.Min_Transaksi!==row.Min_Transaksi||(found.Nominal_Diskon||0)!==(row.Nominal_Diskon||0)||JSON.stringify(found.Tenor_Tersedia)!==JSON.stringify(row.Tenor_Tersedia))issue(issues,'finance_BNPL_NORMALIZATION_MISMATCH');}
 for(const row of tradeInDevices){const found=bundle.tradeInDevices.find(v=>v.TradeIn_ID===row.TradeIn_ID);if(!found||found.Harga_Grade_A!==row.Harga_Grade_A||(found.Harga_Grade_B||0)!==(row.Harga_Grade_B||0)||(found.Harga_Grade_C||0)!==(row.Harga_Grade_C||0))issue(issues,'tradein_NORMALIZATION_MISMATCH');}
 if(bundle.qoalaTiers.length!==qoalaTiers.length||bundle.qoalaTiers.some((q,i)=>q.Kode_Tier!==qoalaTiers[i].Kode_Tier||q.Premi_12_Bln!==qoalaTiers[i].Premi_12_Bln||q.Premi_18_Bln!==qoalaTiers[i].Premi_18_Bln||q.Premi_24_Bln!==qoalaTiers[i].Premi_24_Bln))issue(issues,'qoala_NORMALIZATION_MISMATCH');
 const counts={devices:bundle.devices.length,accessories:bundle.accessories.length,vas:bundle.masterVas.length,qoala:bundle.qoalaTiers.length,bank:bundle.bankPromos.length,bnpl:bundle.bnplProviders.length,tradeIn:bundle.tradeInDevices.length,lob:bundle.lobDevices.length,focus:bundle.produkFokus.length};
 if(Object.keys(issues).length)return {ok:false,issues,counts};return{ok:true,issues,counts,bundle:{schemaVersion:MASTER_CACHE_SCHEMA_VERSION,...bundle}};
}

export const quarantineReasons=['RETIRED','PRICE_UNVERIFIED','CONDITIONAL_UNSUPPORTED','SOURCE_CONFLICT'] as const;
type QuarantineReason=typeof quarantineReasons[number];
type QuarantineEntry={catalog:'vas'|'accessory';sku:string;reason:QuarantineReason;sourceRefs:string[]};
type QuarantineManifest={version:1;sourceSha256:string;entries:QuarantineEntry[]};
const quarantineTables={
 vas:[{table:'MASTER_VAS',column:0},{table:'PRICELIST_VAS',column:1}],
 accessory:[{table:'MASTER_ACCESSORIES',column:0},{table:'PRICE_LIST_ACCESSORIES',column:1}],
 device:[{table:'MASTER_DEVICES',column:0},{table:'PRICE_LIST_APPLE_DEVICE',column:1}],
} as const;
const shaOk=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const exactSku=(v:unknown)=>text(v).toUpperCase();
const fieldsExact=(o:unknown,fields:string[]):o is Record<string,unknown>=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===[...fields].sort().join('|');
/**
 * Optional owner-reviewed partial seed. Never mutates or writes source rows.
 * The caller supplies the same verified digest primitive used by the private publisher.
 * Every raw record to omit must be covered by the exact canonical manifest and SHA.
 * Retired absent-in-official rows must still exist in the staged curated input; no invented rows.
 */
export function prepareQuarantinedSeed(catalog:Catalog,rawManifest:unknown,sourceSha:string,hash:(raw:string)=>string){
 const fail=(code:string)=>({ok:false as const,issues:{[code]:1},counts:{}});
 if(!shaOk(sourceSha)||hash(JSON.stringify(catalog))!==sourceSha)return fail('QUARANTINE_SOURCE_HASH_MISMATCH');
 if(!fieldsExact(rawManifest,['version','sourceSha256','entries'])||rawManifest.version!==1||rawManifest.sourceSha256!==sourceSha||!Array.isArray(rawManifest.entries)||rawManifest.entries.length<1||rawManifest.entries.length>1000)return fail('QUARANTINE_MANIFEST_INVALID');
 const manifest:QuarantineManifest={version:1,sourceSha256:sourceSha,entries:[]};
 const excluded=new Map<string,Set<number>>(),seen=new Set<string>();
 const excludedSourceRows={vas:0,accessory:0};
 const matches=(kind:keyof typeof quarantineTables,sku:string)=>{
  const found:{table:string;row:number;ref:string;exact:boolean}[]=[];
  for(const spec of quarantineTables[kind]){
   const values=catalog[spec.table];if(!Array.isArray(values))throw Error('QUARANTINE_SOURCE_TAB_MISSING');
   values.forEach((r,i)=>{const actual=exactSku(r[spec.column]);if(actual&&key(actual)===key(sku)){
    if(isSpreadsheetHeaderOrJunk(actual))throw Error('QUARANTINE_SOURCE_SKU_INVALID');
    found.push({table:spec.table,row:i,ref:spec.table+'!'+String.fromCharCode(65+spec.column)+(i+1),exact:actual===sku});
   }});
  }return found;
 };
 try{
  for(const v of rawManifest.entries){
   if(!fieldsExact(v,['catalog','sku','reason','sourceRefs'])||(v.catalog!=='vas'&&v.catalog!=='accessory')||typeof v.sku!=='string'||v.sku!==v.sku.trim()||!skuOk(v.sku,v.catalog==='vas')||isSpreadsheetHeaderOrJunk(v.sku)||!quarantineReasons.includes(v.reason as QuarantineReason)||!Array.isArray(v.sourceRefs)||v.sourceRefs.length<1||v.sourceRefs.some(s=>typeof s!=='string'))throw Error('QUARANTINE_ENTRY_INVALID');
   const sku=exactSku(v.sku),id=key(sku),kind=v.catalog;
   if(seen.has(id))throw Error('QUARANTINE_DUPLICATE_SKU');
   seen.add(id);
   const found=matches(kind,sku),other=matches(kind==='vas'?'accessory':'vas',sku);
   if(!found.length||found.some(r=>!r.exact)||other.length||matches('device',sku).length)throw Error('QUARANTINE_SKU_MISSING_OR_COLLISION');
   // Compare full set, not just a selected row; a conflicting duplicate may never survive.
   const expected=found.map(x=>x.ref).sort(),given=[...(v.sourceRefs as string[])].sort();
   if(JSON.stringify(expected)!==JSON.stringify(given))throw Error('QUARANTINE_SOURCE_REFS_MISMATCH');
   for(const r of found){const indices=excluded.get(r.table)||new Set<number>();if(indices.has(r.row))throw Error('QUARANTINE_DUPLICATE_SOURCE_ROW');indices.add(r.row);excluded.set(r.table,indices);excludedSourceRows[kind]++;}
   manifest.entries.push({catalog:kind,sku,reason:v.reason as QuarantineReason,sourceRefs:expected});
  }
 }catch(e){return fail(e instanceof Error?e.message:'QUARANTINE_MANIFEST_INVALID');}
 manifest.entries.sort((a,b)=>a.catalog<b.catalog?-1:a.catalog>b.catalog?1:a.sku<b.sku?-1:a.sku>b.sku?1:0);
 const manifestSha256=hash(JSON.stringify(manifest));if(!shaOk(manifestSha256))return fail('QUARANTINE_MANIFEST_HASH_INVALID');
 const filtered:Catalog={...catalog};for(const [table,indices] of excluded)filtered[table]=catalog[table].filter((_,i)=>!indices.has(i));
 const parsed=prepareSeed(filtered);
 const count={vas:manifest.entries.filter(e=>e.catalog==='vas').length,accessory:manifest.entries.filter(e=>e.catalog==='accessory').length};
 const quarantineSummary={manifestSha256,counts:count,excludedSourceRows};
 if(!parsed.ok||!parsed.bundle)return {ok:false as const,issues:parsed.issues,counts:parsed.counts,quarantineSummary};
 // Never include exact source refs in the app bundle. The editor manifest stays private.
 const entries=manifest.entries.map(({catalog,sku,reason})=>({catalog,sku,reason}));
 if(parsed.bundle.masterVas.some(r=>seen.has(key(r.sku)))||parsed.bundle.accessories.some(r=>seen.has(key(r.SAP_Article)))||parsed.bundle.devices.some(r=>seen.has(key(r.SAP_Article))))return fail('QUARANTINE_EXCLUDED_SKU_REAPPEARED');
 return {...parsed,quarantineSummary,bundle:{...parsed.bundle,catalogQuarantine:{version:1 as const,sourceSha256:sourceSha,manifestSha256,entries,counts:count}}};
}
