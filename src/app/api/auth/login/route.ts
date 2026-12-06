import { NextResponse } from "next/server";
import { lookupStaffByNik, normalizeNik } from "@/lib/staffAuth";
import {
  buildSessionSetCookieHeader,
  createSignedSessionToken,
  loadServerStaffDirectory,
  verifyStorePasscode,
} from "@/lib/serverStaffAuth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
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

    const rawNik = typeof body.nik === "string" || typeof body.nik === "number"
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

    if (!verifyStorePasscode(password)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Password tidak sesuai. Periksa kembali password akses Anda.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const now = new Date();
    const { token, user } = createSignedSessionToken(lookup.entry, now);
    const res = NextResponse.json(
      { ok: true, authenticated: true, user },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    res.headers.set("Set-Cookie", buildSessionSetCookieHeader(req, token, user.expiresAt, now));
    return res;
  } catch (err) {
    console.error("[api/auth/login] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Terjadi kendala saat memproses login." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
