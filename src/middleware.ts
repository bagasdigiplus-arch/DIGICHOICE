import { NextResponse, type NextRequest } from "next/server";
export function middleware(req: NextRequest) {
  const demo = process.env.VERCEL_ENV === "preview" && process.env.DIGICHOICE_PREVIEW_ISOLATED !== "1";
  const path = req.nextUrl.pathname;
  if (path === "/qa-demo") {
    if (!demo) return new NextResponse("Not found", {status:404});
    const res = NextResponse.next();
    // Do not allow the QA display to contact Google Sheets or external services.
    res.headers.set("Content-Security-Policy", "connect-src 'self'; form-action 'self';");
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  }
  if (demo && path === "/") return NextResponse.redirect(new URL("/qa-demo", req.url));
  if (demo && path.startsWith("/api/")) return NextResponse.json({
      ok:false,code:"PREVIEW_ISOLATION_REQUIRED",error:"Data toko tidak diakses dari mode demo.",
    },{status:503,headers:{"Cache-Control":"no-store"}});
  return NextResponse.next();
}
export const config = { matcher: ["/","/qa-demo","/api/:path*"] };
