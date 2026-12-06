"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
  X,
} from "lucide-react";
import {
  DEFAULT_STAFF_DIRECTORY,
  StaffDirectoryEntry,
  StaffSessionUser,
  lookupStaffByNik,
  normalizeNik,
} from "@/lib/staffAuth";
import { getOperationalDateParts } from "@/lib/storeOperations";

interface StaffLoginGateProps {
  staffDirectory?: readonly StaffDirectoryEntry[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  expiredNotice?: boolean;
  onDismissExpiredNotice?: () => void;
  onLoginSuccess: (user: StaffSessionUser) => void;
}

export default function StaffLoginGate({
  staffDirectory = DEFAULT_STAFF_DIRECTORY,
  darkMode,
  onToggleDarkMode,
  expiredNotice = false,
  onDismissExpiredNotice,
  onLoginSuccess,
}: StaffLoginGateProps) {
  const [nik, setNik] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const wibParts = useMemo(
    () => getOperationalDateParts(nowMs ? new Date(nowMs) : new Date()),
    [nowMs]
  );

  const wibClockWithSeconds = useMemo(() => {
    if (!nowMs) return "--:--:-- WIB";
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    return `${formatter.format(new Date(nowMs))} WIB`;
  }, [nowMs]);

  const rosterStats = useMemo(() => {
    const active = staffDirectory.filter((item) => item.status === "Active");
    const spvCount = active.filter((item) => item.role === "SPV").length;
    const staffCount = active.filter((item) => item.role === "STAFF").length;
    return { staffCount, spvCount, total: active.length };
  }, [staffDirectory]);

  const normalizedNik = useMemo(() => normalizeNik(nik), [nik]);
  const nikLookup = useMemo(() => {
    if (normalizedNik.length < 4) return null;
    return lookupStaffByNik(normalizedNik, staffDirectory);
  }, [normalizedNik, staffDirectory]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!normalizedNik) {
      setErrorMessage("Masukkan NIK Staff atau SPV terlebih dahulu.");
      return;
    }
    if (!password.trim()) {
      setErrorMessage("Masukkan password akses toko.");
      return;
    }

    setErrorMessage(null);
    onDismissExpiredNotice?.();
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          nik: normalizedNik,
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: StaffSessionUser;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.user) {
        setErrorMessage(
          data.error || "Login gagal. Periksa NIK dan password akses Anda."
        );
        return;
      }

      onLoginSuccess(data.user);
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server autentikasi. Coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Subtle architectural grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[linear-gradient(to_right,rgba(148,163,184,0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.08)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(51,65,85,0.22)_1px,transparent_1px),linear-gradient(to_bottom,rgba(51,65,85,0.22)_1px,transparent_1px)] bg-[size:48px_48px]"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold tracking-tight whitespace-nowrap">
                <span>DIGI CHOICE</span>
                <span className="text-slate-400 dark:text-slate-600 font-normal">/</span>
                <span className="text-xs font-semibold tracking-wide uppercase text-blue-600 dark:text-blue-400">
                  Digimap Retail Suite
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                Apple Smart Choice Guide &amp; Store Bundling System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-block text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {wibParts.dayName}, {wibParts.dateLabel} · {wibClockWithSeconds}
            </span>
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle Dark/Light Mode"
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-8 py-5 sm:py-12">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-12 items-stretch">
          {/* Left Panel (Desktop) / Below Fold (Mobile): Retail Identity & Operational Rules */}
          <section className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-9">
            <div className="space-y-5 sm:space-y-6">
              <div className="space-y-2.5 sm:space-y-3">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">
                  Autentikasi Operasional Harian
                </p>
                <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.15]">
                  Portal Staff &amp; SPV Toko Digimap
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Gunakan NIK aktif masing-masing Staff atau Supervisor untuk membuka komparasi unit Apple, cek ketersediaan SOH, simulasi Trade-In &amp; Cicilan, serta manajemen keranjang ETP.
                </p>
              </div>

              {/* Structured Single-Elevation Schedule Specification Table */}
              <div className="border-t border-b border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800/80 text-xs sm:text-sm">
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Tanggal</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 text-right tabular-nums whitespace-nowrap">
                    {wibParts.dayName}, {wibParts.dateLabel}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Jam Server</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                    {wibClockWithSeconds}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Kebijakan Sesi</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 text-right whitespace-nowrap">
                    1x / Device / Hari · Tutup 23:59 WIB
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Akses Aktif</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                    {rosterStats.staffCount} Staff · {rosterStats.spvCount} SPV
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-5 sm:pt-6 mt-5 sm:mt-6 border-t border-slate-200/80 dark:border-slate-800/80 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
              <p>
                Akses tersimpan otomatis pada perangkat ini selama hari berjalan. Saat melewati pukul <strong className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">23:59 WIB</strong>, sesi akan ditutup otomatis dan wajib login ulang esok hari.
              </p>
            </div>
          </section>

          {/* Right Panel (Desktop) / Above Fold (Mobile): Sign-In Form */}
          <section className="order-1 lg:order-2 lg:col-span-6 flex flex-col justify-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-9 shadow-sm">
            <div className="w-full max-w-md mx-auto space-y-6">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Verifikasi NIK &amp; Password Toko</span>
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  Masuk ke Aplikasi
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Masukkan 8 digit Salesperson No. (NIK) dan password toko.
                </p>
              </div>

              {expiredNotice && (
                <div
                  role="status"
                  className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-800 dark:text-amber-300"
                >
                  <div className="flex items-start gap-2.5">
                    <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Sesi harian sebelumnya telah berakhir otomatis setelah pukul 23:59 WIB. Silakan login kembali untuk melanjutkan hari ini.
                    </span>
                  </div>
                  {onDismissExpiredNotice && (
                    <button
                      type="button"
                      onClick={onDismissExpiredNotice}
                      aria-label="Tutup pemberitahuan sesi berakhir"
                      className="p-0.5 hover:opacity-75 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                {/* NIK Field */}
                <div className="space-y-2">
                  <label
                    htmlFor="staff-nik-input"
                    className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    NIK Staff / SPV
                  </label>
                  <div className="relative">
                    <input
                      id="staff-nik-input"
                      name="nik"
                      type="text"
                      inputMode="numeric"
                      autoComplete="username"
                      autoFocus
                      value={nik}
                      onChange={(e) => {
                        setNik(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      placeholder="Contoh: 26036846"
                      className="w-full h-12 pl-4 pr-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-base tracking-wider tabular-nums placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                    />
                    {nik && (
                      <button
                        type="button"
                        onClick={() => setNik("")}
                        aria-label="Hapus NIK"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Live NIK recognition feedback */}
                  <div className="min-h-[20px] text-xs">
                    {nikLookup?.found && nikLookup.active && (
                      <p className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                        <UserCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {nikLookup.entry.name} ·{" "}
                          {nikLookup.entry.role === "SPV" ? "SPV" : "Staff Sales"}
                        </span>
                      </p>
                    )}
                    {nikLookup?.found && !nikLookup.active && (
                      <p className="flex items-center gap-1.5 font-medium text-rose-600 dark:text-rose-400">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{nikLookup.entry.name} · Status Non-Aktif</span>
                      </p>
                    )}
                    {nikLookup && !nikLookup.found && normalizedNik.length >= 8 && (
                      <p className="text-slate-500 dark:text-slate-400">
                        NIK akan diverifikasi ke daftar terbaru server saat masuk.
                      </p>
                    )}
                  </div>
                </div>

                {/* Password Field */}
                <div className="space-y-2">
                  <label
                    htmlFor="staff-password-input"
                    className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Password Akses
                  </label>
                  <div className="relative">
                    <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <input
                      id="staff-password-input"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      placeholder="Masukkan password toko"
                      className="w-full h-12 pl-10 pr-12 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-600/60 text-white font-bold text-sm sm:text-base shadow-sm transition cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Memverifikasi Akses...</span>
                    </>
                  ) : (
                    <>
                      <span>Masuk ke Portal</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <p className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 text-center">
                1x login per device per hari · Berakhir otomatis 23:59 WIB
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
