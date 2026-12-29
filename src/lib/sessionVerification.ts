import { isSessionValidForDate, isStaffRole, type StaffSessionUser } from "./staffAuth";

export type SessionVerificationResult =
  | { kind: "authenticated"; user: StaffSessionUser }
  | { kind: "signedOut"; expired: boolean }
  | { kind: "unavailable" };

// Only an explicit successful response from the session endpoint may sign out
// a user. A 5xx, HTML error page, incomplete JSON or timeout isn't a logout.
export function classifySessionVerification(status: number, payload: unknown, now = new Date()): SessionVerificationResult {
  if (status !== 200 || !payload || typeof payload !== "object") return {kind:"unavailable"};
  const data = payload as {ok?:unknown;authenticated?:unknown;expired?:unknown;user?:StaffSessionUser;serverNowIso?:unknown};
  if (data.ok !== true) return {kind:"unavailable"};
  if (data.authenticated === false) return {kind:"signedOut",expired:data.expired === true};
  const user = data.user;
  // A phone with the wrong date/time cannot expire a server-verified cookie.
  const serverNow = typeof data.serverNowIso === "string" ? Date.parse(data.serverNowIso) : NaN;
  const verifiedAt = Number.isFinite(serverNow) ? new Date(serverNow) : now;
  if (data.authenticated === true && user && typeof user.nik === "string" && typeof user.name === "string" &&
      isStaffRole(user.role) && Number.isFinite(Date.parse(user.issuedAt)) && isSessionValidForDate(user,verifiedAt)) {
    return {kind:"authenticated",user};
  }
  return {kind:"unavailable"};
}

// Only the app's explicit authentication error codes may invalidate an active
// browser session. A gateway or upstream provider's 401 is not proof of logout.
export function isConfirmedSessionRejection(status:number, payload:unknown):boolean {
  if(status !== 401 || !payload || typeof payload !== "object") return false;
  const data=payload as {ok?:unknown;code?:unknown};
  return data.ok === false && (data.code === "UNAUTHORIZED" || data.code === "SESSION_INVALIDATED_EOD");
}

// A transport rejection or stale EOD signal only requests a fresh independent
// session read. Require consecutive signed-out reads before dismissing an active
// session; a valid second read wins and no automatic logout POST is sent.
export async function confirmSessionVerification(read:(confirmation?:boolean)=>Promise<SessionVerificationResult>, confirmSignedOut:boolean):Promise<SessionVerificationResult> {
  const first = await read();
  if (!confirmSignedOut || first.kind !== "signedOut") return first;
  return read(true);
}
