import { NextResponse } from "next/server";
import {
  ALLOWED_PRICE_LIST_TARGET_TABS,
  isAllowedPriceListTargetTab,
} from "@/lib/priceListReplace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

function resolveAppsScriptEndpoint(): {
  configured: boolean;
  url?: string;
  configError?: string;
} {
  const raw = String(
    process.env.APPS_SCRIPT_PRICE_LIST_URL ||
      process.env.GOOGLE_APPS_SCRIPT_URL ||
      process.env.APPS_SCRIPT_WEB_APP_URL ||
      process.env.NEXT_PUBLIC_APPS_SCRIPT_URL ||
      ""
  ).trim();

  if (!raw) {
    return { configured: false };
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") {
      return {
        configured: false,
        configError: "URL Google Apps Script wajib menggunakan protokol HTTPS.",
      };
    }
    if (!ALLOWED_APPS_SCRIPT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return {
        configured: false,
        configError:
          "Host Google Apps Script harus script.google.com atau script.googleusercontent.com.",
      };
    }
    return { configured: true, url: parsed.toString() };
  } catch {
    return {
      configured: false,
      configError: "Format APPS_SCRIPT_PRICE_LIST_URL di server tidak valid.",
    };
  }
}

function isSameOriginIfPresent(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    return originHost === host.toLowerCase();
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const { requireCurrentStaffSessionForRequest } = await import("@/lib/serverStaffAuth");
  const { loadStoreOpsState } = await import("@/lib/serverStoreOps");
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

  const endpoint = resolveAppsScriptEndpoint();
  return NextResponse.json(
    {
      ok: true,
      configured: endpoint.configured,
      ...(endpoint.configError ? { configError: endpoint.configError } : {}),
      allowedTabs: ALLOWED_PRICE_LIST_TARGET_TABS,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  try {
    if (!isSameOriginIfPresent(req)) {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN_ORIGIN", error: "Origin request tidak valid." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { requireCurrentStaffSessionForRequest } = await import("@/lib/serverStaffAuth");
    const { loadStoreOpsState } = await import("@/lib/serverStoreOps");
    const auth = await requireCurrentStaffSessionForRequest(req, {
      dailyOps: loadStoreOpsState().dailyOps,
      requiredRole: "SPV",
      checkOrigin: false,
    });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, error: auth.error },
        { status: auth.statusCode, headers: { "Cache-Control": "no-store" } }
      );
    }
    const verified = { user: auth.user };
    if(process.env.DIGICHOICE_SHARED_MASTER==="1")return NextResponse.json({ok:false,code:"USE_SHARED_UPLOAD_HUB",error:"Upload per-chunk tidak digunakan pada Master bersama. Gunakan Pusat Upload Data untuk preview dan commit atomik."},{status:409,headers:{"Cache-Control":"no-store"}});

    const endpoint = resolveAppsScriptEndpoint();
    if (!endpoint.configured || !endpoint.url) {
      return NextResponse.json(
        {
          ok: false,
          code: "APPS_SCRIPT_NOT_CONFIGURED",
          error:
            endpoint.configError ||
            "URL Google Apps Script Web App (APPS_SCRIPT_PRICE_LIST_URL) belum dikonfigurasi di server (.env / Vercel). Data Google Sheets belum diubah.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { ok: false, code: "INVALID_JSON", error: "Payload request tidak valid." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const sheetName = body.sheetName;
    if (!isAllowedPriceListTargetTab(sheetName)) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_TAB",
          error: `Tab tujuan "${String(sheetName || "")}" tidak diizinkan. Hanya ${ALLOWED_PRICE_LIST_TARGET_TABS.join(", ")} yang dapat di-replace.`,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const mode = body.mode;
    if (mode !== "replace" && mode !== "append_at") {
      return NextResponse.json(
        { ok: false, code: "INVALID_MODE", error: "Mode chunk harus 'replace' atau 'append_at'." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const startRow = Number(body.startRow);
    if (!Number.isInteger(startRow) || startRow < 1 || (mode === "replace" && startRow !== 1)) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_START_ROW",
          error: "Nilai startRow tidak valid untuk batch ini.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rows = Array.isArray(body.rows) ? body.rows : body.values;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_ROWS",
          error: "Jumlah baris per batch harus antara 1 sampai 1.000 baris.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const expectedCols = Array.isArray(rows[0]) ? rows[0].length : 0;
    if (expectedCols <= 0 || expectedCols > 50) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_COLUMNS",
          error: "Jumlah kolom per baris tidak valid.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    for (let i = 0; i < rows.length; i++) {
      if (!Array.isArray(rows[i]) || rows[i].length !== expectedCols) {
        return NextResponse.json(
          {
            ok: false,
            code: "COLUMN_MISMATCH",
            error: `Panjang kolom tidak seragam pada baris chunk ke-${i + 1}.`,
          },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const sharedSecret = String(
      process.env.GOOGLE_APPS_SCRIPT_SECRET || process.env.SYNC_SECRET || ""
    ).trim();
    const upstreamPayload = {
      action: "replacePriceList",
      sheetName,
      mode,
      startRow,
      rows,
      ...(sharedSecret ? { secret: sharedSecret } : {}),
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 55_000);

    let upstreamRes: Response;
    let rawText = "";
    try {
      upstreamRes = await fetch(endpoint.url, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8",
        },
        body: JSON.stringify(upstreamPayload),
        redirect: "follow",
        cache: "no-store",
        signal: controller.signal,
      });
      rawText = await upstreamRes.text();
    } finally {
      clearTimeout(timeoutId);
    }

    if (!upstreamRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: "UPSTREAM_HTTP_ERROR",
          error: `Google Apps Script mengembalikan HTTP ${upstreamRes.status} (${upstreamRes.statusText || "Error"}).`,
        },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const trimmed = rawText.trim();
    if (/^<(!doctype|html|head|body)/i.test(trimmed)) {
      return NextResponse.json(
        {
          ok: false,
          code: "APPS_SCRIPT_HTML_RESPONSE",
          error:
            "Google Apps Script mengembalikan halaman HTML (bukan JSON). Pastikan Web App di-deploy sebagai 'New version' dengan 'Execute as: Me' dan 'Who has access: Anyone'.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: "APPS_SCRIPT_NON_JSON",
          error:
            "Respons dari Google Apps Script bukan JSON valid. Pastikan kode Code.gs sudah diperbarui dan di-redeploy versi terbaru.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!parsed || parsed.ok !== true) {
      const errCode = String(parsed?.code || "APPS_SCRIPT_ERROR");
      const rawError = String(
        parsed?.error ||
          "Google Apps Script gagal menuliskan data ke Master Database."
      );
      const isUnauthorized =
        errCode === "UNAUTHORIZED" ||
        /secret\s+sinkronisasi\s+tidak\s+cocok/i.test(rawError);
      return NextResponse.json(
        {
          ok: false,
          code: errCode,
          error: isUnauthorized
            ? "Secret sinkronisasi tidak cocok (UNAUTHORIZED): samakan GOOGLE_APPS_SCRIPT_SECRET di .env.local / Vercel dengan SYNC_SECRET di Apps Script, atau hapus SYNC_SECRET di Script Properties."
            : rawError,
        },
        { status: isUnauthorized ? 401 : 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        sheetName: parsed.sheetName || sheetName,
        mode: parsed.mode || mode,
        startRow: parsed.startRow || startRow,
        rowsWritten: parsed.rowsWritten ?? rows.length,
        colsWritten: parsed.colsWritten ?? expectedCols,
        chunkIndex: parsed.chunkIndex ?? body.chunkIndex ?? 0,
        totalChunks: parsed.totalChunks ?? body.totalChunks ?? 1,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    return NextResponse.json(
      {
        ok: false,
        code: isTimeout ? "APPS_SCRIPT_TIMEOUT" : "INTERNAL_PROXY_ERROR",
        error: isTimeout
          ? "Timeout menunggu respons Google Apps Script (>55 detik)."
          : err instanceof Error
          ? err.message
          : "Terjadi kesalahan server saat menghubungi Google Apps Script.",
      },
      { status: isTimeout ? 504 : 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
