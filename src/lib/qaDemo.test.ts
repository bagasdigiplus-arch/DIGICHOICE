import test from "node:test";
import assert from "node:assert/strict";
import {isQaDemo,qaApply,qaMaster,qaState,qaUser,QA_DEVICES,QA_ACCESSORIES,QA_MT_NAME,qaPublishMaster} from "./qaDemo";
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
    assert.equal(qaUser().name,QA_MT_NAME);assert.equal(qaUser().role,"MT");assert.equal(qaUser().nik,"99999901");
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
    const stock=qaState().sohItems.map(x=>({...x,onHandQty:4}));
    assert.equal(qaApply({action:"UPLOAD_SOH",sohItems:stock}).ok,true);
    assert.deepEqual(qaState().sohItems,stock);
    assert.equal(qaApply({action:"UPLOAD_SOH",sohItems:[stock[0],stock[0]]}).ok,false);
    assert.deepEqual(qaState().sohItems,stock);
    const before=qaMaster();const master={...before,devices:[{...QA_DEVICES[0],Harga_SRP_Promo:123456},...QA_DEVICES.slice(1)]};
    assert.equal(qaPublishMaster(master).ok,true);
    assert.equal((qaMaster().devices as typeof QA_DEVICES)[0].Harga_SRP_Promo,123456);
    const cached={...master,accessories:QA_ACCESSORIES.map(a=>({...a,Merek:"QA Demo",Label_Best_Seller:"Regular",isBestSeller:false,Harga_Promo:123456}))};
    memory.set("digichoice-qa-preview-master-v1",JSON.stringify(cached));
    const fresh=qaMaster().accessories as {Merek:string;isBestSeller:boolean;Harga_Promo:number}[];
    assert.deepEqual(fresh.slice(0,3).map(a=>[a.Merek,a.isBestSeller,a.Harga_Promo]),[["Apple",true,123456],["IBACKS",true,123456],["UNIQ",false,123456]]);
    assert.equal(fresh.length,6);


  } finally {
    Object.defineProperty(globalThis,"window",{value:origWindow,configurable:true});
    Object.defineProperty(globalThis,"localStorage",{value:origStorage,configurable:true});
  }
});

test("BOD QA scenario starts locked in a separate preview-only storage and preserves stock",()=>{
 const oldWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
 const oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
 const values=new Map<string,string>();
 const location={pathname:"/qa-demo",search:""};
 Object.defineProperty(globalThis,"window",{value:{location},configurable:true});
 Object.defineProperty(globalThis,"localStorage",{value:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)},configurable:true});
 try{
  const normal=qaState();assert.ok(normal.dailyOps.bodCompletedDate);
  location.search="?qa-bod=1";
  const locked=qaState();assert.ok(!locked.dailyOps.bodCompletedDate);
  const confirmed=qaApply({action:"BOD_START",staffName:"QA SALES"});
  assert.equal(confirmed.ok,true);assert.ok(confirmed.state.dailyOps.bodCompletedDate);
  assert.deepEqual(confirmed.state.sohItems,locked.sohItems);
  const duplicate=qaApply({action:"BOD_START",staffName:"QA KASIR"});
  assert.equal(duplicate.state.dailyOps.bodStartedAt,confirmed.state.dailyOps.bodStartedAt);
  location.search="";
  assert.equal(qaState().dailyOps.bodStartedAt,normal.dailyOps.bodStartedAt);
 }finally{if(oldWindow)Object.defineProperty(globalThis,"window",oldWindow);else Reflect.deleteProperty(globalThis,"window");if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");}
});
