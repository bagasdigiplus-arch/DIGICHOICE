import test from "node:test";
import assert from "node:assert/strict";
import { classifySessionVerification } from "./sessionVerification";
import { computeWibEndOfDayExpiry } from "./staffAuth";
const now=new Date("2026-12-29T13:12:00+07:00");
const {operationalDate,expiresAtIso}=computeWibEndOfDayExpiry(now);
const user={nik:"99992001",name:"QA USER",role:"MT",operationalDate,issuedAt:now.toISOString(),expiresAt:expiresAtIso};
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
