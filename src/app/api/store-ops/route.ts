import { NextResponse } from "next/server";
import {
  checkAndRunAutoEodServer,
  executeStoreOpsAction,
} from "@/lib/serverStoreOps";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { state } = checkAndRunAutoEodServer();
    return NextResponse.json(
      { ok: true, state },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/store-ops GET] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = executeStoreOpsAction(body);
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        ...(result.error ? { error: result.error } : {}),
        ...(result.archivedEntry ? { archivedEntry: result.archivedEntry } : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/store-ops POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
