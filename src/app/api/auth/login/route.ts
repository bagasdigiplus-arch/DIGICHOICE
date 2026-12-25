import { NextResponse } from "next/server";
import { lookupStaffByNik, normalizeNik } from "@/lib/staffAuth";
import {
  assertProductionAuthConfigured,
  buildSessionSetCookieHeader,
  isSameOriginHeaders,
  createSignedSessionToken,
  loadServerStaffDirectory,
  verifyStorePasscodeAsync,
} from "@/lib/serverStaffAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LoginStage =
  | "parse_body"
  | "load_directory"
  | "verify_passcode"
  | "create_token"
  | "set_cookie";

function mapStageToErrorCode(stage: LoginStage, err: unknown): string {
  const errCode =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code || "")
      : "";
  if (errCode === "AUTH_CRYPTO_ERROR" || errCode === "AUTH_CONFIG_MISSING") {
    return errCode;
  }

  switch (stage) {
    case "load_directory":
      return "AUTH_DIRECTORY_ERROR";
    case "verify_passcode":
      return "AUTH_VERIFY_ERROR";
    case "create_token":
      return "AUTH_TOKEN_ERROR";
    case "set_cookie":
      return "AUTH_COOKIE_ERROR";
    default:
      return "AUTH_INTERNAL_ERROR";
  }
}

export async function POST(req: Request) {
  let stage: LoginStage = "parse_body";

  try {
    assertProductionAuthConfigured();
    if (!isSameOriginHeaders({origin:req.headers.get("origin"),host:req.headers.get("host"),xForwardedHost:req.headers.get("x-forwarded-host")})) {
      return NextResponse.json({ok:false, error:"Origin request tidak valid."},{status:403,headers:{"Cache-Control":"no-store"}});
    }
    stage = "parse_body";
    const body = (await req.json().catch(() => null)) as {
      nik?: unknown;
      password?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { ok: false, error: "Format permintaan login tidak valid." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rawNik =
      typeof body.nik === "string" || typeof body.nik === "number"
        ? String(body.nik)
        : "";
    const password = typeof body.password === "string" ? body.password : "";
    const normalizedNik = normalizeNik(rawNik);

    if (!normalizedNik) {
      return NextResponse.json(
        { ok: false, error: "Masukkan NIK Staff atau SPV Anda." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!password.trim()) {
      return NextResponse.json(
        { ok: false, error: "Masukkan password akses toko." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Verify a bounded credential before looking up an identity. All invalid
    // login combinations get the same message and status.
    stage = "verify_passcode";
    const passcodeValid = await verifyStorePasscodeAsync(password);
    const invalid = () => NextResponse.json(
      { ok: false, error: "NIK atau password tidak sesuai. Hubungi SPV bila akses bermasalah." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
    if (!passcodeValid) return invalid();
    stage = "load_directory";
    const directory = await loadServerStaffDirectory(false);
    const lookup = lookupStaffByNik(normalizedNik, directory);
    if (!lookup.found || !lookup.active) return invalid();

    stage = "create_token";
    const now = new Date();
    const { token, user } = createSignedSessionToken(lookup.entry, now);

    const res = NextResponse.json(
      { ok: true, authenticated: true, user },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );

    stage = "set_cookie";
    const setCookieHeader = buildSessionSetCookieHeader(
      req,
      token,
      user.expiresAt,
      now
    );
    res.headers.set("Set-Cookie", setCookieHeader);
    return res;
  } catch (err) {
    const code = mapStageToErrorCode(stage, err);
    const errObj = err as { name?: unknown; message?: unknown } | null;
    console.error("[api/auth/login] Error:", {
      stage,
      code,
      name: typeof errObj?.name === "string" ? errObj.name : "Error",
      message:
        typeof errObj?.message === "string"
          ? errObj.message
          : "Unknown authentication error",
    });
    return NextResponse.json(
      {
        ok: false,
        error:
          code === "AUTH_CONFIG_MISSING"
            ? "Konfigurasi autentikasi server belum lengkap (STORE_STAFF_PASSCODE / AUTH_SESSION_SECRET). Hubungi admin/SPV."
            : "Terjadi kendala saat memproses login.",
        code,
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
