import { NextResponse } from "next/server";
import { resolveBackendAppLinks } from "@/lib/backendAppLinks";

export const dynamic = "force-dynamic";

export async function GET() {
  const links = resolveBackendAppLinks();
  return NextResponse.json(
    { ok: true, links },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
