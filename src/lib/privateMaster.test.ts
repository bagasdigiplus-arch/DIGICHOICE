import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";

function fixture(){
 const props=new Map<string,string>([["SYNC_SECRET","test-only-secret"]]),files=new Map<string,{raw:string;private:boolean}>();
 let failCreate=false,failPointer=false,corruptReadback=false;
 let seq=0;
 const user={getEmail:()=>"owner@example.test"};
 const wrap=(id:string)=>({getId:()=>id,getOwner:()=>user,getEditors:()=>[],getViewers:()=>[],getSharingAccess:()=>files.get(id)!.private?"private":"anyone",getBlob:()=>({getDataAsString:()=>files.get(id)!.raw})});
 const ctx=vm.createContext({
  console,Date,JSON,Number,String,Array,Math,isFinite,Error,
  Utilities:{DigestAlgorithm:{SHA_256:"sha256"},Charset:{UTF_8:"utf-8"},computeDigest:(_a:string,raw:string)=>Array.from(crypto.createHash("sha256").update(raw).digest()),getUuid:()=>String(++seq)},
  PropertiesService:{getScriptProperties:()=>({getProperty:(k:string)=>props.get(k)||null,setProperty:(k:string,v:string)=>{if(failPointer)throw Error("metadata write failed");props.set(k,v)}})},
  DriveApp:{Access:{PRIVATE:"private"},getFileById:(id:string)=>wrap(id),createFile:(_name:string,raw:string)=>{if(failCreate)throw Error("disk failed");const id="file-"+(++seq);files.set(id,{raw:corruptReadback?raw+"x":raw,private:true});return wrap(id)}},
  MimeType:{PLAIN_TEXT:"text/plain"},
  LockService:{getScriptLock:()=>({waitLock:()=>{},releaseLock:()=>{}})},
  ContentService:{MimeType:{JSON:"application/json"},createTextOutput:(raw:string)=>({setMimeType:()=>raw})}
 });
 vm.runInContext(fs.readFileSync(path.join(process.cwd(),"google-apps-script/Code.gs"),"utf8"),ctx);
 function call(action:string,more:Record<string,unknown>={}){return JSON.parse((ctx.doPost as Function)({postData:{contents:JSON.stringify({action,secret:"test-only-secret",...more})}}));}
 function publish(revision:number,price:number){return call("publishMasterBundle",{expectedMasterBundleVersion:revision,masterBundleJson:JSON.stringify({devices:[{sku:"D",price}],accessories:[{sku:"A",price:1}]})});}
 return {ctx,props,files,call,publish,failCreate:()=>{failCreate=true},failPointer:()=>{failPointer=true},corruptReadback:()=>{corruptReadback=true}};
}
test("private master is shared through the pointer; publication CAS and exact retry are safe",()=>{const a=fixture();assert.equal(a.call("getMasterBundle").masterBundleVersion,0);assert.equal(a.publish(0,100).masterBundleVersion,1);assert.equal(JSON.parse(a.call("getMasterBundle").masterBundleJson).devices[0].price,100);assert.equal(a.publish(0,100).unchanged,true);assert.equal(a.publish(0,200).code,"MASTER_VERSION_CONFLICT");assert.equal(a.publish(1,200).masterBundleVersion,2);assert.equal(JSON.parse(a.call("getMasterBundle").masterBundleJson).devices[0].price,200);assert.equal(a.files.size,2);});
test("failed create, failed pointer and corrupt staging each preserve committed previous version",()=>{for(const fail of ["failCreate","failPointer","corruptReadback"] as const){const a=fixture();a.publish(0,100);a[fail]();assert.equal(a.publish(1,200).ok,false);assert.equal(a.call("getMasterBundle").masterBundleVersion,1);assert.equal(JSON.parse(a.call("getMasterBundle").masterBundleJson).devices[0].price,100);}});
test("private checks deny unauthorized, public snapshot and changed master revision before POS write",()=>{const a=fixture();a.publish(0,100);assert.equal(a.call("getMasterBundle",{secret:"bad"}).code,"UNAUTHORIZED");assert.equal((a.ctx.guardPrivateMasterForPos_ as Function)({actionReason:"SUBMIT_POS_CART",expectedMasterBundleVersion:0}).code,"MASTER_VERSION_CONFLICT");assert.equal((a.ctx.guardPrivateMasterForPos_ as Function)({actionReason:"SUBMIT_POS_CART",expectedMasterBundleVersion:1}),null);a.files.forEach(f=>{f.private=false});assert.equal(a.call("getMasterBundle").ok,false);});

import os from "node:os";
import {buildSplitStoreOpsTables,resetServerStoreOpsForTest,loadMasterBundleServerAsync,saveMasterBundleServerAsync,executeStoreOpsActionAsync} from "./serverStoreOps";
import {QA_DEVICES,QA_ACCESSORIES,QA_QOALA} from "./qaDemo";
import {executeBod,INITIAL_DAILY_OPS,getOperationalDateParts} from "./storeOperations";
import type {SharedStoreOpsPayload} from "@/types/ascg";
test("two cold server instances read the same durable master; stale upload and changed master reject without overwriting",async()=>{
 const a=fixture(),dirs=[fs.mkdtempSync(path.join(os.tmpdir(),"dc-master-a-")),fs.mkdtempSync(path.join(os.tmpdir(),"dc-master-b-"))];
 const d=QA_DEVICES[0],now=new Date().toISOString();
 let state:SharedStoreOpsPayload={version:1,batches:[],nextBatchNumber:1,dailyOps:executeBod(INITIAL_DAILY_OPS,"QA SALES"),activityHistory:[],sohItems:[{sku:d.SAP_Article,productName:d.Model_Varian,category:"iPhone",brand:"Apple",itemType:"Device",onHandQty:1}],sohDeductionLogs:[],activePromos:[],staffPresets:["QA SALES"],masterRevision:0,updatedAt:now};
 let failMasterCAS=false,wireWrites=0;
 const orig=globalThis.fetch;const savedEnv={...process.env};
 globalThis.fetch=(async(_url,init)=>{
  const body=JSON.parse(String(init?.body||"{}")); const send=(v:unknown)=>new Response(JSON.stringify(v),{status:200});
  if(body.action==="getMasterBundle"||body.action==="publishMasterBundle")return send(a.call(body.action,body));
  if(body.action==="getOpsMeta")return send({ok:true,storageFormat:"split_v1",version:state.version,masterRevision:state.masterRevision,updatedAt:state.updatedAt});
  if(body.action==="getOpsState")return send({ok:true,storageFormat:"split_v1",version:state.version,tables:buildSplitStoreOpsTables(state)});
  if(body.action==="patchOpsState"){
    assert.equal(body.expectedVersion,state.version);
    if(body.actionReason==="SUBMIT_POS_CART"){
      assert.equal(body.expectedMasterBundleVersion,1);
      // The server read a valid snapshot, but a competing publisher won before the write.
      if(failMasterCAS)return send({ok:false,code:"MASTER_VERSION_CONFLICT",error:"Harga berubah"});
    }
    wireWrites+=1;
    state={...state,version:state.version+1,masterRevision:body.masterRevision,updatedAt:new Date().toISOString()};
    return send({ok:true,storageFormat:"split_v1",version:state.version,masterRevision:state.masterRevision});
  }
  return send({ok:false,code:"UNSUPPORTED_ACTION"});
 }) as typeof fetch;
 try{
  process.env.DIGICHOICE_DATA_DIR=dirs[0];process.env.GOOGLE_APPS_SCRIPT_URL="https://script.google.com/macros/s/test-qa/exec";process.env.GOOGLE_APPS_SCRIPT_SECRET="test-only-secret";process.env.DIGICHOICE_SHARED_MASTER="1";process.env.NEXT_PUBLIC_DIGICHOICE_POS_MOBILE="1";
  resetServerStoreOpsForTest();
  const initial=await loadMasterBundleServerAsync();assert.equal(initial.masterBundleVersion,0);
  const bundle={devices:QA_DEVICES,accessories:QA_ACCESSORIES,qoalaTiers:QA_QOALA};
  const published=await saveMasterBundleServerAsync(bundle,0);assert.equal(published.ok,true);assert.equal(published.masterBundleVersion,1);
  assert.equal(state.sohItems[0].onHandQty,1);
  process.env.DIGICHOICE_DATA_DIR=dirs[1];resetServerStoreOpsForTest();
  const other=await loadMasterBundleServerAsync();assert.equal(other.ok,true);assert.equal(other.masterBundleVersion,1);
  assert.equal(((other.bundle?.devices as typeof QA_DEVICES)[0]).Harga_SRP_Promo,d.Harga_SRP_Promo);
  const priorWrites=wireWrites;
  const stale=await saveMasterBundleServerAsync({...bundle,devices:[{...d,Harga_SRP_Promo:12345}]},0);assert.equal(stale.statusCode,409);assert.equal(wireWrites,priorWrites);
  failMasterCAS=true;
  const attempted=await executeStoreOpsActionAsync({action:"SUBMIT_POS_CART",requestId:"FAST-12345678-1234-4234-8234-123456789012",staffName:"QA SALES",memberMapPhone:"",items:[{id:d.Device_ID,sku:d.SAP_Article,name:d.Model_Varian,category:"Device",price:d.Harga_SRP_Promo,qty:1}],operationalDate:getOperationalDateParts().dateKey,send:true});
  assert.equal(attempted.statusCode,409);assert.equal(attempted.ok,false);assert.equal(wireWrites,priorWrites);assert.equal(state.batches.length,0);assert.equal(state.sohItems[0].onHandQty,1);
 }finally{globalThis.fetch=orig;for(const k of ["DIGICHOICE_DATA_DIR","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET","DIGICHOICE_SHARED_MASTER","NEXT_PUBLIC_DIGICHOICE_POS_MOBILE"]){if(savedEnv[k]===undefined)delete process.env[k];else process.env[k]=savedEnv[k];}resetServerStoreOpsForTest();dirs.forEach(d=>fs.rmSync(d,{recursive:true,force:true}));}
});
