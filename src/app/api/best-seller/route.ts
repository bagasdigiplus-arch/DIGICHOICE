import { NextResponse } from "next/server";
import { requireCurrentStaffSessionForRequest } from "@/lib/serverStaffAuth";
import { loadStoreOpsState } from "@/lib/serverStoreOps";
import { parseVerifiedAccessoryBrandRows } from "@/lib/produkFokus";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
let cached:{entries:string[];expires:number}|null=null;
let pending:Promise<string[]|null>|null=null;
async function readBrands():Promise<string[]|null>{
  try {
    const url=new URL(process.env.GOOGLE_APPS_SCRIPT_URL||"");
    const secret=process.env.GOOGLE_APPS_SCRIPT_SECRET;
    if(!secret||url.hostname!=="script.google.com"||url.protocol!=="https:"||!url.pathname.endsWith("/exec"))return null;
    const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"getCatalogRows",key:"PRODUK_FOKUS",secret}),cache:"no-store",signal:AbortSignal.timeout(10000)});
    const data=await res.json();
    return res.ok&&data.ok?parseVerifiedAccessoryBrandRows(data.rows):null;
  }catch{return null;}
}
export async function GET(req:Request){
  const auth=await requireCurrentStaffSessionForRequest(req,{dailyOps:loadStoreOpsState().dailyOps,checkOrigin:false});
  if(!auth.ok)return reply({ok:false},auth.statusCode);
  // Preview does not reach the production workbook. The UI uses its audited snapshot.
  if(process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT!=="production")return reply({ok:false},503);
  if(cached&&Date.now()<cached.expires)return reply({ok:true,entries:cached.entries});
  if(!pending)pending=readBrands().finally(()=>{pending=null;});
  const entries=await pending;
  if(entries===null)return reply({ok:false},503);
  cached={entries,expires:Date.now()+5*60_000};
  return reply({ok:true,entries});
}
