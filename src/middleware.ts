import { NextResponse, type NextRequest } from "next/server";

export function middleware(req: NextRequest) {
  // Preview deployments may inherit production integrations. Explicitly
  // isolate them before permitting any authentication or store API traffic.
  if (process.env.VERCEL_ENV === "preview" &&
      process.env.DIGICHOICE_PREVIEW_ISOLATED !== "1") {
    return NextResponse.json({
      ok: false,
      code: "PREVIEW_ISOLATION_REQUIRED",
      error: "Preview belum memakai database uji yang terpisah. Data toko tidak diakses.",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.next();
}
export const config = { matcher: ["/api/:path*"] };
