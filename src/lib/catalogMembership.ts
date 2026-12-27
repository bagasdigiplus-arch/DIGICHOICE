import type {CartItem} from "@/types/ascg";
import {normalizeMasterBundle} from "./dataNormalizer";
import {sellableDevices,sellableAccessories,sellableVas,sellableQoala} from "./catalogQuarantine";
import {normalizeSkuKey} from "./storeOperations";
/** Reject retired/held raw SKUs in the classic cart, including a stale browser.
 * The existing server-confirmed finished queues remain immutable. */
export function catalogMembership(bundle:ReturnType<typeof normalizeMasterBundle>){
 const q=bundle.catalogQuarantine;
 const keys=new Set<string>();
 const add=(category:string,sku:unknown)=>{if(sku)keys.add(category+":"+normalizeSkuKey(sku));};
 for(const d of sellableDevices(bundle.devices,q))if(d.Harga_SRP_Promo>0)add("Device",d.SAP_Article);
 for(const a of sellableAccessories(bundle.accessories,q))if(a.Harga_Promo>0)add("Accessory",a.SAP_Article);
 for(const v of sellableVas(bundle.masterVas,q))if(v.hargaJualAktif>0)add("VAS",v.sku);
 for(const t of sellableQoala(bundle.qoalaTiers,q))for(const d of [12,18,24] as const)if(t[`Premi_${d}_Bln`]>0)add("Qoala",t[`SKU_${d}_Bln`]);
 return (i:Pick<CartItem,"category"|"sku">)=>i.category==="Manual"||keys.has(i.category+":"+normalizeSkuKey(i.sku));
}
