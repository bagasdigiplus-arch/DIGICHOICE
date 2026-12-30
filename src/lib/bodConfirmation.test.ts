import test from "node:test";
import assert from "node:assert/strict";
import {confirmBodAfterPossibleTimeout} from "./realtimeSyncClient";
import {getOperationalDateParts} from "./wibTime";
const today=getOperationalDateParts().dateKey;
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
test("lost BOD response is recovered by a single authoritative read, never another POST",async()=>{
 const original=globalThis.fetch,methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{methods.push(init?.method||"GET");if(init?.method==="POST")throw new DOMException("lost response","AbortError");return response({ok:true,storageBackend:"apps_script",state:{version:276,dailyOps:{bodCompletedDate:today}}});}) as typeof fetch;
 try{const r=await confirmBodAfterPossibleTimeout("QA SALES");assert(r.ok);assert.deepEqual(methods,["POST","GET"]);assert.equal(r.state?.version,276);}finally{globalThis.fetch=original;}
});
test("unavailable or local readback cannot falsely confirm a timed-out BOD",async()=>{
 const original=globalThis.fetch,methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{methods.push(init?.method||"GET");if(init?.method==="POST")return response({ok:false,syncError:"timeout"},503);return response({ok:true,storageBackend:"memory",state:{version:276,dailyOps:{bodCompletedDate:today}}});}) as typeof fetch;
 try{const r=await confirmBodAfterPossibleTimeout("QA SALES");assert(!r.ok);assert.equal(r.bodConfirmationPending,true);assert.match(r.error||"",/belum terkonfirmasi/);assert.deepEqual(methods,["POST","GET"]);}finally{globalThis.fetch=original;}
});
test("rejected credentials or permission do not retry mutation or probe state",async()=>{
 const original=globalThis.fetch,methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{methods.push(init?.method||"GET");return response({ok:false,error:"forbidden"},403)}) as typeof fetch;
 try{const r=await confirmBodAfterPossibleTimeout("QA SALES");assert(!r.ok);assert.deepEqual(methods,["POST"]);}finally{globalThis.fetch=original;}
});

import {uploadSohWithConfirmation,sohStockMatches} from "./realtimeSyncClient";
import type {SohItem} from "@/types/ascg";
const stock:SohItem[]=[{sku:"QA-TEST",productName:"Demo",category:"Device",itemType:"Device",onHandQty:5}];
test("SOH after timeout requires the exact durable upload receipt, without resending the file",async()=>{
 const original=globalThis.fetch,methods:string[]=[];let requestId="";
 globalThis.fetch=(async(url,init)=>{methods.push(init?.method||"GET");if(init?.method==="POST"){requestId=JSON.parse(String(init.body)).requestId;throw new DOMException("lost response","AbortError");}assert.match(String(url),/verifyUpload=1/);return response({ok:true,storageBackend:"apps_script",state:{version:277,sohItems:stock,sohUploadReceipts:[{id:requestId,skuCount:1,totalQty:5}]}});}) as typeof fetch;
 try{assert((await uploadSohWithConfirmation(stock)).ok);assert.deepEqual(methods,["POST","GET"]);assert(!sohStockMatches(stock,[{...stock[0],onHandQty:4}]));}finally{globalThis.fetch=original;}
});
test("matching stock from a different upload cannot falsely confirm an unknown POST",async()=>{
 const original=globalThis.fetch,methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{methods.push(init?.method||"GET");if(init?.method==="POST")throw new DOMException("lost response","AbortError");return response({ok:true,storageBackend:"apps_script",state:{version:277,sohItems:stock,sohUploadReceipts:[]}});}) as typeof fetch;
 try{assert(!(await uploadSohWithConfirmation(stock)).ok);assert.deepEqual(methods,["POST","GET"]);}finally{globalThis.fetch=original;}
});
test("SOH permission failure never retries the write",async()=>{
 const original=globalThis.fetch,methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{methods.push(init?.method||"GET");return response({ok:false,error:"forbidden"},403)}) as typeof fetch;
 try{assert(!(await uploadSohWithConfirmation(stock)).ok);assert.deepEqual(methods,["POST"]);}finally{globalThis.fetch=original;}
});

import {bodOperationalDate,bodResponseConfirmsDate,isSharedBodLocked} from "./bodUiState";
test("BOD uses the verified session/server day, not the wrong local device clock or cache",()=>{
 const key="2026-12-30",local=new Date("2026-12-29T03:00:00Z"),state={bodCompletedDate:key};
 assert.equal(bodOperationalDate(key,local),key);
 assert.equal(isSharedBodLocked(state,key,false,local),true);
 assert.equal(isSharedBodLocked(state,key,true,local),false);
 const response={state:{dailyOps:state},serverNowIso:"2026-12-30T03:00:00Z"};
 assert.equal(bodResponseConfirmsDate(response,key),true);
 assert.equal(bodResponseConfirmsDate(response,"2026-12-29"),false);
 assert.equal(bodResponseConfirmsDate(response),true);
});
test("delayed POST can be recovered by an early authoritative readback, without repeated writes",async()=>{
 const original=globalThis.fetch, methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{
   methods.push(init?.method||"GET");
   if(init?.method==="POST")return await new Promise<Response>((_resolve,reject)=>{
     init.signal?.addEventListener("abort",()=>reject(new DOMException("known successful BOD","AbortError")),{once:true});
   });
   return response({ok:true,storageBackend:"apps_script",serverNowIso:new Date().toISOString(),state:{version:278,dailyOps:{bodCompletedDate:today}}});
 }) as typeof fetch;
 try{
   const result=await confirmBodAfterPossibleTimeout("QA SALES",today,{probeDelayMs:1});
   assert.equal(result.ok,true);assert.deepEqual(methods,["POST","GET"]);assert.equal(result.state?.version,278);
 }finally{globalThis.fetch=original;}
});
test("a pre-commit early read cannot falsely confirm BOD; final read after failed POST confirms exactly once",async()=>{
 const original=globalThis.fetch,methods:string[]=[];let reads=0;
 globalThis.fetch=(async(_url,init)=>{
   methods.push(init?.method||"GET");
   if(init?.method==="POST"){await new Promise(resolve=>setTimeout(resolve,12));return response({ok:false,syncError:"timeout"},503);}
   reads+=1;
   return response({ok:true,storageBackend:"apps_script",serverNowIso:new Date().toISOString(),state:{version:278+reads,dailyOps:{bodCompletedDate:reads>1?today:null}}});
 }) as typeof fetch;
 try{
   const result=await confirmBodAfterPossibleTimeout("QA SALES",today,{probeDelayMs:1});
   assert.equal(result.ok,true);assert.deepEqual(methods,["POST","GET","GET"]);assert.equal(result.state?.dailyOps?.bodCompletedDate,today);
 }finally{globalThis.fetch=original;}
});
