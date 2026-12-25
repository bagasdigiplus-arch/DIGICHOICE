export const NON_RETRYABLE_STATUS_CODES = new Set<number>([400, 401, 403, 409]);

export interface RetryBackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
}

export interface FetchWithRetryOptions extends RetryBackoffOptions {
  timeoutMs: number;
  maxRetries: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

/**
 * Only retry HTTP 5xx server errors. Never retry 400, 401, 403, 409, or other 4xx client errors.
 */
export function shouldRetryHttpStatus(status: number): boolean {
  if (!Number.isFinite(status)) return false;
  if (NON_RETRYABLE_STATUS_CODES.has(status)) return false;
  return status >= 500 && status <= 599;
}

/**
 * Retry network failures and AbortController timeouts.
 */
export function shouldRetryNetworkError(err: unknown): boolean {
  if (!err) return true;
  if (typeof err === "object") {
    const maybeErr = err as { name?: string; message?: string };
    const name = String(maybeErr.name || "");
    if (name === "AbortError" || name === "TimeoutError" || name === "TypeError") {
      return true;
    }
    const msg = String(maybeErr.message || "").toLowerCase();
    if (
      msg.includes("network") ||
      msg.includes("failed to fetch") ||
      msg.includes("fetch failed") ||
      msg.includes("timeout") ||
      msg.includes("timed out") ||
      msg.includes("aborted") ||
      msg.includes("econnreset")
    ) {
      return true;
    }
  }
  return true;
}

/**
 * Computes exponential backoff with bounded positive jitter (0%..35%).
 */
export function computeRetryBackoffMs(
  attempt: number,
  options?: RetryBackoffOptions
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const baseDelayMs = Math.max(50, options?.baseDelayMs ?? 300);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 3_000);
  const randomFn = options?.random ?? Math.random;
  const rawExp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, safeAttempt - 1));
  const jitterRatio = Math.min(1, Math.max(0, Number(randomFn()) || 0));
  const jitterMs = Math.round(rawExp * 0.35 * jitterRatio);
  return Math.min(maxDelayMs + Math.round(maxDelayMs * 0.35), Math.round(rawExp) + jitterMs);
}

/**
 * Guards against localStorage cache ever overwriting an active server bodCompletedDate
 * or a state that has already hydrated from the server.
 */
export function shouldIgnoreLocalCacheDailyOps(params: {
  isLocalCache?: boolean;
  serverHasHydrated: boolean;
  currentBodCompletedDate?: string | null;
  incomingBodCompletedDate?: string | null;
}): boolean {
  if (!params.isLocalCache) return false;
  if (params.serverHasHydrated) return true;
  const currentBod = String(params.currentBodCompletedDate || "").trim();
  const incomingBod = String(params.incomingBodCompletedDate || "").trim();
  if (currentBod && currentBod !== incomingBod) {
    return true;
  }
  return false;
}

/**
 * Formats user-facing Indonesian error messages following the pattern:
 * [Apa yang terjadi] + [Langkah berikutnya]
 */
export function formatFriendlySyncError(params: {
  statusCode?: number;
  context: "store_ops" | "sheets" | "master_bundle" | "auth";
  isTimeout?: boolean;
  isNetwork?: boolean;
}): string {
  const status = params.statusCode ?? 0;

  if (status === 401) {
    return "Sesi kerja Anda sudah berakhir. Silakan masuk kembali dengan NIK dan password.";
  }
  if (status === 403) {
    return "Akses ini hanya tersedia untuk akun SPV. Minta bantuan SPV jika perlu melanjutkan.";
  }
  if (status === 409) {
    return "Data baru saja diperbarui oleh perangkat lain. Tekan Coba Lagi untuk mengambil versi terbaru.";
  }
  if (status === 400) {
    return "Format permintaan belum sesuai. Muat ulang halaman lalu ulangi tindakan Anda.";
  }
  if (params.isTimeout) {
    if (params.context === "sheets") {
      return "Daftar harga membutuhkan waktu terlalu lama untuk dimuat. Periksa internet toko lalu tekan Coba Lagi.";
    }
    if (params.context === "auth") {
      return "Proses masuk terlalu lama merespons. Periksa koneksi internet toko lalu tekan Masuk kembali.";
    }
    return "Koneksi ke server toko terlalu lambat. Data tersimpan tetap aman, tekan Coba Lagi beberapa saat lagi.";
  }
  if (params.isNetwork || status === 0) {
    if (params.context === "sheets") {
      return "Daftar harga belum bisa dijangkau saat ini. Periksa koneksi internet toko lalu tekan Coba Lagi.";
    }
    if (params.context === "auth") {
      return "Tidak dapat terhubung ke server masuk. Periksa koneksi internet toko lalu coba kembali.";
    }
    return "Tidak dapat terhubung ke server toko saat ini. Periksa Wi-Fi/data toko lalu tekan Coba Lagi.";
  }
  if (status >= 500) {
    if (params.context === "auth") {
      return "Layanan masuk sedang sibuk sementara. Tunggu beberapa detik lalu tekan Masuk kembali.";
    }
    if (params.context === "sheets") {
      return "Sumber daftar harga sedang mengalami gangguan sementara. Coba lagi beberapa saat lagi.";
    }
    return "Server toko sedang mengalami gangguan sementara. Data tersimpan tetap ditampilkan, tekan Coba Lagi sebentar lagi.";
  }
  if (params.context === "sheets") {
    return "Sebagian data daftar harga belum bisa dimuat. Periksa koneksi internet lalu tekan Coba Lagi.";
  }
  if (params.context === "auth") {
    return "Layanan masuk belum dapat merespons dengan benar. Silakan coba lagi beberapa saat lagi.";
  }
  return "Data toko belum bisa diperbarui dari server. Periksa koneksi internet lalu tekan Coba Lagi.";
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortLikeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = String((err as { name?: string }).name || "");
  return name === "AbortError" || name === "TimeoutError";
}

/**
 * Fetches with a strict per-attempt AbortController timeout and up to `maxRetries`
 * retries using exponential backoff + jitter on network errors, timeouts, and 5xx only.
 * Never retries 400, 401, 403, or 409.
 */
export async function fetchWithTimeoutRetry(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  options: FetchWithRetryOptions
): Promise<Response> {
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const maxRetries = Math.max(0, Math.floor(options.maxRetries));
  const timeoutMs = Math.max(100, Math.floor(options.timeoutMs));

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;

    const externalSignal = init?.signal;
    const onExternalAbort = () => {
      controller.abort(externalSignal?.reason);
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetchFn(input, {
        ...init,
        signal: controller.signal,
      });

      if (shouldRetryHttpStatus(response.status) && attempt < maxRetries) {
        const delayMs = computeRetryBackoffMs(attempt + 1, options);
        await sleepFn(delayMs);
        continue;
      }

      return response;
    } catch (err) {
      if (externalSignal?.aborted && !timedOut) {
        throw err;
      }
      lastError = err;
      const shouldRetry =
        attempt < maxRetries && (timedOut || isAbortLikeError(err) || shouldRetryNetworkError(err));
      if (!shouldRetry) {
        throw err;
      }
      const delayMs = computeRetryBackoffMs(attempt + 1, options);
      await sleepFn(delayMs);
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}
