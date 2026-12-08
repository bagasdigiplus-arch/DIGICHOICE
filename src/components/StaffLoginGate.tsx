"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Moon,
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

  const normalizedNik = useMemo(() => normalizeNik(nik), [nik]);
  const nikLookup = useMemo(() => {
    if (normalizedNik.length < 4) return null;
    return lookupStaffByNik(normalizedNik, staffDirectory);
  }, [normalizedNik, staffDirectory]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!normalizedNik) {
      setErrorMessage("Masukkan NIK terlebih dahulu.");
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

      {/* Theme Toggle */}
      <div className="relative z-10 flex justify-end px-4 sm:px-6 pt-4">
        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label="Toggle Dark/Light Mode"
          className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 shadow-sm transition"
        >
          {darkMode ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-700" />
          )}
        </button>
      </div>

      {/* Centered Focused Login Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:py-12">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              WELCOME TO DIGICHOICE
            </h1>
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

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {/* NIK Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="staff-nik-input"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Masukkan NIK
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
                  placeholder="Masukkan NIK"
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
              {nikLookup?.found && (
                <div className="text-xs pt-0.5">
                  {nikLookup.active ? (
                    <p className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {nikLookup.entry.name} ·{" "}
                        {nikLookup.entry.role === "SPV" ? "SPV" : "Staff Sales"}
                      </span>
                    </p>
                  ) : (
                    <p className="flex items-center gap-1.5 font-medium text-rose-600 dark:text-rose-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{nikLookup.entry.name} · Status Non-Aktif</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Password Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="staff-password-input"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Password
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
                  placeholder="Masukkan password"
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
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <span>Masuk</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
