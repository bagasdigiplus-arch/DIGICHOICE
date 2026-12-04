import { NextResponse } from "next/server";
import {
  loadMasterBundleServer,
  saveMasterBundleServer,
} from "@/lib/serverStoreOps";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const bundle = loadMasterBundleServer();
    return NextResponse.json(
      { ok: true, bundle },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/master-bundle GET] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      bundle?: Record<string, unknown> | null;
    };
    const updated = saveMasterBundleServer(body?.bundle || null);
    return NextResponse.json(
      { ok: true, state: updated },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/master-bundle POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
