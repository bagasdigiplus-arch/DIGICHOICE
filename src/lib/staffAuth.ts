import { getOperationalDateParts } from "./wibTime";

export type StaffRole = "STAFF" | "SPV";
export type StaffStatus = "Active" | "Inactive";

export interface StaffDirectoryEntry {
  nik: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
}

export interface StaffSessionUser {
  nik: string;
  name: string;
  role: StaffRole;
  operationalDate: string;
  issuedAt: string;
  expiresAt: string;
}

export const ISOLATED_QA_STAFF_DIRECTORY: readonly StaffDirectoryEntry[] = [
  { nik: "99999901", name: "QA SALES", role: "STAFF", status: "Active" },
  { nik: "99999902", name: "QA KASIR", role: "SPV", status: "Active" },
] as const;

export const DEFAULT_STAFF_DIRECTORY: readonly StaffDirectoryEntry[] = process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED === "1" ? ISOLATED_QA_STAFF_DIRECTORY : [
  { nik: "22000134", name: "WIJAYA", role: "STAFF", status: "Active" },
  { nik: "22016004", name: "RUSLI SIREGAR", role: "STAFF", status: "Active" },
  { nik: "23014336", name: "NADIVA AULIA AZZAHRA", role: "STAFF", status: "Active" },
  { nik: "24009050", name: "ASRI ANNISA", role: "STAFF", status: "Active" },
  { nik: "25011589", name: "RIFO ARVIAN ARIO", role: "STAFF", status: "Active" },
  { nik: "25021585", name: "ANDHEA FITRI", role: "STAFF", status: "Active" },
  { nik: "26027910", name: "APRILIA NUR RACHMAWATI", role: "STAFF", status: "Active" },
  { nik: "26028075", name: "ASTRI RAMADHANY", role: "STAFF", status: "Active" },
  { nik: "26031572", name: "MUHAMMAD HAYKAL MUFLIH", role: "STAFF", status: "Active" },
  { nik: "26036846", name: "BAGAS TEGAR SAPUTRA", role: "STAFF", status: "Active" },
  {
    nik: "26036994",
    name: "MUHAMMAD FARABI RAHARJA HAKIM",
    role: "STAFF",
    status: "Active",
  },
  { nik: "26039259", name: "SEKAR AYU PRAMUDITHA", role: "STAFF", status: "Active" },
  { nik: "22008157", name: "DWIMAS RAMADHAN", role: "SPV", status: "Active" },
] as const;

export function normalizeNik(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
}

export function isValidNikFormat(nik: string): boolean {
  const normalized = normalizeNik(nik);
  return /^[A-Z0-9]{4,20}$/.test(normalized);
}

const INACTIVE_RE = /^(inactive|non[\s-]?aktif|resign|off|disabled)$/i;
const SPV_RE = /\b(spv|supervisor|store[\s_-]*manager|store[\s_-]*leader)\b/i;

export function parseStaffDirectoryRows(rows: string[][]): StaffDirectoryEntry[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const entries: StaffDirectoryEntry[] = [];
  const seenNik = new Set<string>();

  let nikColIdx = -1;
  let nameColIdx = -1;
  let statusColIdx = -1;
  let roleColIdx = -1;

  for (const row of rows) {
    if (!Array.isArray(row) || row.length === 0) continue;
    const cells = row.map((c) => String(c ?? "").trim());
    if (!cells.some(Boolean)) continue;

    const lower = cells.map((c) => c.toLowerCase());
    const joinedLower = lower.join(" ");

    const detectedNameIdx = lower.findIndex(
      (c) =>
        c === "salesperson name" ||
        c === "nama sales" ||
        c === "nama staff" ||
        c === "nama staf" ||
        c === "staff name" ||
        c === "nama lengkap" ||
        (c.includes("nama") && !c.includes("no"))
    );
    const detectedNikIdx = lower.findIndex(
      (c) =>
        c === "salesperson no." ||
        c === "salesperson no" ||
        c === "nik" ||
        c === "nik staff" ||
        c === "no nik" ||
        c === "employee id" ||
        (c.includes("salesperson") && c.includes("no"))
    );

    if (detectedNameIdx >= 0 || detectedNikIdx >= 0) {
      if (detectedNameIdx >= 0) nameColIdx = detectedNameIdx;
      if (detectedNikIdx >= 0) nikColIdx = detectedNikIdx;
      statusColIdx = lower.findIndex((c) => c === "status" || c.includes("status"));
      roleColIdx = lower.findIndex(
        (c) => c === "role" || c === "jabatan" || c === "posisi" || c === "position"
      );
      continue;
    }

    if (
      /\b(salesperson|nama|staff|staf|employee)\b/i.test(joinedLower) &&
      (/\bstatus\b/i.test(joinedLower) || /\bno\.?\b/i.test(joinedLower))
    ) {
      continue;
    }

    // Resolve NIK from detected column or fallback 6+ digit ID column (ignoring small row numbers like "1".."99")
    let rawNik = nikColIdx >= 0 ? cells[nikColIdx] || "" : "";
    if (!rawNik) {
      rawNik =
        cells.find((cell) => /^\d{6,16}$/.test(cell.replace(/\s+/g, ""))) || "";
    }
    const nik = normalizeNik(rawNik);
    if (!nik || !/\d{4,}/.test(nik)) continue;

    // Resolve Name
    let rawName = nameColIdx >= 0 ? cells[nameColIdx] || "" : "";
    if (!rawName) {
      rawName =
        cells.find(
          (cell) =>
            cell !== "" &&
            !/^\d+$/.test(cell) &&
            !/^(active|inactive|non[\s-]?aktif|resign|off|spv|staff)$/i.test(cell) &&
            /[A-Za-z]{2,}/.test(cell)
        ) || "";
    }
    const name = rawName.replace(/\s+/g, " ").trim().toUpperCase();
    if (!name || !/[A-Za-z]/.test(name)) continue;

    // Resolve Status
    const statusCell = statusColIdx >= 0 ? cells[statusColIdx] || "" : "";
    const isInactive =
      INACTIVE_RE.test(statusCell) || cells.some((cell) => INACTIVE_RE.test(cell));
    const status: StaffStatus = isInactive ? "Inactive" : "Active";

    // Resolve Role (checks role column or trailing marker column such as "SPV")
    const roleCell = roleColIdx >= 0 ? cells[roleColIdx] || "" : "";
    const isSpv =
      SPV_RE.test(roleCell) ||
      cells.some((cell, idx) => idx !== nameColIdx && SPV_RE.test(cell));
    const role: StaffRole = isSpv ? "SPV" : "STAFF";

    if (!seenNik.has(nik)) {
      seenNik.add(nik);
      entries.push({ nik, name, role, status });
    }
  }

  return entries;
}

export function mergeStaffDirectory(
  liveEntries: readonly StaffDirectoryEntry[],
  baseEntries: readonly StaffDirectoryEntry[] = DEFAULT_STAFF_DIRECTORY
): StaffDirectoryEntry[] {
  const byNik = new Map<string, StaffDirectoryEntry>();

  for (const item of baseEntries) {
    const nik = normalizeNik(item.nik);
    if (!nik) continue;
    byNik.set(nik, {
      nik,
      name: item.name.trim().toUpperCase(),
      role: item.role,
      status: item.status,
    });
  }

  for (const item of liveEntries) {
    const nik = normalizeNik(item.nik);
    if (!nik) continue;
    const existing = byNik.get(nik);
    byNik.set(nik, {
      nik,
      name: item.name.trim().toUpperCase() || existing?.name || nik,
      role: item.role === "SPV" || existing?.role === "SPV" ? "SPV" : "STAFF",
      status: item.status,
    });
  }

  return Array.from(byNik.values());
}

export type NikLookupResult =
  | { found: false; nik: string }
  | { found: true; active: false; entry: StaffDirectoryEntry }
  | { found: true; active: true; entry: StaffDirectoryEntry };

export function lookupStaffByNik(
  rawNik: string,
  directory: readonly StaffDirectoryEntry[] = DEFAULT_STAFF_DIRECTORY
): NikLookupResult {
  const nik = normalizeNik(rawNik);
  if (!nik) return { found: false, nik: "" };

  const entry = directory.find((item) => normalizeNik(item.nik) === nik);
  if (!entry) return { found: false, nik };
  if (entry.status !== "Active") {
    return { found: true, active: false, entry };
  }
  return { found: true, active: true, entry };
}

export function computeWibEndOfDayExpiry(now: Date = new Date()): {
  operationalDate: string;
  expiresAtIso: string;
  expiresAtMs: number;
} {
  const { dateKey, year, monthIndex, dayOfMonth } = getOperationalDateParts(now);
  // Asia/Jakarta is permanently UTC+07:00 without DST.
  // Session remains valid through 23:59:59.999 WIB on the login operational date.
  const parsedMs = Date.parse(`${dateKey}T23:59:59.999+07:00`);
  const expiresAtMs = Number.isFinite(parsedMs)
    ? parsedMs
    : Date.UTC(year, monthIndex, dayOfMonth, 16, 59, 59, 999);
  const endOfDay = new Date(expiresAtMs);
  return {
    operationalDate: dateKey,
    expiresAtIso: endOfDay.toISOString(),
    expiresAtMs,
  };
}

export function isSessionValidForDate(
  session: Pick<StaffSessionUser, "operationalDate" | "expiresAt"> | null | undefined,
  now: Date = new Date()
): boolean {
  if (!session || !session.operationalDate || !session.expiresAt) return false;
  const currentDay = getOperationalDateParts(now).dateKey;
  if (session.operationalDate !== currentDay) return false;

  const expiresMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresMs)) return false;
  return now.getTime() <= expiresMs;
}

export function isSessionInvalidatedByEod(
  session: Pick<StaffSessionUser, "operationalDate" | "issuedAt"> | null | undefined,
  dailyOps: { lastEodDate?: string | null; lastEodAt?: string | null } | null | undefined,
  now: Date = new Date()
): boolean {
  if (!session || !dailyOps?.lastEodDate || !dailyOps?.lastEodAt) return false;
  const todayKey = getOperationalDateParts(now).dateKey;
  if (session.operationalDate !== todayKey || dailyOps.lastEodDate !== todayKey) {
    return false;
  }

  const eodMs = Date.parse(dailyOps.lastEodAt);
  if (!Number.isFinite(eodMs)) return false;

  const issuedMs = Date.parse(session.issuedAt);
  if (!Number.isFinite(issuedMs)) return true;

  return eodMs > issuedMs;
}

export function msUntilWibExpiry(
  expiresAtIso: string,
  now: Date = new Date()
): number {
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) return 0;
  return Math.max(250, expiresMs - now.getTime() + 250);
}
