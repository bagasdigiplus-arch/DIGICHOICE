"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Filter,
  ImagePlus,
  Loader2,
  Plus,
  ScanBarcode,
  Search,
  Shield,
  Smartphone,
  X,
} from "lucide-react";
import { AccessoryItem, AppleLobCategory, MasterDevice } from "@/types/ascg";
import { lookupSohQty } from "@/lib/storeOperations";
import {
  cleanScannedBarcodeValue,
  computeScannerCropRect,
  doesBarcodeMatchRecord,
} from "@/lib/barcodeScanner";
import {
  acquireBarcodeDetector,
  triggerScanSuccessFeedback,
  type BarcodeDetectorInstance,
} from "@/lib/barcodeEngine";
import {
  formatBarcodeAccOptionLabel,
  formatBarcodeDeviceOptionLabel,
} from "@/lib/barcodeDropdownFormat";
import { normalizeAppleLob } from "@/lib/deviceCatalogRules";
import { compareDeviceModelsDescending } from "@/lib/deviceSorting";
import { formatBaselineDeviceTypeLabel } from "@/lib/comparisonBaseline";
import CopyableSku from "./CopyableSku";

const BARCODE_LOB_ORDER: AppleLobCategory[] = [
  "iPhone",
  "iPad",
  "MacBook",
  "Apple Watch",
  "AirPods",
];

interface BarcodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  onAddDeviceToCart: (device: MasterDevice) => void;
  onAddAccToCart: (acc: AccessoryItem) => void;
  isCartLocked?: boolean;
  sohQtyBySku?: Map<string, number>;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);

function detectDeviceCategory(d: any): string {
  const raw = `${d.Kategori || ""} ${d.LOB || ""} ${d.Model_Varian || ""}`.toLowerCase();
  if (raw.includes("airpods")) return "AirPods";
  if (raw.includes("ipad")) return "iPad";
  if (raw.includes("mac")) return "MacBook";
  if (raw.includes("watch")) return "Apple Watch";
  return "iPhone";
}

function detectAccCategory(a: any): string {
  const explicit = String(a.Kategori_Aksesoris || a.Kategori_Acc || "").trim();
  if (explicit !== "") {
    return explicit;
  }
  const name = `${a.Nama_Produk || ""}`.toLowerCase();
  if (name.includes("case") || name.includes("casing")) return "Casing";
  if (name.includes("glass") || name.includes("screen") || name.includes("lens"))
    return "Screen / Lens Protector";
  if (name.includes("adapter") || name.includes("charger") || name.includes("cable") || name.includes("magsafe"))
    return "Charging & Power";
  return "Aksesoris Lainnya";
}

export default function BarcodeModal({
  isOpen,
  onClose,
  devices = [],
  accessories = [],
  onAddDeviceToCart,
  onAddAccToCart,
  isCartLocked = false,
  sohQtyBySku,
}: BarcodeModalProps) {
  const [query, setQuery] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<
    "idle" | "preparing-wasm" | "active" | "detected"
  >("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanSuccessCode, setScanSuccessCode] = useState<string | null>(null);
  const [isPhotoDecoding, setIsPhotoDecoding] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  // Fitur Pilihan Bertingkat (Revisi 1 Poin 3)
  const [productGroup, setProductGroup] = useState<"DEVICE" | "ACC">("DEVICE");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");
  const [selectedItemId, setSelectedItemId] = useState<string>("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const isDecodingRef = useRef(false);
  const scanCycleRef = useRef(0);
  const cooldownUntilRef = useRef(0);
  const detectorRef = useRef<BarcodeDetectorInstance | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const cameraActiveRef = useRef(cameraActive);
  cameraActiveRef.current = cameraActive;

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    isDecodingRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStatus("idle");
  }, []);

  // Lifecycle kamera hanya bergantung pada isOpen (bukan referensi inline onClose)
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCameraError(null);
      setScanSuccessCode(null);
      return;
    }
    setSelectedItemId("");
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopCamera();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      stopCamera();
    };
  }, [isOpen, stopCamera]);

  // Pasang stream ke videoRef dan jalankan loop offscreen canvas -> BarcodeDetector (Native / ZXing-WASM)
  useEffect(() => {
    if (!cameraActive || !videoRef.current || !streamRef.current) return;
    let cancelled = false;
    const videoEl = videoRef.current;

    // Pastikan atribut wajib iOS/iPadOS WebKit terpasang di DOM element
    videoEl.playsInline = true;
    videoEl.muted = true;
    videoEl.setAttribute("playsinline", "true");
    videoEl.setAttribute("webkit-playsinline", "true");
    videoEl.srcObject = streamRef.current;
    videoEl.play().catch(() => {});

    const scheduleNextFrame = () => {
      if (cancelled || !isOpenRef.current || !cameraActiveRef.current) return;
      scanTimerRef.current = window.setTimeout(runScanTick, 180);
    };

    const runScanTick = async () => {
      if (cancelled || !isOpenRef.current || !cameraActiveRef.current) return;
      const vid = videoRef.current;
      const canvas = canvasRef.current;
      const detector = detectorRef.current;

      if (
        !vid ||
        !canvas ||
        !detector ||
        isDecodingRef.current ||
        Date.now() < cooldownUntilRef.current ||
        vid.readyState < 2 ||
        vid.videoWidth <= 0 ||
        vid.videoHeight <= 0
      ) {
        scheduleNextFrame();
        return;
      }

      isDecodingRef.current = true;
      try {
        // Bergantian ROI kotak hijau (3 siklus) & full-frame fallback (1 siklus)
        const useRoi = scanCycleRef.current % 4 !== 3;
        scanCycleRef.current += 1;

        const { sx, sy, sw, sh } = computeScannerCropRect(
          vid.videoWidth,
          vid.videoHeight,
          useRoi
        );

        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(sw, sh));
        const targetW = Math.max(1, Math.round(sw * scale));
        const targetH = Math.max(1, Math.round(sh * scale));

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, targetW, targetH);
          const barcodes = await detector.detect(canvas);
          if (!cancelled && barcodes && barcodes.length > 0) {
            const cleaned = cleanScannedBarcodeValue(barcodes[0]?.rawValue);
            if (cleaned) {
              cooldownUntilRef.current = Date.now() + 1500;
              setScanSuccessCode(cleaned);
              setCameraStatus("detected");
              setQuery(cleaned);
              triggerScanSuccessFeedback();

              finishTimerRef.current = window.setTimeout(() => {
                if (!cancelled) {
                  stopCamera();
                }
              }, 400);
              return;
            }
          }
        }
      } catch {
        // Abaikan frame blur / sementara gagal decode
      } finally {
        isDecodingRef.current = false;
      }

      scheduleNextFrame();
    };

    const initAndStartLoop = async () => {
      try {
        if (!detectorRef.current) {
          const acquired = await acquireBarcodeDetector(() => {
            if (!cancelled) {
              setCameraStatus("preparing-wasm");
            }
          });
          if (cancelled) return;
          detectorRef.current = acquired.detector;
        }
        if (!cancelled) {
          setCameraStatus("active");
          scheduleNextFrame();
        }
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : "Gagal memuat modul scanner barcode (WASM).";
          setCameraError(
            `${msg} Periksa koneksi internet toko, atau gunakan tombol "Scan via Foto" / scanner Bluetooth.`
          );
          stopCamera();
        }
      }
    };

    initAndStartLoop();

    return () => {
      cancelled = true;
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
        finishTimerRef.current = null;
      }
      isDecodingRef.current = false;
    };
  }, [cameraActive, stopCamera]);

  // Reset filter bertingkat saat ganti Device / Acc
  useEffect(() => {
    setSelectedCategory("ALL");
    setSelectedBrand("ALL");
    setSelectedItemId("");
  }, [productGroup]);

  useEffect(() => {
    setSelectedBrand("ALL");
    setSelectedItemId("");
  }, [selectedCategory]);

  useEffect(() => {
    setSelectedItemId("");
  }, [selectedBrand]);

  const startCameraScanner = async () => {
    setCameraError(null);
    setScanSuccessCode(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Kamera live tidak tersedia di browser ini. Gunakan tombol "Scan via Foto" atau pilih produk di bawah.'
      );
      return;
    }

    // Bersihkan stream lama sebelum meminta stream baru
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      if (!isOpenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      // Terapkan constraint lanjutan (autofocus & zoom ringan) secara aman pada iOS/Android
      try {
        const [videoTrack] = stream.getVideoTracks();
        if (videoTrack && typeof videoTrack.getCapabilities === "function") {
          const caps = videoTrack.getCapabilities() as {
            focusMode?: string[];
            zoom?: { min?: number; max?: number };
          };
          const advanced: Record<string, unknown>[] = [];
          if (
            Array.isArray(caps?.focusMode) &&
            caps.focusMode.includes("continuous")
          ) {
            advanced.push({ focusMode: "continuous" });
          }
          if (
            caps?.zoom &&
            typeof caps.zoom.min === "number" &&
            typeof caps.zoom.max === "number" &&
            caps.zoom.max > caps.zoom.min
          ) {
            const targetZoom = Math.min(
              caps.zoom.max,
              Math.max(caps.zoom.min, 1.5)
            );
            if (targetZoom > caps.zoom.min) {
              advanced.push({ zoom: targetZoom });
            }
          }
          if (
            advanced.length > 0 &&
            typeof videoTrack.applyConstraints === "function"
          ) {
            await videoTrack.applyConstraints({
              advanced: advanced as MediaTrackConstraintSet[],
            });
          }
        }
      } catch {
        // Tidak semua perangkat/Safari mendukung constraint lanjutan — lanjutkan normal
      }

      streamRef.current = stream;
      setCameraStatus("preparing-wasm");
      setCameraActive(true);
    } catch {
      setCameraError(
        'Izin kamera ditolak atau kamera tidak tersedia. Pastikan akses kamera diizinkan, atau gunakan tombol "Scan via Foto".'
      );
      stopCamera();
    }
  };

  const handlePhotoScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setCameraError(null);
    setScanSuccessCode(null);
    setIsPhotoDecoding(true);

    let objectUrl: string | null = null;
    try {
      if (!detectorRef.current) {
        setCameraStatus("preparing-wasm");
        const acquired = await acquireBarcodeDetector(() => {
          setCameraStatus("preparing-wasm");
        });
        detectorRef.current = acquired.detector;
      }

      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Gagal membaca file foto."));
        image.src = objectUrl!;
      });

      const canvas = canvasRef.current || document.createElement("canvas");
      const maxDim = 1600;
      const naturalW = Math.max(1, img.naturalWidth || img.width || 1);
      const naturalH = Math.max(1, img.naturalHeight || img.height || 1);
      const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
      canvas.width = Math.max(1, Math.round(naturalW * scale));
      canvas.height = Math.max(1, Math.round(naturalH * scale));

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        throw new Error("Canvas tidak didukung di browser ini.");
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const barcodes = await detectorRef.current.detect(canvas);
      const cleaned = cleanScannedBarcodeValue(barcodes?.[0]?.rawValue);
      if (!cleaned) {
        setCameraError(
          "Barcode tidak terbaca dari foto. Pastikan kode barcode jelas, fokus, dan tidak terpotong."
        );
        return;
      }

      cooldownUntilRef.current = Date.now() + 1500;
      setScanSuccessCode(cleaned);
      setQuery(cleaned);
      triggerScanSuccessFeedback();
      if (cameraActiveRef.current) {
        stopCamera();
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Gagal memindai barcode dari foto.";
      setCameraError(msg);
    } finally {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      setIsPhotoDecoding(false);
      if (!cameraActiveRef.current) {
        setCameraStatus("idle");
      }
    }
  };

  // Opsi Kategori Device / Kategori Acc
  const categoryOptions = useMemo(() => {
    if (productGroup === "DEVICE") {
      const cats = Array.from(new Set(devices.map((d) => detectDeviceCategory(d))));
      return cats.sort(
        (a, b) =>
          BARCODE_LOB_ORDER.indexOf(a as AppleLobCategory) -
          BARCODE_LOB_ORDER.indexOf(b as AppleLobCategory)
      );
    }
    return Array.from(new Set(accessories.map((a) => detectAccCategory(a))));
  }, [productGroup, devices, accessories]);

  // Opsi Merek berdasarkan Kategori terpilih
  const brandOptions = useMemo(() => {
    if (productGroup === "DEVICE") {
      return ["Apple"];
    }
    const filtered = accessories.filter(
      (a) => selectedCategory === "ALL" || detectAccCategory(a) === selectedCategory
    );
    return Array.from(
      new Set(filtered.map((a) => String(a.Merek || "Apple").trim()).filter(Boolean))
    );
  }, [productGroup, accessories, selectedCategory]);

  // Opsi Tipe Device / Tipe Acc sesuai pilihan bertingkat (urut terbaru -> terlama untuk Device)
  const filteredDropdownItems = useMemo(() => {
    if (productGroup === "DEVICE") {
      return devices
        .filter(
          (d) => selectedCategory === "ALL" || detectDeviceCategory(d) === selectedCategory
        )
        .slice()
        .sort((a: any, b: any) => {
          const lobA = normalizeAppleLob(String(a.Kategori || a.LOB || ""), String(a.Model_Varian || ""));
          const lobB = normalizeAppleLob(String(b.Kategori || b.LOB || ""), String(b.Model_Varian || ""));
          const idxA = lobA === "Other" ? 99 : BARCODE_LOB_ORDER.indexOf(lobA);
          const idxB = lobB === "Other" ? 99 : BARCODE_LOB_ORDER.indexOf(lobB);
          if (idxA !== idxB) return idxA - idxB;
          const resolvedLob: AppleLobCategory = lobA === "Other" ? "iPhone" : lobA;
          const labelA = formatBaselineDeviceTypeLabel(String(a.Model_Varian || ""), resolvedLob);
          const labelB = formatBaselineDeviceTypeLabel(String(b.Model_Varian || ""), resolvedLob);
          const cmp = compareDeviceModelsDescending(labelA, labelB, resolvedLob);
          if (cmp !== 0) return cmp;
          return Number(a.Harga_SRP_Promo || 0) - Number(b.Harga_SRP_Promo || 0);
        });
    }
    return accessories.filter((a) => {
      const catOk =
        selectedCategory === "ALL" || detectAccCategory(a) === selectedCategory;
      const brandOk =
        selectedBrand === "ALL" ||
        String(a.Merek || "Apple").trim() === selectedBrand;
      return catOk && brandOk;
    });
  }, [productGroup, devices, accessories, selectedCategory, selectedBrand]);

  const selectedDropdownObject = useMemo(() => {
    if (!selectedItemId) return null;
    if (productGroup === "DEVICE") {
      return (
        filteredDropdownItems.find((d: any) => d.Device_ID === selectedItemId) ||
        null
      );
    }
    return (
      filteredDropdownItems.find((a: any) => a.Acc_ID === selectedItemId) ||
      null
    );
  }, [selectedItemId, filteredDropdownItems, productGroup]);

  // Hasil Pencarian Teks / Barcode EAN-13 / UPC-A (Device) / SN (Aksesoris)
  const matchedResults = useMemo(() => {
    const cleaned = cleanScannedBarcodeValue(query);
    if (!cleaned) return { matchedDevices: [], matchedAcc: [] };

    const matchedDevices = devices.filter((d: any) =>
      doesBarcodeMatchRecord(cleaned, [
        d.UPC,
        d.Barcode_EAN,
        d.UPC_EAN,
        d.EAN,
        d.SAP_Article,
        d.Device_ID,
        d.Model_Varian,
      ])
    );

    const matchedAcc = accessories.filter((a: any) =>
      doesBarcodeMatchRecord(cleaned, [
        a.Serial_Number,
        a.SN,
        a.Barcode_EAN,
        a.UPC_EAN,
        a.EAN,
        a.SAP_Article,
        a.Acc_ID,
        a.Nama_Produk,
        a.Merek,
      ])
    );

    return {
      matchedDevices: matchedDevices.slice(0, 8),
      matchedAcc: matchedAcc.slice(0, 8),
    };
  }, [query, devices, accessories]);

  const handleFeedback = (label: string) => {
    setAddedFeedback(label);
    setTimeout(() => setAddedFeedback(null), 1800);
  };

  if (!isOpen) return null;

  const totalFound =
    matchedResults.matchedDevices.length + matchedResults.matchedAcc.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="bg-slate-950 text-white px-4 py-3 sm:px-5 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="p-1.5 sm:p-2 rounded-xl bg-blue-500/15 text-blue-400 shrink-0">
              <ScanBarcode className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-extrabold truncate">
                Scan Barcode UPC (Device) / SN (Aksesoris) / Kode SKU
              </h3>
              <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                Kamera, scanner Bluetooth, pencarian UPC/SN/SKU, atau pilih produk bertingkat
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Tutup modal barcode"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3.5 sm:p-5 space-y-3 sm:space-y-4 overflow-y-auto">
          {/* Offscreen canvas tersembunyi untuk decode frame & foto */}
          <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            data-testid="barcode-photo-file-input"
            onChange={handlePhotoScan}
            className="hidden"
          />

          {cameraActive && (
            <div className="space-y-2">
              <div
                className={`relative rounded-xl overflow-hidden bg-black aspect-video border-2 transition-colors ${
                  cameraStatus === "detected"
                    ? "border-emerald-400"
                    : "border-blue-500"
                }`}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  {...({ "webkit-playsinline": "true" } as Record<string, string>)}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div
                    className={`w-64 h-28 rounded-xl border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-center transition-colors ${
                      cameraStatus === "detected"
                        ? "border-emerald-300 bg-emerald-400/25"
                        : "border-emerald-400"
                    }`}
                  >
                    <div
                      className={`w-full h-0.5 ${
                        cameraStatus === "detected"
                          ? "bg-emerald-300"
                          : "bg-red-500 animate-pulse"
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* Indikator Status Dinamis Kamera */}
              <div
                data-testid="barcode-camera-status"
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border ${
                  cameraStatus === "detected"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                    : cameraStatus === "preparing-wasm"
                    ? "bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300"
                    : "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {cameraStatus === "preparing-wasm" ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Menyiapkan engine scanner untuk perangkat Apple...</span>
                  </>
                ) : cameraStatus === "detected" ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Barcode terbaca: {scanSuccessCode}</span>
                  </>
                ) : (
                  <>
                    <ScanBarcode className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Scanner aktif — arahkan barcode ke dalam kotak hijau
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {!cameraActive && scanSuccessCode && !cameraError && (
            <div
              data-testid="barcode-scan-success-banner"
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Barcode terbaca: {scanSuccessCode}</span>
            </div>
          )}

          {cameraError && (
            <div
              data-testid="barcode-camera-error"
              className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 font-medium"
            >
              {cameraError}
            </div>
          )}

          {/* Input Scan + Tombol Kamera + Fallback Scan via Foto */}
          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                data-testid="barcode-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Scan atau ketik UPC (Device) / SN (Aksesoris) / Barcode / SKU..."
                className="w-full min-h-[40px] pl-10 pr-3 py-2 rounded-xl text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border-2 border-blue-500/70 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                data-testid="barcode-camera-toggle-btn"
                onClick={cameraActive ? stopCamera : startCameraScanner}
                className={`flex-1 sm:flex-initial min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
                  cameraActive
                    ? "bg-red-600 hover:bg-red-700 text-white"
                    : "bg-blue-600 hover:bg-blue-700 text-white"
                }`}
              >
                {cameraActive ? (
                  <>
                    <CameraOff className="w-4 h-4" />
                    <span>Tutup</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>Kamera</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="barcode-photo-scan-btn"
                disabled={isPhotoDecoding}
                onClick={() => photoInputRef.current?.click()}
                title="Ambil foto atau pilih gambar barcode"
                className="flex-1 sm:flex-initial min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold border border-slate-300 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 shrink-0 transition disabled:opacity-60"
              >
                {isPhotoDecoding ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memindai...</span>
                  </>
                ) : (
                  <>
                    <ImagePlus className="w-4 h-4" />
                    <span>Scan via Foto</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {addedFeedback && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4" />
              {addedFeedback} masuk ke Keranjang ETP!
            </div>
          )}

          {/* Hasil Pencarian Barcode/Teks */}
          {query.trim() !== "" && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Hasil Scan / Pencarian ({totalFound})
              </div>
              {totalFound === 0 ? (
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 text-xs text-slate-500 text-center">
                  Kode <strong>{query}</strong> tidak ditemukan pada stok SOH tersedia ({`> 0`}).
                </div>
              ) : (
                <div className="space-y-2">
                  {matchedResults.matchedDevices.map((d: any) => {
                    const readyQty = lookupSohQty(
                      sohQtyBySku,
                      d.SAP_Article,
                      d.UPC,
                      d.Barcode_EAN
                    );
                    const devUpc = String(d.UPC || d.Barcode_EAN || "").trim();
                    return (
                      <div
                        key={d.Device_ID}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-blue-600 dark:text-blue-400">
                            <Smartphone className="w-3 h-3 shrink-0" />
                            <CopyableSku sku={d.SAP_Article} prefix="SKU: " className="text-[10px]" />
                            {devUpc && <span>• UPC: {devUpc}</span>}
                            {readyQty !== undefined && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-sans font-bold">
                                SOH: {readyQty}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold truncate mt-0.5">
                            {d.Model_Varian} ({d.Storage})
                          </div>
                          <div className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                            {formatIDR(d.Harga_SRP_Promo)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isCartLocked}
                          onClick={() => {
                            onAddDeviceToCart(d);
                            handleFeedback(`${d.Model_Varian} (${d.Storage})`);
                          }}
                          className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" /> {isCartLocked ? "BOD Lock" : "Cart"}
                        </button>
                      </div>
                    );
                  })}

                  {matchedResults.matchedAcc.map((a: any) => {
                    const readyQty = lookupSohQty(
                      sohQtyBySku,
                      a.SAP_Article,
                      a.Serial_Number,
                      a.Barcode_EAN
                    );
                    const accSn = String(a.Serial_Number || "").trim();
                    const accBarcode = String(a.Barcode_EAN || "").trim();
                    return (
                      <div
                        key={a.Acc_ID}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-amber-600 dark:text-amber-400">
                            <Shield className="w-3 h-3 shrink-0" />
                            <CopyableSku sku={a.SAP_Article} prefix="SKU: " className="text-[10px]" />
                            {accSn && <span>• SN: {accSn}</span>}
                            {accBarcode && accBarcode !== accSn && accBarcode !== a.SAP_Article && (
                              <span>• Barcode: {accBarcode}</span>
                            )}
                            {readyQty !== undefined && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-sans font-bold">
                                SOH: {readyQty}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold truncate mt-0.5">
                            {a.Merek} - {a.Nama_Produk}
                          </div>
                          <div className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                            {formatIDR(a.Harga_Promo)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isCartLocked}
                          onClick={() => {
                            onAddAccToCart(a);
                            handleFeedback(a.Nama_Produk);
                          }}
                          className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" /> {isCartLocked ? "BOD Lock" : "Cart"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* FITUR PILIHAN BERTINGKAT (PENGGANTI SIMULASI CEPAT SCAN KOTAK PRODUK) */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                <Filter className="w-3.5 h-3.5" />
                <span>Pilihan Produk Bertingkat (SOH Ready)</span>
              </div>
              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                Hanya stok &gt; 0
              </span>
            </div>

            {/* 1. Kategori Produk: Device / Acc */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProductGroup("DEVICE")}
                className={`py-2 rounded-xl text-xs font-bold border transition ${
                  productGroup === "DEVICE"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                Device ({devices.length})
              </button>
              <button
                type="button"
                onClick={() => setProductGroup("ACC")}
                className={`py-2 rounded-xl text-xs font-bold border transition ${
                  productGroup === "ACC"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                Acc ({accessories.length})
              </button>
            </div>

            {/* 2. Kategori Device / Kategori Acc & 3. Merek */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  {productGroup === "DEVICE" ? "2. Kategori Device" : "2. Kategori Acc"}
                </label>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                >
                  <option value="ALL">Semua Kategori</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  3. Merek
                </label>
                <select
                  value={selectedBrand}
                  onChange={(e) => setSelectedBrand(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                >
                  <option value="ALL">Semua Merek</option>
                  {brandOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 4. Tipe Device / Tipe Acc */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                {productGroup === "DEVICE"
                  ? `4. Tipe Device (${filteredDropdownItems.length} Varian)`
                  : `4. Tipe Acc (${filteredDropdownItems.length} Varian)`}
              </label>
              <select
                value={selectedItemId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
              >
                <option value="">
                  {productGroup === "DEVICE"
                    ? "-- Pilih Tipe Device --"
                    : "-- Pilih Tipe Acc --"}
                </option>
                {productGroup === "DEVICE"
                  ? filteredDropdownItems.map((d: any) => (
                      <option key={d.Device_ID} value={d.Device_ID}>
                        {formatBarcodeDeviceOptionLabel(d)}
                      </option>
                    ))
                  : filteredDropdownItems.map((a: any) => (
                      <option key={a.Acc_ID} value={a.Acc_ID}>
                        {formatBarcodeAccOptionLabel(a)}
                      </option>
                    ))}
              </select>
            </div>

            {/* Preview Kartu Produk Terpilih + Tombol Masuk Cart */}
            {selectedDropdownObject && (
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-500/30 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400">
                    <CopyableSku
                      sku={selectedDropdownObject.SAP_Article}
                      prefix="SKU: "
                      className="text-[10px]"
                    />
                    {productGroup === "DEVICE"
                      ? ((selectedDropdownObject as any).UPC || (selectedDropdownObject as any).Barcode_EAN) && (
                          <span>
                            • UPC:{" "}
                            {(selectedDropdownObject as any).UPC ||
                              (selectedDropdownObject as any).Barcode_EAN}
                          </span>
                        )
                      : (selectedDropdownObject as any).Serial_Number && (
                          <span>• SN: {(selectedDropdownObject as any).Serial_Number}</span>
                        )}
                    {(() => {
                      const selReadyQty =
                        productGroup === "DEVICE"
                          ? lookupSohQty(
                              sohQtyBySku,
                              selectedDropdownObject.SAP_Article,
                              (selectedDropdownObject as any).UPC,
                              (selectedDropdownObject as any).Barcode_EAN
                            )
                          : lookupSohQty(
                              sohQtyBySku,
                              selectedDropdownObject.SAP_Article,
                              (selectedDropdownObject as any).Serial_Number,
                              (selectedDropdownObject as any).Barcode_EAN
                            );
                      return selReadyQty !== undefined ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-sans font-bold">
                          SOH Ready: {selReadyQty}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <div className="text-xs font-bold truncate mt-0.5">
                    {productGroup === "DEVICE"
                      ? `${(selectedDropdownObject as any).Model_Varian} (${(selectedDropdownObject as any).Storage})`
                      : `${(selectedDropdownObject as any).Merek} - ${(selectedDropdownObject as any).Nama_Produk}`}
                  </div>
                  <div className="text-xs font-extrabold text-blue-600 dark:text-blue-400">
                    {formatIDR(
                      productGroup === "DEVICE"
                        ? (selectedDropdownObject as any).Harga_SRP_Promo
                        : (selectedDropdownObject as any).Harga_Promo
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isCartLocked}
                  onClick={() => {
                    if (productGroup === "DEVICE") {
                      onAddDeviceToCart(selectedDropdownObject as MasterDevice);
                      handleFeedback(
                        `${(selectedDropdownObject as any).Model_Varian} (${(selectedDropdownObject as any).Storage})`
                      );
                    } else {
                      onAddAccToCart(selectedDropdownObject as AccessoryItem);
                      handleFeedback((selectedDropdownObject as any).Nama_Produk);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-400 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> {isCartLocked ? "BOD Lock" : "Tambah"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
