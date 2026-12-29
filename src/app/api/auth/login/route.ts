import { NextResponse } from "next/server";
import { lookupStaffByNik, normalizeNik } from "@/lib/staffAuth";
import {
  assertProductionAuthConfigured,
  buildSessionSetCookieHeader,
  buildIdentityCookieHeader,
  IDENTITY_COOKIE_NAME,
  matchesRememberedIdentity,
  parseCookieHeader,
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
  if (errCode === "AUTH_CRYPTO_ERROR" || errCode === "AUTH_CONFIG_MISSING" || errCode === "AUTH_DIRECTORY_UNAVAILABLE") {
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
  const nativeForm = (req.headers.get("content-type") || "").toLowerCase().startsWith("application/x-www-form-urlencoded");
  const respond = (data: Record<string, unknown>, status: number, reason = "unavailable") => nativeForm
    ? new NextResponse(null, { status: 303, headers: {
        "Location": data.ok ? "/" : "/?login_error=" + reason,
        "Cache-Control": "no-store",
      }})
    : NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });


  try {
    assertProductionAuthConfigured();
    if (req.headers.get("sec-fetch-site") === "cross-site" || !isSameOriginHeaders({origin:req.headers.get("origin"),host:req.headers.get("host"),xForwardedHost:req.headers.get("x-forwarded-host")})) {
      return NextResponse.json({ok:false, error:"Origin request tidak valid."},{status:403,headers:{"Cache-Control":"no-store"}});
    }
    stage = "parse_body";
    const body = (nativeForm ? await req.formData().then(f => ({nik:f.get("nik"),password:f.get("password"),rememberIdentity:f.has("rememberIdentity") ? f.get("rememberIdentity")==="1" : undefined})).catch(() => null) : await req.json().catch(() => null)) as {
      nik?: unknown;
      password?: unknown;
      rememberIdentity?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return respond({ ok: false, error: "Format permintaan login tidak valid." }, 400, "invalid");
    }

    const rawNik =
      typeof body.nik === "string" || typeof body.nik === "number"
        ? String(body.nik)
        : "";
    const password = typeof body.password === "string" ? body.password : "";
    const normalizedNik = normalizeNik(rawNik);

    if (!normalizedNik) {
      return respond({ ok: false, error: "Masukkan NIK Staff atau SPV Anda." }, 400, "nik");
    }

    if (!password.trim()) {
      return respond({ ok: false, error: "Masukkan password akses toko." }, 400, "password");
    }

    // Verify a bounded credential before looking up an identity. All invalid
    // login combinations get the same message and status.
    stage = "verify_passcode";
    const passcodeValid = await verifyStorePasscodeAsync(password);
    const invalid = () => respond({ ok: false, error: "NIK atau password tidak sesuai. Hubungi SPV bila akses bermasalah." }, 401, "invalid");
    if (!passcodeValid) return invalid();
    stage = "load_directory";
    const directory = await loadServerStaffDirectory(false);
    const lookup = lookupStaffByNik(normalizedNik, directory);
    if (!lookup.found || !lookup.active) return invalid();

    stage = "create_token";
    const now = new Date();
    const { token, user } = createSignedSessionToken(lookup.entry, now);

    const res = respond({ ok: true, authenticated: true, user }, 200);

    stage = "set_cookie";
    const setCookieHeader = buildSessionSetCookieHeader(
      req,
      token,
      user.expiresAt,
      now
    );
    res.headers.set("Set-Cookie", setCookieHeader);
    // The new native form has no remember checkbox. Never silently establish
    // or extend identity persistence on a possibly shared device. Honor an
    // explicit legacy opt-in/out; retain an existing exact consented hint only
    // until its original expiry, and clear it if another staff member logs in.
    const rememberedCookie = parseCookieHeader(req.headers.get("cookie"))[IDENTITY_COOKIE_NAME];
    if (body.rememberIdentity !== undefined) {
      res.headers.append("Set-Cookie", buildIdentityCookieHeader(req, body.rememberIdentity === true ? user.nik : undefined));
    } else if (rememberedCookie && !matchesRememberedIdentity(rememberedCookie, user.nik)) {
      res.headers.append("Set-Cookie", buildIdentityCookieHeader(req));
    }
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
    return respond(
      {
        ok: false,
        error:
          code === "AUTH_CONFIG_MISSING"
            ? "Konfigurasi autentikasi server belum lengkap (STORE_STAFF_PASSCODE / AUTH_SESSION_SECRET). Hubungi admin/SPV."
            : "Terjadi kendala saat memproses login.",
        code,
      },
      code === "AUTH_DIRECTORY_UNAVAILABLE" ? 503 : 500
    );
  }
}
