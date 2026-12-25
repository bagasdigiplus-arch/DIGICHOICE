import test from "node:test";
import assert from "node:assert/strict";
import {isQaDemo,qaApply,qaMaster,qaState,qaUser,QA_DEVICES} from "./qaDemo";
import type { CartBatch } from "@/types/ascg";

test("QA mode never requires real identity and supports local isolated cart flow", () => {
  const origWindow=globalThis.window;
  const origStorage=globalThis.localStorage;
  const memory=new Map<string,string>();
  const storage={getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v)},removeItem:(k:string)=>{memory.delete(k)}};
  Object.defineProperty(globalThis,"window",{value:{location:{pathname:"/qa-demo"}},configurable:true});
  Object.defineProperty(globalThis,"localStorage",{value:storage,configurable:true});
  try{
    assert.equal(isQaDemo(),true);
    assert.equal(qaUser().name,"QA SALES");
    assert.equal((qaMaster().devices as unknown[]).length,QA_DEVICES.length);
    const state=qaState();const initial=state.batches[0];const sku=QA_DEVICES[0].SAP_Article;
    assert.equal(qaApply({action:"SET_BATCH_STATUS",batchId:initial.id,status:"finished_etp"}).ok,false);
    const first:CartBatch={...initial,items:[{id:"qa-item",sku,name:"QA phone",category:"Device",price:1000,qty:1}]};
    assert.equal(qaApply({action:"UPSERT_BATCH",batch:first}).ok,true);
    assert.equal(qaApply({action:"SET_BATCH_STATUS",batchId:initial.id,status:"finished_etp"}).ok,true);
    assert.equal(qaApply({action:"COMPLETE_ETP",batchId:initial.id}).ok,false);
    assert.equal(qaApply({action:"TOGGLE_ETP_CHECK",batchId:initial.id,itemKey:"qa-item"}).ok,true);
    const completed=qaApply({action:"COMPLETE_ETP",batchId:initial.id});
    assert.equal(completed.ok,true);
    assert.equal(completed.state.batches[0].status,"etp_completed");
    assert.equal(qaState().sohItems.find(s=>s.sku===sku)?.onHandQty,2);
    assert.equal(qaApply({action:"CLEAR_SOH"}).ok,false);
  } finally {
    Object.defineProperty(globalThis,"window",{value:origWindow,configurable:true});
    Object.defineProperty(globalThis,"localStorage",{value:origStorage,configurable:true});
  }
});
