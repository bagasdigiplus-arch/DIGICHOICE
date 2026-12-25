import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STAFF_DIRECTORY,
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
  verifyStaffSessionFromCookieHeader,
  verifyStorePasscode,
  verifyStorePasscodeAsync,
} from "./serverStaffAuth";
import { getOperationalDateParts, getWibDatePartsFallback } from "./wibTime";
import { POST as loginPostHandler } from "../app/api/auth/login/route";

test("DEFAULT_STAFF_DIRECTORY contains all 12 Staff and 1 SPV from spreadsheet", () => {
  assert.equal(DEFAULT_STAFF_DIRECTORY.length, 13);

  const staffOnly = DEFAULT_STAFF_DIRECTORY.filter((s) => s.role === "STAFF");
  const spvOnly = DEFAULT_STAFF_DIRECTORY.filter((s) => s.role === "SPV");
  assert.equal(staffOnly.length, 12);
  assert.equal(spvOnly.length, 1);

  const wijaya = lookupStaffByNik("22000134");
  assert.equal(wijaya.found, true);
  if (wijaya.found) {
    assert.equal(wijaya.active, true);
    assert.equal(wijaya.entry.name, "WIJAYA");
    assert.equal(wijaya.entry.role, "STAFF");
  }

  const bagas = lookupStaffByNik(" 26036846 ");
  assert.equal(bagas.found, true);
  if (bagas.found) {
    assert.equal(bagas.entry.name, "BAGAS TEGAR SAPUTRA");
  }

  const spv = lookupStaffByNik("22008157");
  assert.equal(spv.found, true);
  if (spv.found) {
    assert.equal(spv.active, true);
    assert.equal(spv.entry.name, "DWIMAS RAMADHAN");
    assert.equal(spv.entry.role, "SPV");
  }

  const unknown = lookupStaffByNik("99999999");
  assert.equal(unknown.found, false);
});

test("parseStaffDirectoryRows parses Salesperson No., Name, Status, and SPV marker", () => {
  const rows = [
    ["No", "Salesperson No.", "Salesperson Name", "Status", ""],
    ["1", "22000134", "WIJAYA", "Active", ""],
    ["10", "26036846", "BAGAS TEGAR SAPUTRA", "Active", ""],
    ["13", "22008157", "DWIMAS RAMADHAN", "Active", "SPV"],
    ["14", "26999999", "STAFF RESIGN", "Inactive", ""],
  ];

  const parsed = parseStaffDirectoryRows(rows);
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[0], {
    nik: "22000134",
    name: "WIJAYA",
    role: "STAFF",
    status: "Active",
  });
  assert.deepEqual(parsed[2], {
    nik: "22008157",
    name: "DWIMAS RAMADHAN",
    role: "SPV",
    status: "Active",
  });
  assert.deepEqual(parsed[3], {
    nik: "26999999",
    name: "STAFF RESIGN",
    role: "STAFF",
    status: "Inactive",
  });

  const merged = mergeStaffDirectory(
    [{ nik: "22000134", name: "WIJAYA", role: "STAFF", status: "Inactive" }],
    DEFAULT_STAFF_DIRECTORY
  );
  const deactivated = lookupStaffByNik("22000134", merged);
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
  const sample = Buffer.from('{"nik":"26036846","check":"+/=ok"}', "utf8");
  const encoded = toBase64Url(sample);
  assert.equal(/[+/=]/.test(encoded), false);
  assert.equal(fromBase64Url(encoded).toString("utf8"), sample.toString("utf8"));

  const morningWib = new Date("2026-12-06T09:15:00+07:00");
  const almostMidnightWib = new Date("2026-12-06T23:59:59+07:00");
  const pastMidnightWib = new Date("2026-12-07T00:00:00+07:00");

  const spvEntry = DEFAULT_STAFF_DIRECTORY.find((s) => s.nik === "22008157")!;
  const expiry = computeWibEndOfDayExpiry(morningWib);
  assert.equal(expiry.operationalDate, "2026-12-06");
  assert.equal(Number.isFinite(expiry.expiresAtMs), true);

  const { token, user } = createSignedSessionToken(spvEntry, morningWib);
  assert.equal(user.nik, "22008157");
  assert.equal(user.role, "SPV");
  assert.equal(user.operationalDate, "2026-12-06");

  // Still valid on same WIB operational day up through 23:59:59 WIB
  assert.equal(isSessionValidForDate(user, almostMidnightWib), true);
  const verifiedSameDay = verifySignedSessionToken(token, almostMidnightWib);
  assert.equal(verifiedSameDay.valid, true);
  assert.equal(verifiedSameDay.user?.name, "DWIMAS RAMADHAN");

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
    const staff = DEFAULT_STAFF_DIRECTORY.find((s) => s.nik === "22000134")!;
    const { token } = createSignedSessionToken(staff, now);

    const verified = verifySignedSessionToken(token, new Date("2026-12-06T22:30:00+07:00"));
    assert.equal(verified.valid, true);
    assert.equal(verified.user?.nik, "22000134");
    assert.equal(verified.user?.name, "WIJAYA");
  } finally {
    if (origSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = origSecret;
    if (origPass === undefined) delete process.env.STORE_STAFF_PASSCODE;
    else process.env.STORE_STAFF_PASSCODE = origPass;
  }
});

test("POST /api/auth/login succeeds in production with deterministic fallback and respects env overrides", async () => {
  const origNodeEnv = process.env.NODE_ENV;
  const origSecret = process.env.AUTH_SESSION_SECRET;
  const origPass = process.env.STORE_STAFF_PASSCODE;
  delete process.env.AUTH_SESSION_SECRET;
  delete process.env.STORE_STAFF_PASSCODE;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";

  try {
    const fallbackReq = new Request("https://digichoice.vercel.app/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "digichoice.vercel.app",
        "x-forwarded-proto": "https",
        origin: "https://digichoice.vercel.app",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ nik: "26036846", password: "m238" }),
    });

    const fallbackRes = await loginPostHandler(fallbackReq);
    assert.equal(fallbackRes.status, 200);
    const fallbackBody = (await fallbackRes.json()) as {
      ok?: boolean;
      authenticated?: boolean;
      code?: string;
      user?: { nik?: string; name?: string };
    };
    assert.equal(fallbackBody.ok, true);
    assert.equal(fallbackBody.authenticated, true);
    assert.equal(fallbackBody.user?.nik, "26036846");
    assert.notEqual(fallbackBody.code, "AUTH_CONFIG_MISSING");

    const fallbackCookie = fallbackRes.headers.get("set-cookie") || "";
    assert.equal(fallbackCookie.includes(`${AUTH_COOKIE_NAME}=`), true);
    assert.equal(fallbackCookie.includes("HttpOnly"), true);
    assert.equal(fallbackCookie.includes("SameSite=Lax"), true);
    assert.equal(fallbackCookie.includes("Secure"), true);
    assert.equal(fallbackCookie.includes("Max-Age=NaN"), false);

    process.env.STORE_STAFF_PASSCODE = "prod-test-pass";
    process.env.AUTH_SESSION_SECRET = "prod-test-secret";

    const rejectedFallbackReq = new Request("https://digichoice.vercel.app/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "digichoice.vercel.app",
        "x-forwarded-proto": "https",
        origin: "https://digichoice.vercel.app",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ nik: "26036846", password: "m238" }),
    });
    const rejectedFallbackRes = await loginPostHandler(rejectedFallbackReq);
    assert.equal(rejectedFallbackRes.status, 401);

    const req = new Request("https://digichoice.vercel.app/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "digichoice.vercel.app",
        "x-forwarded-proto": "https",
        origin: "https://digichoice.vercel.app",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ nik: "26036846", password: "prod-test-pass" }),
    });

    const res = await loginPostHandler(req);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok?: boolean;
      authenticated?: boolean;
      user?: { nik?: string; name?: string };
    };
    assert.equal(body.ok, true);
    assert.equal(body.authenticated, true);
    assert.equal(body.user?.nik, "26036846");

    const setCookie = res.headers.get("set-cookie") || "";
    assert.equal(setCookie.includes(`${AUTH_COOKIE_NAME}=`), true);
    assert.equal(setCookie.includes("HttpOnly"), true);
    assert.equal(setCookie.includes("SameSite=Lax"), true);
    assert.equal(setCookie.includes("Secure"), true);
    assert.equal(setCookie.includes("Max-Age=NaN"), false);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    if (origSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = origSecret;
    if (origPass === undefined) delete process.env.STORE_STAFF_PASSCODE;
    else process.env.STORE_STAFF_PASSCODE = origPass;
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

test("Production mode uses deterministic fallback without STORE_STAFF_PASSCODE / AUTH_SESSION_SECRET", async () => {
  const origNodeEnv = process.env.NODE_ENV;
  const origPass = process.env.STORE_STAFF_PASSCODE;
  const origSecret = process.env.AUTH_SESSION_SECRET;
  delete process.env.STORE_STAFF_PASSCODE;
  delete process.env.AUTH_SESSION_SECRET;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";

  try {
    assert.equal(verifyStorePasscode("m238"), true);
    assert.equal(verifyStorePasscode("wrong"), false);
    assert.equal(await verifyStorePasscodeAsync("m238"), true);
    assert.equal(await verifyStorePasscodeAsync("wrong"), false);

    const now = new Date("2026-12-06T10:00:00+07:00");
    const spvEntry = DEFAULT_STAFF_DIRECTORY.find((s) => s.role === "SPV")!;
    const { token } = createSignedSessionToken(spvEntry, now);
    const verified = verifySignedSessionToken(token, new Date("2026-12-06T20:00:00+07:00"));
    assert.equal(verified.valid, true);
    assert.equal(verified.user?.nik, spvEntry.nik);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    if (origPass === undefined) delete process.env.STORE_STAFF_PASSCODE;
    else process.env.STORE_STAFF_PASSCODE = origPass;
    if (origSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = origSecret;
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
  assert.equal(isSpvOnlyStoreOpsAction("UPLOAD_SOH"), true);
  assert.equal(isSpvOnlyStoreOpsAction("UPLOAD_PROMO"), true);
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

