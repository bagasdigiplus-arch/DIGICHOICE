import crypto from "node:crypto";
import {inspectRawPricelist,buildRawDerivedBundle,type RawMode} from "./rawPricelist";
import {blockedCatalogSku} from "./catalogQuarantine";
import {normalizeMasterBundle} from "./dataNormalizer";
import {MASTER_CACHE_SCHEMA_VERSION} from "./masterStorage";
import {encodeMasterWire,MASTER_WIRE_LIMIT} from "./masterWire";
import {executeStoreOpsActionAsync,loadMasterBundleServerAsync,requestRawCatalogBackend} from "./serverStoreOps";
const ORIGINAL="1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4";
export type RawUploadReply={status:number;body:Record<string,unknown>};
const bad=(message:string,status=409)=>({status,body:{ok:false,error:message}});
export async function handleRawCatalogUpload(input:{mode:RawMode;file:File;action:"preview"|"commit";token:string;ackHeld:boolean;releaseQuarantine:boolean}):Promise<RawUploadReply>{
 const {mode,file,action}=input;
 if(input.releaseQuarantine)return bad("Aktivasi kembali SKU karantina bukan bagian dari replace RAW.");
 const previewEnvironment=process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT==="preview";
 const expectedCatalogId=process.env.DIGICHOICE_RAW_CATALOG_ID||(previewEnvironment?process.env.NEXT_PUBLIC_SPREADSHEET_ID:ORIGINAL);
 if(!expectedCatalogId||(previewEnvironment&&(expectedCatalogId===ORIGINAL||process.env.DIGICHOICE_PREVIEW_ISOLATED!=="1"||process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED!=="1")))return bad("RAW production tidak dapat diakses dari preview.",403);
 const bytes=await file.arrayBuffer();const plan=inspectRawPricelist(file.name,bytes,mode);
 const fileSha=crypto.createHash("sha256").update(Buffer.from(bytes)).digest("hex");
 const common={mode,expectedCatalogId,fileSha};
 const status=await requestRawCatalogBackend({...common,action:"rawCatalogStatus"},40_000);
 if(!status.ok||status.rawCatalogProtocol!==1)return bad(status.code==="UNSUPPORTED_ACTION"?"Apps Script Revisi RAW belum aktif. Tidak ada perubahan data.":status.error||"Master Database RAW belum terverifikasi.",503);
 const master=await loadMasterBundleServerAsync();
 if(!master.ok||master.storageBackend!=="apps_script"||!master.bundle||!master.masterBundleVersion)return bad("Snapshot website belum terverifikasi. RAW tidak diubah.",503);
 const currentQuarantine=normalizeMasterBundle(master.bundle).catalogQuarantine;
 const priorHeld=plan.eligible.filter(e=>blockedCatalogSku(currentQuarantine,e.sku));
 for(const e of priorHeld)plan.held.push({sku:e.sku,row:e.row,sheet:plan.sourceSheet,reason:"Karantina sebelumnya masih aktif."});
 plan.eligible=plan.eligible.filter(e=>!blockedCatalogSku(currentQuarantine,e.sku));
 if(!plan.eligible.length)return bad("Semua SKU perlu verifikasi. RAW lama dipertahankan.");
 const version=Number(status.masterBundleVersion);
 // With an ambiguous finished pointer, same-file retry resumes the journal.
 if(version!==master.masterBundleVersion&&!status.pending)return bad("Master berubah sejak pemeriksaan.");
 const digest=crypto.createHash("sha256").update(JSON.stringify({mode,expectedCatalogId,fileSha,rawSha:status.rawSha,version,eligible:plan.eligible,held:plan.held})).digest("hex");
 const token=status.pending?String(status.token||""):digest;
 const p={token,kind:"catalog",sections:[mode],changed:plan.eligible.length,unchanged:0,changes:plan.eligible.slice(0,100).map(e=>({section:mode,sku:e.sku,name:e.name,before:"RAW sheet lama akan diganti",after:"Harga RAW Rp"+e.active+"; diverifikasi melalui Master"})),warnings:[...plan.ignoredSheets.length?["Hanya sheet pertama dipakai; "+plan.ignoredSheets.length+" sheet berikutnya diabaikan."]:[],"RAW tab lama akan diganti sepenuhnya, termasuk baris sisa. Formula Master tidak ditimpa.",...(plan.layoutAdjusted?["Format VAS 12 kolom diselaraskan dengan dua kolom kosong C/E agar formula Master tetap cocok; tidak ada nilai yang dikarang."]:[])],heldCount:plan.held.length,held:plan.held,masterVersion:version,sourceSheet:plan.sourceSheet,targetSheet:plan.targetSheet,derivedSheet:plan.derivedSheet,rawRows:plan.rowCount,rawColumns:plan.colCount,ignoredSheets:plan.ignoredSheets,rawReplacement:true};
 if(action==="preview")return {status:200,body:{ok:true,preview:p}};
 if(input.token!==token||!token)return bad("Preview/file berubah. Cek ulang sebelum menimpa.");
 if(plan.held.length&&!input.ackHeld)return bad("Konfirmasi SKU yang bermasalah tidak akan ditawarkan oleh website.");
 let staged:Awaited<ReturnType<typeof requestRawCatalogBackend>>|undefined;
 let built:ReturnType<typeof buildRawDerivedBundle>|undefined;
 // A short second read allows Google Sheets' array formulas time to recalculate.
 for(let attempt=0;attempt<2;attempt++){
  staged=await requestRawCatalogBackend({...common,action:"rawCatalogBegin",token,expectedMasterBundleVersion:version,expectedRawSha:status.rawSha,values:plan.values},100_000);
  if(!staged.ok)return bad(staged.error||"Status RAW belum terkonfirmasi. Muat ulang dan cek file yang sama.",503);
  if(staged.alreadyCommitted){const notified=await executeStoreOpsActionAsync({action:"NOTIFY_MASTER_UPDATE"});return {status:200,body:{ok:true,preview:p,message:notified.ok?"RAW dan Master website sudah tersimpan.":"RAW dan Master sudah tersimpan; refresh untuk memuat versi terbaru."}};}
  if(!Array.isArray(staged.derivedRows)||!staged.derivedSha)return bad("Master turunan belum tersedia. Cek dengan file yang sama.",503);
  try{built=buildRawDerivedBundle(mode,staged.derivedRows,plan,master.bundle);break;}
  catch(err){if(attempt===0){await new Promise(resolve=>setTimeout(resolve,1250));continue;}
   const rollback=await requestRawCatalogBackend({...common,action:"rawCatalogRollback",token},65_000);
   return bad((err instanceof Error?err.message:"Validasi Master gagal.")+(rollback.ok?" RAW lama telah dipulihkan.":" Status RAW masih perlu diperiksa; jangan upload file berbeda."),409);
  }
 }
 if(!built||!staged)return bad("Master belum terkonfirmasi.",503);
 const normalized=normalizeMasterBundle(built.bundle);
 const raw=JSON.stringify({schemaVersion:MASTER_CACHE_SCHEMA_VERSION,...normalized});
 if(!normalized.devices.length||!normalized.accessories.length||raw.length>6_000_000||Buffer.byteLength(JSON.stringify(encodeMasterWire(normalized)),"utf8")>MASTER_WIRE_LIMIT-100_000){
  const rollback=await requestRawCatalogBackend({...common,action:"rawCatalogRollback",token},65_000);
  return bad("Snapshot Master tidak lengkap/terlalu besar."+(rollback.ok?" RAW lama dipulihkan.":" RAW tertunda; periksa kembali."));
 }
 const sha=crypto.createHash("sha256").update(raw,"utf8").digest("hex");
 const finished=await requestRawCatalogBackend({...common,action:"rawCatalogFinalize",token,derivedSha:staged.derivedSha,masterBundleJson:raw},100_000);
 if(!finished.ok||finished.masterBundleSha!==sha)return bad(finished.error||"RAW ditulis tetapi publikasi Master belum terkonfirmasi; coba cek file yang sama.",503);
 const confirmed=await loadMasterBundleServerAsync();
 if(!confirmed.ok||confirmed.masterBundleVersion!==finished.masterBundleVersion)return bad("RAW ditulis; snapshot Master belum terkonfirmasi. Jangan upload file berbeda.",503);
 const notified=await executeStoreOpsActionAsync({action:"NOTIFY_MASTER_UPDATE"});
 return {status:200,body:{ok:true,preview:p,masterVersion:confirmed.masterBundleVersion,message:`RAW ${plan.targetSheet} diganti; website menggunakan hasil ${plan.derivedSheet}. ${built.published} SKU valid, ${built.held} ditahan.${notified.ok?"":" Muat ulang website untuk melihat master terbaru."}`}};
}
