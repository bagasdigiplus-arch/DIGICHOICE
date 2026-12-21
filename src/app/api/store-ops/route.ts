import { NextResponse } from "next/server";
import {
  checkAndRunAutoEodServerAsync,
  executeStoreOpsActionAsync,
} from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    let knownVersion = 0;
    try {
      const url = new URL(req.url);
      const rawKnown = url.searchParams.get("knownVersion");
      if (rawKnown !== null && rawKnown.trim() !== "") {
        const parsed = Number(rawKnown);
        if (Number.isInteger(parsed) && parsed > 0) {
          knownVersion = parsed;
        }
      }
    } catch {
      knownVersion = 0;
    }

    const result = await checkAndRunAutoEodServerAsync();
    if (
      result.ok &&
      !result.syncError &&
      knownVersion > 0 &&
      result.state.version === knownVersion
    ) {
      return NextResponse.json(
        {
          ok: true,
          unchanged: true,
          version: result.state.version,
          masterRevision: Number(result.state.masterRevision || 0),
          updatedAt: result.state.updatedAt,
          storageBackend: result.storageBackend,
          serverNowIso: result.serverNowIso,
        },
        { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
      );
    }

    const syncErr = result.syncError || result.lastSyncError || result.error;
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        storageBackend: result.storageBackend,
        serverNowIso: result.serverNowIso,
        ...(syncErr
          ? { error: result.error || syncErr, lastSyncError: syncErr, syncError: syncErr }
          : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/store-ops GET] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        storageBackend: "sync_error",
        serverNowIso: new Date().toISOString(),
        error: "Internal server error",
        lastSyncError: "Internal server error",
        syncError: "Internal server error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await executeStoreOpsActionAsync(body);
    const syncErr = result.syncError || result.lastSyncError;
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        storageBackend: result.storageBackend,
        serverNowIso: result.serverNowIso,
        ...(result.error ? { error: result.error } : {}),
        ...(syncErr ? { lastSyncError: syncErr, syncError: syncErr } : {}),
        ...(result.archivedEntry ? { archivedEntry: result.archivedEntry } : {}),
      },
      { status: result.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/store-ops POST] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        storageBackend: "sync_error",
        serverNowIso: new Date().toISOString(),
        error: "Internal server error",
        lastSyncError: "Internal server error",
        syncError: "Internal server error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
