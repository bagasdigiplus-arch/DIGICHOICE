"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  UserRound,
  Loader2,
  Moon,
  Sun,
  X,
} from "lucide-react";
import {
  StaffRole,
  isStaffRole,
  staffRoleLabel,
  isValidNikFormat,
  normalizeNik,
} from "@/lib/staffAuth";


interface StaffLoginGateProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  expiredNotice?: boolean;
  onDismissExpiredNotice?: () => void;
}

export default function StaffLoginGate({
  darkMode,
  onToggleDarkMode,
  expiredNotice = false,
  onDismissExpiredNotice,
}: StaffLoginGateProps) {
  const nikRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const lastCheck = useRef("");
  const rememberTouched = useRef(false);
  const [hasNik, setHasNik] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [identity, setIdentity] = useState<{nik:string;name:string;role:StaffRole}|null>(null);
  const [checking, setChecking] = useState(false);
  const [remember, setRemember] = useState(false);

  // Read the actual native input values (including browser/password-manager
  // autofill that may not fire React events). Never persist the password.
  function queueIdentity(includePassword = false, force = false) {
    const nik=normalizeNik(nikRef.current?.value);
    setHasNik(!!nik);
    const hasPassword=includePassword && Boolean(passwordRef.current?.value);
    const key=nik+":"+hasPassword;
    if(!force && lastCheck.current===key)return;
    if(timer.current)clearTimeout(timer.current);
    request.current?.abort();
    const version=++sequence.current;
    setIdentity(previous=>previous?.nik===nik?previous:null);
    if(!rememberTouched.current)setRemember(false);
    if(!isValidNikFormat(nik) || nik.length<6){setChecking(false);lastCheck.current="";return;}
    lastCheck.current=key;
    timer.current=setTimeout(async()=>{
      const typed=normalizeNik(nikRef.current?.value);
      if(typed!==nik||version!==sequence.current)return;
      const controller=new AbortController();request.current=controller;
      const timeout=setTimeout(()=>controller.abort(),15000);
      setChecking(true);
      try{
        const response=await fetch("/api/auth/identity",{
          method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal:controller.signal,
          body:JSON.stringify({nik,...(hasPassword?{password:passwordRef.current?.value||""}:{})}),
        });
        const data=await response.json();
        if(version!==sequence.current||normalizeNik(nikRef.current?.value)!==nik)return;
        const person=data?.identity;
        setIdentity(response.ok && typeof person?.name==="string" && isStaffRole(person.role)
          ?{nik,name:person.name,role:person.role}:null);
        if(response.ok && data?.remembered===true && !rememberTouched.current)setRemember(true);
      }catch{
        if(version===sequence.current){lastCheck.current="";setIdentity(null);}
      }finally{
        clearTimeout(timeout);
        if(version===sequence.current)setChecking(false);
      }
    },400);
  }

  useEffect(()=>{
    const code=new URLSearchParams(window.location.search).get("login_error");
    const errors:Record<string,string>={
      nik:"Masukkan NIK Staff atau SPV Anda.",
      password:"Masukkan password akses toko.",
      invalid:"NIK atau password tidak sesuai. Hubungi SPV bila akses bermasalah.",
      unavailable:"Login belum berhasil. Coba lagi dalam beberapa saat.",
    };
    if(code && errors[code]){
      setErrorMessage(errors[code]);
      const url=new URL(window.location.href);url.searchParams.delete("login_error");
      window.history.replaceState(null,"",url.pathname+url.search+url.hash);
    }
    // A bounded check covers silent autofill on Safari and password managers.
    // Skip password while a user is manually editing it.
    const checks=[250,1300,3500].map(ms=>setTimeout(()=>{
      const nik=normalizeNik(nikRef.current?.value);
      const includePassword=document.activeElement!==passwordRef.current;
      const key=nik+":"+(includePassword && Boolean(passwordRef.current?.value));
      if(nik && key!==lastCheck.current)queueIdentity(includePassword);
    },ms));
    const onRestore=()=>setIsSubmitting(false);
    window.addEventListener("pageshow",onRestore);
    return ()=>{checks.forEach(clearTimeout);if(timer.current)clearTimeout(timer.current);request.current?.abort();window.removeEventListener("pageshow",onRestore);};
  },[]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    if(isSubmitting){e.preventDefault();return;}
    const values=new FormData(e.currentTarget);
    if(!normalizeNik(values.get("nik")) || !String(values.get("password")||"").trim()){
      e.preventDefault();
      setErrorMessage(!normalizeNik(values.get("nik"))?"NIK belum diisi.":"Password belum diisi.");
      return;
    }
    // Do not preventDefault on valid submission: a real POST + 303 is the
    // browser's native sign-in signal for saving/filling credentials.
    if(timer.current)clearTimeout(timer.current);request.current?.abort();
    setErrorMessage(null);onDismissExpiredNotice?.();setIsSubmitting(true);
  }

  return (
    <div className="relative min-h-screen flex flex-col overflow-hidden bg-gradient-to-br from-[#1D4ED8] via-[#1E3A8A] to-[#312E81] dark:from-[#0B1120] dark:via-[#172554] dark:to-[#1E1B4B] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Ambient retail-tech glow lighting & subtle glassmorphism UI/device silhouettes */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-32 -left-24 w-96 h-96 rounded-full bg-sky-400/25 blur-3xl" />
        <div className="absolute top-1/3 -right-28 w-[28rem] h-[28rem] rounded-full bg-indigo-400/20 blur-3xl" />
        <div className="absolute -bottom-36 left-1/3 w-[26rem] h-[26rem] rounded-full bg-cyan-300/15 blur-3xl" />

        {/* Subtle geometric sheen grid */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:56px_56px]" />

        {/* Left glassmorphism retail card + tablet silhouette (desktop/tablet) */}
        <div className="hidden md:block absolute top-20 -left-10 lg:left-10 w-64 h-44 -rotate-6 rounded-3xl border border-white/15 bg-white/[0.06] backdrop-blur-md shadow-2xl shadow-indigo-950/30 p-5">
          <div className="w-10 h-2.5 rounded-full bg-white/25 mb-3" />
          <div className="w-36 h-3 rounded-full bg-white/15 mb-2" />
          <div className="w-24 h-3 rounded-full bg-white/10 mb-6" />
          <div className="grid grid-cols-3 gap-2">
            <div className="h-12 rounded-xl bg-white/[0.08] border border-white/10" />
            <div className="h-12 rounded-xl bg-white/[0.08] border border-white/10" />
            <div className="h-12 rounded-xl bg-white/[0.08] border border-white/10" />
          </div>
        </div>

        {/* Bottom-left compact smartphone glass silhouette */}
        <div className="hidden sm:block absolute bottom-12 left-6 lg:left-24 w-36 h-56 rotate-6 rounded-[1.75rem] border border-white/15 bg-white/[0.05] backdrop-blur-md shadow-xl p-3.5">
          <div className="w-10 h-1.5 mx-auto rounded-full bg-white/25 mb-4" />
          <div className="h-20 rounded-2xl bg-white/[0.08] border border-white/10 mb-3" />
          <div className="space-y-2">
            <div className="h-2.5 w-3/4 rounded-full bg-white/15" />
            <div className="h-2.5 w-1/2 rounded-full bg-white/10" />
          </div>
        </div>

        {/* Right glassmorphism retail display + device card silhouette */}
        <div className="hidden md:block absolute top-28 -right-8 lg:right-12 w-60 h-72 rotate-6 rounded-3xl border border-white/15 bg-white/[0.06] backdrop-blur-md shadow-2xl shadow-indigo-950/30 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="w-8 h-8 rounded-xl bg-white/15 border border-white/15" />
            <div className="w-16 h-2.5 rounded-full bg-white/20" />
          </div>
          <div className="h-28 rounded-2xl bg-gradient-to-br from-white/10 to-white/[0.03] border border-white/10 mb-4" />
          <div className="space-y-2.5">
            <div className="h-3 w-full rounded-full bg-white/15" />
            <div className="h-3 w-2/3 rounded-full bg-white/10" />
            <div className="h-8 w-full rounded-xl bg-white/12 border border-white/10 mt-3" />
          </div>
        </div>

        {/* Subtle mobile top-left & bottom-right soft glass accents */}
        <div className="md:hidden absolute -top-10 -left-10 w-44 h-44 rotate-12 rounded-3xl border border-white/12 bg-white/[0.05] backdrop-blur-sm" />
        <div className="md:hidden absolute -bottom-12 -right-8 w-48 h-48 -rotate-12 rounded-3xl border border-white/12 bg-white/[0.05] backdrop-blur-sm" />
      </div>

      {/* Theme Toggle */}
      <div className="relative z-10 flex justify-end px-4 sm:px-6 pt-4">
        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label="Toggle Dark/Light Mode"
          className="w-11 h-11 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25 dark:bg-slate-900/70 dark:hover:bg-slate-800 text-white border border-white/25 dark:border-slate-700/80 backdrop-blur-md shadow-sm transition cursor-pointer"
        >
          {darkMode ? (
            <Sun className="w-4 h-4 text-amber-300" />
          ) : (
            <Moon className="w-4 h-4 text-white" />
          )}
        </button>
      </div>

      {/* Centered Focused Login Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <section className="w-full max-w-md rounded-2xl border border-white/40 dark:border-indigo-400/25 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-6 sm:p-8 shadow-2xl shadow-slate-950/35 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-white p-2 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center shadow-md shadow-blue-900/15">
              <img
                src="/assets/digichoice-logo-256.png"
                alt="Logo DigiChoice"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
                WELCOME TO DIGICHOICE
              </h1>
              <p className="text-xs sm:text-sm font-bold tracking-wide text-blue-700 dark:text-blue-300">
                Digimap Retail Suite
              </p>
            </div>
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

          <form action="/api/auth/login" method="post" autoComplete="on" onSubmit={handleSubmit} className="space-y-4" noValidate>
            {/* NIK Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="staff-nik-input"
                className="block text-sm font-bold text-slate-800 dark:text-slate-100"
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
                  ref={nikRef}
                  autoCapitalize="none"
                  spellCheck={false}
                  onInput={() => {setErrorMessage(null);queueIdentity(Boolean(passwordRef.current?.value));}}
                  onBlur={()=>queueIdentity(Boolean(passwordRef.current?.value))}
                  placeholder="Masukkan NIK"
                  className="w-full min-h-[44px] h-12 pl-4 pr-11 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 text-slate-950 dark:text-white font-mono text-base tracking-wider tabular-nums placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                />
                {hasNik && (
                  <button
                    type="button"
                    onClick={() => { if(nikRef.current)nikRef.current.value="";queueIdentity();nikRef.current?.focus(); }}
                    aria-label="Hapus NIK"
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div aria-live="polite" aria-atomic="true">
                {identity ? <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-800 dark:bg-emerald-950/35">
                  <UserRound className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
                  <div className="min-w-0 flex-1"><p className="text-sm font-bold text-slate-900 dark:text-white break-words">{identity.name}</p><p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{staffRoleLabel(identity.role)}</p></div>
                </div>:checking?<p className="text-xs text-slate-500 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin"/>Memeriksa identitas...</p>:hasNik?<p className="text-xs text-slate-500">Nama dan jabatan muncul setelah identitas terverifikasi.</p>:null}
              </div>
            </div>

            {/* Password Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="staff-password-input"
                className="block text-sm font-bold text-slate-800 dark:text-slate-100"
              >
                Password
              </label>
              <div className="relative">
                <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400">
                  <KeyRound className="w-4 h-4" />
                </div>
                <input
                  id="staff-password-input"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  ref={passwordRef}
                  autoCapitalize="none"
                  spellCheck={false}
                  onInput={()=>{setErrorMessage(null);lastCheck.current="";if(document.activeElement!==passwordRef.current)queueIdentity(true,true);}}
                  onBlur={()=>queueIdentity(true,true)}
                  placeholder="Masukkan password"
                  className="w-full min-h-[44px] h-12 pl-10 pr-12 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 text-slate-950 dark:text-white text-base placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
              <input name="rememberIdentity" type="checkbox" value="1" checked={remember} onChange={e=>{rememberTouched.current=true;setRemember(e.target.checked);}} className="mt-0.5 h-4 w-4 accent-blue-600 shrink-0" />
              <span><strong className="text-slate-800 dark:text-slate-100">Ingat identitas di perangkat pribadi</strong><br/>Tampilkan nama dan jabatan saat NIK yang sama diisi. Password disimpan oleh browser atau pengelola password, bukan DigiChoice.</span>
            </label>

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
              className="w-full min-h-[44px] h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-600/60 text-white font-bold text-sm sm:text-base shadow-sm transition cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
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

          <p className="pt-3 border-t border-slate-200 dark:border-slate-800 text-center text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Sistem Manajemen Retail Digimap • Verifikasi Staff
          </p>
        </section>
      </main>
    </div>
  );
}
