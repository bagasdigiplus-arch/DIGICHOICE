import type { SohItem, SohUploadReceipt } from "@/types/ascg";
import { normalizeSkuKey } from "./storeOperations";

// Ignore client timestamps; compare the exact material values persisted to SOH_Items.
export function sohStockSignature(items:SohItem[]):string {
  return JSON.stringify(items.map(i=>[
    normalizeSkuKey(i.sku),i.productName,i.itemType,i.category||"",i.onHandQty,
    i.brand||"",i.lob||"",i.unitPrice||0,i.barcode||"",i.upc||"",i.serialNumber||"",
    [...(i.locations||[])].sort()
  ]).sort((a,b)=>String(a[0])<String(b[0])?-1:String(a[0])>String(b[0])?1:0));
}
export function sohStockMatches(expected:SohItem[],actual:SohItem[]|undefined):boolean {
  return !!expected.length&&!!actual&&expected.length===actual.length&&sohStockSignature(expected)===sohStockSignature(actual);
}
// Snapshot of the quantities reviewed by the operator. An unrelated queue or
// BOD change does not invalidate the preview, but any stock movement does.
export function sohQuantityBasis(items:SohItem[]):string {
  return JSON.stringify(items.map(i=>[normalizeSkuKey(i.sku),i.onHandQty]).sort((a,b)=>String(a[0])<String(b[0])?-1:String(a[0])>String(b[0])?1:0));
}
export function findSohReceipt(receipts:SohUploadReceipt[]|undefined,id:string) {
  return receipts?.find(r=>r.id===id);
}
export function makeSohRequestId():string {
  return typeof globalThis.crypto?.randomUUID==="function"?globalThis.crypto.randomUUID():`soh-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Persist only a request identifier and stock digest in this browser session.
// A user explicitly checking the same file after a lost response can recover
// the exact receipt without writing a second inventory snapshot.
const PENDING_KEY="digichoice_pending_soh_receipt_v1";
export async function pendingSohRequest(items:SohItem[]):Promise<string>{
  const id=makeSohRequestId();
  try{
    if(typeof sessionStorage==="undefined"||!globalThis.crypto?.subtle)return id;
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(sohStockSignature(items))))).map(n=>n.toString(16).padStart(2,"0")).join("");
    const prior=JSON.parse(sessionStorage.getItem(PENDING_KEY)||"null") as {id:string;digest:string;at:number}|null;
    if(prior?.digest===digest&&/^[a-zA-Z0-9_-]{8,100}$/.test(prior.id)&&Math.abs(Date.now()-prior.at)<86_400_000)return prior.id;
    sessionStorage.setItem(PENDING_KEY,JSON.stringify({id,digest,at:Date.now()}));
  }catch{}
  return id;
}
export function clearPendingSohRequest(id:string){
  try{
    if(typeof sessionStorage==="undefined")return;
    const prior=JSON.parse(sessionStorage.getItem(PENDING_KEY)||"null");
    if(prior?.id===id)sessionStorage.removeItem(PENDING_KEY);
  }catch{}
}
