import crypto from "node:crypto";
import Papa from "papaparse";
import { GOOGLE_SHEET_CSV_URLS } from "@/config/sheets";
import {
  DEFAULT_STAFF_DIRECTORY,
  StaffDirectoryEntry,
  StaffRole,
  StaffSessionUser,
  computeWibEndOfDayExpiry,
  isSessionValidForDate,
  mergeStaffDirectory,
  normalizeNik,
  parseStaffDirectoryRows,
} from "./staffAuth";

// Salted scrypt digest for the store access passcode (never store plaintext credential literals)
const DEFAULT_PASSCODE_SALT = "7abe5aa6cf272bccc9e62ac6ae73c441";
const DEFAULT_PASSCODE_HASH =
  "566ddf7713000c77a1b34d08ff9e65fb546a046e9cd299f0577d457dd65d835f";

export const AUTH_COOKIE_NAME = "dc_staff_session";

const globalForAuth = globalThis as typeof globalThis & {
  __digiChoiceStaffCache?: {
    fetchedAt: number;
    directory: StaffDirectoryEntry[];
  };
};

const globalForSecret = globalThis as typeof globalThis & {
  __digiChoiceDevAuthSecret?: string;
  __digiChoiceStaffFetchStatus?: {
    source: "live" | "cache" | "fallback";
    error: string | null;
    fetchedAt: string;
  };
};

function getAuthSigningSecret(): string {
  const configured =
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.STORE_STAFF_PASSCODE?.trim();
  if (configured) return configured;

  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SESSION_SECRET atau STORE_STAFF_PASSCODE wajib dikonfigurasi di environment variables produksi."
    );
  }

  if (!globalForSecret.__digiChoiceDevAuthSecret) {
    globalForSecret.__digiChoiceDevAuthSecret = crypto
      .randomBytes(32)
      .toString("hex");
  }
  return globalForSecret.__digiChoiceDevAuthSecret;
}

export function getStaffDirectoryFetchStatus() {
  return globalForSecret.__digiChoiceStaffFetchStatus || null;
}

export function verifyStorePasscode(submittedPassword: unknown): boolean {
  if (typeof submittedPassword !== "string") return false;
  const candidate = submittedPassword.trim();
  if (!candidate) return false;

  const envPasscode = process.env.STORE_STAFF_PASSCODE?.trim();
  if (envPasscode) {
    const expectedHmac = crypto
      .createHmac("sha256", getAuthSigningSecret())
      .update(envPasscode)
      .digest();
    const submittedHmac = crypto
      .createHmac("sha256", getAuthSigningSecret())
      .update(candidate)
      .digest();
    return crypto.timingSafeEqual(expectedHmac, submittedHmac);
  }

  const derived = crypto.scryptSync(candidate, DEFAULT_PASSCODE_SALT, 32);
  const expected = Buffer.from(DEFAULT_PASSCODE_HASH, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createSignedSessionToken(
  entry: Pick<StaffDirectoryEntry, "nik" | "name" | "role">,
  now: Date = new Date()
): { token: string; user: StaffSessionUser } {
  const { operationalDate, expiresAtIso } = computeWibEndOfDayExpiry(now);
  const user: StaffSessionUser = {
    nik: normalizeNik(entry.nik),
    name: entry.name.trim().toUpperCase(),
    role: entry.role,
    operationalDate,
    issuedAt: now.toISOString(),
    expiresAt: expiresAtIso,
  };

  const payload = { v: 1, ...user };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", getAuthSigningSecret())
    .update(payloadB64)
    .digest("base64url");

  return {
    token: `${payloadB64}.${sigB64}`,
    user,
  };
}

export function verifySignedSessionToken(
  token: string | null | undefined,
  now: Date = new Date()
): { valid: boolean; expired?: boolean; user?: StaffSessionUser } {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return { valid: false };

  const expectedSigB64 = crypto
    .createHmac("sha256", getAuthSigningSecret())
    .update(payloadB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSigB64, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as {
      v?: number;
      nik?: string;
      name?: string;
      role?: StaffRole;
      operationalDate?: string;
      issuedAt?: string;
      expiresAt?: string;
    };

    if (
      parsed.v !== 1 ||
      !parsed.nik ||
      !parsed.name ||
      (parsed.role !== "STAFF" && parsed.role !== "SPV") ||
      !parsed.operationalDate ||
      !parsed.issuedAt ||
      !parsed.expiresAt
    ) {
      return { valid: false };
    }

    const user: StaffSessionUser = {
      nik: normalizeNik(parsed.nik),
      name: String(parsed.name).trim().toUpperCase(),
      role: parsed.role,
      operationalDate: parsed.operationalDate,
      issuedAt: parsed.issuedAt,
      expiresAt: parsed.expiresAt,
    };

    if (!isSessionValidForDate(user, now)) {
      return { valid: false, expired: true };
    }

    return { valid: true, user };
  } catch {
    return { valid: false };
  }
}

export function parseCookieHeader(cookieHeader: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto") || "";
  if (forwardedProto.toLowerCase().includes("https")) return true;
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function buildSessionSetCookieHeader(
  req: Request,
  token: string,
  expiresAtIso: string,
  now: Date = new Date()
): string {
  const maxAge = Math.max(
    1,
    Math.floor((Date.parse(expiresAtIso) - now.getTime()) / 1000)
  );
  const secure = isHttpsRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    "HttpOnly",
    secure ? "SameSite=None" : "SameSite=Lax",
  ];
  if (secure) {
    parts.push("Secure", "Partitioned");
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(req: Request): string {
  const secure = isHttpsRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    secure ? "SameSite=None" : "SameSite=Lax",
  ];
  if (secure) {
    parts.push("Secure", "Partitioned");
  }
  return parts.join("; ");
}

export async function loadServerStaffDirectory(
  forceRefresh = false
): Promise<StaffDirectoryEntry[]> {
  const cached = globalForAuth.__digiChoiceStaffCache;
  const nowMs = Date.now();
  if (!forceRefresh && cached && nowMs - cached.fetchedAt < 120_000) {
    return cached.directory;
  }

  const csvUrl = String(GOOGLE_SHEET_CSV_URLS.STAFF_SALES || "").trim();
  if (!csvUrl) {
    globalForSecret.__digiChoiceStaffFetchStatus = {
      source: "fallback",
      error: "URL tab Master Staff belum dikonfigurasi",
      fetchedAt: new Date().toISOString(),
    };
    return [...DEFAULT_STAFF_DIRECTORY];
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(csvUrl, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      globalForSecret.__digiChoiceStaffFetchStatus = {
        source: cached ? "cache" : "fallback",
        error: `Gagal memuat tab Master Staff (HTTP ${res.status})`,
        fetchedAt: new Date().toISOString(),
      };
      console.warn(`[staff-auth] Master Staff fetch HTTP ${res.status}`);
      return cached?.directory || [...DEFAULT_STAFF_DIRECTORY];
    }
    const text = await res.text();
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
    const rows = Array.isArray(parsed.data) ? parsed.data : [];
    const liveEntries = parseStaffDirectoryRows(rows);
    const merged = mergeStaffDirectory(liveEntries, DEFAULT_STAFF_DIRECTORY);
    globalForAuth.__digiChoiceStaffCache = {
      fetchedAt: nowMs,
      directory: merged,
    };
    globalForSecret.__digiChoiceStaffFetchStatus = {
      source: "live",
      error: null,
      fetchedAt: new Date().toISOString(),
    };
    return merged;
  } catch (err) {
    globalForSecret.__digiChoiceStaffFetchStatus = {
      source: cached ? "cache" : "fallback",
      error: err instanceof Error ? err.message : "Network error saat memuat Master Staff",
      fetchedAt: new Date().toISOString(),
    };
    console.warn("[staff-auth] Master Staff fetch failed:", err);
    return cached?.directory || [...DEFAULT_STAFF_DIRECTORY];
  } finally {
    clearTimeout(timeoutId);
  }
}

export function resetServerAuthStateForTest(): void {
  delete globalForAuth.__digiChoiceStaffCache;
}
