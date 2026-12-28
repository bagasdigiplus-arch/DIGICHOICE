import type { AddableCartItem } from "./batchCart";
import type { BatchCartState, BatchPaymentConfig, CartBatch } from "../types/ascg";

export const LOCAL_POS_DRAFT_ID="POS-DRAFT";
export function nextPreviewBatchNumber(state: Pick<BatchCartState,"nextBatchNumber"|"batches">): number {
  const next=Math.max(1,Math.trunc(Number(state.nextBatchNumber)||1));
  return Math.max(next,...state.batches.map(b=>Number.isFinite(b.batchNumber)?b.batchNumber+1:1));
}
export function formatPosBatchNumber(number: number|null, provisional=false): string {
  const label=provisional?"Batch sementara":"Batch";
  return number&&number>0?`${label} #${String(number).padStart(3,"0")}`:`${label} #—`;
}
export function shouldDefaultToPosForAuthSession(storedSession:string|null, currentSession:string, storedLayout:string|null):boolean {
  return !currentSession||storedSession!==currentSession||storedLayout!=="classic";
}
export function makeLocalPosDraft(number:number,items:readonly AddableCartItem[],staffName:string,memberMapPhone:string,paymentConfig:BatchPaymentConfig):CartBatch {
  return {id:LOCAL_POS_DRAFT_ID,batchNumber:number,staffName,memberMapPhone,status:"Hold",items:items.map(i=>({...i,qty:Number(i.qty||1)})),createdAt:"",updatedAt:"",paymentConfig:{...paymentConfig}};
}
// A selected server Hold is never silently mixed with a local consultation.
export function selectedPosHold(batches:readonly CartBatch[],selectedId:string|null,localActive:boolean):CartBatch|null {
  return localActive||!selectedId?null:batches.find(b=>b.id===selectedId&&b.status==="Hold")??null;
}
