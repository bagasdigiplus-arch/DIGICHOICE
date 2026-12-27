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
 let failMasterCAS=false,wireWrites=0,masterReading=false,overlappingReads=false;
 const orig=globalThis.fetch;const savedEnv={...process.env};
 globalThis.fetch=(async(_url,init)=>{
  const body=JSON.parse(String(init?.body||"{}")); const send=(v:unknown)=>new Response(JSON.stringify(v),{status:200});
  if(body.action==="getMasterBundle"||body.action==="publishMasterBundle"){
    if(failMasterCAS&&body.action==="getMasterBundle"){masterReading=true;await new Promise(resolve=>setTimeout(resolve,25));masterReading=false;}
    return send(a.call(body.action,body));
  }
  if(body.action==="getOpsMeta")return send({ok:true,storageFormat:"split_v1",version:state.version,masterRevision:state.masterRevision,updatedAt:state.updatedAt});
  if(body.action==="getOpsState"){if(failMasterCAS&&masterReading)overlappingReads=true;return send({ok:true,storageFormat:"split_v1",version:state.version,tables:buildSplitStoreOpsTables(state)});}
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
  assert.equal(overlappingReads,true);assert.equal(attempted.statusCode,409);assert.equal(attempted.ok,false);assert.equal(wireWrites,priorWrites);assert.equal(state.batches.length,0);assert.equal(state.sohItems[0].onHandQty,1);
 }finally{globalThis.fetch=orig;for(const k of ["DIGICHOICE_DATA_DIR","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET","DIGICHOICE_SHARED_MASTER","NEXT_PUBLIC_DIGICHOICE_POS_MOBILE"]){if(savedEnv[k]===undefined)delete process.env[k];else process.env[k]=savedEnv[k];}resetServerStoreOpsForTest();dirs.forEach(d=>fs.rmSync(d,{recursive:true,force:true}));}
});

test('quarantine pointer gate protects classic and mobile, rejects missing/stale versions and immutable manifest wipe',()=>{
 const a=fixture(),catalogQuarantine={version:1,sourceSha256:'a'.repeat(64),manifestSha256:'b'.repeat(64),entries:[{catalog:'accessory',sku:'QA-ACC-USB',reason:'SOURCE_CONFLICT'}],counts:{accessory:1,vas:0}};
 const master={devices:QA_DEVICES,accessories:QA_ACCESSORIES,qoalaTiers:QA_QOALA,catalogQuarantine};assert.equal(a.call('publishMasterBundle',{expectedMasterBundleVersion:0,masterBundleJson:JSON.stringify(master)}).masterBundleVersion,1);assert.equal(a.call('getMasterBundle').quarantineGuardVersion,1);
 for(const actionReason of ['SUBMIT_POS_CART','UPSERT_BATCH','SET_BATCH_STATUS']){assert.equal((a.ctx.guardPrivateMasterForPos_ as Function)({actionReason}).code,'MASTER_VERSION_CONFLICT');assert.equal((a.ctx.guardPrivateMasterForPos_ as Function)({actionReason,expectedMasterBundleVersion:0}).code,'MASTER_VERSION_CONFLICT');assert.equal((a.ctx.guardPrivateMasterForPos_ as Function)({actionReason,expectedMasterBundleVersion:1}),null);}
 const {catalogQuarantine:_,...without}=master;assert.equal(a.call('publishMasterBundle',{expectedMasterBundleVersion:1,masterBundleJson:JSON.stringify(without)}).code,'QUARANTINE_MANIFEST_CONFLICT');const resolved={...master,catalogQuarantine:{...catalogQuarantine,resolved:[{catalog:'accessory',sku:'QA-ACC-USB',sourceSha256:'c'.repeat(64),resolvedAt:'2026-12-27T10:00:00Z',resolvedBy:'SPV'}]}};assert.equal(a.call('publishMasterBundle',{expectedMasterBundleVersion:1,masterBundleJson:JSON.stringify(resolved)}).code,'QUARANTINE_MANIFEST_CONFLICT');assert.equal(a.call('publishMasterBundle',{expectedMasterBundleVersion:1,masterBundleJson:JSON.stringify(resolved),allowQuarantineResolution:true}).masterBundleVersion,2);assert.equal((a.ctx.guardPrivateMasterForPos_ as Function)({actionReason:'UPSERT_BATCH',expectedMasterBundleVersion:1}).code,'MASTER_VERSION_CONFLICT');
});

import {createBatch,EMPTY_BATCH_CART_STATE} from './batchCart';
import type {CartItem} from '@/types/ascg';
test('actual classic server rejects quarantined alias in stale Hold/queue and master CAS race; stock remains intact',async()=>{
 const a=fixture(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'dc-quarantine-'));const orig=globalThis.fetch,savedEnv={...process.env};const q={version:1,sourceSha256:'a'.repeat(64),manifestSha256:'b'.repeat(64),entries:[{catalog:'accessory',sku:'QA-ACC-USB',reason:'SOURCE_CONFLICT'}],counts:{accessory:1,vas:0}};const master={devices:QA_DEVICES,accessories:QA_ACCESSORIES,qoalaTiers:QA_QOALA,catalogQuarantine:q};assert.equal(a.call('publishMasterBundle',{expectedMasterBundleVersion:0,masterBundleJson:JSON.stringify(master)}).ok,true);
 const now=new Date().toISOString(),acc=QA_ACCESSORIES[0],blocked:CartItem={id:acc.Acc_ID,sku:acc.SAP_Article,name:acc.Nama_Produk,category:'Accessory',price:acc.Harga_Promo,qty:1};const hold=createBatch(EMPTY_BATCH_CART_STATE,{staffName:'QA SALES',items:[blocked],nowIso:now}).batch;
 let state:SharedStoreOpsPayload={version:7,batches:[hold],nextBatchNumber:2,dailyOps:executeBod(INITIAL_DAILY_OPS,'QA SALES'),activityHistory:[],sohItems:[{sku:acc.SAP_Article,barcode:'12345678',productName:acc.Nama_Produk,category:'Accessory',brand:acc.Merek,itemType:'Accessory',onHandQty:4},{sku:QA_DEVICES[0].SAP_Article,productName:'Valid QA',category:'iPhone',itemType:'Device',onHandQty:3}],sohDeductionLogs:[],activePromos:[],staffPresets:['QA SALES'],masterRevision:1,updatedAt:now};let writes=0,failMasterCAS=false;
 globalThis.fetch=(async(_url,init)=>{const body=JSON.parse(String(init?.body||'{}')),send=(v:unknown)=>new Response(JSON.stringify(v),{status:200});if(body.action==='getMasterBundle'||body.action==='publishMasterBundle')return send(a.call(body.action,body));if(body.action==='getOpsMeta')return send({ok:true,storageFormat:'split_v1',version:state.version,masterRevision:state.masterRevision,updatedAt:state.updatedAt});if(body.action==='getOpsState')return send({ok:true,storageFormat:'split_v1',version:state.version,tables:buildSplitStoreOpsTables(state)});if(body.action==='patchOpsState'){if(body.actionReason==='UPSERT_BATCH'||body.actionReason==='SET_BATCH_STATUS'||body.actionReason==='SUBMIT_POS_CART'){assert.equal(body.expectedMasterBundleVersion,1);if(failMasterCAS)return send({ok:false,code:'MASTER_VERSION_CONFLICT',error:'Harga berubah'});const guard=(a.ctx.guardPrivateMasterForPos_ as Function)(body);if(guard)return send(guard);}writes++;return send({ok:true,storageFormat:'split_v1',version:state.version+1,masterRevision:state.masterRevision});}return send({ok:false,code:'UNSUPPORTED_ACTION'});}) as typeof fetch;
 try{process.env.DIGICHOICE_DATA_DIR=dir;process.env.GOOGLE_APPS_SCRIPT_URL='https://script.google.com/macros/s/test-quarantine/exec';process.env.GOOGLE_APPS_SCRIPT_SECRET='test-only-secret';process.env.DIGICHOICE_SHARED_MASTER='1';process.env.NEXT_PUBLIC_DIGICHOICE_POS_MOBILE='1';resetServerStoreOpsForTest();
 const staleQueue=await executeStoreOpsActionAsync({action:'SET_BATCH_STATUS',batchId:hold.id,status:'finished_etp'});assert.equal(staleQueue.statusCode,409);assert.match(staleQueue.error||'',/karantina/i);assert.equal(writes,0);
 const newHold=createBatch(EMPTY_BATCH_CART_STATE,{staffName:'QA SALES',items:[{...blocked,sku:'12345678',category:'Manual'}],nowIso:now}).batch;const alias=await executeStoreOpsActionAsync({action:'UPSERT_BATCH',batch:{...newHold,id:'QA-NEW'},nextBatchNumber:3});assert.equal(alias.statusCode,409);assert.match(alias.error||'',/karantina/i);assert.equal(writes,0);
 const valid=QA_DEVICES[0],validItem:CartItem={id:valid.Device_ID,sku:valid.SAP_Article,name:valid.Model_Varian,category:'Device',price:valid.Harga_SRP_Promo,qty:1},validHold=createBatch(EMPTY_BATCH_CART_STATE,{staffName:'QA SALES',items:[validItem],nowIso:now}).batch;failMasterCAS=true;const race=await executeStoreOpsActionAsync({action:'UPSERT_BATCH',batch:{...validHold,id:'QA-VALID'},nextBatchNumber:3});assert.equal(race.statusCode,409);assert.equal(writes,0);assert.equal(state.sohItems[0].onHandQty,4);assert.equal(state.batches[0].items[0].sku,blocked.sku);
 failMasterCAS=false;const removed=await executeStoreOpsActionAsync({action:'UPSERT_BATCH',batch:{...hold,items:[]},nextBatchNumber:2});assert.equal(removed.ok,true);assert.equal(writes,1);
 }finally{globalThis.fetch=orig;for(const k of ['DIGICHOICE_DATA_DIR','GOOGLE_APPS_SCRIPT_URL','GOOGLE_APPS_SCRIPT_SECRET','DIGICHOICE_SHARED_MASTER','NEXT_PUBLIC_DIGICHOICE_POS_MOBILE']){if(savedEnv[k]===undefined)delete process.env[k];else process.env[k]=savedEnv[k];}resetServerStoreOpsForTest();fs.rmSync(dir,{recursive:true,force:true});}
});
