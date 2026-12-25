import { NextResponse } from "next/server";
import { requireStaffSessionForRequest } from "@/lib/serverStaffAuth";
import {
  getStoreOpsHealthAsync,
  loadStoreOpsState,
} from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = requireStaffSessionForRequest(req, {
    dailyOps: loadStoreOpsState().dailyOps,
    requiredRole: "SPV",
    checkOrigin: false,
  });

  if (!auth.ok) {
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const health = await getStoreOpsHealthAsync();
  const { statusCode, ...payload } = health;
  return NextResponse.json(payload, {
    status: statusCode,
    headers: { "Cache-Control": "no-store" },
  });
}
