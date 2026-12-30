import {test} from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import * as XLSX from "xlsx";
import {QA_DEVICES,QA_ACCESSORIES,QA_QOALA} from "./qaDemo";
import {handleRawCatalogUpload,RAW_UPLOAD_BUDGET_MS,type RawBackendReply} from "./serverRawCatalog";
const base={devices:QA_DEVICES,accessories:QA_ACCESSORIES,masterVas:[],qoalaTiers:QA_QOALA,bankPromos:[],bnplProviders:[],tradeInDevices:[],lobDevices:[],produkFokus:[]};
const header=["Infinite Article","SAP Article","SAPDescription","Category","","Normal Price","Promotion Price","Diskon","Remarks"];
const derived=[["MASTER"],["SKU / Article Code","Clean SKU / MPN","S/N / UPC","Kategori / LOB","Nama Produk Lengkap","Model Series","Kapasitas / Ukuran","Warna / Finish","Harga Normal (SRP)","Harga Jual Aktif"],["QA-IP18PM-BLK","QA-IP18PM-BLK","UPC1","iPhone","MASTER iPhone","iPhone 18","256GB","Black",29999000,28999000]];
function uploadFile(){
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["PT QA"],["Price List"],[],["Update"],header,["","QA-IP18PM-BLK","iPhone 18 Pro Max 256GB Black","Apple Device - iPhone","",29999000,28999000]]),"RAW FIRST");
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["not a source sheet"]]),"WRONG SECOND");
 return new File([XLSX.write(wb,{type:"array",bookType:"xlsx"})],"store.xlsx");
}
type Deps=NonNullable<Parameters<typeof handleRawCatalogUpload>[1]>;
function mock(){
 let now=0,version=1,bundle:Record<string,unknown>=base,token="",receiptSha="",staged=false,finished=false,loseBegin=false,loseFinalize=false,elapsedBegin=0,invalidCount=0,notifies=0;
 const calls:string[]=[];const timeouts:number[]=[];
 const deps:Deps={
  now:()=>now,
  loadMaster:async()=>({ok:true,statusCode:200,bundle,masterBundleVersion:version,storageBackend:"apps_script",serverNowIso:new Date().toISOString()}),
  notify:async()=>{notifies++;return {ok:true} as Awaited<ReturnType<Deps["notify"]>>;},
  request:async(payload,timeout):Promise<RawBackendReply>=>{
   const action=String(payload.action);calls.push(action);timeouts.push(timeout);
   if(action==="rawCatalogStatus")return {ok:true,rawCatalogProtocol:2,rawSha:"a".repeat(64),masterBundleVersion:finished?version:1,token:token||undefined,pending:staged&&!finished,alreadyCommitted:finished,masterBundleSha:receiptSha||undefined};
   if(action==="rawCatalogBegin"){
    token=String(payload.token);staged=true;now+=elapsedBegin;
    if(loseBegin){loseBegin=false;return {ok:false,error:"timeout"};}
    return {ok:true,token,derivedRows:invalidCount?[["formula not yet calculated"]]:derived,derivedSha:"b".repeat(64),derivedStableReadCount:invalidCount||1};
   }
   if(action==="rawCatalogFinalize"){
    const raw=String(payload.masterBundleJson);receiptSha=crypto.createHash("sha256").update(raw).digest("hex");bundle=JSON.parse(raw);version=2;finished=true;
    if(loseFinalize){loseFinalize=false;return {ok:false,error:"lost finalize response"};}
    return {ok:true,masterBundleVersion:version,masterBundleSha:receiptSha};
   }
   if(action==="rawCatalogRollback"){staged=false;return {ok:true};}
   throw Error("unexpected action "+action);
  }
 };
 const file=uploadFile(),input={mode:"DEVICES" as const,file,action:"preview" as const,token:"",ackHeld:true,releaseQuarantine:false};
 const preview=async()=>{const result=await handleRawCatalogUpload(input,deps);assert.equal(result.status,200);return String((result.body.preview as Record<string,unknown>).token);};
 const commit=(previewToken:string)=>handleRawCatalogUpload({...input,action:"commit",token:previewToken},deps);
 return {deps,preview,commit,calls,timeouts,getNotifies:()=>notifies,setLoseBegin:()=>{loseBegin=true},setLoseFinalize:()=>{loseFinalize=true},setElapsedBegin:(v:number)=>{elapsedBegin=v},setInvalid:(v:number)=>{invalidCount=v}};
}
test("a lost begin response returns pending without automatically replaying mutation",async()=>{
 const f=mock(),token=await f.preview();f.setLoseBegin();const first=await f.commit(token);
 assert.equal(first.status,202);assert.equal(first.body.pending,true);
 assert.equal(f.calls.filter(x=>x==="rawCatalogBegin").length,1);assert.ok(!f.calls.includes("rawCatalogFinalize"));
 const same=await f.preview();assert.equal(same,token);
 const result=await f.commit(same);assert.equal(result.status,200);assert.equal(f.calls.filter(x=>x==="rawCatalogFinalize").length,1);
});
test("a lost finalize response recovers read-only receipt without republishing or notifying again",async()=>{
 const f=mock(),token=await f.preview();f.setLoseFinalize();
 const first=await f.commit(token);assert.equal(first.status,202);
 const same=await f.preview();assert.equal(same,token);
 const second=await f.commit(same);assert.equal(second.status,200);assert.equal(second.body.alreadyCommitted,true);
 assert.equal(f.calls.filter(x=>x==="rawCatalogBegin").length,1);assert.equal(f.calls.filter(x=>x==="rawCatalogFinalize").length,1);assert.equal(f.getNotifies(),0);
});
test("long begin uses bounded request and yields pending before finalize; no blind replay",async()=>{
 const f=mock(),token=await f.preview();f.setElapsedBegin(RAW_UPLOAD_BUDGET_MS-20_000);
 const result=await f.commit(token);assert.equal(result.status,202);assert.equal(result.body.pending,true);
 assert.equal(f.calls.filter(x=>x==="rawCatalogBegin").length,1);assert.ok(!f.calls.includes("rawCatalogFinalize"));
 assert.ok(f.timeouts.every(t=>t<=90_000));assert.equal(f.getNotifies(),0);
 const same=await f.preview();f.setElapsedBegin(0);
 assert.equal((await f.commit(same)).status,200);
});
test("formula wait is pending on first observation; only stable invalid formula may rollback",async()=>{
 const f=mock(),token=await f.preview();f.setInvalid(1);
 const wait=await f.commit(token);assert.equal(wait.status,202);assert.ok(!f.calls.includes("rawCatalogRollback"));
 f.setInvalid(2);
 const same=await f.preview();const rollback=await f.commit(same);
 assert.equal(rollback.status,409);assert.equal(rollback.body.ok,false);assert.equal(f.calls.filter(x=>x==="rawCatalogRollback").length,1);
});

test("ACC multi-sheet upload sends one canonical RAW matrix and publishes only after Master readback",async()=>{
 const h=["Brand","SAP Article","Article Mapemall","SAP Description","Category","Reference SRP","Current SRP Cash","Repricing Cash","BR","Remarks"];
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([h,["Apple","ADD","ADD","Additional Adapter","Charger",1000,900,800]]),"Additional PL");
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["PT QA"],[],[],["Update"],h,["Apple","MAIN","MAIN","Main Adapter","Charger",2000,1900,1800]]),"PL Nasional");
 const file=new File([XLSX.write(wb,{type:"array",bookType:"xlsx"})],"acc.xlsx");
 let version=1,bundle:Record<string,unknown>=base,writes=0,notifies=0;
 const derivedRows=[["MASTER"],["SKU / Article Code","S/N","Brand / Merek","Kategori Aksesoris","Nama Produk Lengkap","Kompatibilitas Device","Varian / Spesifikasi Singkat","Harga Normal (SRP)","Harga Jual Aktif"],["ADD","","Apple","Charger","Derived Additional","Universal","",1000,800],["MAIN","","Apple","Charger","Derived Main","Universal","",2000,1800]];
 const deps:Deps={now:()=>0,loadMaster:async()=>({ok:true,statusCode:200,bundle,masterBundleVersion:version,storageBackend:"apps_script",serverNowIso:new Date().toISOString()}),notify:async()=>{notifies++;return {ok:true} as Awaited<ReturnType<Deps["notify"]>>},request:async(p):Promise<RawBackendReply>=>{
  if(p.action==="rawCatalogStatus")return {ok:true,rawCatalogProtocol:2,rawSha:"a".repeat(64),masterBundleVersion:version};
  if(p.action==="rawCatalogBegin"){writes++;const v=p.values as unknown[][];assert.equal(v.length,7);assert.equal(v[4][1],"SAP Article");assert.equal(v[0][0],"PT QA");assert.deepEqual(v.slice(5).map(r=>[r[1],r[7]]),[["MAIN",1800],["ADD",800]]);return {ok:true,derivedRows,derivedSha:"b".repeat(64),derivedStableReadCount:1};}
  if(p.action==="rawCatalogFinalize"){const raw=String(p.masterBundleJson);bundle=JSON.parse(raw);version=2;return {ok:true,masterBundleVersion:2,masterBundleSha:crypto.createHash("sha256").update(raw).digest("hex")};}
  throw Error("Unexpected action");
 }};
 const input={mode:"ACCESSORIES" as const,file,action:"preview" as const,token:"",ackHeld:true,releaseQuarantine:false};
 const r=await handleRawCatalogUpload(input,deps);assert.equal(r.status,200);const preview=r.body.preview as any;
 assert.deepEqual(preview.sourceSheets,["PL Nasional","Additional PL"]);assert.equal(preview.changed,2);assert.equal(writes,0);
 const saved=await handleRawCatalogUpload({...input,action:"commit",token:preview.token},deps);assert.equal(saved.status,200);assert.equal(writes,1);assert.equal(notifies,1);assert.equal(version,2);
 assert.deepEqual((bundle.accessories as any[]).map(x=>[x.SAP_Article,x.Harga_Promo]),[["MAIN",1800],["ADD",800]]);
});
