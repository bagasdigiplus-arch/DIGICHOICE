import test from "node:test";
import assert from "node:assert/strict";
import { POST as identity } from "../app/api/auth/identity/route";
import { POST as login } from "../app/api/auth/login/route";
import { createRememberedIdentity, matchesRememberedIdentity, verifySignedSessionToken, verifyStaffSessionFromCookieHeader, IDENTITY_COOKIE_NAME, AUTH_COOKIE_NAME, resetServerAuthStateForTest } from "./serverStaffAuth";

test("identity token is exact, expires, rejects tampering, and cannot authenticate",()=>{
  const token=createRememberedIdentity("99999001",1000);
  assert.equal(matchesRememberedIdentity(token,"99999001",1001),true);
  assert.equal(matchesRememberedIdentity(token,"99999002",1001),false);
  assert.equal(matchesRememberedIdentity(token+"x","99999001",1001),false);
  assert.equal(matchesRememberedIdentity(token,"99999001",1000+31*86400000),false);
  assert.equal(verifySignedSessionToken(token).valid,false);
  assert.equal(verifyStaffSessionFromCookieHeader({cookieHeader:IDENTITY_COOKIE_NAME+"="+token}).ok,false);
});

test("native POST and JSON remain compatible; identity never exposes anonymous roster",async()=>{
  const env={...process.env};const original=globalThis.fetch;
  process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT="production";
  process.env.GOOGLE_APPS_SCRIPT_URL="https://script.google.com/macros/s/qa/exec";
  process.env.GOOGLE_APPS_SCRIPT_SECRET="qa-only";
  process.env.STORE_STAFF_PASSCODE="fixture-only";
  process.env.AUTH_SESSION_SECRET="fixture-only-signing-secret-32-characters";
  let reads=0;
  const rows=[["No","NIK","Nama","Status","Role"],["1","99999001","QA MT","Active","MT"],["2","99999002","QA STAFF","Active","STAFF"],["3","99999003","QA INACTIVE","Inactive","MT"]];
  globalThis.fetch=(async()=>{reads++;return new Response(JSON.stringify({ok:true,rows}));}) as typeof fetch;
  const headers={host:"example.test",origin:"https://example.test","Content-Type":"application/json"};
  const lookup=async(body:object,cookie?:string)=>identity(new Request("https://example.test/api/auth/identity",{method:"POST",headers:{...headers,...(cookie?{cookie}:{})},body:JSON.stringify(body)}));
  const native=(nik:string,password:string,remember?:boolean,cookie?:string)=>login(new Request("https://example.test/api/auth/login",{method:"POST",headers:{...headers,"Content-Type":"application/x-www-form-urlencoded",...(cookie?{cookie}:{})},body:new URLSearchParams({nik,password,...(remember===undefined?{}:{rememberIdentity:remember?"1":"0"})})}));
  try{
    resetServerAuthStateForTest();
    for(const b of [{nik:"99999001"},{nik:"99999002",password:"wrong"},{nik:"99999003"},{nik:"99999999"}]){
      const res=await lookup(b);
      assert.deepEqual(await res.json(),{identity:null,remembered:false});assert.equal(res.headers.has("set-cookie"),false);
    }
    assert.equal(reads,0);
    const good=await lookup({nik:"99999001",password:"fixture-only"});
    assert.deepEqual(await good.json(),{identity:{name:"QA MT",role:"MT"},remembered:false});
    assert.equal(good.headers.has("set-cookie"),false);
    assert.deepEqual(await (await lookup({nik:"99999003",password:"fixture-only"})).json(),{identity:null,remembered:false});
    const failed=await native("99999001","wrong",true);assert.equal(failed.status,303);assert.equal(failed.headers.get("location"),"/?login_error=invalid");assert.equal(failed.headers.has("set-cookie"),false);
    const valid=await native("99999001","fixture-only",true);assert.equal(valid.status,303);assert.equal(valid.headers.get("location"),"/");
    const cookies=valid.headers.getSetCookie();assert.equal(cookies.length,2);
    const auth=cookies.find(v=>v.startsWith(AUTH_COOKIE_NAME+"="));assert.match(auth||"",/HttpOnly/);
    const remembered=cookies.find(v=>v.startsWith(IDENTITY_COOKIE_NAME+"="));assert.match(remembered||"",/Secure/);assert.match(remembered||"",/SameSite=Strict/);
    const cookie=remembered!.split(";")[0];
    assert.deepEqual(await (await lookup({nik:"99999001"},cookie)).json(),{identity:{name:"QA MT",role:"MT"},remembered:true});
    assert.deepEqual(await (await lookup({nik:"99999002"},cookie)).json(),{identity:null,remembered:false});
    // New checkbox-free form never creates a new hint. An existing consented
    // exact hint is kept without reissuing/extending it, and cleared on switch.
    const fresh=await native("99999001","fixture-only");
    assert.equal(fresh.status,303);
    assert.equal(fresh.headers.getSetCookie().some(v=>v.startsWith(IDENTITY_COOKIE_NAME+"=")),false);
    const unchanged=await native("99999001","fixture-only",undefined,cookie);
    assert.equal(unchanged.headers.getSetCookie().some(v=>v.startsWith(IDENTITY_COOKIE_NAME+"=")),false);
    const switched=await native("99999002","fixture-only",undefined,cookie);
    assert.match(switched.headers.getSetCookie().find(v=>v.startsWith(IDENTITY_COOKIE_NAME+"="))||"",/Max-Age=0/);
    const clear=await native("99999001","fixture-only",false);assert.match(clear.headers.getSetCookie().find(v=>v.startsWith(IDENTITY_COOKIE_NAME+"="))||"",/Max-Age=0/);
    const json=await login(new Request("https://example.test/api/auth/login",{method:"POST",headers,body:JSON.stringify({nik:"99999001",password:"fixture-only"})}));
    assert.equal(json.status,200);assert.equal((await json.json()).user.role,"MT");
    const cross=await identity(new Request("https://example.test/api/auth/identity",{method:"POST",headers:{...headers,origin:"https://other.test"},body:JSON.stringify({nik:"99999001",password:"fixture-only"})}));
    assert.deepEqual(await cross.json(),{identity:null,remembered:false});
  }finally{
    globalThis.fetch=original;for(const k of ["NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET","STORE_STAFF_PASSCODE","AUTH_SESSION_SECRET"]){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}resetServerAuthStateForTest();
  }
});
