import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STAFF_DIRECTORY,
  computeWibEndOfDayExpiry,
  isSessionValidForDate,
  lookupStaffByNik,
  mergeStaffDirectory,
  parseStaffDirectoryRows,
} from "./staffAuth";
import {
  createSignedSessionToken,
  verifySignedSessionToken,
  verifyStorePasscode,
} from "./serverStaffAuth";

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

test("verifyStorePasscode checks default passcode and env override securely", () => {
  const original = process.env.STORE_STAFF_PASSCODE;
  delete process.env.STORE_STAFF_PASSCODE;

  try {
    assert.equal(verifyStorePasscode("m238"), true);
    assert.equal(verifyStorePasscode(" m238 "), true);
    assert.equal(verifyStorePasscode("M238"), false);
    assert.equal(verifyStorePasscode("wrong"), false);
    assert.equal(verifyStorePasscode(""), false);

    process.env.STORE_STAFF_PASSCODE = "digimap99";
    assert.equal(verifyStorePasscode("digimap99"), true);
    assert.equal(verifyStorePasscode("m238"), false);
  } finally {
    if (original === undefined) {
      delete process.env.STORE_STAFF_PASSCODE;
    } else {
      process.env.STORE_STAFF_PASSCODE = original;
    }
  }
});

test("Daily WIB session persists same day until 23:59:59 WIB and auto-closes at 00:00:00 next day", () => {
  const morningWib = new Date("2026-12-06T09:15:00+07:00");
  const almostMidnightWib = new Date("2026-12-06T23:59:59+07:00");
  const pastMidnightWib = new Date("2026-12-07T00:00:00+07:00");

  const spvEntry = DEFAULT_STAFF_DIRECTORY.find((s) => s.nik === "22008157")!;
  const expiry = computeWibEndOfDayExpiry(morningWib);
  assert.equal(expiry.operationalDate, "2026-12-06");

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

test("Session tokens remain valid across serverless cold-start state resets without AUTH_SESSION_SECRET", () => {
  const origSecret = process.env.AUTH_SESSION_SECRET;
  const origPass = process.env.STORE_STAFF_PASSCODE;
  delete process.env.AUTH_SESSION_SECRET;
  delete process.env.STORE_STAFF_PASSCODE;

  try {
    const now = new Date("2026-12-06T10:00:00+07:00");
    const staff = DEFAULT_STAFF_DIRECTORY.find((s) => s.nik === "22000134")!;
    const { token } = createSignedSessionToken(staff, now);

    // Token must still verify deterministically using built-in signing fallback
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
