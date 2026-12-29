import { NextResponse } from "next/server";
import { isSessionInvalidatedByEod, lookupStaffByNik } from "@/lib/staffAuth";
import {
  AUTH_COOKIE_NAME,
  loadServerStaffDirectory,
  parseCookieHeader,
  verifySignedSessionToken,
} from "@/lib/serverStaffAuth";
import { loadStoreOpsState, readAuthoritativeSessionDailyOps } from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const now = new Date();
    const readback = () => ({serverNowIso: new Date().toISOString()});
    const cookies = parseCookieHeader(req.headers.get("cookie"));
    const token = cookies[AUTH_COOKIE_NAME];

    if (!token) {
      return NextResponse.json(
        { ok: true, authenticated: false, expired: false, reason: "NO_COOKIE", ...readback() },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const verified = verifySignedSessionToken(token, now);
    if (!verified.valid || !verified.user) {
      const res = NextResponse.json(
        { ok: true, authenticated: false, expired: Boolean(verified.expired), reason: verified.expired ? "EXPIRED" : "INVALID_COOKIE", ...readback() },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      return res;
    }

    const localDailyOps = loadStoreOpsState().dailyOps;
    const confirmEod = new URL(req.url).searchParams.get("confirmEod") === "1" ||
      isSessionInvalidatedByEod(verified.user,localDailyOps,now);
    const dailyOps = confirmEod ? await readAuthoritativeSessionDailyOps() : localDailyOps;
    if (isSessionInvalidatedByEod(verified.user, dailyOps, now)) {
      const res = NextResponse.json(
        { ok: true, authenticated: false, expired: true, reason: "EOD", ...readback() },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      return res;
    }

    const directory = await loadServerStaffDirectory(false);
    let lookup = lookupStaffByNik(verified.user.nik, directory);
    if ((!lookup.found || !lookup.active) && new URL(req.url).searchParams.get("confirmRejection")==="1") {
      // Rejection confirmation should not rely on an old per-worker roster.
      lookup = lookupStaffByNik(verified.user.nik,await loadServerStaffDirectory(true));
    }
    if (!lookup.found || !lookup.active) {
      const res = NextResponse.json(
        { ok: true, authenticated: false, expired: false, reason: "INACTIVE_STAFF", ...readback() },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      return res;
    }

    if (!verifySignedSessionToken(token,new Date()).valid) return NextResponse.json(
      {ok:true,authenticated:false,expired:true,reason:"EXPIRED",...readback()},
      {status:200,headers:{"Cache-Control":"no-store"}}
    );
    return NextResponse.json(
      {
        ok: true,
        authenticated: true,
        expired: false,
        ...readback(),
        user: {
          ...verified.user,
          name: lookup.entry.name,
          role: lookup.entry.role,
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/auth/session] Error:", err);
    return NextResponse.json(
      { ok: false, code: "AUTH_VERIFICATION_UNAVAILABLE", error: "Verifikasi sesi sementara tidak tersedia." },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "5" } }
    );
  }
}
