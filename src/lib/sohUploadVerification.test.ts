import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {SharedStoreOpsPayload,SohItem} from "@/types/ascg";
import {buildSplitStoreOpsTables,executeStoreOpsActionAsync,resetServerStoreOpsForTest,parseSplitStoreOpsTables} from "./serverStoreOps";
import {sohQuantityBasis,sohStockMatches} from "./sohUploadVerification";
import {parseStockQty,parseWorkbookSheetsBundle} from "./uploadParser";
import {getOperationalDateParts} from "./wibTime";

const stock=(sku:string,qty:number):SohItem=>({sku,productName:sku,category:"iPhone",itemType:"Device",onHandQty:qty});
const stockrow=(sku:string,qty:unknown)=>({"SKU / Article Code":sku,"Nama Produk":sku,"On Hand":qty});
const old=[stock("QA-OLD",3)],incoming=[stock("QA-NEW",8),stock("QA-OTHER",2)];
const base=()=>({devices:[],accessories:[],qoalaTiers:[],bankPromos:[],bnplProviders:[],tradeInDevices:[],sohItems:old});
test("stock qty parser rejects ambiguous/invalid values and preserves explicit zero",()=>{
 for(const x of [undefined,null,"","abc","-","-1",1.3,"1.25","5 pcs",NaN])assert.equal(parseStockQty(x),null);
 for(const x of [0,"0","2.00","2,0",2])assert.equal(parseStockQty(x),Number(String(x).replace(",",".")));
});
test("multi-sheet SOH keeps distinct rows, rejects overlapping tabs and invalid quantity",()=>{
 const good=parseWorkbookSheetsBundle([{name:"SOH A",rows:[stockrow("QA-A",4)]},{name:"SOH B",rows:[stockrow("QA-B",6)]}],"SOH",base(),"replace");
 assert.deepEqual(good.bundle?.sohItems?.map(x=>[x.sku,x.onHandQty]),[["QA-A",4],["QA-B",6]]);
 assert.throws(()=>parseWorkbookSheetsBundle([{name:"SOH A",rows:[stockrow("QA-A",4)]},{name:"SOH B",rows:[stockrow("QA-A",6)]}],"SOH",base(),"replace"),/lebih dari satu tab/);
 assert.throws(()=>parseWorkbookSheetsBundle([{name:"SOH",rows:[stockrow("QA-A","invalid")]}],"SOH",base(),"replace"),/Qty SOH tidak valid/);
});
test("durable upload verifies Google Sheets rows, stale preview, and idempotent receipt under a new request",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"dc-upload-qa-")),beforeEnv={...process.env},nativeFetch=globalThis.fetch;
 process.env.DIGICHOICE_DATA_DIR=dir;process.env.GOOGLE_APPS_SCRIPT_URL="https://script.google.com/macros/s/QA-ONLY/exec";process.env.GOOGLE_APPS_SCRIPT_SECRET="synthetic-only";
 resetServerStoreOpsForTest();
 const now=new Date().toISOString();
 const state:SharedStoreOpsPayload={version:20,revisionEpoch:"qa",dailyOps:{bodCompletedDate:getOperationalDateParts().dateKey,bodStartedAt:now,lastEodDate:null,lastEodAt:null},batches:[],nextBatchNumber:1,activityHistory:[],sohItems:old,sohDeductionLogs:[],activePromos:[],staffPresets:[],updatedAt:now,masterRevision:2};
 let remote=buildSplitStoreOpsTables(state),version=state.version,writes=0,reads=0,pretendSaved=false,loseResponse=false;
 globalThis.fetch=(async(_url,init)=>{
  const body=JSON.parse(String(init?.body));
  if(body.action==="getOpsState"){reads++;assert.equal(body.knownVersion,0);return Response.json({ok:true,storageFormat:"split_v1",version,tables:remote});}
  if(body.action==="patchOpsState"){
   writes++;assert.equal(body.expectedVersion,version);assert.equal(body.replaceSoh,true);assert.equal(body.replaceBatches,false);
   if(!pretendSaved){
    version++;
    const meta=new Map(remote.storeMeta.map(r=>[r[0],r]));for(const row of body.metaRows)meta.set(row[0],row[0]==="version"?["version",version,now]:row);
    remote={...remote,storeMeta:[...meta.values()],sohItems:body.sohRows};
   }
   if(loseResponse)throw new Error("synthetic timeout after commit");
   return Response.json({ok:true,storageFormat:"split_v1",version:pretendSaved?version+1:version});
  }
  throw new Error("unexpected network action "+body.action);
 }) as typeof fetch;
 try{
  const request={action:"UPLOAD_SOH",requestId:"qa-upload-one",expectedSohBasis:sohQuantityBasis(old),sohItems:incoming};
  const saved=await executeStoreOpsActionAsync(request);
  assert.equal(saved.ok,true);assert.equal(writes,1);assert.equal(reads,2);assert(sohStockMatches(incoming,saved.state.sohItems));assert.equal(saved.state.sohUploadReceipts?.[0].skuCount,2);assert.equal(saved.state.sohUploadReceipts?.[0].totalQty,10);
  const repeat=await executeStoreOpsActionAsync(request);assert.equal(repeat.ok,true);assert.equal(repeat.mutated,false);assert.equal(writes,1);
  const stale=await executeStoreOpsActionAsync({...request,requestId:"qa-upload-two",sohItems:[stock("QA-NEW",9)]});assert.equal(stale.statusCode,409);assert.equal(writes,1);
  pretendSaved=true;
  const rejected=await executeStoreOpsActionAsync({...request,requestId:"qa-upload-three",expectedSohBasis:sohQuantityBasis(incoming),sohItems:[stock("QA-NEW",9)]});
  assert.equal(rejected.ok,false);assert.equal(writes,2);assert(sohStockMatches(incoming,parseSplitStoreOpsTables(remote)?.sohItems));
  pretendSaved=false;loseResponse=true;
  const timeout=await executeStoreOpsActionAsync({...request,requestId:"qa-upload-four",expectedSohBasis:sohQuantityBasis(incoming),sohItems:[stock("QA-LAST",1)]});assert.equal(timeout.ok,false);assert.equal(writes,3);
  loseResponse=false;
  const recovered=await executeStoreOpsActionAsync({...request,requestId:"qa-upload-four",expectedSohBasis:sohQuantityBasis(incoming),sohItems:[stock("QA-LAST",1)]});assert.equal(recovered.ok,true);assert.equal(recovered.mutated,false);assert.equal(writes,3);
 }finally{globalThis.fetch=nativeFetch;for(const key of ["DIGICHOICE_DATA_DIR","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET"])if(beforeEnv[key]===undefined)delete process.env[key];else process.env[key]=beforeEnv[key];resetServerStoreOpsForTest();fs.rmSync(dir,{recursive:true,force:true});}
});

import {pendingSohRequest,clearPendingSohRequest} from "./sohUploadVerification";
test("same file after ambiguous response retains a browser-session request ID; confirmed upload gets a new ID",async()=>{
 const prior=Object.getOwnPropertyDescriptor(globalThis,"sessionStorage"),data=new Map<string,string>();
 Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{getItem:(k:string)=>data.get(k)||null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k)}});
 try{
  const one=await pendingSohRequest(incoming);
  const repeated=await pendingSohRequest([...incoming].reverse());
  assert.equal(one,repeated);
  assert([...data.values()].every(v=>!v.includes("QA-NEW")));
  clearPendingSohRequest(one);
  assert.notEqual(await pendingSohRequest(incoming),one);
 }finally{if(prior)Object.defineProperty(globalThis,"sessionStorage",prior);else delete (globalThis as unknown as Record<string,unknown>).sessionStorage;}
});
