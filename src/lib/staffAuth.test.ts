import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STAFF_DIRECTORY,
  canUploadMaster,
  staffRoleLabel,
  type StaffRole,
  computeWibEndOfDayExpiry,
  isSessionInvalidatedByEod,
  isSessionValidForDate,
  lookupStaffByNik,
  mergeStaffDirectory,
  parseStaffDirectoryRows,
} from "./staffAuth";
import {
  AUTH_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionSetCookieHeader,
  createSignedSessionToken,
  fromBase64Url,
  toBase64Url,
  verifySignedSessionToken,
  isSameOriginHeaders,
  isSpvOnlyStoreOpsAction,
  canExecuteStoreOpsAction,
  verifyStaffSessionFromCookieHeader,
  requireCurrentStaffSessionForRequest,
  resetServerAuthStateForTest,
  verifyStorePasscode,
  verifyStorePasscodeAsync,
} from "./serverStaffAuth";
import { getOperationalDateParts, getWibDatePartsFallback } from "./wibTime";
import { POST as loginPostHandler } from "../app/api/auth/login/route";

test("DEFAULT_STAFF_DIRECTORY contains 12 synthetic Staff and 1 synthetic SPV", () => {
  assert.equal(DEFAULT_STAFF_DIRECTORY.length, 13);

  const staffOnly = DEFAULT_STAFF_DIRECTORY.filter((s) => s.role === "STAFF");
  const spvOnly = DEFAULT_STAFF_DIRECTORY.filter((s) => s.role === "SPV");
  assert.equal(staffOnly.length, 12);
  assert.equal(spvOnly.length, 1);

  const wijaya = lookupStaffByNik("99999801");
  assert.equal(wijaya.found, true);
  if (wijaya.found) {
    assert.equal(wijaya.active, true);
    assert.equal(wijaya.entry.name, "QA STAFF 1");
    assert.equal(wijaya.entry.role, "STAFF");
  }

  const bagas = lookupStaffByNik(" 99999810 ");
  assert.equal(bagas.found, true);
  if (bagas.found) {
    assert.equal(bagas.entry.name, "QA STAFF 10");
  }

  const spv = lookupStaffByNik("99999813");
  assert.equal(spv.found, true);
  if (spv.found) {
    assert.equal(spv.active, true);
    assert.equal(spv.entry.name, "QA SUPERVISOR");
    assert.equal(spv.entry.role, "SPV");
  }

  const unknown = lookupStaffByNik("99999999");
  assert.equal(unknown.found, false);
});

test("parseStaffDirectoryRows parses Salesperson No., Name, Status, and SPV marker", () => {
  const rows = [
    ["No", "Salesperson No.", "Salesperson Name", "Status", ""],
    ["1", "99999801", "QA STAFF 1", "Active", ""],
    ["10", "99999810", "QA STAFF 10", "Active", ""],
    ["13", "99999813", "QA SUPERVISOR", "Active", "SPV"],
    ["14", "99999799", "STAFF RESIGN", "Inactive", ""],
  ];

  const parsed = parseStaffDirectoryRows(rows);
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[0], {
    nik: "99999801",
    name: "QA STAFF 1",
    role: "STAFF",
    status: "Active",
  });
  assert.deepEqual(parsed[2], {
    nik: "99999813",
    name: "QA SUPERVISOR",
    role: "SPV",
    status: "Active",
  });
  assert.deepEqual(parsed[3], {
    nik: "99999799",
    name: "STAFF RESIGN",
    role: "STAFF",
    status: "Inactive",
  });

  const merged = mergeStaffDirectory(
    [{ nik: "99999801", name: "QA STAFF 1", role: "STAFF", status: "Inactive" }],
    DEFAULT_STAFF_DIRECTORY
  );
  const deactivated = lookupStaffByNik("99999801", merged);
  assert.equal(deactivated.found, true);
  if (deactivated.found) {
    assert.equal(deactivated.active, false);
  }
});

test("getOperationalDateParts matches deterministic UTC+7 fallback including Intl failure path", () => {
  const utcInstant = new Date("2026-12-06T16:59:15.000Z"); // 23:59:15 WIB on 2026-12-06
  const viaIntl = getOperationalDateParts(utcInstant);
  const viaFallback = getWibDatePartsFallback(utcInstant);

  assert.equal(viaIntl.dateKey, "2026-12-06");
  assert.equal(viaIntl.hour, 23);
  assert.equal(viaIntl.minute, 59);
  assert.equal(viaIntl.dayName, "Minggu");
  assert.deepEqual(viaIntl, viaFallback);

  const nextMinuteUtc = new Date("2026-12-06T17:00:00.000Z"); // 00:00 WIB on 2026-12-07
  assert.equal(getWibDatePartsFallback(nextMinuteUtc).dateKey, "2026-12-07");
  assert.equal(getWibDatePartsFallback(nextMinuteUtc).hour, 0);

  // Force Intl failure to verify try/catch fallback returns exact UTC+7 WIB result
  const originalDateTimeFormat = Intl.DateTimeFormat;
  try {
    (Intl as { DateTimeFormat: typeof Intl.DateTimeFormat }).DateTimeFormat = (() => {
      throw new RangeError("Unsupported time zone");
    }) as unknown as typeof Intl.DateTimeFormat;

    const recovered = getOperationalDateParts(utcInstant);
    assert.deepEqual(recovered, viaFallback);
  } finally {
    (Intl as { DateTimeFormat: typeof Intl.DateTimeFormat }).DateTimeFormat =
      originalDateTimeFormat;
  }
});

test("verifyStorePasscode and verifyStorePasscodeAsync check default scrypt hash and env override", async () => {
  const original = process.env.STORE_STAFF_PASSCODE;
  delete process.env.STORE_STAFF_PASSCODE;

  try {
    assert.equal(verifyStorePasscode("m238"), true);
    assert.equal(verifyStorePasscode(" m238 "), true);
    assert.equal(verifyStorePasscode("M238"), false);
    assert.equal(verifyStorePasscode("wrong"), false);
    assert.equal(verifyStorePasscode(""), false);

    assert.equal(await verifyStorePasscodeAsync("m238"), true);
    assert.equal(await verifyStorePasscodeAsync(" m238 "), true);
    assert.equal(await verifyStorePasscodeAsync("M238"), false);
    assert.equal(await verifyStorePasscodeAsync("wrong"), false);
    assert.equal(await verifyStorePasscodeAsync(""), false);

    process.env.STORE_STAFF_PASSCODE = "digimap99";
    assert.equal(verifyStorePasscode("digimap99"), true);
    assert.equal(verifyStorePasscode("m238"), false);
    assert.equal(await verifyStorePasscodeAsync("digimap99"), true);
    assert.equal(await verifyStorePasscodeAsync("m238"), false);
  } finally {
    if (original === undefined) {
      delete process.env.STORE_STAFF_PASSCODE;
    } else {
      process.env.STORE_STAFF_PASSCODE = original;
    }
  }
});

test("Portable Base64URL helpers and daily WIB session token round-trip properly", () => {
  const sample = Buffer.from('{"nik":"99999810","check":"+/=ok"}', "utf8");
  const encoded = toBase64Url(sample);
  assert.equal(/[+/=]/.test(encoded), false);
  assert.equal(fromBase64Url(encoded).toString("utf8"), sample.toString("utf8"));

  const morningWib = new Date("2026-12-06T09:15:00+07:00");
  const almostMidnightWib = new Date("2026-12-06T23:59:59+07:00");
  const pastMidnightWib = new Date("2026-12-07T00:00:00+07:00");

  const spvEntry = DEFAULT_STAFF_DIRECTORY.find((s) => s.nik === "99999813")!;
  const expiry = computeWibEndOfDayExpiry(morningWib);
  assert.equal(expiry.operationalDate, "2026-12-06");
  assert.equal(Number.isFinite(expiry.expiresAtMs), true);

  const { token, user } = createSignedSessionToken(spvEntry, morningWib);
  assert.equal(user.nik, "99999813");
  assert.equal(user.role, "SPV");
  assert.equal(user.operationalDate, "2026-12-06");

  // Still valid on same WIB operational day up through 23:59:59 WIB
  assert.equal(isSessionValidForDate(user, almostMidnightWib), true);
  const verifiedSameDay = verifySignedSessionToken(token, almostMidnightWib);
  assert.equal(verifiedSameDay.valid, true);
  assert.equal(verifiedSameDay.user?.name, "QA SUPERVISOR");

  // Automatically closes right after 23:59 WIB (00:00:00 next day)
  assert.equal(isSessionValidForDate(user, pastMidnightWib), false);
  const verifiedNextDay = verifySignedSessionToken(token, pastMidnightWib);
  assert.equal(verifiedNextDay.valid, false);
  assert.equal(verifiedNextDay.expired, true);

  // Tampered token is rejected
  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal(verifySignedSessionToken(tampered, morningWib).valid, false);
});

test("buildSessionSetCookieHeader guards Max-Age and differentiates HTTPS same-origin vs cross-site iframe", () => {
  const now = new Date("2026-12-06T10:00:00+07:00");
  const validExp = "2026-12-06T23:59:59.999+07:00";

  // HTTP local
  const localReq = new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { host: "localhost:3000" },
  });
  const localCookie = buildSessionSetCookieHeader(localReq, "tok.sig", validExp, now);
  assert.equal(localCookie.includes("Max-Age=NaN"), false);
  assert.equal(localCookie.includes(`Expires=${new Date(validExp).toUTCString()}`), true);
  assert.equal(localCookie.includes("HttpOnly"), true);
  assert.equal(localCookie.includes("SameSite=Lax"), true);
  assert.equal(localCookie.includes("Secure"), false);

  // Invalid expiresAtIso never produces Max-Age=NaN or Invalid Date
  const nanGuardCookie = buildSessionSetCookieHeader(localReq, "tok.sig", "not-a-date", now);
  assert.equal(nanGuardCookie.includes("Max-Age=NaN"), false);
  assert.equal(nanGuardCookie.includes("Max-Age=43200"), true);
  assert.equal(nanGuardCookie.includes("Expires="), true);
  assert.equal(nanGuardCookie.includes("Invalid Date"), false);

  // HTTPS same-origin (e.g., Vercel production)
  const vercelReq = new Request("https://digichoice.vercel.app/api/auth/login", {
    method: "POST",
    headers: {
      host: "digichoice.vercel.app",
      "x-forwarded-proto": "https",
      origin: "https://digichoice.vercel.app",
      "sec-fetch-site": "same-origin",
    },
  });
  const vercelCookie = buildSessionSetCookieHeader(vercelReq, "tok.sig", validExp, now);
  assert.equal(vercelCookie.includes("SameSite=Lax"), true);
  assert.equal(vercelCookie.includes("Secure"), true);
  assert.equal(vercelCookie.includes("Partitioned"), false);

  // HTTPS cross-site embedded iframe
  const iframeReq = new Request("https://preview.example.com/api/auth/login", {
    method: "POST",
    headers: {
      host: "preview.example.com",
      "x-forwarded-proto": "https",
      origin: "https://aistudio.google.com",
      "sec-fetch-site": "cross-site",
    },
  });
  const iframeCookie = buildSessionSetCookieHeader(iframeReq, "tok.sig", validExp, now);
  assert.equal(iframeCookie.includes("SameSite=None"), true);
  assert.equal(iframeCookie.includes("Secure"), true);
  assert.equal(iframeCookie.includes("Partitioned"), true);

  const clearIframeCookie = buildClearSessionCookieHeader(iframeReq);
  assert.equal(clearIframeCookie.includes("Max-Age=0"), true);
  assert.equal(clearIframeCookie.includes("SameSite=None"), true);
  assert.equal(clearIframeCookie.includes("Partitioned"), true);
});

test("Session tokens remain valid across warm resets without AUTH_SESSION_SECRET", () => {
  const origSecret = process.env.AUTH_SESSION_SECRET;
  const origPass = process.env.STORE_STAFF_PASSCODE;
  delete process.env.AUTH_SESSION_SECRET;
  delete process.env.STORE_STAFF_PASSCODE;

  try {
    const now = new Date("2026-12-06T10:00:00+07:00");
    const staff = DEFAULT_STAFF_DIRECTORY.find((s) => s.nik === "99999801")!;
    const { token } = createSignedSessionToken(staff, now);

    const verified = verifySignedSessionToken(token, new Date("2026-12-06T22:30:00+07:00"));
    assert.equal(verified.valid, true);
    assert.equal(verified.user?.nik, "99999801");
    assert.equal(verified.user?.name, "QA STAFF 1");
  } finally {
    if (origSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = origSecret;
    if (origPass === undefined) delete process.env.STORE_STAFF_PASSCODE;
    else process.env.STORE_STAFF_PASSCODE = origPass;
  }
});

test("production login requires explicit configuration and an active live directory", async () => {
  const env = process.env as Record<string,string|undefined>;
  const saved = { NODE_ENV: env.NODE_ENV, AUTH_SESSION_SECRET: env.AUTH_SESSION_SECRET, STORE_STAFF_PASSCODE: env.STORE_STAFF_PASSCODE };
  const originalFetch = globalThis.fetch;
  const fixture = "No,NIK,Nama,Status,Role\n1,99999901,QA STAFF,Active,STAFF";
  const login = (nik: string, password: string) => loginPostHandler(new Request("https://example.test/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json", host:"example.test", origin:"https://example.test" },
    body: JSON.stringify({ nik, password }),
  }));
  try {
    env.NODE_ENV = "production";
    delete env.AUTH_SESSION_SECRET;
    delete env.STORE_STAFF_PASSCODE;
    assert.equal((await login("99999901","fixture-pass")).status, 500);
    env.AUTH_SESSION_SECRET = "test-only-not-real-secret-at-least-32-characters";
    env.STORE_STAFF_PASSCODE = "fixture-pass";
    resetServerAuthStateForTest();
    globalThis.fetch = async () => new Response(fixture);
    const wrong = await login("99999901","wrong");
    const unknown = await login("99999902","fixture-pass");
    assert.equal(wrong.status,401);
    assert.equal(unknown.status,401);
    assert.deepEqual(await wrong.json(),await unknown.json());
    const valid = await login("99999901","fixture-pass");
    assert.equal(valid.status,200);
    const cookie = valid.headers.get("set-cookie") || "";
    assert.match(cookie,/HttpOnly/);
    assert.match(cookie,/Secure/);
    const req = new Request("https://example.test/api/store-ops",{headers:{cookie:cookie.split(";")[0]}});
    assert.equal((await requireCurrentStaffSessionForRequest(req)).ok,true);
    resetServerAuthStateForTest();
    globalThis.fetch = async () => new Response(fixture.replace("Active,STAFF","Inactive,STAFF"));
    const revoked = await requireCurrentStaffSessionForRequest(req);
    assert.equal(revoked.ok,false);
  } finally {
    globalThis.fetch = originalFetch;
    resetServerAuthStateForTest();
    for(const [k,v] of Object.entries(saved)) { if(v===undefined) delete env[k];else env[k]=v; }
  }
});

test("isSessionInvalidatedByEod expires sessions issued before EOD on the same operational day only", () => {
  const now = new Date("2026-12-06T22:00:00+07:00");
  const morningSession = {
    operationalDate: "2026-12-06",
    issuedAt: "2026-12-06T09:00:00+07:00",
  };
  const postEodSession = {
    operationalDate: "2026-12-06",
    issuedAt: "2026-12-06T21:45:00+07:00",
  };

  // No EOD yet today
  assert.equal(
    isSessionInvalidatedByEod(
      morningSession,
      { lastEodDate: null, lastEodAt: null },
      now
    ),
    false
  );

  // EOD from previous day does not invalidate today's session
  assert.equal(
    isSessionInvalidatedByEod(
      morningSession,
      { lastEodDate: "2026-12-05", lastEodAt: "2026-12-05T23:59:00+07:00" },
      now
    ),
    false
  );

  // EOD executed today after morning login invalidates morning session
  const todayEod = {
    lastEodDate: "2026-12-06",
    lastEodAt: "2026-12-06T21:30:00+07:00",
  };
  assert.equal(isSessionInvalidatedByEod(morningSession, todayEod, now), true);

  // Fresh login after EOD remains valid
  assert.equal(isSessionInvalidatedByEod(postEodSession, todayEod, now), false);
});

test("production refuses missing or weak session signing configuration", async () => {
  const env = process.env as Record<string,string|undefined>;
  const saved = { NODE_ENV:env.NODE_ENV, AUTH_SESSION_SECRET:env.AUTH_SESSION_SECRET, STORE_STAFF_PASSCODE:env.STORE_STAFF_PASSCODE };
  try {
    env.NODE_ENV = "production";
    delete env.AUTH_SESSION_SECRET;
    delete env.STORE_STAFF_PASSCODE;
    assert.throws(() => verifyStorePasscode("fixture-pass"), {code:"AUTH_CONFIG_MISSING"});
    await assert.rejects(verifyStorePasscodeAsync("fixture-pass"), {code:"AUTH_CONFIG_MISSING"});
    env.STORE_STAFF_PASSCODE = "fixture-pass";
    env.AUTH_SESSION_SECRET = "weak";
    assert.throws(() => verifyStorePasscode("fixture-pass"), {code:"AUTH_CONFIG_MISSING"});
  } finally {
    for(const [k,v] of Object.entries(saved)) { if(v===undefined) delete env[k];else env[k]=v; }
  }
});

test("verifyStaffSessionFromCookieHeader enforces auth, EOD invalidation, SPV role, and Origin check", () => {
  const now = new Date("2026-12-06T12:00:00+07:00");
  const staffEntry = DEFAULT_STAFF_DIRECTORY.find((s) => s.role === "STAFF")!;
  const spvEntry = DEFAULT_STAFF_DIRECTORY.find((s) => s.role === "SPV")!;

  const staffToken = createSignedSessionToken(staffEntry, new Date("2026-12-06T09:00:00+07:00")).token;
  const spvToken = createSignedSessionToken(spvEntry, new Date("2026-12-06T11:30:00+07:00")).token;

  const missingCheck = verifyStaffSessionFromCookieHeader({ cookieHeader: "", now });
  assert.equal(missingCheck.ok, false);
  if (!missingCheck.ok) assert.equal(missingCheck.statusCode, 401);

  const staffCheck = verifyStaffSessionFromCookieHeader({
    cookieHeader: `${AUTH_COOKIE_NAME}=${encodeURIComponent(staffToken)}`,
    requiredRole: "SPV",
    now,
  });
  assert.equal(staffCheck.ok, false);
  if (!staffCheck.ok) assert.equal(staffCheck.statusCode, 403);

  const eodCheck = verifyStaffSessionFromCookieHeader({
    cookieHeader: `${AUTH_COOKIE_NAME}=${encodeURIComponent(staffToken)}`,
    dailyOps: { lastEodDate: "2026-12-06", lastEodAt: "2026-12-06T10:00:00+07:00" },
    now,
  });
  assert.equal(eodCheck.ok, false);
  if (!eodCheck.ok) {
    assert.equal(eodCheck.statusCode, 401);
    assert.equal(eodCheck.code, "SESSION_INVALIDATED_EOD");
  }

  const spvCheck = verifyStaffSessionFromCookieHeader({
    cookieHeader: `${AUTH_COOKIE_NAME}=${encodeURIComponent(spvToken)}`,
    dailyOps: { lastEodDate: "2026-12-06", lastEodAt: "2026-12-06T10:00:00+07:00" },
    requiredRole: "SPV",
    now,
  });
  assert.equal(spvCheck.ok, true);

  assert.equal(isSpvOnlyStoreOpsAction("CLEAR_SOH"), true);
  assert.equal(isSpvOnlyStoreOpsAction("CLEAR_PROMO"), true);
  assert.equal(isSpvOnlyStoreOpsAction("EOD_RUN"), true);
  assert.equal(isSpvOnlyStoreOpsAction("UPLOAD_SOH"), false);
  assert.equal(isSpvOnlyStoreOpsAction("UPLOAD_PROMO"), false);
  assert.equal(isSpvOnlyStoreOpsAction("UPSERT_BATCH"), false);

  assert.equal(
    isSameOriginHeaders({ origin: "https://evil.example", host: "store.digimap.id" }),
    false
  );
  assert.equal(
    isSameOriginHeaders({ origin: "https://store.digimap.id", host: "store.digimap.id" }),
    true
  );
});


test("actual Master Staff layout distinguishes four upload roles from Sales Staff, preserves status and rejects unrelated role markers",()=>{
 const roles=["Supervisor","MT","Store Trainer","Cashier","Sales Staff","UNKNOWN"];
 const rows=[["No","Salesperson No.","Salesperson Name","","Status"],...roles.map((role,i)=>[String(i+1),String(99990000+i),"QA PERSON "+i,role,"Active","SPV"])];
 rows.push(["7","99990006","QA INACTIVE","Cashier","Inactive"]);
 const entries=parseStaffDirectoryRows(rows);
 assert.deepEqual(entries.map(r=>r.role),["SPV","MT","STORE_TRAINER","CASHIER","STAFF","STAFF","CASHIER"]);
 assert.deepEqual(entries.slice(0,6).map(r=>canUploadMaster(r.role)),[true,true,true,true,false,false]);
 assert.equal(entries[6].status,"Inactive");
 const downgraded=mergeStaffDirectory([{...entries[0],role:"STAFF"}],[entries[0]]);
 assert.equal(downgraded[0].role,"STAFF");
});
test("signed sessions and authorization are distinct for upload, clear, EOD and sale",()=>{
 for(const role of ["SPV","MT","STORE_TRAINER","CASHIER","STAFF"] as StaffRole[]){
  const current=new Date(), entry={nik:"99990001",name:"QA USER",role};
  const {token}=createSignedSessionToken(entry,current);
  assert.equal(verifySignedSessionToken(token,current).user?.role,role);
  const auth=verifyStaffSessionFromCookieHeader({cookieHeader:AUTH_COOKIE_NAME+"="+token,requireUploadAccess:true,now:current});
  assert.equal(auth.ok,role!=="STAFF");
  for(const action of ["UPLOAD_SOH","UPLOAD_PROMO"])assert.equal(canExecuteStoreOpsAction(role,action),role!=="STAFF");
  for(const action of ["CLEAR_SOH","CLEAR_PROMO","EOD_RUN","SEED_DEFAULT_SOH","SYNC_CLIENT_SNAPSHOT","UPDATE_STAFF_PRESETS","TOGGLE_PROMO"])assert.equal(canExecuteStoreOpsAction(role,action),role==="SPV");
  assert.equal(canExecuteStoreOpsAction(role,"UPSERT_BATCH"),true);
 }
});

test("current roster overrides old session role and inactive accounts cannot upload",async()=>{
 const original=globalThis.fetch; const env={...process.env};const endpoint="https://script.google.com/macros/s/qa/exec";
 process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT="production";process.env.GOOGLE_APPS_SCRIPT_URL=endpoint;process.env.GOOGLE_APPS_SCRIPT_SECRET="QA-only";delete process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED;
 const cookie=AUTH_COOKIE_NAME+"="+createSignedSessionToken({nik:"99990001",name:"QA USER",role:"STAFF"}).token;
 try{
  for(const [label,status,allowed] of [["Store Trainer","Active",true],["Cashier","Active",true],["Sales Staff","Active",false],["MT","Inactive",false]] as const){
   resetServerAuthStateForTest();
   globalThis.fetch=(async()=>new Response(JSON.stringify({ok:true,rows:[["No","Salesperson No.","Salesperson Name","","Status"],["1","99990001","QA USER",label,status]]}),{status:200})) as typeof fetch;
   const result=await requireCurrentStaffSessionForRequest(new Request("https://qa.example/api/shared-upload",{method:"POST",headers:{cookie}}),{requireUploadAccess:true});
   assert.equal(result.ok,allowed);
  }
 }finally{globalThis.fetch=original;for(const k of ["NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET","NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED"]){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}resetServerAuthStateForTest();}
});

test("production roster layout: side-panel login labels do not overwrite the real staff header",()=>{
 const sourceRoles=["Store Trainer","Sales Staff","Cashier","Sales Staff","Sales Staff","Sales Staff","Sales Staff","Sales Staff","Sales Staff","MT","Sales Staff","Cashier","Supervisor"];
 const notes=["LOGIN","NIK STAFF","PASSWORD"];
 // Layout and role labels match the current private master roster; IDs/names are synthetic.
 const rows=[["No","Salesperson No.","Salesperson Name","","Status","","",""],...sourceRoles.map((role,i)=>[String(i+1),String(99991000+i),"QA EMPLOYEE "+i,role,"Active","",notes[i]||"",i===2?"REDACTED":""])];
 rows.push(["","","","","","","NIK STAFF","12345678"]);
 const directory=parseStaffDirectoryRows(rows);
 assert.equal(directory.length,13);
 assert.deepEqual(directory.map(e=>e.role),["STORE_TRAINER","STAFF","CASHIER","STAFF","STAFF","STAFF","STAFF","STAFF","STAFF","MT","STAFF","CASHIER","SPV"]);
 assert.equal(directory.filter(e=>canUploadMaster(e.role)&&e.status==="Active").length,5);
 assert.equal(directory.filter(e=>e.role==="STAFF").length,8);
 assert.equal(staffRoleLabel("STORE_TRAINER"),"Store Trainer");assert.equal(staffRoleLabel("CASHIER"),"Kasir");
});
test("active status and positions must come from their assigned columns, not unrelated notes",()=>{
 const rows=[["No","Salesperson No.","Salesperson Name","Jabatan","Status","",""],
 ["1","99991201","QA FIRST","Sales Staff","Active","","SPV"],
 ["2","99991202","QA SECOND","Cashier","Inactive","","Active"],
 ["3","99991203","QA THIRD","MT","","","Active"],
 ["4","99991204","QA FOURTH","Cashier","Active","","Off"]];
 const d=parseStaffDirectoryRows(rows);
 assert.deepEqual(d.map(r=>[r.role,r.status]),[["STAFF","Active"],["CASHIER","Inactive"],["MT","Inactive"],["CASHIER","Active"]]);
});
test("server authorization re-resolves all staff positions from a full roster with login notes",async()=>{
 const original=globalThis.fetch;const env={...process.env};
 process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT="production";
 process.env.GOOGLE_APPS_SCRIPT_URL="https://script.google.com/macros/s/qa/exec";process.env.GOOGLE_APPS_SCRIPT_SECRET="QA-only";delete process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED;
 const labels=["Store Trainer","Sales Staff","Cashier","MT","Cashier","Supervisor"];
 const rows=[["No","Salesperson No.","Salesperson Name","","Status","","",""],...labels.map((role,i)=>[String(i+1),String(99992000+i),"QA USER "+i,role,"Active","",["LOGIN","NIK STAFF","PASSWORD"][i]||"",""])];
 globalThis.fetch=(async()=>new Response(JSON.stringify({ok:true,rows}),{status:200})) as typeof fetch;
 try{
  resetServerAuthStateForTest();
  for(const [i,role] of ["STORE_TRAINER","STAFF","CASHIER","MT","CASHIER","SPV"].entries()){
   // Existing cookies may still contain STAFF, so server must use current roster.
   const cookie=AUTH_COOKIE_NAME+"="+createSignedSessionToken({nik:String(99992000+i),name:"QA USER "+i,role:"STAFF"}).token;
   const request=new Request("https://qa.example/api/shared-upload",{method:"POST",headers:{cookie}});
   const result=await requireCurrentStaffSessionForRequest(request,{requireUploadAccess:true});
   assert.equal(result.ok,role!=="STAFF");
   if(result.ok)assert.equal(result.user.role,role);
  }
 }finally{globalThis.fetch=original;for(const k of ["NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET","NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED"]){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}resetServerAuthStateForTest();}
});

test("temporary Master Staff failure does not revoke a signed session; protected operations fail closed and recover",async()=>{
 const original=globalThis.fetch;const env={...process.env};
 const keys=["NODE_ENV","AUTH_SESSION_SECRET","STORE_STAFF_PASSCODE","NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET"];
 Object.assign(process.env,{NODE_ENV:"production",AUTH_SESSION_SECRET:"qa-only-session-secret-32-characters",STORE_STAFF_PASSCODE:"qa-only-pass",NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT:"production",GOOGLE_APPS_SCRIPT_URL:"https://script.google.com/macros/s/qa/exec",GOOGLE_APPS_SCRIPT_SECRET:"qa-only"});
 const {GET:sessionGet}=await import("../app/api/auth/session/route");
 const {GET:storeGet,POST:storePost}=await import("../app/api/store-ops/route");
 const rows=[["No","Salesperson No.","Salesperson Name","Role","Status"],["1","99992001","QA USER","MT","Active"]];
 const request=(pathname:string,method="GET",cookie:string)=>new Request("https://qa.example"+pathname,{method,headers:{cookie,...(method==="POST"?{"Content-Type":"application/json"}:{})},...(method==="POST"?{body:JSON.stringify({action:"UPLOAD_SOH"})}:{})});
 try {
  // Login on one worker, then simulate a cold worker with unavailable Master Staff.
  resetServerAuthStateForTest();
  globalThis.fetch=async()=>Response.json({ok:true,rows});
  const login=await loginPostHandler(new Request("https://qa.example/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({nik:"99992001",password:"qa-only-pass"})}));
  assert.equal(login.status,200);
  const cookie=login.headers.get("set-cookie")!.split(";")[0];
  for(const failure of [
   async()=>new Response("gateway unavailable",{status:503}),
   async()=>{throw new Error("simulated connection timeout")},
   async()=>Response.json({ok:false,error:"upstream auth failed"}),
   async()=>Response.json({ok:true,rows:[]}),
  ]){
   resetServerAuthStateForTest();globalThis.fetch=failure as typeof fetch;
   const verify=await sessionGet(request("/api/auth/session","GET",cookie));
   assert.equal(verify.status,503);
   assert.equal(verify.headers.get("set-cookie"),null);
   assert.equal((await verify.json()).authenticated,undefined);
   const denied=await requireCurrentStaffSessionForRequest(request("/api/store-ops","GET",cookie));
   assert.equal(denied.ok,false);if(!denied.ok)assert.equal(denied.statusCode,503);
   assert.equal((await storeGet(request("/api/store-ops","GET",cookie))).status,503);
   assert.equal((await storePost(request("/api/store-ops","POST",cookie))).status,503);
  }
  resetServerAuthStateForTest();globalThis.fetch=async()=>Response.json({ok:true,rows});
  const recovered=await sessionGet(request("/api/auth/session","GET",cookie));
  assert.equal(recovered.status,200);assert.equal((await recovered.json()).authenticated,true);
  assert.equal((await requireCurrentStaffSessionForRequest(request("/api/store-ops","GET",cookie))).ok,true);
  // Actual inactive account remains revoked; protected actions remain denied.
  resetServerAuthStateForTest();globalThis.fetch=async()=>Response.json({ok:true,rows:[rows[0],[...rows[1].slice(0,4),"Inactive"]]});
  const revoked=await sessionGet(request("/api/auth/session","GET",cookie));
  assert.equal(revoked.status,200);assert.equal((await revoked.json()).authenticated,false);
  assert.equal(revoked.headers.get("set-cookie"),null); // a delayed read must not clear a newer login cookie
  assert.equal((await storePost(request("/api/store-ops","POST",cookie))).status,401);
 } finally {globalThis.fetch=original;for(const k of keys){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}resetServerAuthStateForTest();}
});

test("multiple same-NIK browser cookies remain independently valid; late session reads never clear newer cookies",async()=>{
 const original=globalThis.fetch;const env={...process.env};
 const keys=["NODE_ENV","AUTH_SESSION_SECRET","STORE_STAFF_PASSCODE","NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET"];
 Object.assign(process.env,{NODE_ENV:"production",AUTH_SESSION_SECRET:"qa-only-session-secret-32-characters",STORE_STAFF_PASSCODE:"qa-only-pass",NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT:"production",GOOGLE_APPS_SCRIPT_URL:"https://script.google.com/macros/s/qa/exec",GOOGLE_APPS_SCRIPT_SECRET:"qa-only"});
 const {GET:sessionGet}=await import("../app/api/auth/session/route");
 const {POST:logoutPost}=await import("../app/api/auth/logout/route");
 let reads=0,now=new Date();
 const rows=[["No","Salesperson No.","Salesperson Name","Role","Status"],["1","99992001","QA USER","MT","Active"]];
 const request=(path:string,cookie?:string,method="GET")=>new Request("https://qa.example"+path,{method,headers:{...(cookie?{cookie}:{}),...(method==="POST"?{"Content-Type":"application/json"}:{})},...(path==="/api/auth/login"?{body:JSON.stringify({nik:"99992001",password:"qa-only-pass"})}:{})});
 try{
  resetServerAuthStateForTest();
  globalThis.fetch=async()=>{reads++;return Response.json({ok:true,rows});};
  const results=await Promise.all(Array.from({length:5},()=>loginPostHandler(request("/api/auth/login",undefined,"POST"))));
  assert.equal(reads,1,"concurrent logins share one roster read per worker");
  const cookies=results.map(r=>{assert.equal(r.status,200);return r.headers.get("set-cookie")!.split(";")[0]});
  for(const cookie of cookies){
   const session=await sessionGet(request("/api/auth/session",cookie));
   assert.equal((await session.json()).authenticated,true);
   assert.equal(session.headers.get("set-cookie"),null);
  }
  const delayed=await sessionGet(request("/api/auth/session","dc_staff_session=old.invalid"));
  assert.equal((await delayed.json()).authenticated,false);
  assert.equal(delayed.headers.get("set-cookie"),null);
  const logout=await logoutPost(request("/api/auth/logout",cookies[0],"POST"));
  assert.match(logout.headers.get("set-cookie")!,/Max-Age=0/);
  for(const cookie of cookies.slice(1))assert.equal((await (await sessionGet(request("/api/auth/session",cookie))).json()).authenticated,true);
  const invalidOrigin=await logoutPost(new Request("https://qa.example/api/auth/logout",{method:"POST",headers:{origin:"https://other.example",host:"qa.example"}}));
  assert.equal(invalidOrigin.status,403);assert.equal(invalidOrigin.headers.get("set-cookie"),null);
 }finally{globalThis.fetch=original;for(const k of keys){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}resetServerAuthStateForTest();}
});

test("session EOD confirmation reads authoritative shared state, not previous worker/browser data", async()=>{
 const orig=globalThis.fetch,env={...process.env};
 const keys=["NODE_ENV","AUTH_SESSION_SECRET","STORE_STAFF_PASSCODE","NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT","GOOGLE_APPS_SCRIPT_URL","GOOGLE_APPS_SCRIPT_SECRET"];
 Object.assign(process.env,{NODE_ENV:"production",AUTH_SESSION_SECRET:"qa-only-session-secret-32-characters",STORE_STAFF_PASSCODE:"qa-only-pass",NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT:"production",GOOGLE_APPS_SCRIPT_URL:"https://script.google.com/macros/s/qa/exec",GOOGLE_APPS_SCRIPT_SECRET:"qa-only"});
 const {GET}=await import("../app/api/auth/session/route");
 const {INITIAL_DAILY_OPS}=await import("./storeOperations");
 const now=new Date(),issued=new Date(now.getTime()-3000),closed=new Date(now.getTime()-1000);
 if(getOperationalDateParts(issued).dateKey!==getOperationalDateParts(now).dateKey){for(const k of keys){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}return;}
 const cookie=AUTH_COOKIE_NAME+"="+createSignedSessionToken({nik:"99992001",name:"QA USER",role:"MT"},issued).token;
 const request=()=>new Request("https://qa.example/api/auth/session?confirmEod=1",{headers:{cookie}});
 const rows=[["No","Salesperson No.","Salesperson Name","Role","Status"],["1","99992001","QA USER","MT","Active"]];
 try{
  for(const scenario of ["historic","failure","today"]){
   resetServerAuthStateForTest();
   globalThis.fetch=async(_input,init)=>{
    const body=JSON.parse(String(init?.body));
    if(body.action==="getStaffDirectory")return Response.json({ok:true,rows});
    assert.equal(body.action,"getOpsState");assert.equal(body.knownVersion,0);
    if(scenario==="failure")return new Response("unavailable",{status:503});
    return Response.json({ok:true,state:{version:12,batches:[],dailyOps:{...INITIAL_DAILY_OPS,lastEodAt:closed.toISOString(),lastEodDate:scenario==="today"?getOperationalDateParts(now).dateKey:getOperationalDateParts(new Date(now.getTime()-86400000)).dateKey}}});
   };
   const out=await GET(request());
   assert.equal(out.headers.get("set-cookie"),null);
   if(scenario==="failure"){assert.equal(out.status,503);continue;}
   const payload=await out.json();
   assert.equal(payload.authenticated,scenario==="historic");
   if(scenario==="today")assert.equal(payload.reason,"EOD");
  }
 }finally{globalThis.fetch=orig;for(const k of keys){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];}resetServerAuthStateForTest();}
});
