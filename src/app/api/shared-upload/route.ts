import crypto from "node:crypto";
import {normalizeCatalogQuarantine} from "@/lib/catalogQuarantine";
import {NextResponse} from 'next/server';
import {requireCurrentStaffSessionForRequest} from '@/lib/serverStaffAuth';
import {ensureStoreOpsHydratedDetailedAsync,executeStoreOpsActionAsync,loadMasterBundleServerAsync,loadStoreOpsState,saveMasterBundleServerAsync} from '@/lib/serverStoreOps';
import {planSharedUpload,UPLOAD_MODES,type SharedUploadMode} from '@/lib/sharedUploadPlan';
import {sharedUploadPlanDigest,promoUploadFingerprint} from '@/lib/sharedUploadHash';
import {isRawMode,looksLikeRawFirstSheet} from '@/lib/rawPricelist';
import {handleRawCatalogUpload} from '@/lib/serverRawCatalog';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=300;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function POST(req:Request){
 const auth=await requireCurrentStaffSessionForRequest(req,{dailyOps:loadStoreOpsState().dailyOps,requireUploadAccess:true});
 if(!auth.ok)return reply({ok:false,error:auth.error},auth.statusCode);
 if(process.env.DIGICHOICE_SHARED_MASTER!=='1')return reply({ok:false,error:'Master bersama belum siap. Tidak ada data yang ditulis.'},503);
 // Preview must be separately isolated; public demo is browser-only and cannot access shared stores.
 if(process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT==='preview'&&(process.env.DIGICHOICE_PREVIEW_ISOLATED!=='1'||process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED!=='1'||!process.env.NEXT_PUBLIC_SPREADSHEET_ID||process.env.NEXT_PUBLIC_SPREADSHEET_ID==='1B5_0VwVDyluJpXRc0Q5nLfeT7KHZDFteZ9lth40GMk4'))return reply({ok:false,error:'Gunakan preview simulasi; data toko tidak diakses.'},403);
 try{
  const form=await req.formData(),file=form.get('file'),mode=String(form.get('mode')||'') as SharedUploadMode,action=form.get('action'),token=String(form.get('token')||''),releaseQuarantine=form.get('releaseQuarantine')==='1',partial=form.get('partial')==='1',ackHeld=form.get('ackHeld')==='1';
  if(releaseQuarantine && auth.user.role!=='SPV')return reply({ok:false,error:'Aktivasi ulang SKU karantina khusus SPV.'},403);
  if(!UPLOAD_MODES.includes(mode)||!(file instanceof File)||file.size<1||file.size>4_000_000||!['preview','commit'].includes(String(action)))return reply({ok:false,error:'File atau mode upload tidak valid (maksimal 4 MB).'},400);
  if(isRawMode(mode)){const result=await handleRawCatalogUpload({mode,file,action:action as "preview"|"commit",token,ackHeld,releaseQuarantine});return reply(result.body,result.status);}
  if(mode==="ALL_SHEETS"&&looksLikeRawFirstSheet(await file.arrayBuffer()))return reply({ok:false,error:"File ini RAW pricelist. Pilih Apple Device, Accessories, atau VAS (RAW) agar data RAW yang sesuai mengganti tab Google Sheets."},400);
  const master=await loadMasterBundleServerAsync();if(!master.ok||master.storageBackend!=='apps_script'||!master.bundle||!master.masterBundleVersion)return reply({ok:false,error:'Master bersama belum terverifikasi atau belum diinisialisasi. Data lama dipertahankan.'},503);
  // Promo and catalog require authoritative ops read so this hub cannot publish on an isolated local cache.
  const ops=await ensureStoreOpsHydratedDetailedAsync({forceRemote:true});
  if(!ops.ok||ops.source!=='remote'||ops.remoteVersion<1)return reply({ok:false,error:'Penyimpanan operasional bersama belum terverifikasi.'},503);
  const bytes=await file.arrayBuffer();const plan=planSharedUpload(file.name,bytes,mode,master.bundle,ops.state.activePromos||[],releaseQuarantine,partial),promoHash=promoUploadFingerprint(ops.state.activePromos||[]);
  // The plan digest covers the exact uploaded file's parsed values, complete candidate data, and baseline version. No client-supplied prices are trusted.
  const fileSha=crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');
  const digest=sharedUploadPlanDigest(mode,master.masterBundleVersion,plan.kind==='promo'?promoHash:null,{plan,fileSha,partial,releaseQuarantine});
  const preview={token:digest,kind:plan.kind,sections:plan.sections,changed:plan.changes.length,unchanged:plan.unchanged,changes:plan.changes.slice(0,100),warnings:plan.warnings,heldCount:plan.held?.length||0,held:plan.held||[],releaseCount:plan.releaseEntries?.length||0,masterVersion:master.masterBundleVersion};
  if(action==='preview')return reply({ok:true,preview});
  if(!token||token!==digest)return reply({ok:false,error:'Data berubah sejak preview atau file berbeda. Cek ulang sebelum simpan.'},409);
  if(plan.held?.length&&!ackHeld)return reply({ok:false,error:'Konfirmasi bahwa baris ditahan tidak akan diterapkan.'},409);
  if(!plan.changes.length)return reply({ok:true,unchanged:true,preview,message:'Tidak ada perubahan; versi lama tetap aktif.'});
  if(plan.releaseEntries?.length){if(!releaseQuarantine)return reply({ok:false,error:'Aktivasi ulang belum disetujui.'},409);const q=normalizeCatalogQuarantine(plan.master.catalogQuarantine);if(!q)return reply({ok:false,error:'Manifest karantina tidak valid.'},409);const sourceSha256=fileSha;plan.master.catalogQuarantine={...q,resolved:[...(q.resolved||[]),...plan.releaseEntries.map(x=>({catalog:x.catalog,sku:x.sku,sourceSha256,resolvedAt:new Date().toISOString(),resolvedBy:'SPV'}))]};}
  const result=plan.kind==='catalog'?await saveMasterBundleServerAsync(plan.master,master.masterBundleVersion,{allowQuarantineResolution:releaseQuarantine&&Boolean(plan.releaseEntries?.length)}):await executeStoreOpsActionAsync({action:'UPLOAD_PROMO',activePromos:plan.promos,expectedPromoFingerprint:promoHash});
  if(!result.ok||result.syncError||result.storageBackend!=='apps_script')return reply({ok:false,error:result.error||result.syncError||'Status simpan belum terkonfirmasi. Muat ulang data bersama, jangan ulang secara membabi buta.'},result.statusCode>=400?result.statusCode:503);
  return reply({ok:true,preview,message:'Pembaruan terkonfirmasi di penyimpanan bersama. Perangkat lain akan memuat versi terbaru.',masterRevision:result.state.masterRevision,masterVersion:'masterBundleVersion' in result?result.masterBundleVersion:master.masterBundleVersion});
 }catch(e){return reply({ok:false,error:e instanceof Error?e.message:'Upload gagal diverifikasi. Tidak ada perubahan yang dapat dikonfirmasi.'},422);}
}
