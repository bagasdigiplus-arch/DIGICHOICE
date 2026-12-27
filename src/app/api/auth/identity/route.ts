import { NextResponse } from "next/server";
import { isValidNikFormat, lookupStaffByNik, normalizeNik } from "@/lib/staffAuth";
import { assertProductionAuthConfigured, IDENTITY_COOKIE_NAME, isSameOriginHeaders, loadServerStaffDirectory, matchesRememberedIdentity, parseCookieHeader, verifyStorePasscodeAsync } from "@/lib/serverStaffAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply=(identity: {name:string;role:string}|null, remembered=false) => NextResponse.json({identity,remembered}, {headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});

// No anonymous roster, prefix search, account-existence oracle, or session creation.
export async function POST(req: Request) {
  try {
    assertProductionAuthConfigured();
    if (req.headers.get("sec-fetch-site")==="cross-site" || !isSameOriginHeaders({origin:req.headers.get("origin"),host:req.headers.get("host"),xForwardedHost:req.headers.get("x-forwarded-host")})) return reply(null);
    if(process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT==="preview" && !(process.env.DIGICHOICE_PREVIEW_ISOLATED==="1" && process.env.NEXT_PUBLIC_DIGICHOICE_QA_ISOLATED==="1")) return reply(null);
    const body=await req.json().catch(()=>null);
    if(!body || typeof body.nik!=="string" || body.nik.length>32) return reply(null);
    const nik=normalizeNik(body.nik);
    if(!isValidNikFormat(nik))return reply(null);
    const trusted=matchesRememberedIdentity(parseCookieHeader(req.headers.get("cookie"))[IDENTITY_COOKIE_NAME],nik);
    if(!trusted && !await verifyStorePasscodeAsync(body.password))return reply(null);
    const lookup=lookupStaffByNik(nik,await loadServerStaffDirectory(false));
    return lookup.found && lookup.active ? reply({name:lookup.entry.name,role:lookup.entry.role},trusted) : reply(null);
  } catch {return reply(null);}
}
