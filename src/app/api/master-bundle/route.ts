import {mergeOperationalMasterUpload} from "@/lib/operationalMasterUpload";
import {encodeMasterWire,decodeMasterWire,MASTER_WIRE_LIMIT} from "@/lib/masterWire";
import { NextResponse } from "next/server";
import { requireCurrentStaffSessionForRequest } from "@/lib/serverStaffAuth";
import {
  loadMasterBundleServerAsync,
  loadStoreOpsState,
  saveMasterBundleServerAsync,
} from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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

    const result = await loadMasterBundleServerAsync();
    const known=Number(new URL(req.url).searchParams.get("knownVersion")||0);
    if(result.ok&&Number.isSafeInteger(known)&&known>0&&known===result.masterBundleVersion)return NextResponse.json({ok:true,unchanged:true,masterBundleVersion:known,storageBackend:result.storageBackend,serverNowIso:result.serverNowIso},{status:200,headers:{"Cache-Control":"no-store"}});
    const useWire=new URL(req.url).searchParams.get("wire")==="1";
    const bundleWire=useWire&&result.bundle?encodeMasterWire(result.bundle):undefined;
    if(bundleWire&&Buffer.byteLength(JSON.stringify(bundleWire),"utf8")>MASTER_WIRE_LIMIT)return NextResponse.json({ok:false,error:"Master terlalu besar; versi sebelumnya dipertahankan."},{status:503,headers:{"Cache-Control":"no-store"}});
    return NextResponse.json(
      {
        ok: result.ok,
        ...(bundleWire?{bundleWire}:{bundle: result.bundle}),
        masterBundleVersion: result.masterBundleVersion,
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
    const auth = await requireCurrentStaffSessionForRequest(req, {
      dailyOps: loadStoreOpsState().dailyOps,
      requireUploadAccess: true,
    });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, error: auth.error },
        { status: auth.statusCode, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      bundle?: Record<string, unknown> | null;
      bundleWire?: unknown;
      expectedMasterBundleVersion?:number;
      operationalPatch?:unknown;
    };
    let bundle=body?.bundle||null;
    if(body?.bundleWire!==undefined){try{if(Buffer.byteLength(JSON.stringify(body.bundleWire),"utf8")>MASTER_WIRE_LIMIT)throw Error("Master terlalu besar.");bundle=decodeMasterWire(body.bundleWire);}catch{return NextResponse.json({ok:false,error:"Format atau ukuran master tidak valid."},{status:400,headers:{"Cache-Control":"no-store"}});}}
    if(body.operationalPatch!==undefined){
      if(body.bundle||body.bundleWire!==undefined)return NextResponse.json({ok:false,error:"Pilih satu jenis upload."},{status:400});
      const prior=await loadMasterBundleServerAsync();
      if(!prior.ok||prior.storageBackend!=="apps_script"||!prior.bundle)return NextResponse.json({ok:false,error:"Master bersama belum terverifikasi."},{status:503});
      if(prior.masterBundleVersion!==body.expectedMasterBundleVersion)return NextResponse.json({ok:false,error:"Master berubah sejak preview. Cek ulang file sebelum simpan."},{status:409});
      try{bundle=mergeOperationalMasterUpload(prior.bundle,body.operationalPatch);}catch(err){return NextResponse.json({ok:false,error:err instanceof Error?err.message:"Format upload tidak valid."},{status:400});}
    }
    const result = await saveMasterBundleServerAsync(bundle,body.expectedMasterBundleVersion,{uploadOnly:body.operationalPatch!==undefined||auth.user.role!=="SPV"});
    const syncErr = result.syncError || result.lastSyncError;
    return NextResponse.json(
      {
        ok: result.ok,
        state: result.state,
        syncPending: result.syncPending,
        masterBundleVersion: result.masterBundleVersion,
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
