"use client";

import { useEffect } from "react";

const CHUNK_RELOAD_KEY = "digi_choice_chunk_reload_once";

function isChunkLoadError(error: Error & { digest?: string }): boolean {
  const msg = String(error?.message || "");
  return (
    error?.name === "ChunkLoadError" ||
    /Loading chunk\s+[\w/-]+\s+failed/i.test(msg) ||
    /Loading CSS chunk/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg)
  );
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const chunkError = isChunkLoadError(error);

  useEffect(() => {
    if (!chunkError) return;
    try {
      const lastAttempt = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
      const now = Date.now();
      if (!Number.isFinite(lastAttempt) || now - lastAttempt > 15_000) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
        window.location.reload();
      }
    } catch {
      // Ignore storage access errors and show manual reload button
    }
  }, [chunkError]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4 text-center">
        <h2 className="text-lg font-bold">
          {chunkError ? "Aplikasi Sedang Memperbarui Versi" : "Terjadi Kendala Tampilan"}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {chunkError
            ? "Berkas halaman sebelumnya sudah diperbarui di server. Muat ulang halaman untuk melanjutkan."
            : "Silakan coba muat ulang halaman atau ulangi aksi sebelumnya."}
        </p>
        <div className="flex items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            Coba Lagi
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition"
          >
            Muat Ulang
          </button>
        </div>
      </div>
    </div>
  );
}
