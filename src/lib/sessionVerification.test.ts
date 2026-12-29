import test from "node:test";
import assert from "node:assert/strict";
import { classifySessionVerification } from "./sessionVerification";
import { computeWibEndOfDayExpiry } from "./staffAuth";
const now=new Date("2026-12-29T13:12:00+07:00");
const {operationalDate,expiresAtIso}=computeWibEndOfDayExpiry(now);
const user={nik:"99992001",name:"QA USER",role:"MT" as const,operationalDate,issuedAt:now.toISOString(),expiresAt:expiresAtIso};
test("only a confirmed session result changes login state",()=>{
 for(const [status,payload] of [[503,{ok:false}],[500,{ok:true,authenticated:false}],[200,{}],[200,{ok:false,authenticated:false}],[200,{authenticated:false}],[200,{ok:true,authenticated:true,user:null}],[200,"gateway error"]] as const){
  assert.deepEqual(classifySessionVerification(status,payload,now),{kind:"unavailable"});
 }
 assert.deepEqual(classifySessionVerification(200,{ok:true,authenticated:true,user},now),{kind:"authenticated",user});
 assert.deepEqual(classifySessionVerification(200,{ok:true,authenticated:false,expired:true},now),{kind:"signedOut",expired:true});
 assert.deepEqual(classifySessionVerification(200,{ok:true,authenticated:false,expired:false},now),{kind:"signedOut",expired:false});
});

import {isConfirmedSessionRejection} from "./sessionVerification";
test("unrelated gateway or upstream HTTP 401 cannot end the staff session",()=>{
 assert.equal(isConfirmedSessionRejection(401,{ok:false,code:"UNAUTHORIZED"}),true);
 assert.equal(isConfirmedSessionRejection(401,{ok:false,code:"SESSION_INVALIDATED_EOD"}),true);
 for(const failure of [null,{}, {ok:false,code:"UPSTREAM_UNAUTHORIZED"},{ok:false,error:"unauthorized"}])assert.equal(isConfirmedSessionRejection(401,failure),false);
 assert.equal(isConfirmedSessionRejection(503,{ok:false,code:"UNAUTHORIZED"}),false);
});

import {confirmSessionVerification} from "./sessionVerification";
test("server clock is authoritative even if device clock is a day ahead",()=>{
 const wrongDeviceClock=new Date("2026-12-30T02:00:00+07:00");
 assert.deepEqual(classifySessionVerification(200,{ok:true,authenticated:true,user,serverNowIso:now.toISOString()},wrongDeviceClock),{kind:"authenticated",user});
});
test("confirm active-session rejection twice, keep session on transient or stale response",async()=>{
 const no={kind:"signedOut",expired:false} as const;
 const yes={kind:"authenticated",user} as const;
 const down={kind:"unavailable"} as const;
 for(const next of [yes,down,no]){
   let i=0;
   assert.deepEqual(await confirmSessionVerification(async()=>[no,next][i++],true),next);
   assert.equal(i,2);
 }
 let reads=0;
 assert.deepEqual(await confirmSessionVerification(async()=>{reads++;return no;},false),no);
 assert.equal(reads,1);
});

test("late HTTP rejection does not notify a new session handler; current rejection requests verification only",async()=>{
 const {fetchStoreOpsSnapshotDetailed,setRealtimeUnauthorizedHandler}=await import("./realtimeSyncClient");
 const original=globalThis.fetch;
 let old=0,newCount=0;
 let release!:(response:Response)=>void;
 try{
  setRealtimeUnauthorizedHandler(()=>old++);
  globalThis.fetch=()=>new Promise<Response>(resolve=>{release=resolve});
  const pending=fetchStoreOpsSnapshotDetailed();
  setRealtimeUnauthorizedHandler(()=>newCount++);
  release(Response.json({ok:false,code:"UNAUTHORIZED"},{status:401}));
  assert.equal((await pending).statusCode,401);
  assert.equal(old,0);assert.equal(newCount,0);
  globalThis.fetch=async()=>Response.json({ok:false,code:"UNAUTHORIZED"},{status:401});
  await fetchStoreOpsSnapshotDetailed();
  assert.equal(newCount,1);
 }finally{globalThis.fetch=original;setRealtimeUnauthorizedHandler(null);}
});
