import { NextResponse } from "next/server";
import { isSessionInvalidatedByEod, isSessionValidForDate } from "@/lib/staffAuth";
import {
  canExecuteStoreOpsAction,
  MASTER_UPLOAD_STORE_OPS_ACTIONS,
  requireCurrentStaffSessionForRequest,
} from "@/lib/serverStaffAuth";
import {
  checkAndRunAutoEodServerAsync,
  executeStoreOpsActionAsync,
  loadStoreOpsState,
  verifyStoreOpsUploadState,
} from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function GET(req: Request) {
  try {
    const auth = await requireCurrentStaffSessionForRequest(req, {
      dailyOps: loadStoreOpsState().dailyOps,
      checkOrigin: false,
    });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, error: auth.error },
        { status: auth.statusCode, headers: { "Cache-Control": "no-store" } }
      );
    }

    if(new URL(req.url).searchParams.get("verifyUpload")==="1"){
      try{
        const state=await verifyStoreOpsUploadState();
        if(!isSessionValidForDate(auth.user,new Date())||isSessionInvalidatedByEod(auth.user,state.dailyOps,new Date()))return NextResponse.json({ok:false,code:"SESSION_INVALIDATED_EOD",error:"Sesi staf telah berakhir."},{status:401,headers:{"Cache-Control":"no-store"}});
        return NextResponse.json({ok:true,state,storageBackend:"apps_script",serverNowIso:new Date().toISOString()},{headers:{"Cache-Control":"no-store"}});
      }catch{return NextResponse.json({ok:false,error:"Readback upload belum dapat diverifikasi.",storageBackend:"sync_error"},{status:503,headers:{"Cache-Control":"no-store"}});}
    }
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
    if(result.ok && (!isSessionValidForDate(auth.user,new Date()) || isSessionInvalidatedByEod(auth.user,result.state.dailyOps,new Date()))){
      return NextResponse.json({ok:false,code:"SESSION_INVALIDATED_EOD",error:"Sesi staf telah berakhir. Silakan login ulang."},{status:401,headers:{"Cache-Control":"no-store"}});
    }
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
    const auth = await requireCurrentStaffSessionForRequest(req, {
      dailyOps: loadStoreOpsState().dailyOps,
    });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, error: auth.error },
        { status: auth.statusCode, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!canExecuteStoreOpsAction(auth.user.role, body?.action)) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_ROLE",
          error: MASTER_UPLOAD_STORE_OPS_ACTIONS.has(String(body?.action || "").trim().toUpperCase()) ? "Upload hanya untuk SPV, MT, Store Trainer, dan Kasir." : "Aksi ini hanya dapat dilakukan oleh akun SPV.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const result = await executeStoreOpsActionAsync(body,auth.user);
    if(result.code && (result.statusCode===401||result.statusCode===503))return NextResponse.json({ok:false,code:result.code,error:result.error},{status:result.statusCode,headers:{"Cache-Control":"no-store"}});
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
