import { isSessionValidForDate, isStaffRole, type StaffSessionUser } from "./staffAuth";

export type SessionVerificationResult =
  | { kind: "authenticated"; user: StaffSessionUser }
  | { kind: "signedOut"; expired: boolean }
  | { kind: "unavailable" };

// Only an explicit successful response from the session endpoint may sign out
// a user. A 5xx, HTML error page, incomplete JSON or timeout isn't a logout.
export function classifySessionVerification(status: number, payload: unknown, now = new Date()): SessionVerificationResult {
  if (status !== 200 || !payload || typeof payload !== "object") return {kind:"unavailable"};
  const data = payload as {ok?:unknown;authenticated?:unknown;expired?:unknown;user?:StaffSessionUser};
  if (data.ok !== true) return {kind:"unavailable"};
  if (data.authenticated === false) return {kind:"signedOut",expired:data.expired === true};
  const user = data.user;
  if (data.authenticated === true && user && typeof user.nik === "string" && typeof user.name === "string" &&
      isStaffRole(user.role) && Number.isFinite(Date.parse(user.issuedAt)) && isSessionValidForDate(user,now)) {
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
