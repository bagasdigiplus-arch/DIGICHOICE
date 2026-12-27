import {blockedSaleItem,sellableAccessories,sellableDevices,sellableVas,sellableQoala} from "./catalogQuarantine";
import type {CartBatch,CartItem,SharedStoreOpsPayload} from "@/types/ascg";
import {createBatch,validateMemberMapPhone} from "./batchCart";
import {normalizeSkuKey} from "./storeOperations";
import {normalizeMasterBundle} from "./dataNormalizer";
import {getVasEffectivePricing} from "./vasProvider";
import {normalizePosPayment,validatePosPaymentCatalog} from "./posPayment";

export function buildQuickPosBatch(params:{state:SharedStoreOpsPayload;payload:Record<string,unknown>;master:Record<string,unknown>|null;today:string;now:string}):{batch:CartBatch;existing:boolean}|{error:string}{
 const {state,payload,master,today,now}=params;
 const requestId=String(payload.requestId||"");
 if(!/^FAST-[0-9a-f-]{36}$/i.test(requestId)||payload.operationalDate!==today)return {error:"Sesi transaksi kadaluarsa atau ID tidak valid."};
 const staff=String(payload.staffName||"").trim();
 if(!staff||!state.staffPresets.some(n=>n.toLowerCase()===staff.toLowerCase()))return {error:"Sales code tidak tersedia. Sinkronkan daftar staff."};
 const phone=validateMemberMapPhone(String(payload.memberMapPhone||""));if(!phone.valid)return {error:phone.message||"Nomor MAP tidak valid."};
 const raw=Array.isArray(payload.items)?payload.items as CartItem[]:[];
 if(!raw.length||raw.length>100||raw.some(i=>!i||typeof i.sku!=="string"||!Number.isSafeInteger(i.qty)||i.qty<1||i.qty>999||!Number.isSafeInteger(i.price)||i.price<=0||!["Device","Accessory","VAS","Qoala"].includes(i.category)))return {error:"Keranjang atau nominal tidak valid."};
 const key=(i:CartItem)=>i.category+":"+normalizeSkuKey(i.sku);
 if(new Set(raw.map(key)).size!==raw.length)return {error:"Artikel ganda perlu digabung sebelum dikirim."};
 const signature=(items:CartItem[])=>JSON.stringify(items.map(i=>[key(i),i.qty,i.price]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 const payment=normalizePosPayment(payload.paymentConfig);
 if("error" in payment)return {error:payment.error};
 const send=payload.send===true;
 const existing=state.batches.find(b=>b.id===requestId);
 if(existing){
  if(existing.staffName.toLowerCase()!==staff.toLowerCase()||existing.memberMapPhone!==phone.normalized||signature(existing.items)!==signature(raw))return {error:"ID transaksi sudah dipakai untuk keranjang berbeda."};
  if(payload.paymentConfig!==undefined){
   const prior=normalizePosPayment(existing.paymentConfig);
   if("error" in prior||JSON.stringify(prior.config)!==JSON.stringify(payment.config))return {error:"ID transaksi sudah dipakai dengan simulasi pembayaran berbeda. Cek antrean kasir."};
  }
  return {batch:existing,existing:true};
 }
 if(!master||!Number.isSafeInteger(master.sharedMasterVersion)||Number(master.sharedMasterVersion)<1)return {error:"Master harga bersama belum terverifikasi. Jangan kirim transaksi; hubungi admin."};
 let bundle:ReturnType<typeof normalizeMasterBundle>;try{bundle=normalizeMasterBundle(master);}catch{return {error:"Manifest karantina katalog tidak terverifikasi. Perbarui master."};}
 if(send&&payload.paymentConfig!==undefined){
  const failure=validatePosPaymentCatalog(payment.config,bundle);
  if(failure)return {error:failure};
 }
 if(raw.some(i=>blockedSaleItem(bundle.catalogQuarantine,i.sku,{...bundle,sohItems:state.sohItems})))return {error:"SKU dalam karantina katalog. Hapus item dan perbarui pricelist."};
 const catalog=new Map<string,CartItem>(),ambiguous=new Set<string>();
 function add(item:CartItem){const k=key(item);if(!item.sku||!Number.isSafeInteger(item.price)||item.price<=0)return;if(catalog.has(k)&&catalog.get(k)!.price!==item.price)ambiguous.add(k);else catalog.set(k,item);}
 for(const d of sellableDevices(bundle.devices||[],bundle.catalogQuarantine))add({id:d.Device_ID,sku:d.SAP_Article,name:d.Model_Varian,category:"Device",brand:"Apple",segmen:d.Segmen_Target,price:d.Harga_SRP_Promo,qty:1});
 for(const a of sellableAccessories(bundle.accessories||[],bundle.catalogQuarantine))add({id:a.Acc_ID,sku:a.SAP_Article,name:[a.Merek,a.Nama_Produk].filter(Boolean).join(" · "),category:"Accessory",brand:a.Merek,price:a.Harga_Promo,qty:1});
 for(const v of sellableVas(bundle.masterVas||[],bundle.catalogQuarantine))add({id:"VAS-"+v.sku,sku:v.sku||v.articleMapemall,name:[v.provider,v.namaLayananVas].filter(Boolean).join(" · "),category:"VAS",brand:v.provider,price:getVasEffectivePricing(v).activePrice,qty:1});
 for(const t of sellableQoala(bundle.qoalaTiers||[],bundle.catalogQuarantine))for(const d of [12,18,24] as const)add({id:t.Tier_ID+"-"+d,sku:t[`SKU_${d}_Bln`],name:`Qoala ${t.Kode_Tier} ${d} bulan`,category:"Qoala",brand:"Qoala",price:t[`Premi_${d}_Bln`],qty:1});
 const items:CartItem[]=[];
 for(const i of raw){const official=catalog.get(key(i));if(!official||ambiguous.has(key(i))||official.price!==i.price)return {error:"Harga/SKU berubah atau belum terverifikasi. Perbarui pricelist dan keranjang."};items.push({...official,qty:i.qty});}
 const deviceItems=items.filter(i=>i.category==="Device");
 const qoalaItems=items.filter(i=>i.category==="Qoala");
 // No guess about matching protections to several different devices.
 if(qoalaItems.length){
  if(deviceItems.length!==1||deviceItems[0].qty!==1||qoalaItems.length!==1||qoalaItems[0].qty!==1)return {error:"Gunakan simulasi lengkap untuk proteksi beberapa device."};
  const qty=deviceItems[0].price; const tier=(bundle.qoalaTiers||[]).find(q=>qty>=q.Min_Harga&&qty<=q.Max_Harga&&[q.SKU_12_Bln,q.SKU_18_Bln,q.SKU_24_Bln].some(s=>normalizeSkuKey(s)===normalizeSkuKey(qoalaItems[0].sku)));
  if(!tier)return {error:"Proteksi tidak sesuai harga device."};
 }
 const next=Math.max(state.nextBatchNumber,...state.batches.map(b=>b.batchNumber+1),1);
 const created=createBatch({batches:state.batches,nextBatchNumber:next,activeBatchId:null},{staffName:staff,memberMapPhone:phone.normalized,items,status:"Hold",nowIso:now});
 return {existing:false,batch:{...created.batch,id:requestId,version:1,status:send?"finished_etp":"Hold",...(send?{finishedAt:now,paymentConfig:payment.config}:{})}};
}
