import { NextResponse } from "next/server";
import { lookupStaffByNik, normalizeNik } from "@/lib/staffAuth";
import {
  buildSessionSetCookieHeader,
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

    stage = "load_directory";
    let directory = await loadServerStaffDirectory(false);
    let lookup = lookupStaffByNik(normalizedNik, directory);

    if (!lookup.found) {
      directory = await loadServerStaffDirectory(true);
      lookup = lookupStaffByNik(normalizedNik, directory);
    }

    if (!lookup.found) {
      return NextResponse.json(
        {
          ok: false,
          error: `NIK ${normalizedNik} tidak terdaftar sebagai Staff atau SPV toko.`,
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!lookup.active) {
      return NextResponse.json(
        {
          ok: false,
          error: `Akun ${lookup.entry.name} (${lookup.entry.nik}) berstatus non-aktif. Hubungi SPV toko.`,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    stage = "verify_passcode";
    const passcodeValid = await verifyStorePasscodeAsync(password);
    if (!passcodeValid) {
      return NextResponse.json(
        {
          ok: false,
          error: "Password tidak sesuai. Periksa kembali password akses Anda.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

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
