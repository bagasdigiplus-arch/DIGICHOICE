import { NextResponse } from "next/server";
import { getStoreOpsHealthAsync } from "@/lib/serverStoreOps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const health = await getStoreOpsHealthAsync();
  const { statusCode, ...payload } = health;
  return NextResponse.json(payload, {
    status: statusCode,
    headers: { "Cache-Control": "no-store" },
  });
}
