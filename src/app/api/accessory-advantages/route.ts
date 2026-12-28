import { NextResponse } from "next/server";
import { requireCurrentStaffSessionForRequest } from "@/lib/serverStaffAuth";
import { loadStoreOpsState } from "@/lib/serverStoreOps";
import { validateAdvantageRows } from "@/lib/accessoryAdvantages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "no-store" },
});
export async function GET(req: Request) {
  const auth = await requireCurrentStaffSessionForRequest(req, {
    dailyOps: loadStoreOpsState().dailyOps, checkOrigin: false,
  });
  if (!auth.ok) return reply({ok: false}, auth.statusCode);
  // Never read the real workbook from an isolated preview deployment.
  if (process.env.NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT !== "production")
    return reply({ok: false}, 503);
  try {
    const url = new URL(process.env.GOOGLE_APPS_SCRIPT_URL || "");
    const secret = process.env.GOOGLE_APPS_SCRIPT_SECRET;
    if (!secret || url.hostname !== "script.google.com" || url.protocol !== "https:" || !url.pathname.endsWith("/exec"))
      return reply({ok: false}, 503);
    const res = await fetch(url, {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({action: "getAccessoryAdvantages", secret}),
      cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    const body = await res.json();
    const rows = res.ok && body.ok ? validateAdvantageRows(body.rows) : null;
    if (!rows) return reply({ok: false}, 503);
    return reply({ok: true, rows});
  } catch { return reply({ok: false}, 503); }
}
