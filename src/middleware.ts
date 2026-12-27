import { NextResponse, type NextRequest } from "next/server";
export function middleware(req: NextRequest) {
  const isolatedQa=process.env.DIGICHOICE_PREVIEW_ISOLATED === "1" &&
    process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED === "1" &&
    Boolean(process.env.NEXT_PUBLIC_SPREADSHEET_ID) &&
    process.env.NEXT_PUBLIC_SPREADSHEET_ID !== "1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4";
  const demo = process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT === "preview" && !isolatedQa;
  const path = req.nextUrl.pathname;
  if (path === "/qa-demo" || path === "/qa-upload") {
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
export const config = { matcher: ["/","/qa-demo","/qa-upload","/api/:path*"] };
