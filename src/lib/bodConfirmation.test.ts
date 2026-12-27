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
 try{const r=await confirmBodAfterPossibleTimeout("QA SALES");assert(!r.ok);assert.match(r.error||"",/belum terkonfirmasi/);assert.deepEqual(methods,["POST","GET"]);}finally{globalThis.fetch=original;}
});
test("rejected credentials or permission do not retry mutation or probe state",async()=>{
 const original=globalThis.fetch,methods:string[]=[];
 globalThis.fetch=(async(_url,init)=>{methods.push(init?.method||"GET");return response({ok:false,error:"forbidden"},403)}) as typeof fetch;
 try{const r=await confirmBodAfterPossibleTimeout("QA SALES");assert(!r.ok);assert.deepEqual(methods,["POST"]);}finally{globalThis.fetch=original;}
});
