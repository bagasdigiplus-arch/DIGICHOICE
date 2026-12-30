import crypto from "node:crypto";
import {inspectRawPricelist,buildRawDerivedBundle,type RawMode} from "./rawPricelist";
import {blockedCatalogSku} from "./catalogQuarantine";
import {normalizeMasterBundle} from "./dataNormalizer";
import {MASTER_CACHE_SCHEMA_VERSION} from "./masterStorage";
import {encodeMasterWire,MASTER_WIRE_LIMIT} from "./masterWire";
import {executeStoreOpsActionAsync,loadMasterBundleServerAsync,requestRawCatalogBackend} from "./serverStoreOps";
const ORIGINAL="1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4";
export type RawUploadReply={status:number;body:Record<string,unknown>};
export type RawBackendReply=Awaited<ReturnType<typeof requestRawCatalogBackend>>&{phase?:string;derivedStableReadCount?:number};
const bad=(message:string,status=409,code?:string)=>({status,body:{ok:false,error:message,...(code?{code}:{})}});
const pending=(message:string,preview?:Record<string,unknown>)=>({status:202,body:{ok:false,pending:true,code:"RAW_CONFIRMATION_PENDING",error:message,...(preview?{preview}:{})}});
const digestOf=(value:unknown)=>crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const RAW_UPLOAD_BUDGET_MS=135_000;
export const RAW_NEXT_STAGE_MIN_MS=35_000;
// Leave ample margin below /api/shared-upload's hard 300s limit (and callers'
// own shorter deadline). No timed-out mutating step is retried automatically.
// Dependency injection lets tests exercise the exact handler independently of
// Apps Script/real workbooks, including lost replies and short budgets.
type RawDeps={
  request:(payload:Record<string,unknown>,timeoutMs:number)=>Promise<RawBackendReply>;
  loadMaster:typeof loadMasterBundleServerAsync;
  notify:()=>ReturnType<typeof executeStoreOpsActionAsync>;
  now:()=>number;
};
const defaults:RawDeps={request:requestRawCatalogBackend,loadMaster:loadMasterBundleServerAsync,notify:()=>executeStoreOpsActionAsync({action:"NOTIFY_MASTER_UPDATE"}),now:Date.now};
type Input={mode:RawMode;file:File;action:"preview"|"commit";token:string;ackHeld:boolean;releaseQuarantine:boolean};
export async function handleRawCatalogUpload(input:Input,deps:RawDeps=defaults):Promise<RawUploadReply>{
 const {mode,file,action}=input;
 const deadline=deps.now()+RAW_UPLOAD_BUDGET_MS;
 const remaining=()=>Math.max(0,deadline-deps.now());
 const request=async(payload:Record<string,unknown>,cap:number):Promise<RawBackendReply>=>{
  const timeout=Math.min(cap,remaining());
  if(timeout<1_000)return {ok:false,code:"RAW_TIME_BUDGET",error:"Waktu pemeriksaan habis."};
  return deps.request(payload,timeout);
 };
 if(input.releaseQuarantine)return bad("Aktivasi kembali SKU karantina bukan bagian dari replace RAW.");
 const previewEnvironment=process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT==="preview";
 const expectedCatalogId=process.env.DIGICHOICE_RAW_CATALOG_ID||(previewEnvironment?process.env.NEXT_PUBLIC_SPREADSHEET_ID:ORIGINAL);
 if(!expectedCatalogId||(previewEnvironment&&(expectedCatalogId===ORIGINAL||process.env.DIGICHOICE_PREVIEW_ISOLATED!=="1"||process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED!=="1")))return bad("RAW production tidak dapat diakses dari preview.",403);
 const bytes=await file.arrayBuffer();const plan=inspectRawPricelist(file.name,bytes,mode);
 const fileSha=crypto.createHash("sha256").update(Buffer.from(bytes)).digest("hex");
 const common={mode,expectedCatalogId,fileSha};
 // A large real RAW workbook took 44 seconds in Google despite a 40s cap.
 // Read-only checks can safely use the extra time without holding the write lock.
 const [status,master]=await Promise.all([
    request({...common,action:"rawCatalogStatus"},75_000),
    deps.loadMaster(),
 ]);
 if(!status.ok){
  if(status.code==="RAW_TRANSACTION_PENDING"||status.code==="RAW_EXTERNAL_CHANGE")return bad(status.error||"Unggahan RAW lain masih tertunda.",409,status.code);
  return action==="commit"?pending("Status RAW belum terkonfirmasi. Pilih file yang sama dan cek hasil sebelum menyimpan ulang."):
    bad(status.code==="RAW_STATUS_CHANGED"?"Master sedang diperbarui. Cek perubahan lagi; data belum diubah.":status.code==="RAW_BACKEND_TIMEOUT"?"Google Sheets belum selesai membaca RAW. Belum ada penulisan; cek perubahan lagi.":status.error||"Master Database RAW belum terverifikasi.",503,status.code);
 }
 if(status.rawCatalogProtocol!==2)return bad("Backend RAW belum mendukung verifikasi hasil terbaru. Data lama dipertahankan; hubungi pengelola.",503,"RAW_BACKEND_PROTOCOL");
 if(!Number.isSafeInteger(status.masterBundleVersion)||Number(status.masterBundleVersion)<1||!status.rawSha)return bad("Versi Master RAW belum terverifikasi.",503);
 const version=Number(status.masterBundleVersion);
 if(!master.ok||master.storageBackend!=="apps_script"||!master.bundle||!master.masterBundleVersion)
  return action==="commit"?pending("Master bersama belum terkonfirmasi. Pilih file yang sama dan cek hasilnya."):bad("Snapshot website belum terverifikasi. RAW tidak diubah.",503);
 if(status.alreadyCommitted&&(!status.token||!status.masterBundleSha||version!==master.masterBundleVersion))
  return pending("Versi Master berubah saat verifikasi hasil. Cek ulang file yang sama.");
 const currentQuarantine=normalizeMasterBundle(master.bundle).catalogQuarantine;
 const priorHeld=plan.eligible.filter(e=>blockedCatalogSku(currentQuarantine,e.sku));
 for(const e of priorHeld)plan.held.push({sku:e.sku,row:e.sourceRow??e.row,sheet:e.sourceSheet??plan.sourceSheet,reason:"Karantina sebelumnya masih aktif."});
 plan.eligible=plan.eligible.filter(e=>!blockedCatalogSku(currentQuarantine,e.sku));
 if(!status.alreadyCommitted&&!plan.eligible.length)return bad("Semua SKU perlu verifikasi. RAW lama dipertahankan.");
 // With an ambiguous completed pointer, same-file resume reconciles the journal.
 if(version!==master.masterBundleVersion&&!status.pending)return bad("Master berubah sejak pemeriksaan.");
 const digest=digestOf({mode,expectedCatalogId,fileSha,rawSha:status.rawSha,version,eligible:plan.eligible,held:plan.held});
 const token=status.pending||status.alreadyCommitted?String(status.token||""):digest;
 const p={token,kind:"catalog",sections:[mode],changed:status.alreadyCommitted?0:plan.eligible.length,unchanged:status.alreadyCommitted?plan.eligible.length:0,changes:status.alreadyCommitted?[]:plan.eligible.slice(0,100).map(e=>({section:mode,sku:e.sku,name:e.name,before:"RAW sheet lama akan diganti",after:"Harga RAW Rp"+e.active+"; diverifikasi melalui Master"})),warnings:[...plan.ignoredSheets.length?[mode==="ACCESSORIES"?"Sheet kosong/non-ACC yang diabaikan: "+plan.ignoredSheets.join(", "):"Hanya sheet pertama dipakai; "+plan.ignoredSheets.length+" sheet berikutnya diabaikan."]:[],status.alreadyCommitted?"File yang sama sudah tersimpan dan terverifikasi; tidak ada penulisan ulang.":"RAW tab lama akan diganti sepenuhnya, termasuk baris sisa. Formula Master tidak ditimpa.",...(plan.duplicateRows?[`${plan.duplicateRows} SKU duplikat identik antar-sheet digabung satu kali.`]:[]),...(status.pending?["Upload sebelumnya masih diproses. Lanjutkan hanya dari file dan kategori yang sama."]:[]),...(plan.layoutAdjusted?["Format VAS 12 kolom diselaraskan dengan dua kolom kosong C/E agar formula Master tetap cocok; tidak ada nilai yang dikarang."]:[])],heldCount:plan.held.length,held:plan.held,masterVersion:version,sourceSheet:plan.sourceSheet,sourceSheets:plan.sourceSheets,duplicateRows:plan.duplicateRows,targetSheet:plan.targetSheet,derivedSheet:plan.derivedSheet,rawRows:plan.rowCount,rawColumns:plan.colCount,ignoredSheets:plan.ignoredSheets,rawReplacement:true,pending:!!status.pending,alreadyCommitted:!!status.alreadyCommitted};
 if(action==="preview")return {status:200,body:{ok:true,preview:p}};
 if(!token||input.token!==token)return bad("Preview/file berubah. Cek ulang sebelum menimpa.");
 if(status.alreadyCommitted)return {status:200,body:{ok:true,unchanged:true,alreadyCommitted:true,preview:p,masterVersion:version,message:"RAW dan Master website sudah terverifikasi. Tidak ada penulisan ulang."}};
 if(plan.held.length&&!input.ackHeld)return bad("Konfirmasi SKU yang bermasalah tidak akan ditawarkan oleh website.");
 if(remaining()<RAW_NEXT_STAGE_MIN_MS)return pending("Waktu pemeriksaan hampir habis. Pilih file yang sama untuk melanjutkan; tidak ada penulisan baru.",p);
 // Begin is exact-token resumable, but only once per request. A lost reply must
 // be reconciled through rawCatalogStatus on a new, explicitly initiated check.
 const staged=await request({...common,action:"rawCatalogBegin",token,expectedMasterBundleVersion:version,expectedRawSha:status.rawSha,values:plan.values},90_000);
 if(!staged.ok)return pending("Status penggantian RAW belum terkonfirmasi. Pilih file yang sama dan cek hasilnya sebelum melanjutkan.",p);
 if(staged.alreadyCommitted){
  if(!staged.masterBundleSha||!staged.masterBundleVersion)return pending("Master telah dipublikasikan tetapi receipt belum lengkap. Cek file yang sama.",p);
  const confirmed=await deps.loadMaster();
  if(!confirmed.ok||confirmed.masterBundleVersion!==staged.masterBundleVersion)
   return pending("Master telah dipublikasikan, verifikasi pembacaan belum selesai. Cek file yang sama.",p);
  return {status:200,body:{ok:true,unchanged:true,alreadyCommitted:true,preview:p,masterVersion:confirmed.masterBundleVersion,message:"RAW dan Master sudah tersimpan dan terverifikasi. Muat ulang website untuk memuat versi terbaru."}};
 }
 if(!Array.isArray(staged.derivedRows)||!staged.derivedSha)return pending("RAW mungkin sudah tersimpan; formula Master belum tersedia. Pilih file yang sama untuk cek hasil.",p);
 let built:ReturnType<typeof buildRawDerivedBundle>;
 try{built=buildRawDerivedBundle(mode,staged.derivedRows,plan,master.bundle);}
 catch(err){
  if(Number(staged.derivedStableReadCount||0)<2||remaining()<RAW_NEXT_STAGE_MIN_MS)
   return pending("RAW tersimpan; formula Master masih menunggu hasil valid. Cek kembali file yang sama beberapa saat lagi.",p);
  const rollback=await request({...common,action:"rawCatalogRollback",token},65_000);
  return rollback.ok?bad((err instanceof Error?err.message:"Validasi Master gagal.")+" RAW lama telah dipulihkan."):
    pending("Status pemulihan RAW belum terkonfirmasi. Jangan upload file berbeda; cek file yang sama.",p);
 }
 const normalized=normalizeMasterBundle(built.bundle);
 const raw=JSON.stringify({schemaVersion:MASTER_CACHE_SCHEMA_VERSION,...normalized});
 if(!normalized.devices.length||!normalized.accessories.length||raw.length>6_000_000||Buffer.byteLength(JSON.stringify(encodeMasterWire(normalized)),"utf8")>MASTER_WIRE_LIMIT-100_000){
  if(remaining()<RAW_NEXT_STAGE_MIN_MS)return pending("Snapshot Master terlalu besar/tidak lengkap; pemulihan menunggu pengecekan file yang sama.",p);
  const rollback=await request({...common,action:"rawCatalogRollback",token},65_000);
  return rollback.ok?bad("Snapshot Master tidak lengkap/terlalu besar. RAW lama dipulihkan."):
    pending("Snapshot Master terlalu besar/tidak lengkap. Status pemulihan belum terkonfirmasi; cek file yang sama.",p);
 }
 if(remaining()<RAW_NEXT_STAGE_MIN_MS)return pending("RAW sudah tersimpan; publikasi Master menunggu waktu proses berikutnya. Pilih file dan kategori yang sama untuk menyelesaikan.",p);
 const sha=crypto.createHash("sha256").update(raw,"utf8").digest("hex");
 const finished=await request({...common,action:"rawCatalogFinalize",token,derivedSha:staged.derivedSha,masterBundleJson:raw},90_000);
 if(!finished.ok||finished.masterBundleSha!==sha)return pending("Status publikasi Master belum terkonfirmasi. Cek file yang sama, jangan kirim file berbeda.",p);
 // Receipt is written only after the script validates RAW/derived and private
 // master SHA. A separate fresh GET still verifies the readable website master.
 if(remaining()<10_000)return pending("Master telah dipublikasikan; pembacaan akhir belum terkonfirmasi. Cek file yang sama.",p);
 const confirmed=await deps.loadMaster();
 if(!confirmed.ok||confirmed.masterBundleVersion!==finished.masterBundleVersion)return pending("RAW ditulis; snapshot Master belum terkonfirmasi. Jangan upload file berbeda.",p);
 // Notify once when this request actually publishes. Recovering a receipt is
 // read-only; a refresh always rebuilds from the private master pointer.
 const notified=remaining()>=RAW_NEXT_STAGE_MIN_MS?await deps.notify():null;
 return {status:200,body:{ok:true,preview:p,masterVersion:confirmed.masterBundleVersion,message:`RAW ${plan.targetSheet} diganti; website menggunakan hasil ${plan.derivedSheet}. ${built.published} SKU valid, ${built.held} ditahan.${notified?.ok?"":" Muat ulang website untuk melihat master terbaru."}`}};
}
