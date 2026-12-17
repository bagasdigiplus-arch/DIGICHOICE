"use client";

import {
  BARCODE_DETECTOR_FORMATS,
  REQUIRED_NATIVE_LINEAR_FORMATS,
  type SupportedBarcodeFormat,
} from "./barcodeScanner";

export interface DetectedBarcodeLike {
  rawValue?: string;
  format?: string;
}

export interface BarcodeDetectorInstance {
  detect: (
    image: CanvasImageSource | Blob | ImageData
  ) => Promise<DetectedBarcodeLike[]>;
}

export type BarcodeEngineKind = "native" | "zxing-wasm";

export interface AcquiredBarcodeDetector {
  detector: BarcodeDetectorInstance;
  engine: BarcodeEngineKind;
  sourceLabel: string;
}

let cachedZxingEngine: AcquiredBarcodeDetector | null = null;
let zxingLoadPromise: Promise<AcquiredBarcodeDetector> | null = null;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`Timeout memuat ${label}`));
    }, timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function tryNativeBarcodeDetector(): Promise<AcquiredBarcodeDetector | null> {
  if (typeof window === "undefined") return null;
  const NativeDetector = (window as unknown as { BarcodeDetector?: any })
    .BarcodeDetector;
  if (typeof NativeDetector !== "function") return null;

  try {
    if (typeof NativeDetector.getSupportedFormats !== "function") {
      return null;
    }
    const supportedRaw = (await NativeDetector.getSupportedFormats()) as string[];
    const supported = Array.isArray(supportedRaw) ? supportedRaw : [];
    const hasLinearSupport = REQUIRED_NATIVE_LINEAR_FORMATS.every((fmt) =>
      supported.includes(fmt)
    );
    if (!hasLinearSupport) {
      return null;
    }

    const enabledFormats = BARCODE_DETECTOR_FORMATS.filter((fmt) =>
      supported.includes(fmt)
    );
    const detector = new NativeDetector({
      formats:
        enabledFormats.length > 0
          ? enabledFormats
          : [...REQUIRED_NATIVE_LINEAR_FORMATS],
    }) as BarcodeDetectorInstance;

    return {
      detector,
      engine: "native",
      sourceLabel: "Native BarcodeDetector",
    };
  } catch {
    return null;
  }
}

async function loadZxingWasmDetector(
  onWasmPreparing?: () => void
): Promise<AcquiredBarcodeDetector> {
  if (cachedZxingEngine) return cachedZxingEngine;
  if (zxingLoadPromise) return zxingLoadPromise;

  zxingLoadPromise = (async () => {
    onWasmPreparing?.();

    const ponyfill = await import("barcode-detector/ponyfill");
    const {
      BarcodeDetector: ZXingBarcodeDetector,
      prepareZXingModule,
      purgeZXingModule,
      ZXING_WASM_VERSION,
    } = ponyfill;

    const wasmCandidates: Array<{
      label: string;
      buildUrl: (file: string) => string;
      timeoutMs: number;
    }> = [
      {
        label: "jsDelivr CDN",
        buildUrl: (file: string) =>
          `https://cdn.jsdelivr.net/npm/zxing-wasm@${ZXING_WASM_VERSION}/dist/reader/${file}`,
        timeoutMs: 6500,
      },
      {
        label: "unpkg CDN",
        buildUrl: (file: string) =>
          `https://unpkg.com/zxing-wasm@${ZXING_WASM_VERSION}/dist/reader/${file}`,
        timeoutMs: 6500,
      },
      {
        label: "Local WASM",
        buildUrl: (file: string) => `/wasm/${file}`,
        timeoutMs: 8000,
      },
    ];

    let lastError: unknown = null;
    for (const candidate of wasmCandidates) {
      try {
        purgeZXingModule();
        await withTimeout(
          prepareZXingModule({
            fireImmediately: true,
            equalityFn: () => false,
            overrides: {
              locateFile: (path: string, prefix: string) => {
                if (path.endsWith(".wasm")) {
                  return candidate.buildUrl(path);
                }
                return `${prefix}${path}`;
              },
            },
          }),
          candidate.timeoutMs,
          candidate.label
        );

        const detector = new ZXingBarcodeDetector({
          formats: [...BARCODE_DETECTOR_FORMATS] as SupportedBarcodeFormat[],
        }) as unknown as BarcodeDetectorInstance;

        const acquired: AcquiredBarcodeDetector = {
          detector,
          engine: "zxing-wasm",
          sourceLabel: `ZXing-WASM (${candidate.label})`,
        };
        cachedZxingEngine = acquired;
        return acquired;
      } catch (err) {
        lastError = err;
        purgeZXingModule();
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Gagal mengunduh modul ZXing-WASM dari seluruh sumber.");
  })();

  try {
    return await zxingLoadPromise;
  } catch (err) {
    zxingLoadPromise = null;
    throw err;
  }
}

/**
 * Mengambil instance BarcodeDetector terbaik di client:
 * 1) Cek Native BarcodeDetector (dan pastikan mendukung ean_13, upc_a, code_128)
 * 2) Otomatis fallback ke ZXing-WASM (`barcode-detector/ponyfill`) untuk Safari/iOS/iPadOS
 */
export async function acquireBarcodeDetector(
  onWasmPreparing?: () => void
): Promise<AcquiredBarcodeDetector> {
  const nativeDetector = await tryNativeBarcodeDetector();
  if (nativeDetector) {
    return nativeDetector;
  }
  return loadZxingWasmDetector(onWasmPreparing);
}

/**
 * Umpan balik haptic & audio singkat saat barcode berhasil terbaca.
 */
export function triggerScanSuccessFeedback(): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(100);
    } catch {
      // Abaikan jika browser memblokir vibrate
    }
  }

  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1180, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => {
      ctx.close().catch(() => {});
    };
  } catch {
    // Abaikan jika AudioContext belum diizinkan
  }
}
