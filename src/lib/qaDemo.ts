import {sohQuantityBasis} from "./sohUploadVerification";
import {applyEtpCheckChanges} from "./etpCheckChanges";
/**
 * Browser-only sample data for the preview route. Never calls a server,
 * Google Sheet, or production integration. No staff/customer records.
 */
import type { MasterDevice, AccessoryItem, QoalaTier, SharedStoreOpsPayload, CartBatch, SohItem, ActivePromoRule } from "@/types/ascg";
import { computeWibEndOfDayExpiry, type StaffSessionUser } from "./staffAuth";
import { createBatch, deleteBatch, setBatchStatus } from "./batchCart";
import { getEtpChecklistProgress, isBatchInEtpQueue, markBatchCompletedEtp, recordEtpCompletionInHistory } from "./uiShell";
import { executeBod, INITIAL_DAILY_OPS, reconcileSohWithBatchTransitions, normalizeSkuKey } from "./storeOperations";
import {deduplicateActivePromos} from "./promoEngine";
import { MASTER_CACHE_SCHEMA_VERSION } from "./masterStorage";

const KEY = "digichoice-qa-preview-state-v1";
// Optional private preview scenario: separate synthetic operations storage;
// no effect on regular preview sessions or production.
const isBodQa=()=>isQaDemo()&&new URLSearchParams(window.location.search||"").get("qa-bod")==="1";
const qaOpsKey=()=>isBodQa()?KEY+"-bod":KEY;
const MASTER_KEY = "digichoice-qa-preview-master-v1";
export const QA_MT_NAME="Bagas (Preview MT)";
export const QA_STAFF = [QA_MT_NAME,"QA SALES","QA KASIR"];
export const isQaDemo = () => typeof window !== "undefined" && window.location.pathname === "/qa-demo";
export function qaUser(): StaffSessionUser {
  const now = new Date();
  const expiry = computeWibEndOfDayExpiry(now);
  return {nik:"99999901",name:QA_MT_NAME,role:"MT",issuedAt:now.toISOString(),expiresAt:expiry.expiresAtIso,operationalDate:expiry.operationalDate};
}
const makeDevice = (sku:string, model:string, family:string, category:MasterDevice["Kategori"], storage:string,color:string,price:number):MasterDevice => ({
  Device_ID:sku,SAP_Article:sku,Barcode_EAN:sku,Kategori:category,Seri_Keluarga:family,Model_Varian:model,Segmen_Target:"Pro/Flagship",Storage:storage,Warna:color,
  MSRP_Normal:price+500000,Harga_SRP_Promo:price,Nominal_Diskon:500000,Status_SKU:"Active",Casing_Compatibility_Tier:family,
  Layar_Refresh_Rate:"Spesifikasi demo",Chipset_AI:"Contoh",Kamera_Utama:"Contoh",Baterai_Port:"USB-C",Material:"Contoh",Remarks:"DATA SIMULASI"
});
export const QA_DEVICES:MasterDevice[] = [
  makeDevice("QA-IP18PM-BLK","iPhone 18 Pro Max 256GB Black","iPhone 18 Pro Max","iPhone","256GB","Black",29499000),
  makeDevice("QA-IP18PM-BUR","iPhone 18 Pro Max 256GB Burgundy","iPhone 18 Pro Max","iPhone","256GB","Burgundy",30499000),
  makeDevice("QA-IP18PRO-GLA","iPhone 18 Pro 256GB Glacier","iPhone 18 Pro","iPhone","256GB","Glacier",24999000),
  makeDevice("QA-IPAD-BLU","iPad Air 11 128GB Blue","iPad Air","iPad","128GB","Blue",10999000),
  makeDevice("QA-MAC-AIR","MacBook Air 13 256GB Silver","MacBook Air","MacBook","256GB","Silver",15999000),
];
const makeAcc = (sku:string,name:string,category:AccessoryItem["Kategori_Aksesoris"],price:number):AccessoryItem=>({
  Acc_ID:sku,SAP_Article:sku,Barcode_EAN:sku,Kategori_Aksesoris:category,LOB_Target:"Universal",Tier_Casing:"Universal",Merek:"QA Demo",Nama_Produk:name,
  Label_Best_Seller:"Regular",Tag_Value_Utama:[],Kompatibilitas_Segmen:"Universal",Harga_Normal:price,Harga_Promo:price,Material_Proteksi:"Demo",Status_SKU:"Active"
});
export const QA_ACCESSORIES=[{...makeAcc("QA-ACC-USB","20W USB-C Power Adapter (Simulasi)","Charger",499000),Merek:"Apple",Label_Best_Seller:"BEST SELLER" as const,isBestSeller:true},{...makeAcc("QA-ACC-CASE","iPhone 18 Pro Max Clear Case (Simulasi)","Casing",399000),Merek:"IBACKS",Label_Best_Seller:"BEST SELLER" as const,isBestSeller:true},{...makeAcc("QA-ACC-GLASS","iPhone 18 Pro Max Screen Protector (Simulasi)","Screen Protector",299000),Merek:"UNIQ"}];
// Representative product references for Sales Workspace preview only. No
// real product SKU, stock, price, or transaction is imported.
const QA_BENEFIT_SAMPLES:AccessoryItem[]=[
  {...makeAcc("QA-BENEFIT-POWERBANK","Anker PowerCore Magnetic 5000mAh (Simulasi)","Powerbank",499000),Merek:"ANKER"},
  {...makeAcc("QA-BENEFIT-BUDS","QCY MeloBuds Neo T31 (Simulasi)","Earphone",299000),Merek:"QCY"},
  {...makeAcc("QA-BENEFIT-HEADPHONE","QCY H3 Wireless Headphones (Simulasi)","Headphone",599000),Merek:"QCY"},
];
const qaAccessoryFixtures=[...QA_ACCESSORIES,...QA_BENEFIT_SAMPLES];
const qaAccessoryStock=(a:AccessoryItem)=>({sku:a.SAP_Article,productName:a.Nama_Produk,category:a.Kategori_Aksesoris,itemType:"Accessory" as const,brand:a.Merek,onHandQty:5,unitPrice:a.Harga_Promo,barcode:a.Barcode_EAN});
export const QA_QOALA:QoalaTier[]=[{Tier_ID:"QA-QOALA",Kode_Tier:"KLAPLATINUM",Nama_Paket:"Proteksi Demo",Min_Harga:0,Max_Harga:50000000,Premi_12_Bln:1499000,Premi_18_Bln:1999000,Premi_24_Bln:2645000,SKU_12_Bln:"QA-VAS12",SKU_18_Bln:"QA-VAS18",SKU_24_Bln:"QA-VAS24",Deductible:"Simulasi",Cakupan:"Contoh bukan penawaran aktual"}];
export function qaMaster():Record<string,unknown> {
  if(!isQaDemo()) return {};
  try {
    const saved=localStorage.getItem(MASTER_KEY);
    if(saved){
      const master=JSON.parse(saved) as Record<string,unknown>;
      // Old preview browser sessions can retain the previous QA fixture with
      // the placeholder brand and no badge. Update only synthetic fixture
      // metadata, without changing the saved price, SKU, or user's QA uploads.
      if(Array.isArray(master.accessories)) {
        const rows=master.accessories;
        master.accessories=rows.map(raw=>{
        if(!raw||typeof raw!=="object")return raw;
        const a=raw as Record<string,unknown>;
        const fixture=QA_ACCESSORIES.find(f=>f.SAP_Article===a.SAP_Article);
        if(!fixture)return raw;
        const brand=String(a.Merek||"").trim().toUpperCase();
        const sourceBrand=fixture.Merek.toUpperCase();
        if(brand!=="QA DEMO"&&brand!==sourceBrand)return raw;
        return {...a,Merek:fixture.Merek,Label_Best_Seller:fixture.Label_Best_Seller,isBestSeller:fixture.Label_Best_Seller==="BEST SELLER"};
        });
        // Only expand a pristine older demo sample; never replace a preview
        // upload or an intentionally customized catalog.
        if(rows.length===QA_ACCESSORIES.length && rows.every(a=>QA_ACCESSORIES.some(f=>f.SAP_Article===a?.SAP_Article))) {
          master.accessories=[...(master.accessories as unknown[]),...QA_BENEFIT_SAMPLES];
        }
      }
      return master;
    }
  } catch {}
  return {schemaVersion:MASTER_CACHE_SCHEMA_VERSION,devices:QA_DEVICES,accessories:qaAccessoryFixtures,qoalaTiers:QA_QOALA,masterVas:[{sku:"QA-PROVIDER-DEMO",articleMapemall:"QA-PROVIDER-DEMO",provider:"Provider Demo",kategoriVas:"Provider",namaLayananVas:"Paket Data Demo",tipeLayananKuota:"Contoh",durasiTenor:"1 bulan",kompatibilitasDevice:"Universal",hargaNormal:150000,hargaJualAktif:150000,nominalDiskon:0,keteranganPromoBr:"Data simulasi",statusLayanan:"Active",tierHargaVas:"Demo",benefitCakupan:"Contoh",rekomendasiBundling:"Opsional"}],bankPromos:[{Bank_ID:"QA-BANK",Nama_Bank:"Bank Demo",Tenor_Tersedia:[3,6,12],Bunga_Pct:0,Min_Transaksi:0,Catatan_Promo:"Simulasi"}],bnplProviders:[{BNPL_ID:"QA-BNPL-6",Nama_Provider:"Provider Simulasi",Nama_Promo:"Program ilustrasi",Tenor_Tersedia:[6],Bunga_Bulanan_Pct:1,Biaya_Admin:25000,Admin_Type:"FIXED",Min_DP_Pct:0}],tradeInDevices:[{TradeIn_ID:"QA-TRADE",Tipe_Device_Lama:"iPhone 16 (Simulasi)",Brand:"Apple",Harga_Grade_A:5000000,Harga_Grade_B:4500000,Harga_Grade_C:4000000}],lobDevices:[],produkFokus:[]};
}
export function qaState():SharedStoreOpsPayload {
  if(!isQaDemo()) throw new Error("QA route only");
  try { const saved=localStorage.getItem(qaOpsKey()); if(saved) {const state=JSON.parse(saved) as SharedStoreOpsPayload;const existing=state.sohItems||[];
    const defaultSkus=new Set([...QA_DEVICES.map(x=>x.SAP_Article),...QA_ACCESSORIES.map(x=>x.SAP_Article)]);
    const legacy=existing.length===defaultSkus.size&&existing.every(x=>defaultSkus.has(x.sku));
    return {...state,sohItems:legacy?[...existing,...QA_BENEFIT_SAMPLES.map(qaAccessoryStock)]:existing,staffPresets:[...new Set([QA_MT_NAME,...(state.staffPresets||[])])]};} } catch {}
  const initial = createBatch({batches:[],nextBatchNumber:1,activeBatchId:null},{staffName:QA_STAFF[0]});
  const state:SharedStoreOpsPayload={version:1,revisionEpoch:"qa-preview",batches:initial.state.batches,nextBatchNumber:2,
    dailyOps:isBodQa()?{...INITIAL_DAILY_OPS}:executeBod(INITIAL_DAILY_OPS,QA_STAFF[0]),activityHistory:[],sohDeductionLogs:[],activePromos:[],staffPresets:QA_STAFF,masterRevision:0,updatedAt:new Date().toISOString(),
    sohItems:[...QA_DEVICES.map((d,i)=>({sku:d.SAP_Article,productName:d.Model_Varian,category:d.Kategori,itemType:"Device" as const,brand:"Apple",lob:d.Kategori,onHandQty:i===2?0:3,unitPrice:d.Harga_SRP_Promo,barcode:d.Barcode_EAN})),...qaAccessoryFixtures.map(qaAccessoryStock)]};
  try{localStorage.setItem(qaOpsKey(),JSON.stringify(state))}catch{}
  return state;
}
export function qaApply(payload:Record<string,unknown>) {
  let s=qaState(); const original=s; const previous=s.batches; const now=new Date().toISOString();
  const fail=(error:string)=>({ok:false,statusCode:409,error,storageBackend:"memory" as const,serverNowIso:now,state:s});
  let cart={batches:s.batches,nextBatchNumber:s.nextBatchNumber,activeBatchId:String(payload.batchId||"")||null};
  const id=String(payload.batchId||""); const target=s.batches.find(b=>b.id===id);
  const a=String(payload.action||"");
  if(a==="UPSERT_BATCH"){
    const batch=payload.batch as CartBatch;
    if(!batch?.id||!Array.isArray(batch.items))return fail("Batch demo tidak valid.");
    if(batch.status==="etp_completed")return fail("Gunakan checklist ETP.");
    for(const item of batch.items.filter(i=>i.category==="Device"||i.category==="Accessory")){
      const key=normalizeSkuKey(item.sku);const stock=s.sohItems.find(x=>normalizeSkuKey(x.sku)===key)?.onHandQty||0;
      const other=s.batches.filter(b=>b.id!==batch.id&&b.status==="Hold").flatMap(b=>b.items).filter(i=>normalizeSkuKey(i.sku)===key).reduce((sum,i)=>sum+i.qty,0);
      const requested=batch.items.filter(i=>normalizeSkuKey(i.sku)===key).reduce((sum,i)=>sum+i.qty,0);
      const existing=s.batches.find(b=>b.id===batch.id);const credit=existing&&isBatchInEtpQueue(existing.status)?existing.items.filter(i=>normalizeSkuKey(i.sku)===key).reduce((sum,i)=>sum+i.qty,0):0;
      if(requested>stock-other+credit)return fail("Stok demo tidak cukup.");
    }
    cart={...cart,batches:previous.some(b=>b.id===batch.id)?previous.map(b=>b.id===batch.id?{...batch,version:(b.version||0)+1,updatedAt:now}:b):[...previous,{...batch,version:1,updatedAt:now}],nextBatchNumber:Math.max(cart.nextBatchNumber,Number(payload.nextBatchNumber||1))};
  }else if(a==="SET_BATCH_STATUS"){
    const status=payload.status as CartBatch["status"];
    if(!target||!["Hold","Finish","finished_etp"].includes(status)||target.status==="etp_completed")return fail("Status demo tidak valid.");
    if(status!=="Hold"&&!target.items.length)return fail("Keranjang masih kosong.");
    cart=setBatchStatus(cart,id,status,now);
    if(payload.createFollowUpHold&&!cart.batches.some(b=>b.status==="Hold"))cart=createBatch(cart,{staffName:QA_STAFF[0]}).state;
  }else if(a==="TOGGLE_ETP_CHECK"){
    if(!target)return fail("Checklist demo tidak valid.");
    const itemKey=String(payload.itemKey||"");
    const changes=payload.changes===undefined?[{itemKey,checked:typeof payload.checked==="boolean"?payload.checked:!target.etpCheckedItemIds?.includes(itemKey)}]:payload.changes;
    const applied=applyEtpCheckChanges(target,changes);
    if(!applied)return fail("Checklist demo tidak valid.");
    if(!applied.changed)return {ok:true,statusCode:200,state:s,storageBackend:"memory" as const,serverNowIso:now};
    cart={...cart,batches:cart.batches.map(b=>b.id===id?{...applied.batch,updatedAt:now,version:(b.version||0)+1}:b)};
  }else if(a==="COMPLETE_ETP"){
    if(target?.status==="etp_completed")return {ok:true,statusCode:200,state:s,storageBackend:"memory" as const,serverNowIso:now};
    if(!target||!isBatchInEtpQueue(target.status)||!target.items.length||!getEtpChecklistProgress(target).allChecked||target.etpNeedsResync)return fail("Lengkapi checklist ETP dahulu.");
    const result=markBatchCompletedEtp(cart,id,now);cart=result.state;
    if(result.completedBatch)s={...s,activityHistory:recordEtpCompletionInHistory(s.activityHistory,result.completedBatch,new Date(now))};
  }else if(a==="UPLOAD_SOH"){
    const incoming=Array.isArray(payload.sohItems)?payload.sohItems as SohItem[]:[];
    const keys=new Set<string>();
    if(!incoming.length||incoming.some(item=>{
      if(!item||typeof item.sku!=="string"||!item.sku.trim()||!["Device","Accessory"].includes(item.itemType)||typeof item.productName!=="string"||!item.productName.trim()||!Number.isSafeInteger(item.onHandQty)||item.onHandQty<0)return true;
      const key=normalizeSkuKey(item.sku);if(!key||keys.has(key))return true;keys.add(key);return false;
    }))return fail("SOH simulasi kosong, duplikat SKU, atau qty tidak valid. Data lama tetap.");
    if(typeof payload.expectedSohBasis==="string"&&payload.expectedSohBasis!==sohQuantityBasis(s.sohItems))return fail("Stok berubah setelah preview file. Cek file kembali.");
    s={...s,sohItems:incoming,sohExplicitlyCleared:false,masterRevision:(s.masterRevision||0)+1};
  }else if(a==="UPLOAD_PROMO"){
    if(!Array.isArray(payload.activePromos)||!payload.activePromos.length)return fail("Promo simulasi kosong. Data lama tetap.");
    s={...s,activePromos:deduplicateActivePromos(payload.activePromos as ActivePromoRule[]),promoExplicitlyCleared:false,masterRevision:(s.masterRevision||0)+1};
  }else if(a==="DELETE_BATCH"){ if(target?.status==="etp_completed")return fail("Transaksi demo selesai tidak dapat dihapus.");cart=deleteBatch(cart,id); }
  else if(a==="BOD_START"){
    const next=executeBod(s.dailyOps,QA_STAFF[0]);
    if(s.dailyOps.bodCompletedDate===next.bodCompletedDate)return {ok:true,statusCode:200,state:s,storageBackend:"memory" as const,serverNowIso:now};
    s={...s,dailyOps:next};
  }
  else if(a==="NOTIFY_MASTER_UPDATE")s={...s,masterRevision:(s.masterRevision||0)+1};
  else if(a==="SYNC_CLIENT_SNAPSHOT"||a==="UPDATE_STAFF_PRESETS")return {ok:true,statusCode:200,state:s,storageBackend:"memory" as const,serverNowIso:now};
  else return fail("Aksi operasional toko tidak tersedia pada demo.");
  const reconciled=reconcileSohWithBatchTransitions({prevBatches:previous,nextBatches:cart.batches,sohItems:s.sohItems,sohDeductionLogs:s.sohDeductionLogs});
  s={...s,...reconciled,batches:cart.batches,nextBatchNumber:cart.nextBatchNumber,version:s.version+1,updatedAt:now};
  try{const serialized=JSON.stringify(s);localStorage.setItem(qaOpsKey(),serialized);if(localStorage.getItem(qaOpsKey())!==serialized)throw Error("readback failed");}catch{return {ok:false,statusCode:409,error:"Penyimpanan lokal preview penuh atau tidak tersedia.",state:original,storageBackend:"memory" as const,serverNowIso:now};}
  return {ok:true,statusCode:200,state:s,storageBackend:"memory" as const,serverNowIso:now};
}
export function qaPublishMaster(bundle:Record<string,unknown>){
  if(!isQaDemo())throw new Error("QA route only");
  const previous=localStorage.getItem(MASTER_KEY);
  const serialized=JSON.stringify(bundle);
  try{
    localStorage.setItem(MASTER_KEY,serialized);
    if(localStorage.getItem(MASTER_KEY)!==serialized)throw Error("readback failed");
    const result=qaApply({action:"NOTIFY_MASTER_UPDATE"});
    if(!result.ok)throw Error("error" in result?result.error:"Preview lokal tidak tersimpan.");
    return result;
  }catch(e){
    try{if(previous===null)localStorage.removeItem(MASTER_KEY);else localStorage.setItem(MASTER_KEY,previous);}catch{}
    return {ok:false,statusCode:409,error:e instanceof Error?e.message:"Master preview tidak tersimpan.",storageBackend:"memory" as const,serverNowIso:new Date().toISOString(),state:qaState()};
  }
}
export function subscribeQa(params:{onState:(state:SharedStoreOpsPayload,meta:{connected:boolean,storageBackend:"memory",lastSyncError:null,lastSyncedAt:string})=>void}) {
  const send=()=>params.onState(qaState(),{connected:true,storageBackend:"memory",lastSyncError:null,lastSyncedAt:new Date().toISOString()});
  const listener=(e:StorageEvent)=>{if(e.key===qaOpsKey())send()};
  window.addEventListener("storage",listener);send();return()=>window.removeEventListener("storage",listener);
}
