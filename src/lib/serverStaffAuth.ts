import crypto from "node:crypto";
import Papa from "papaparse";
import { GOOGLE_SHEET_CSV_URLS } from "@/config/sheets";
import {
  DEFAULT_STAFF_DIRECTORY,
  ISOLATED_QA_STAFF_DIRECTORY,
  StaffDirectoryEntry,
  StaffRole,
  canUploadMaster,
  isStaffRole,
  isValidNikFormat,
  StaffSessionUser,
  computeWibEndOfDayExpiry,
  isSessionInvalidatedByEod,
  isSessionValidForDate,
  mergeStaffDirectory,
  normalizeNik,
  parseStaffDirectoryRows,
} from "./staffAuth";

// Existing salted scrypt fallback digest used when STORE_STAFF_PASSCODE env is unset
const DEFAULT_PASSCODE_SALT = "7abe5aa6cf272bccc9e62ac6ae73c441";
const DEFAULT_PASSCODE_HASH =
  "566ddf7713000c77a1b34d08ff9e65fb546a046e9cd299f0577d457dd65d835f";
const LOCAL_SESSION_SIGNING_SECRET = crypto.randomBytes(32).toString("hex");

const SCRYPT_KEYLEN = 32;
const SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
};

export const AUTH_COOKIE_NAME = "dc_staff_session";

export const SPV_ONLY_STORE_OPS_ACTIONS = new Set([
  "CLEAR_SOH",
  "CLEAR_PROMO",
  "EOD_RUN",
  "SEED_DEFAULT_SOH",
  "TOGGLE_PROMO",
  "UPDATE_STAFF_PRESETS",
  "NOTIFY_MASTER_UPDATE",
  "SYNC_CLIENT_SNAPSHOT",
]);

export const MASTER_UPLOAD_STORE_OPS_ACTIONS = new Set(["UPLOAD_SOH","UPLOAD_PROMO"]);
export function canExecuteStoreOpsAction(role: StaffRole, action: unknown): boolean {
  const name = String(action || "").trim().toUpperCase();
  if (MASTER_UPLOAD_STORE_OPS_ACTIONS.has(name)) return canUploadMaster(role);
  return !isSpvOnlyStoreOpsAction(name) || role === "SPV";
}
export function isSpvOnlyStoreOpsAction(action: unknown): boolean {
  return SPV_ONLY_STORE_OPS_ACTIONS.has(String(action || "").trim().toUpperCase());
}

const globalForAuth = globalThis as typeof globalThis & {
  __digiChoiceStaffDirectoryInFlight?: Promise<StaffDirectoryEntry[]>;
  __digiChoiceStaffCache?: {
    fetchedAt: number;
    directory: StaffDirectoryEntry[];
  };
};

const globalForSecret = globalThis as typeof globalThis & {
  __digiChoiceStaffFetchStatus?: {
    source: "live" | "cache" | "fallback";
    error: string | null;
    fetchedAt: string;
  };
};

function createCodedAuthError(
  code: string,
  message: string,
  cause?: unknown
): Error & { code: string } {
  const err = new Error(message) as Error & { code: string; cause?: unknown };
  err.code = code;
  if (cause !== undefined) {
    err.cause = cause;
  }
  return err;
}

export function toBase64Url(input: Buffer | Uint8Array): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function fromBase64Url(input: string): Buffer {
  const normalized = String(input || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLength), "base64");
}

function safeTimingEqual(a: Buffer, b: Buffer): boolean {
  if (!Buffer.isBuffer(a) || !Buffer.isBuffer(b)) return false;
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function assertProductionAuthConfigured(): void {
  if (process.env.NODE_ENV !== "production") return;
  const secret = process.env.AUTH_SESSION_SECRET?.trim();
  const password = process.env.STORE_STAFF_PASSCODE?.trim();
  if (!secret || secret.length < 32 || !password || secret === password) {
    throw createCodedAuthError("AUTH_CONFIG_MISSING",
      "Production requires a separate AUTH_SESSION_SECRET (at least 32 characters) and STORE_STAFF_PASSCODE.");
  }
}

function getAuthSigningSecret(): string {
  assertProductionAuthConfigured();
  return process.env.AUTH_SESSION_SECRET?.trim() || LOCAL_SESSION_SIGNING_SECRET;
}

export function getStaffDirectoryFetchStatus() {
  return globalForSecret.__digiChoiceStaffFetchStatus || null;
}

function verifyEnvPasscode(candidate: string, envPasscode: string): boolean {
  try {
    const signingKey = getAuthSigningSecret();
    const expectedHmac = crypto
      .createHmac("sha256", signingKey)
      .update(envPasscode)
      .digest();
    const submittedHmac = crypto
      .createHmac("sha256", signingKey)
      .update(candidate)
      .digest();
    return safeTimingEqual(expectedHmac, submittedHmac);
  } catch (err) {
    throw createCodedAuthError(
      "AUTH_CRYPTO_ERROR",
      "Gagal memverifikasi passcode dengan HMAC-SHA256.",
      err
    );
  }
}

export function verifyStorePasscode(submittedPassword: unknown): boolean {
  assertProductionAuthConfigured();
  if (typeof submittedPassword !== "string" || submittedPassword.length > 512) return false;
  const candidate = submittedPassword.trim();
  if (!candidate) return false;

  const envPasscode = process.env.STORE_STAFF_PASSCODE?.trim();
  if (envPasscode) {
    return verifyEnvPasscode(candidate, envPasscode);
  }

  try {
    const derived = crypto.scryptSync(
      candidate,
      DEFAULT_PASSCODE_SALT,
      SCRYPT_KEYLEN,
      SCRYPT_OPTIONS
    );
    const expected = Buffer.from(DEFAULT_PASSCODE_HASH, "hex");
    return safeTimingEqual(derived, expected);
  } catch (err) {
    throw createCodedAuthError(
      "AUTH_CRYPTO_ERROR",
      "Gagal menjalankan scryptSync pada runtime autentikasi.",
      err
    );
  }
}

export async function verifyStorePasscodeAsync(
  submittedPassword: unknown
): Promise<boolean> {
  assertProductionAuthConfigured();
  if (typeof submittedPassword !== "string" || submittedPassword.length > 512) return false;
  const candidate = submittedPassword.trim();
  if (!candidate) return false;

  const envPasscode = process.env.STORE_STAFF_PASSCODE?.trim();
  if (envPasscode) {
    return verifyEnvPasscode(candidate, envPasscode);
  }

  try {
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        candidate,
        DEFAULT_PASSCODE_SALT,
        SCRYPT_KEYLEN,
        SCRYPT_OPTIONS,
        (err, derivedKey) => {
          if (err) reject(err);
          else resolve(derivedKey);
        }
      );
    });
    const expected = Buffer.from(DEFAULT_PASSCODE_HASH, "hex");
    return safeTimingEqual(derived, expected);
  } catch (err) {
    throw createCodedAuthError(
      "AUTH_CRYPTO_ERROR",
      "Gagal menjalankan scrypt pada runtime autentikasi.",
      err
    );
  }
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
  const payloadB64 = toBase64Url(Buffer.from(JSON.stringify(payload), "utf8"));
  const sigDigest = crypto
    .createHmac("sha256", getAuthSigningSecret())
    .update(payloadB64)
    .digest();
  const sigB64 = toBase64Url(sigDigest);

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

  const expectedSigDigest = crypto
    .createHmac("sha256", getAuthSigningSecret())
    .update(payloadB64)
    .digest();
  const expectedSigB64 = toBase64Url(expectedSigDigest);

  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSigB64, "utf8");
  if (!safeTimingEqual(sigBuf, expectedBuf)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payloadB64).toString("utf8")) as {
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
      !isStaffRole(parsed.role) ||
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

// A remembered identity is display-only, never a session or authorization. It
// is signed in a separate domain and permits lookup of only one verified NIK.
export const IDENTITY_COOKIE_NAME = "dc_login_identity";
const IDENTITY_MAX_AGE = 30 * 24 * 60 * 60;
function identitySignature(payload: string): string {
  return toBase64Url(crypto.createHmac("sha256", getAuthSigningSecret())
    .update("digichoice:login-identity:v1:" + payload).digest());
}
export function createRememberedIdentity(nik: string, now = Date.now()): string {
  nik = normalizeNik(nik);
  if (!isValidNikFormat(nik)) throw new Error("Invalid remembered identity");
  const payload = toBase64Url(Buffer.from(JSON.stringify({nik, exp: now + IDENTITY_MAX_AGE * 1000}), "utf8"));
  return payload + "." + identitySignature(payload);
}
export function matchesRememberedIdentity(token: string | undefined, nik: string, now = Date.now()): boolean {
  if (!token || token.length > 512) return false;
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return false;
  if (!safeTimingEqual(Buffer.from(sig), Buffer.from(identitySignature(payload)))) return false;
  try {
    const data = JSON.parse(fromBase64Url(payload).toString("utf8"));
    return typeof data.nik === "string" && isValidNikFormat(data.nik)
      && data.nik === normalizeNik(nik) && Number.isFinite(data.exp) && data.exp > now;
  } catch { return false; }
}
export function buildIdentityCookieHeader(req: Request, nik?: string): string {
  const token = nik ? createRememberedIdentity(nik) : "";
  return `${IDENTITY_COOKIE_NAME}=${token}; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=${nik ? IDENTITY_MAX_AGE : 0}${isHttpsRequest(req) ? "; Secure" : ""}`;
}

export function parseCookieHeader(
  cookieHeader: string | null | undefined
): Record<string, string> {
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
  const rawUrl = String(req.url || "");
  if (/^https:\/\//i.test(rawUrl)) return true;
  try {
    return new URL(rawUrl).protocol === "https:";
  } catch {
    return false;
  }
}

function getRequestHost(req: Request): string {
  const forwardedHost = (req.headers.get("x-forwarded-host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (forwardedHost) return forwardedHost;
  const host = (req.headers.get("host") || "").trim().toLowerCase();
  if (host) return host;
  try {
    return new URL(String(req.url || "")).host.toLowerCase();
  } catch {
    return "";
  }
}

function extractUrlHost(raw: string | null): string {
  if (!raw) return "";
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return "";
  }
}

function isCrossSiteRequest(req: Request): boolean {
  const secFetchSite = (req.headers.get("sec-fetch-site") || "")
    .trim()
    .toLowerCase();
  if (secFetchSite === "cross-site") return true;

  const targetHost = getRequestHost(req);
  if (!targetHost) return false;

  const originHost = extractUrlHost(req.headers.get("origin"));
  if (originHost && originHost !== targetHost) return true;

  const refererHost = extractUrlHost(req.headers.get("referer"));
  if (refererHost && refererHost !== targetHost) return true;

  return false;
}

export function buildSessionSetCookieHeader(
  req: Request,
  token: string,
  expiresAtIso: string,
  now: Date = new Date()
): string {
  const parsedExpiresMs = Date.parse(expiresAtIso);
  const rawMaxAge = (parsedExpiresMs - now.getTime()) / 1000;
  const maxAge = Number.isFinite(rawMaxAge)
    ? Math.max(1, Math.floor(rawMaxAge))
    : 60 * 60 * 12;
  const expiresUtc = new Date(
    Number.isFinite(parsedExpiresMs) && parsedExpiresMs > now.getTime()
      ? parsedExpiresMs
      : now.getTime() + maxAge * 1000
  ).toUTCString();

  const secure = isHttpsRequest(req);
  const crossSite = secure && isCrossSiteRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    `Expires=${expiresUtc}`,
    "HttpOnly",
    crossSite ? "SameSite=None" : "SameSite=Lax",
  ];
  if (secure) {
    parts.push("Secure");
    if (crossSite) {
      parts.push("Partitioned");
    }
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(req: Request): string {
  const secure = isHttpsRequest(req);
  const crossSite = secure && isCrossSiteRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    crossSite ? "SameSite=None" : "SameSite=Lax",
  ];
  if (secure) {
    parts.push("Secure");
    if (crossSite) {
      parts.push("Partitioned");
    }
  }
  return parts.join("; ");
}

export async function loadServerStaffDirectory(forceRefresh=false):Promise<StaffDirectoryEntry[]> {
  if(globalForAuth.__digiChoiceStaffDirectoryInFlight)return globalForAuth.__digiChoiceStaffDirectoryInFlight;
  const pending=fetchServerStaffDirectory(forceRefresh);
  globalForAuth.__digiChoiceStaffDirectoryInFlight=pending;
  try{return await pending;}finally{
    if(globalForAuth.__digiChoiceStaffDirectoryInFlight===pending)delete globalForAuth.__digiChoiceStaffDirectoryInFlight;
  }
}
async function fetchServerStaffDirectory(
  forceRefresh = false
): Promise<StaffDirectoryEntry[]> {
  // The isolated preview never reads or authenticates against real employee data.
  if (process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "preview" &&
      process.env.DIGICHOICE_PREVIEW_ISOLATED === "1" &&
      process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED === "1") {
    globalForSecret.__digiChoiceStaffFetchStatus = {
      source: "fallback", error: null, fetchedAt: new Date().toISOString(),
    };
    return [...ISOLATED_QA_STAFF_DIRECTORY];
  }
  const cached = globalForAuth.__digiChoiceStaffCache;
  const nowMs = Date.now();
  if (!forceRefresh && cached && nowMs - cached.fetchedAt < 120_000) {
    return cached.directory;
  }

  const privateDirectory = process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "production";
  const csvUrl = String(GOOGLE_SHEET_CSV_URLS.STAFF_SALES || "").trim();
  const endpoint = String(process.env.GOOGLE_APPS_SCRIPT_URL || "").trim();
  const secret = String(process.env.GOOGLE_APPS_SCRIPT_SECRET || "").trim();
  if (privateDirectory ? !endpoint || !secret : !csvUrl) {
    globalForSecret.__digiChoiceStaffFetchStatus = {
      source: "fallback",
      error: "URL tab Master Staff belum dikonfigurasi",
      fetchedAt: new Date().toISOString(),
    };
    if (process.env.NODE_ENV === "production") throw createCodedAuthError("AUTH_DIRECTORY_UNAVAILABLE", "Master Staff sementara tidak tersedia.");
    return [...DEFAULT_STAFF_DIRECTORY];
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), privateDirectory ? 12000 : 2500);
  try {
    if (privateDirectory) {
      const url = new URL(endpoint);
      if (url.protocol !== "https:" || url.hostname !== "script.google.com" || !url.pathname.endsWith("/exec"))
        throw new Error("Private staff endpoint is invalid.");
    }
    const res = await fetch(privateDirectory ? endpoint : csvUrl, {
      cache: "no-store",
      signal: controller.signal,
      ...(privateDirectory ? {method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"getStaffDirectory",secret})}:{}),
    });
    if (!res.ok) {
      globalForSecret.__digiChoiceStaffFetchStatus = {
        source: cached ? "cache" : "fallback",
        error: `Gagal memuat tab Master Staff (HTTP ${res.status})`,
        fetchedAt: new Date().toISOString(),
      };
      console.warn(`[staff-auth] Master Staff fetch HTTP ${res.status}`);
      if (process.env.NODE_ENV === "production") throw createCodedAuthError("AUTH_DIRECTORY_UNAVAILABLE", "Master Staff sementara tidak tersedia.");
      return cached?.directory || [...DEFAULT_STAFF_DIRECTORY];
    }
    let rows: string[][];
    if (privateDirectory) {
      const directory = await res.json();
      if (!directory?.ok || !Array.isArray(directory.rows) || !directory.rows.every((row:unknown)=>Array.isArray(row)&&row.every(cell=>typeof cell==="string"))) throw new Error("Private staff directory unavailable.");
      rows=directory.rows;
    } else {
      const text = await res.text();
      const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
      rows = Array.isArray(parsed?.data) ? parsed.data : [];
    }
    const liveEntries = parseStaffDirectoryRows(rows);
    if (process.env.NODE_ENV === "production" && liveEntries.length === 0) throw new Error("Master Staff returned no usable rows.");
    const merged = process.env.NODE_ENV === "production" ? mergeStaffDirectory(liveEntries, []) : mergeStaffDirectory(liveEntries, DEFAULT_STAFF_DIRECTORY);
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
      error:
        err instanceof Error
          ? err.message
          : "Network error saat memuat Master Staff",
      fetchedAt: new Date().toISOString(),
    };
    console.warn("[staff-auth] Master Staff fetch failed");
    if (process.env.NODE_ENV === "production") throw createCodedAuthError("AUTH_DIRECTORY_UNAVAILABLE", "Master Staff sementara tidak tersedia.");
    return cached?.directory || [...DEFAULT_STAFF_DIRECTORY];
  } finally {
    clearTimeout(timeoutId);
  }
}

export type StaffAuthCheckResult =
  | { ok: true; user: StaffSessionUser }
  | { ok: false; statusCode: 401 | 403 | 500 | 503; code: string; error: string };

export function isSameOriginHeaders(headers: {
  origin?: string | null;
  host?: string | null;
  xForwardedHost?: string | null;
}): boolean {
  const origin = String(headers.origin || "").trim();
  if (!origin) return true;
  const hostHeader = String(headers.xForwardedHost || headers.host || "")
    .split(",")[0]
    .trim();
  if (!hostHeader) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    return originHost === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}

export function verifyStaffSessionFromCookieHeader(params: {
  cookieHeader: string | null | undefined;
  dailyOps?: { lastEodDate?: string | null; lastEodAt?: string | null } | null;
  requiredRole?: StaffRole;
    requireUploadAccess?: boolean;
  now?: Date;
}): StaffAuthCheckResult {
  const now = params.now || new Date();
  const cookies = parseCookieHeader(params.cookieHeader ?? null);
  const token = cookies[AUTH_COOKIE_NAME];

  if (!token) {
    return {
      ok: false,
      statusCode: 401,
      code: "UNAUTHORIZED",
      error: "Sesi staf tidak ditemukan. Silakan login terlebih dahulu.",
    };
  }

  let verified: ReturnType<typeof verifySignedSessionToken>;
  try {
    verified = verifySignedSessionToken(token, now);
  } catch {
    return {
      ok: false,
      statusCode: 503,
      code: "AUTH_VERIFICATION_UNAVAILABLE",
      error: "Verifikasi sesi sementara tidak tersedia. Coba lagi.",
    };
  }

  if (!verified.valid || !verified.user) {
    return {
      ok: false,
      statusCode: 401,
      code: "UNAUTHORIZED",
      error: "Sesi staf tidak valid atau telah kedaluwarsa. Silakan login ulang.",
    };
  }

  if (params.dailyOps && isSessionInvalidatedByEod(verified.user, params.dailyOps, now)) {
    return {
      ok: false,
      statusCode: 401,
      code: "SESSION_INVALIDATED_EOD",
      error: "Sesi telah berakhir karena End of Day (EOD). Silakan login ulang.",
    };
  }

  if (params.requireUploadAccess && !canUploadMaster(verified.user.role)) return {ok:false,statusCode:403,code:"FORBIDDEN_ROLE",error:"Upload hanya untuk SPV, MT, Store Trainer, dan Kasir."};
  if (params.requiredRole && verified.user.role !== params.requiredRole) {
    return {
      ok: false,
      statusCode: 403,
      code: "FORBIDDEN_ROLE",
      error: `Akses ditolak. Aksi ini hanya dapat dilakukan oleh role ${params.requiredRole}.`,
    };
  }

  return { ok: true, user: verified.user };
}

export function requireStaffSessionForRequest(
  req: Request,
  options?: {
    dailyOps?: { lastEodDate?: string | null; lastEodAt?: string | null } | null;
    requiredRole?: StaffRole;
    requireUploadAccess?: boolean;
    checkOrigin?: boolean;
  }
): StaffAuthCheckResult {
  const method = req.method.toUpperCase();
  const shouldCheckOrigin =
    options?.checkOrigin ?? (method !== "GET" && method !== "HEAD" && method !== "OPTIONS");

  if (
    shouldCheckOrigin &&
    !isSameOriginHeaders({
      origin: req.headers.get("origin"),
      host: req.headers.get("host"),
      xForwardedHost: req.headers.get("x-forwarded-host"),
    })
  ) {
    return {
      ok: false,
      statusCode: 403,
      code: "FORBIDDEN_ORIGIN",
      error: "Origin request tidak valid.",
    };
  }

  return verifyStaffSessionFromCookieHeader({
    cookieHeader: req.headers.get("cookie"),
    dailyOps: options?.dailyOps,
    requiredRole: options?.requiredRole,
    requireUploadAccess: options?.requireUploadAccess,
  });
}

export function resetServerAuthStateForTest(): void {
  delete globalForAuth.__digiChoiceStaffCache;
  delete globalForAuth.__digiChoiceStaffDirectoryInFlight;
}

export async function requireCurrentStaffSessionForRequest(
  req: Request, options?: Parameters<typeof requireStaffSessionForRequest>[1]
): Promise<StaffAuthCheckResult> {
  let auth = requireStaffSessionForRequest(req, { ...options, requiredRole: undefined, requireUploadAccess: false });
  if (!auth.ok && auth.code==="SESSION_INVALIDATED_EOD") {
    // The local serverless worker may retain a previous speculative EOD.
    // Require a fresh shared read before denying an otherwise valid cookie.
    try{
      const {readAuthoritativeSessionDailyOps}=await import("./serverStoreOps");
      auth=requireStaffSessionForRequest(req,{...options,dailyOps:await readAuthoritativeSessionDailyOps(),requiredRole:undefined,requireUploadAccess:false});
    }catch{return {ok:false,statusCode:503,code:"AUTH_VERIFICATION_UNAVAILABLE",error:"Status sesi EOD sedang diverifikasi. Coba lagi."};}
  }
  if (!auth.ok) return auth;
  let directory: StaffDirectoryEntry[];
  try {
    directory = await loadServerStaffDirectory(false);
  } catch {
    // Fail closed for all protected actions, but don't treat a directory
    // outage as a revoked session or tell the client to clear its cookie.
    return {ok:false,statusCode:503,code:"AUTH_DIRECTORY_UNAVAILABLE",error:"Master Staff sedang tidak tersedia. Sesi tetap aktif; coba lagi setelah koneksi pulih."};
  }
  const current = directory.find((entry) => normalizeNik(entry.nik) === auth.user.nik);
  if (!current || current.status !== "Active") return {
    ok: false, statusCode: 401, code: "UNAUTHORIZED", error: "Sesi tidak aktif. Silakan login ulang."
  };
  if (options?.requireUploadAccess && !canUploadMaster(current.role)) return {ok:false,statusCode:403,code:"FORBIDDEN_ROLE",error:"Upload hanya untuk SPV, MT, Store Trainer, dan Kasir."};
  if (options?.requiredRole && current.role !== options.requiredRole) return {
    ok: false, statusCode: 403, code: "FORBIDDEN_ROLE", error: "Akses ditolak. Aksi ini memerlukan akun SPV."
  };
  return { ok: true, user: { ...auth.user, role: current.role, name: current.name } };
}
