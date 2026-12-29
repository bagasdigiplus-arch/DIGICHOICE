import { NextResponse } from "next/server";
import { buildClearSessionCookieHeader, isSameOriginHeaders } from "@/lib/serverStaffAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if(req.headers.get("sec-fetch-site")==="cross-site" || !isSameOriginHeaders({origin:req.headers.get("origin"),host:req.headers.get("host"),xForwardedHost:req.headers.get("x-forwarded-host")})) {
    return NextResponse.json({ok:false,code:"FORBIDDEN_ORIGIN"},{status:403,headers:{"Cache-Control":"no-store"}});
  }
  const res = NextResponse.json(
    { ok: true, authenticated: false },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  res.headers.set("Set-Cookie", buildClearSessionCookieHeader(req));
  return res;
}
