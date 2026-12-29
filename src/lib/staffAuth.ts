import { getOperationalDateParts } from "./wibTime";

export const STAFF_ROLES = ["STAFF", "SPV", "MT", "STORE_TRAINER", "CASHIER"] as const;
export type StaffRole = typeof STAFF_ROLES[number];
export function isStaffRole(value: unknown): value is StaffRole {
  return STAFF_ROLES.includes(value as StaffRole);
}
export function canUploadMaster(role: unknown): boolean {
  return role === "SPV" || role === "MT" || role === "STORE_TRAINER" || role === "CASHIER";
}
export function staffRoleLabel(role: StaffRole): string {
  return { SPV: "SPV", MT: "MT", STORE_TRAINER: "Store Trainer", CASHIER: "Kasir", STAFF: "Sales Staff" }[role];
}
export function parseStaffRole(value: unknown): StaffRole {
  const role = String(value ?? "").trim().toUpperCase().replace(/[\s_-]+/g, " ");
  if (["SPV","SUPERVISOR","STORE SUPERVISOR","STORE MANAGER","STORE LEADER"].includes(role)) return "SPV";
  if (["MT","MANAGEMENT TRAINEE","MANAGEMENT TRAINING"].includes(role)) return "MT";
  if (["ST","STORE TRAINER"].includes(role)) return "STORE_TRAINER";
  if (["CASHIER","KASIR"].includes(role)) return "CASHIER";
  return "STAFF";
}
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

// Never embed real employee IDs in the browser bundle or public repository.
export const DEFAULT_STAFF_DIRECTORY: readonly StaffDirectoryEntry[] =
  process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production" ? [] :
  process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED === "1" ? ISOLATED_QA_STAFF_DIRECTORY :
  [...Array.from({length:12},(_,i):StaffDirectoryEntry=>({nik:String(99999801+i),name:"QA STAFF "+(i+1),role:"STAFF",status:"Active"})),
   {nik:"99999813",name:"QA SUPERVISOR",role:"SPV",status:"Active"}];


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

    const detectedStatusIdx = lower.findIndex(c => c === "status" || c === "status staff" || c === "employee status");
    // The real worksheet has login notes beside staff rows (e.g. G3 "NIK STAFF").
    // Never treat a single label in an unrelated column as a roster header.
    // Once the full header is found, its column mapping is immutable.
    if (nikColIdx < 0 && detectedNameIdx >= 0 && detectedNikIdx >= 0 && detectedStatusIdx >= 0 &&
        new Set([detectedNameIdx, detectedNikIdx, detectedStatusIdx]).size === 3) {
      nameColIdx = detectedNameIdx;
      nikColIdx = detectedNikIdx;
      statusColIdx = detectedStatusIdx;
      roleColIdx = lower.findIndex(
        (c) => c === "role" || c === "jabatan" || c === "posisi" || c === "position"
      );
      // Actual Master Staff: name in C, blank role header in D, status in E.
      // Legacy roster: status in D, role marker immediately after it.
      if (roleColIdx < 0 && nameColIdx >= 0 && statusColIdx >= 0) {
        const candidate = statusColIdx === nameColIdx + 2 ? nameColIdx + 1 :
          statusColIdx === nameColIdx + 1 ? statusColIdx + 1 : -1;
        if (candidate >= 0 && !lower[candidate]) roleColIdx = candidate;
      }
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
    if (!rawNik && nikColIdx < 0) {
      rawNik =
        cells.find((cell) => /^\d{6,16}$/.test(cell.replace(/\s+/g, ""))) || "";
    }
    const nik = normalizeNik(rawNik);
    if (!nik || !/\d{4,}/.test(nik)) continue;

    // Resolve Name
    let rawName = nameColIdx >= 0 ? cells[nameColIdx] || "" : "";
    if (!rawName && nameColIdx < 0) {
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
    const isInactive = statusColIdx >= 0
      ? !/^(active|aktif)$/i.test(statusCell)
      : cells.some((cell) => INACTIVE_RE.test(cell));
    const status: StaffStatus = isInactive ? "Inactive" : "Active";

    // Resolve Role (checks role column or trailing marker column such as "SPV")
    const roleCell = roleColIdx >= 0 ? cells[roleColIdx] || "" : "";
    // Only the roster's designated position column can grant access.
    const role: StaffRole = parseStaffRole(roleCell);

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
      role: item.role,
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
  if (!Number.isFinite(eodMs) || eodMs > now.getTime()) return false;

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
