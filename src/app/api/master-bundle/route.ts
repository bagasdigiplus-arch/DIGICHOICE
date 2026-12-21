import { NextResponse } from "next/server";
import {
  loadMasterBundleServerAsync,
  saveMasterBundleServerAsync,
} from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await loadMasterBundleServerAsync();
    return NextResponse.json(
      {
        ok: result.ok,
        bundle: result.bundle,
        storageBackend: result.storageBackend,
        serverNowIso: result.serverNowIso,
        ...(result.error ? { error: result.error } : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/master-bundle GET] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        storageBackend: "sync_error",
        serverNowIso: new Date().toISOString(),
        error: "Internal server error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      bundle?: Record<string, unknown> | null;
    };
    const result = await saveMasterBundleServerAsync(body?.bundle || null);
    const syncErr = result.syncError || result.lastSyncError;
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        storageBackend: result.storageBackend,
        serverNowIso: result.serverNowIso,
        ...(result.error ? { error: result.error } : {}),
        ...(syncErr ? { lastSyncError: syncErr, syncError: syncErr } : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/master-bundle POST] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        storageBackend: "sync_error",
        serverNowIso: new Date().toISOString(),
        error: "Internal server error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
