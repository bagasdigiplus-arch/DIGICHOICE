import { NextResponse } from "next/server";
import { buildClearSessionCookieHeader } from "@/lib/serverStaffAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const res = NextResponse.json(
    { ok: true, authenticated: false },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  res.headers.set("Set-Cookie", buildClearSessionCookieHeader(req));
  return res;
}
