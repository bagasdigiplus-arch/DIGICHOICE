import { NextResponse } from "next/server";
import { requireCurrentStaffSessionForRequest } from "@/lib/serverStaffAuth";
import { loadStoreOpsState } from "@/lib/serverStoreOps";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const keys=new Set(["PRICE_LIST_APPLE_DEVICE","PRICE_LIST_ACCESSORIES","PRICE_LIST_QOALA","MASTER_DEVICES","COMPARISON_MATRIX","MASTER_ACCESSORIES","ESSENTIAL_BUNDLES","PROTEKSI_QOALA","PROMO_CC_BNPL","TRADEIN_LAKU6","SIMULASI_ETP_TESTER","MASTER_PROMO_ACC","MASTER_VAS","PRODUK_FOKUS","LEGACY_APPLE_DEVICES"]);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){
 const auth=await requireCurrentStaffSessionForRequest(req,{dailyOps:loadStoreOpsState().dailyOps,requiredRole:"SPV",checkOrigin:false});
 if(!auth.ok)return reply({ok:false,code:auth.code},auth.statusCode);
 const key=new URL(req.url).searchParams.get("key")||"";
 if(!keys.has(key))return reply({ok:false,code:"FORBIDDEN_TAB"},400);
 try{
  const url=new URL(process.env.GOOGLE_APPS_SCRIPT_URL||"");
  const secret=process.env.GOOGLE_APPS_SCRIPT_SECRET;
  if(!secret||url.hostname!=="script.google.com"||url.protocol!=="https:"||!url.pathname.endsWith("/exec"))return reply({ok:false,code:"BACKEND_REQUIRED"},503);
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"getCatalogRows",key,secret}),cache:"no-store",signal:AbortSignal.timeout(20000)});
  const data=await res.json();
  if(!res.ok||!data.ok||!Array.isArray(data.rows))return reply({ok:false,code:"CATALOG_UNAVAILABLE"},503);
  return reply({ok:true,rows:data.rows});
 }catch{return reply({ok:false,code:"CATALOG_UNAVAILABLE"},503);}
}
