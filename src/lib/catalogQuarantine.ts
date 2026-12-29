import type {AccessoryItem,MasterVasItem,QoalaTier,MasterDevice} from '@/types/ascg';
export type QuarantineCatalog='vas'|'accessory';
export type QuarantineReason='RETIRED'|'PRICE_UNVERIFIED'|'CONDITIONAL_UNSUPPORTED'|'SOURCE_CONFLICT';
export type QuarantineEntry={catalog:QuarantineCatalog;sku:string;reason:QuarantineReason};
export type QuarantineResolution={catalog:QuarantineCatalog;sku:string;sourceSha256:string;resolvedAt:string;resolvedBy:string};
export type CatalogQuarantine={version:1;sourceSha256:string;manifestSha256:string;entries:QuarantineEntry[];counts:{vas:number;accessory:number};resolved?:QuarantineResolution[]};
const text=(v:unknown)=>String(v??'').trim(),exact=(v:unknown)=>text(v).toUpperCase();
export const quarantineKey=(v:unknown)=>exact(v).replace(/[\s/-]+/g,'');
const sha=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/i.test(x);
const catalog=(x:unknown):x is QuarantineCatalog=>x==='vas'||x==='accessory';
const reason=(x:unknown):x is QuarantineReason=>['RETIRED','PRICE_UNVERIFIED','CONDITIONAL_UNSUPPORTED','SOURCE_CONFLICT'].includes(String(x));
const id=(x:{catalog:QuarantineCatalog;sku:string})=>`${x.catalog}:${quarantineKey(x.sku)}`;
const skuOk=(x:unknown)=>typeof x==='string'&&x===x.trim()&&/^[A-Z0-9][A-Z0-9/_. +()-]{1,100}$/i.test(x);
export function normalizeCatalogQuarantine(raw:unknown):CatalogQuarantine|undefined{
 if(raw===undefined||raw===null)return undefined;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Manifest karantina katalog tidak valid.');
 const r=raw as Partial<CatalogQuarantine>;
 if(r.version!==1||!sha(r.sourceSha256)||!sha(r.manifestSha256)||!Array.isArray(r.entries)||r.entries.length>10000||!r.counts)throw Error('Manifest karantina katalog tidak terverifikasi.');
 const entries:QuarantineEntry[]=[],byId=new Map<string,QuarantineEntry>();
 for(const x of r.entries){if(!x||!catalog(x.catalog)||!skuOk(x.sku)||!reason(x.reason))throw Error('Entri karantina tidak valid.');const item={catalog:x.catalog,sku:x.sku,reason:x.reason};if(byId.has(id(item)))throw Error('Manifest karantina memiliki SKU ganda.');byId.set(id(item),item);entries.push(item);}
 const counts={vas:entries.filter(x=>x.catalog==='vas').length,accessory:entries.filter(x=>x.catalog==='accessory').length};if(r.counts.vas!==counts.vas||r.counts.accessory!==counts.accessory)throw Error('Jumlah manifest karantina tidak sesuai.');
 const resolved:QuarantineResolution[]=[],seen=new Set<string>();if(r.resolved!==undefined&&!Array.isArray(r.resolved))throw Error('Resolusi karantina tidak valid.');
 for(const x of r.resolved||[]){const prior=x&&catalog(x.catalog)&&skuOk(x.sku)?byId.get(id(x)):undefined;if(!prior||exact(prior.sku)!==exact(x.sku)||seen.has(id(x))||!sha(x.sourceSha256)||!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(x.resolvedAt)||!Number.isFinite(Date.parse(x.resolvedAt))||typeof x.resolvedBy!=='string'||!x.resolvedBy.trim()||x.resolvedBy.length>80)throw Error('Resolusi karantina tidak terverifikasi.');seen.add(id(x));resolved.push({catalog:x.catalog,sku:x.sku,sourceSha256:x.sourceSha256,resolvedAt:x.resolvedAt,resolvedBy:x.resolvedBy});}
 return{version:1,sourceSha256:r.sourceSha256!,manifestSha256:r.manifestSha256!,entries,counts,...(resolved.length?{resolved}:{})};
}
export function activeQuarantine(q:CatalogQuarantine|undefined):QuarantineEntry[]{const resolved=new Set((q?.resolved||[]).map(id));return(q?.entries||[]).filter(x=>!resolved.has(id(x)));}
const cache=new WeakMap<CatalogQuarantine,Map<string,QuarantineEntry[]>>();
function lookup(q:CatalogQuarantine){let found=cache.get(q);if(!found){found=new Map();for(const entry of activeQuarantine(q)){const k=quarantineKey(entry.sku),list=found.get(k)||[];list.push(entry);found.set(k,list);}cache.set(q,found);}return found;}
export function blockedCatalogSku(q:CatalogQuarantine|undefined,...values:unknown[]):QuarantineEntry|undefined{if(!q)return;for(const value of values){const hit=lookup(q).get(quarantineKey(value))?.[0];if(hit)return hit;}}
// Qoala tier uses generated KLA...-12M alias; official VAS article may include range.
export function blockedQoalaTier(q:CatalogQuarantine|undefined,tier:QoalaTier):boolean{return ([12,18,24] as const).some(d=>blockedCatalogSku(q,tier[`SKU_${d}_Bln`],`${tier.Kode_Tier} (${d}-${tier.Max_Harga/1_000_000})`,`${tier.Kode_Tier}-${d}M`));}
export function blockedCartSku(q:CatalogQuarantine|undefined,sku:unknown,tiers:readonly QoalaTier[]=[]):boolean{
 if(blockedCatalogSku(q,sku))return true;const canonical=quarantineKey(sku);if(!canonical)return false;
 return tiers.some(t=>blockedQoalaTier(q,t)&&([12,18,24] as const).some(d=>[t[`SKU_${d}_Bln`],`${t.Kode_Tier} (${d}-${t.Max_Harga/1_000_000})`,`${t.Kode_Tier}-${d}M`].some(v=>quarantineKey(v)===canonical)));
}
export const sellableDevices=(rows:readonly MasterDevice[],q?:CatalogQuarantine)=>rows.filter(x=>!blockedCatalogSku(q,x.SAP_Article,x.Barcode_EAN,x.UPC));
export const sellableAccessories=(rows:readonly AccessoryItem[],q?:CatalogQuarantine)=>rows.filter(x=>!blockedCatalogSku(q,x.SAP_Article,x.Barcode_EAN,x.Serial_Number));
export const sellableVas=(rows:readonly MasterVasItem[],q?:CatalogQuarantine)=>rows.filter(x=>!blockedCatalogSku(q,x.sku,x.articleMapemall)&&!/\b(non[-\s]?aktif|inactive|discontinued|habis|draft|off|closed)\b/i.test(x.statusLayanan||''));
// Existing UI may synthesize missing 18m options; withhold the whole tier if any tenor is uncertain.
export const sellableQoala=<T extends QoalaTier>(rows:readonly T[],q?:CatalogQuarantine)=>rows.filter(x=>!blockedQoalaTier(q,x));
export function assertQuarantineTransition(previous:CatalogQuarantine|undefined,next:CatalogQuarantine|undefined,allowResolution=false){
 if(!previous&&!next)return;if(!previous||!next)throw Error('Manifest karantina tidak dapat ditambah/dihapus lewat upload master biasa.');
 const base=(q:CatalogQuarantine)=>JSON.stringify({...q,resolved:undefined});if(base(previous)!==base(next))throw Error('Manifest karantina lama wajib dipertahankan.');
 const p=previous.resolved||[],n=next.resolved||[];if(n.length<p.length||p.some((x,i)=>JSON.stringify(x)!==JSON.stringify(n[i])))throw Error('Riwayat resolusi karantina tidak boleh berubah.');
 if(n.length>p.length&&!allowResolution)throw Error('Aktivasi ulang harus melalui preview upload SPV yang eksplisit.');
}

export function blockedSaleItem(q:CatalogQuarantine|undefined,sku:unknown,data:{devices?:readonly MasterDevice[];accessories?:readonly AccessoryItem[];masterVas?:readonly MasterVasItem[];qoalaTiers?:readonly QoalaTier[];sohItems?:readonly {sku:string;barcode?:string;upc?:string}[]}):boolean{
 if(!q)return false;if(blockedCartSku(q,sku,data.qoalaTiers))return true;const candidate=quarantineKey(sku);if(!candidate)return false;const match=(values:unknown[])=>values.some(v=>quarantineKey(v)===candidate)&&Boolean(blockedCatalogSku(q,...values));
 return Boolean(data.devices?.some(x=>match([x.SAP_Article,x.Barcode_EAN,x.UPC]))||data.accessories?.some(x=>match([x.SAP_Article,x.Barcode_EAN,x.Serial_Number]))||data.masterVas?.some(x=>match([x.sku,x.articleMapemall]))||data.sohItems?.some(x=>match([x.sku,x.barcode,x.upc])));
}

// Pre-index the same exact blocked aliases for read-only bulk catalog filtering.
// Mutations still use the authoritative blockedSaleItem check.
export function buildBlockedSaleSkuLookup(q:CatalogQuarantine|undefined,data:Parameters<typeof blockedSaleItem>[2]):(sku:unknown)=>boolean {
 if(!q)return ()=>false;
 const blocked=new Set(activeQuarantine(q).map(x=>quarantineKey(x.sku)));
 const add=(values:unknown[])=>{for(const v of values){const key=quarantineKey(v);if(key)blocked.add(key);}};
 const index=(values:unknown[])=>{if(blockedCatalogSku(q,...values))add(values);};
 for(const x of data.devices||[])index([x.SAP_Article,x.Barcode_EAN,x.UPC]);
 for(const x of data.accessories||[])index([x.SAP_Article,x.Barcode_EAN,x.Serial_Number]);
 for(const x of data.masterVas||[])index([x.sku,x.articleMapemall]);
 for(const x of data.sohItems||[])index([x.sku,x.barcode,x.upc]);
 for(const t of data.qoalaTiers||[])if(blockedQoalaTier(q,t))for(const d of [12,18,24] as const)add([t[`SKU_${d}_Bln`],`${t.Kode_Tier} (${d}-${t.Max_Harga/1_000_000})`,`${t.Kode_Tier}-${d}M`]);
 return sku=>blocked.has(quarantineKey(sku));
}
