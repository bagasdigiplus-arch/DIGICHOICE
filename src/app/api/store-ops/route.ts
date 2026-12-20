import { NextResponse } from "next/server";
import {
  checkAndRunAutoEodServerAsync,
  executeStoreOpsActionAsync,
} from "@/lib/serverStoreOps";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await checkAndRunAutoEodServerAsync();
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        storageBackend: result.storageBackend,
        serverNowIso: result.serverNowIso,
        ...(result.error ? { error: result.error } : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/store-ops GET] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        storageBackend: "kv_error",
        serverNowIso: new Date().toISOString(),
        error: "Internal server error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await executeStoreOpsActionAsync(body);
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        storageBackend: result.storageBackend,
        serverNowIso: result.serverNowIso,
        ...(result.error ? { error: result.error } : {}),
        ...(result.archivedEntry ? { archivedEntry: result.archivedEntry } : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/store-ops POST] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        storageBackend: "kv_error",
        serverNowIso: new Date().toISOString(),
        error: "Internal server error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
