import { NextResponse } from "next/server";
import { isSessionInvalidatedByEod, lookupStaffByNik } from "@/lib/staffAuth";
import {
  AUTH_COOKIE_NAME,
  buildClearSessionCookieHeader,
  loadServerStaffDirectory,
  parseCookieHeader,
  verifySignedSessionToken,
} from "@/lib/serverStaffAuth";
import { loadStoreOpsState } from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const cookies = parseCookieHeader(req.headers.get("cookie"));
    const token = cookies[AUTH_COOKIE_NAME];

    if (!token) {
      return NextResponse.json(
        { ok: true, authenticated: false, expired: false },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const now = new Date();
    const verified = verifySignedSessionToken(token, now);
    if (!verified.valid || !verified.user) {
      const res = NextResponse.json(
        { ok: true, authenticated: false, expired: Boolean(verified.expired) },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      res.headers.set("Set-Cookie", buildClearSessionCookieHeader(req));
      return res;
    }

    const storeOps = loadStoreOpsState();
    if (isSessionInvalidatedByEod(verified.user, storeOps.dailyOps, now)) {
      const res = NextResponse.json(
        { ok: true, authenticated: false, expired: true },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      res.headers.set("Set-Cookie", buildClearSessionCookieHeader(req));
      return res;
    }

    const directory = await loadServerStaffDirectory(false);
    const lookup = lookupStaffByNik(verified.user.nik, directory);
    if (!lookup.found || !lookup.active) {
      const res = NextResponse.json(
        { ok: true, authenticated: false, expired: false },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      res.headers.set("Set-Cookie", buildClearSessionCookieHeader(req));
      return res;
    }

    return NextResponse.json(
      {
        ok: true,
        authenticated: true,
        expired: false,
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
