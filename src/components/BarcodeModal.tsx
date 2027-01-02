"use client";

import BestSellerBadge from "./BestSellerBadge";
import dynamic from "next/dynamic";
const ProductAdvantages=dynamic(()=>import("./ProductAdvantages"),{ssr:false});
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Filter,
  Headphones,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  ScanBarcode,
  Search,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  X,
} from "lucide-react";
import {
  AccessoryItem,
  ActivePromoRule,
  AppleLobCategory,
  MasterDevice,
  MasterVasItem,
} from "@/types/ascg";
import {
  doesVasMatchQuery,
  getProviderVasItems,
  getVasCascadeOptions,
  getVasEffectivePricing,
  normalizeVasDuration,
} from "@/lib/vasProvider";
import { lookupSohQty, normalizeSkuKey } from "@/lib/storeOperations";
import {
  cleanScannedBarcodeValue,
  computeScannerCropRect,
  doesBarcodeMatchRecord,
  deviceBarcodeIdentity,
  accessoryBarcodeIdentity,
  vasBarcodeIdentity,
  mergeScanIdentities,
  createExactBarcodeResolver,
} from "@/lib/barcodeScanner";
import {
  acquireBarcodeDetector,
  triggerScanSuccessFeedback,
  type BarcodeDetectorInstance,
} from "@/lib/barcodeEngine";
import {
  buildDisambiguatedOptionLabels,
  formatBarcodeAccOptionLabel,
  formatBarcodeDeviceOptionLabel,
  formatDeviceDisplayName,
} from "@/lib/barcodeDropdownFormat";
import {
  cleanUpgradeModelGroupName,
  normalizeAppleLob,
  type FocusedDeviceContext,
} from "@/lib/deviceCatalogRules";
import { compareMasterDeviceSelections, compareMasterAccessorySelections } from "@/lib/deviceSorting";
import { buildEssentialBundlingPlan } from "@/lib/essentialBundling";
import {
  detectBestStandalonePromoDiscount,
  detectPwpPromoForAccessory,
} from "@/lib/promoEngine";
import type { AddableCartItem } from "@/lib/batchCart";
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
  mode?: "modal" | "page";
  directCart?: boolean;
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  allDevices?: MasterDevice[];
  allAccessories?: AccessoryItem[];
  qoalaTiers?: any[];
  masterVas?: MasterVasItem[];
  activePromos?: ActivePromoRule[];
  onAddDeviceToCart: (device: MasterDevice) => void;
  onAddAccToCart: (acc: AccessoryItem) => void;
  onAddVasToCart?: (vas: MasterVasItem) => void;
  onAddBundleToCart?: (items: AddableCartItem[]) => void;
  onNavigateToCompatibleAccessories?: (ctx: FocusedDeviceContext) => void;
  onNavigateToComparison?: (ctx: FocusedDeviceContext & { deviceId?: string }) => void;
  isCartLocked?: boolean;
  sohQtyBySku?: Map<string, number>;
}

const formatIDR = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val || 0);

function computePriceCheckBreakdown(params: {
  kind: "DEVICE" | "ACC";
  item: any;
  activePromos: ActivePromoRule[];
}) {
  const { kind, item, activePromos } = params;
  const sku = String(item?.SAP_Article || "").trim();
  const name =
    kind === "DEVICE"
      ? `${item?.Model_Varian || ""} ${item?.Storage || ""}`.trim()
      : String(item?.Nama_Produk || "").trim();
  const lobOrCat =
    kind === "DEVICE"
      ? String(item?.Kategori || item?.LOB || "")
      : String(item?.Kategori_Aksesoris || "");
  const rawNormal =
    kind === "DEVICE"
      ? Number(item?.MSRP_Normal ?? item?.Harga_Normal ?? item?.Harga_SRP_Promo ?? 0)
      : Number(item?.Harga_Normal ?? item?.Harga_Promo ?? 0);
  const rawPromo =
    kind === "DEVICE"
      ? Number(item?.Harga_SRP_Promo ?? item?.Harga_Normal ?? 0)
      : Number(item?.Harga_Promo ?? item?.Harga_Normal ?? 0);
  const explicitDiscount = Math.max(0, Number(item?.Nominal_Diskon || 0));

  const normalPrice = Math.max(rawNormal, rawPromo, 0);
  const catalogPromoPrice = rawPromo > 0 ? rawPromo : normalPrice;

  const standalone = detectBestStandalonePromoDiscount({
    sku,
    name,
    scope: kind === "DEVICE" ? "Device" : "Accessory",
    lobOrCat,
    basePrice: normalPrice > 0 ? normalPrice : catalogPromoPrice,
    activePromos,
  });

  const catalogDiff =
    explicitDiscount > 0 ? explicitDiscount : Math.max(0, normalPrice - catalogPromoPrice);
  const bestPromoPrice =
    standalone && standalone.promoPrice < catalogPromoPrice
      ? standalone.promoPrice
      : catalogPromoPrice;
  const nominalDiskon = Math.max(
    catalogDiff,
    Math.max(0, normalPrice - bestPromoPrice)
  );
  const activePrice =
    nominalDiskon > 0 && bestPromoPrice >= normalPrice
      ? Math.max(0, normalPrice - nominalDiskon)
      : bestPromoPrice;

  return {
    normalPrice: normalPrice || activePrice,
    activePrice,
    nominalDiskon,
    promoLabel:
      standalone?.rule?.title ||
      (kind === "DEVICE" ? item?.Periode_Promo : item?.Keterangan_Promo) ||
      "",
  };
}

function detectDeviceCategory(d: any): string {
  const explicit = String(d.Kategori || d.LOB || "").trim();
  if (explicit && explicit !== "-") {
    const lowerExplicit = explicit.toLowerCase();
    if (lowerExplicit.includes("airpods")) return "AirPods";
    if (lowerExplicit.includes("ipad")) return "iPad";
    if (lowerExplicit.includes("mac")) return "MacBook";
    if (lowerExplicit.includes("watch")) return "Apple Watch";
    if (lowerExplicit.includes("iphone")) return "iPhone";
    return explicit;
  }
  const raw = `${d.Model_Varian || ""}`.toLowerCase();
  if (raw.includes("airpods")) return "AirPods";
  if (raw.includes("ipad")) return "iPad";
  if (raw.includes("mac")) return "MacBook";
  if (raw.includes("watch")) return "Apple Watch";
  return "iPhone";
}

function detectAccCategory(a: any): string {
  const explicit = String(
    a.Kategori_Aksesoris || a.Kategori_Acc || a.Kategori || ""
  ).trim();
  if (explicit && explicit !== "-") {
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
  mode = "modal",
  directCart = false,
  devices = [],
  accessories = [],
  allDevices = devices,
  allAccessories = accessories,
  qoalaTiers = [],
  masterVas = [],
  activePromos = [],
  onAddDeviceToCart,
  onAddAccToCart,
  onAddVasToCart,
  onAddBundleToCart,
  onNavigateToCompatibleAccessories,
  onNavigateToComparison,
  isCartLocked = false,
  sohQtyBySku,
}: BarcodeModalProps) {
  const [query, setQuery] = useState("");
  const [queryIsScan, setQueryIsScan] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<
    "idle" | "preparing-wasm" | "active" | "detected"
  >("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanSuccessCode, setScanSuccessCode] = useState<string | null>(null);
  const [isPhotoDecoding, setIsPhotoDecoding] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  // Fitur Pilihan Bertingkat & Cek Harga + Essential Bundling Sinkron
  const [productGroup, setProductGroup] = useState<"DEVICE" | "ACC" | "VAS">("DEVICE");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");
  const [selectedVasDuration, setSelectedVasDuration] = useState<string>("ALL");
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [inspectedTarget, setInspectedTarget] = useState<
    | { kind: "DEVICE"; item: any }
    | { kind: "ACC"; item: any }
    | { kind: "VAS"; item: MasterVasItem }
    | null
  >(null);
  const [selectedQoalaDuration, setSelectedQoalaDuration] = useState<12 | 18 | 24>(24);
  const [selectedBundleSkus, setSelectedBundleSkus] = useState<Record<string, boolean>>({});
  const [activeBundleGroupKey, setActiveBundleGroupKey] = useState<string>("ALL");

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

  // Lifecycle kamera hanya bergantung pada isOpen & mode (cleanup kamera saat pindah tab/tutup)
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCameraError(null);
      setScanSuccessCode(null);
      return;
    }
    if (mode === "modal") {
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
    }
    return () => {
      stopCamera();
    };
  }, [isOpen, mode, stopCamera]);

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
              setInspectedTarget(null);
              setSelectedItemId("");
              setQueryIsScan(true);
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
          const isDenied =
            err instanceof Error &&
            /notallowed|permission|denied/i.test(err.name + " " + err.message);
          setCameraError(
            isDenied
              ? 'Izin kamera belum diaktifkan. Izinkan akses kamera di pengaturan browser, atau gunakan tombol "Scan via Foto".'
              : 'Pemindai kamera belum bisa disiapkan. Periksa koneksi internet toko, lalu coba lagi atau gunakan tombol "Scan via Foto" / scanner Bluetooth.'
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

  // Reset filter bertingkat saat ganti Device / Acc / VAS
  useEffect(() => {
    setSelectedCategory("ALL");
    setSelectedBrand("ALL");
    setSelectedVasDuration("ALL");
    setSelectedItemId("");
  }, [productGroup]);

  useEffect(() => {
    if (productGroup === "VAS") {
      setSelectedCategory("ALL");
      setSelectedVasDuration("ALL");
    }
    setSelectedItemId("");
  }, [selectedBrand, productGroup]);

  useEffect(() => {
    if (productGroup === "VAS") {
      setSelectedVasDuration("ALL");
    } else {
      setSelectedBrand("ALL");
    }
    setSelectedItemId("");
  }, [selectedCategory, productGroup]);

  useEffect(() => {
    setSelectedItemId("");
  }, [selectedVasDuration]);

  const startCameraScanner = async () => {
    setCameraError(null);
    setScanSuccessCode(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Kamera langsung belum tersedia di perangkat ini. Gunakan tombol "Scan via Foto" atau pilih produk secara manual di bawah.'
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
        'Akses kamera ditolak atau sedang dipakai aplikasi lain. Izinkan kamera di browser lalu coba lagi, atau gunakan tombol "Scan via Foto".'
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
        image.onerror = () =>
          reject(
            new Error(
              "Foto tidak bisa dibuka. Pilih foto format JPG/PNG yang jelas lalu coba kembali."
            )
          );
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
        throw new Error(
          'Browser ini belum mendukung pembacaan foto barcode. Gunakan scanner Bluetooth atau ketik kode produk secara manual.'
        );
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const barcodes = await detectorRef.current.detect(canvas);
      const cleaned = cleanScannedBarcodeValue(barcodes?.[0]?.rawValue);
      if (!cleaned) {
        setCameraError(
          "Barcode belum terbaca dari foto ini. Foto ulang lebih dekat dengan pencahayaan terang dan tidak terpotong."
        );
        return;
      }

      cooldownUntilRef.current = Date.now() + 1500;
      setScanSuccessCode(cleaned);
      setInspectedTarget(null);
              setSelectedItemId("");
              setQueryIsScan(true);
              setQuery(cleaned);
      triggerScanSuccessFeedback();
      if (cameraActiveRef.current) {
        stopCamera();
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message && !/wasm|canvas|decode/i.test(err.message)
          ? err.message
          : "Barcode dari foto belum berhasil dibaca. Coba foto ulang yang lebih jelas atau ketik kode produk secara manual.";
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

  // Provider VAS only (exclude Qoala protection items)
  const providerVasList = useMemo(() => getProviderVasItems(masterVas), [masterVas]);

  const vasCascade = useMemo(
    () =>
      getVasCascadeOptions(providerVasList, {
        provider: selectedBrand === "ALL" ? "" : selectedBrand,
        kategori: selectedCategory === "ALL" ? "" : selectedCategory,
        durationKey: selectedVasDuration === "ALL" ? "" : selectedVasDuration,
      }),
    [providerVasList, selectedBrand, selectedCategory, selectedVasDuration]
  );

  // Opsi Kategori Device / Kategori Acc / Kategori VAS
  const categoryOptions = useMemo(() => {
    if (productGroup === "VAS") {
      return vasCascade.categories;
    }
    if (productGroup === "DEVICE") {
      const cats = Array.from(new Set(devices.map((d) => detectDeviceCategory(d))));
      return cats.sort(
        (a, b) =>
          BARCODE_LOB_ORDER.indexOf(a as AppleLobCategory) -
          BARCODE_LOB_ORDER.indexOf(b as AppleLobCategory)
      );
    }
    return Array.from(new Set(accessories.map((a) => detectAccCategory(a))));
  }, [productGroup, devices, accessories, vasCascade.categories]);

  // Opsi Merek / Provider berdasarkan Kategori terpilih
  const brandOptions = useMemo(() => {
    if (productGroup === "VAS") {
      return vasCascade.providers;
    }
    if (productGroup === "DEVICE") {
      return ["Apple"];
    }
    const filtered = accessories.filter(
      (a) => selectedCategory === "ALL" || detectAccCategory(a) === selectedCategory
    );
    return Array.from(
      new Set(filtered.map((a) => String(a.Merek || "Apple").trim()).filter(Boolean))
    );
  }, [productGroup, accessories, selectedCategory, vasCascade.providers]);

  // Opsi Tipe Device / Tipe Acc sesuai pilihan bertingkat (urut terbaru -> terlama untuk Device)
  const filteredDropdownItems = useMemo(() => {
    if (productGroup === "VAS") {
      return vasCascade.filteredItems;
    }
    if (productGroup === "DEVICE") {
      return devices
        .filter(
          (d) => selectedCategory === "ALL" || detectDeviceCategory(d) === selectedCategory
        )
        .slice()
        .sort(compareMasterDeviceSelections);
    }
    return accessories.filter((a) => {
      const catOk =
        selectedCategory === "ALL" || detectAccCategory(a) === selectedCategory;
      const brandOk =
        selectedBrand === "ALL" ||
        String(a.Merek || "Apple").trim() === selectedBrand;
      return catOk && brandOk;
    }).sort(compareMasterAccessorySelections);
  }, [productGroup, devices, accessories, selectedCategory, selectedBrand, vasCascade.filteredItems]);

  const dropdownOptionLabels = useMemo(() => {
    if (productGroup === "VAS") {
      return (filteredDropdownItems as MasterVasItem[]).map((v) => {
        const pricing = getVasEffectivePricing(v);
        const dur = normalizeVasDuration(v.durasiTenor);
        return `${v.provider} - ${v.namaLayananVas} (${dur.shortLabel}) · ${formatIDR(
          pricing.activePrice
        )}`;
      });
    }
    return buildDisambiguatedOptionLabels(filteredDropdownItems, {
      getName: (item: any) =>
        productGroup === "DEVICE"
          ? formatBarcodeDeviceOptionLabel(item)
          : formatBarcodeAccOptionLabel(item),
      getPrice: (item: any) =>
        computePriceCheckBreakdown({
          kind: productGroup === "DEVICE" ? "DEVICE" : "ACC",
          item,
          activePromos,
        }).activePrice,
      getSku: (item: any) => String(item?.SAP_Article || ""),
    });
  }, [filteredDropdownItems, productGroup, activePromos]);

  const selectedDropdownObject = useMemo(() => {
    if (!selectedItemId) return null;
    if (productGroup === "VAS") {
      return (
        (filteredDropdownItems as MasterVasItem[]).find(
          (v, idx) => `${v.sku || idx}` === selectedItemId
        ) || null
      );
    }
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

  // Resolve against the full master before restricting to sellable, in-stock products.
  const scanIdentities = useMemo(() => mergeScanIdentities(
    [...allDevices.map(deviceBarcodeIdentity), ...allAccessories.map(accessoryBarcodeIdentity)],
    [...devices.map(deviceBarcodeIdentity), ...accessories.map(accessoryBarcodeIdentity), ...providerVasList.map(vasBarcodeIdentity)]
  ), [allDevices, allAccessories, devices, accessories, providerVasList]);

  const resolveScan = useMemo(() => createExactBarcodeResolver(scanIdentities), [scanIdentities]);
  const matchedResults = useMemo(() => {
    const cleaned = cleanScannedBarcodeValue(query);
    const empty = { matchedDevices: [] as MasterDevice[], matchedAcc: [] as AccessoryItem[], matchedVas: [] as MasterVasItem[], exactCount: 0, ambiguous: false };
    if (!cleaned) return empty;

    const exact = resolveScan(cleaned);
    // A duplicate code in the master must not select the only in-stock record.
    if (exact.length > 1) return { ...empty, exactCount: exact.length, ambiguous: true };
    if (exact.length === 1) {
      const key = exact[0].key;
      return {
        matchedDevices: devices.filter(d => deviceBarcodeIdentity(d).key === key).slice(0, 8),
        matchedAcc: accessories.filter(a => accessoryBarcodeIdentity(a).key === key).slice(0, 8),
        matchedVas: providerVasList.filter(v => vasBarcodeIdentity(v).key === key).slice(0, 8),
        exactCount: 1, ambiguous: false,
      };
    }
    // Scanned codes and typed numeric codes must never fall back to substring matching.
    if (queryIsScan || /^\d[\d\s-]*$/.test(cleaned)) return empty;
    // Manual text searches still show suggestions, but never select them automatically.
    return {
      matchedDevices: devices.filter(d => doesBarcodeMatchRecord(cleaned, [d.Model_Varian])).slice(0, 8),
      matchedAcc: accessories.filter(a => doesBarcodeMatchRecord(cleaned, [a.Nama_Produk, a.Merek])).slice(0, 8),
      matchedVas: providerVasList.filter(v => doesVasMatchQuery(v, cleaned)).slice(0, 8),
      exactCount: 0, ambiguous: false,
    };
  }, [query, queryIsScan, resolveScan, devices, accessories, providerVasList]);

  const handleFeedback = (label: string) => {
    setAddedFeedback(label);
    setTimeout(() => setAddedFeedback(null), 2200);
  };

  // Sinkronkan pilihan dropdown ke inspectedTarget (Kartu Cek Harga)
  useEffect(() => {
    if (selectedDropdownObject) {
      if (productGroup === "VAS") {
        setInspectedTarget({
          kind: "VAS",
          item: selectedDropdownObject as MasterVasItem,
        });
      } else {
        setInspectedTarget({
          kind: productGroup === "DEVICE" ? "DEVICE" : "ACC",
          item: selectedDropdownObject,
        });
      }
    }
  }, [selectedDropdownObject, productGroup]);

  // Jika hasil scan / pencarian SKU mengarah tepat ke 1 produk, otomatis tampilkan di Kartu Cek Harga
  useEffect(() => {
    const devLen = matchedResults.matchedDevices.length;
    const accLen = matchedResults.matchedAcc.length;
    const vasLen = matchedResults.matchedVas.length;
    if (matchedResults.exactCount === 1 && devLen + accLen + vasLen === 1) {
      if (devLen === 1) {
        setInspectedTarget({ kind: "DEVICE", item: matchedResults.matchedDevices[0] });
      } else if (accLen === 1) {
        setInspectedTarget({ kind: "ACC", item: matchedResults.matchedAcc[0] });
      } else {
        setInspectedTarget({ kind: "VAS", item: matchedResults.matchedVas[0] });
      }
    }
  }, [matchedResults]);

  const inspectedTargetKey = inspectedTarget
    ? inspectedTarget.kind === "VAS"
      ? `VAS:${inspectedTarget.item.sku}`
      : `${inspectedTarget.kind}:${String(
          inspectedTarget.item?.SAP_Article ||
            inspectedTarget.item?.Device_ID ||
            inspectedTarget.item?.Acc_ID ||
            ""
        )}`
    : "";

  useEffect(() => {
    setSelectedQoalaDuration(24);
    setSelectedBundleSkus({});
    setActiveBundleGroupKey("ALL");
  }, [inspectedTargetKey]);

  const inspectedPricing = useMemo(() => {
    if (!inspectedTarget) return null;
    if (inspectedTarget.kind === "VAS") {
      const vp = getVasEffectivePricing(inspectedTarget.item);
      return {
        normalPrice: vp.normalPrice,
        activePrice: vp.activePrice,
        nominalDiskon: vp.discountAmount,
        promoLabel: inspectedTarget.item.keteranganPromoBr || "",
      };
    }
    return computePriceCheckBreakdown({
      kind: inspectedTarget.kind,
      item: inspectedTarget.item,
      activePromos,
    });
  }, [inspectedTarget, activePromos]);

  const inspectedDeviceMeta = useMemo(() => {
    if (!inspectedTarget || inspectedTarget.kind !== "DEVICE" || !inspectedPricing) {
      return null;
    }
    const d = inspectedTarget.item;
    const lobRaw = normalizeAppleLob(
      String(d.Kategori || d.LOB || ""),
      String(d.Model_Varian || "")
    );
    const lob: AppleLobCategory = lobRaw === "Other" ? "iPhone" : lobRaw;
    const modelGroup = cleanUpgradeModelGroupName(String(d.Model_Varian || ""), lob);
    const deviceLabel = `${d.Model_Varian || ""} ${d.Storage || ""}`.trim();
    const segment =
      d.Segmen_Target === "Pro/Flagship" ? "Pro/Flagship" : "Base/Entry";

    const bundlingPlan = buildEssentialBundlingPlan({
      lob,
      deviceName: deviceLabel || modelGroup,
      devicePrice: inspectedPricing.activePrice,
      segment,
      accessories,
      qoalaTiers,
      sohQtyBySku,
    });

    return {
      lob,
      modelGroup: modelGroup || String(d.Model_Varian || ""),
      bundlingPlan,
    };
  }, [inspectedTarget, inspectedPricing, accessories, qoalaTiers, sohQtyBySku]);

  const activeQoalaOption = useMemo(() => {
    if (!inspectedDeviceMeta) return null;
    return (
      inspectedDeviceMeta.bundlingPlan.qoalaOptions.find(
        (q) => q.duration === selectedQoalaDuration
      ) || inspectedDeviceMeta.bundlingPlan.qoala24
    );
  }, [inspectedDeviceMeta, selectedQoalaDuration]);

  const effectiveSelectedBundleSkus = useMemo(() => {
    if (!inspectedDeviceMeta) return new Set<string>();
    const set = new Set<string>();
    const hasCustom = Object.keys(selectedBundleSkus).length > 0;
    if (!hasCustom) {
      inspectedDeviceMeta.bundlingPlan.groups.slice(0, 3).forEach((g) => {
        const best = g.options.find((o) => o.isBestSeller) || g.options[0];
        if (best) set.add(best.sku);
      });
    } else {
      Object.entries(selectedBundleSkus).forEach(([sku, checked]) => {
        if (checked) set.add(sku);
      });
    }
    return set;
  }, [inspectedDeviceMeta, selectedBundleSkus]);

  const toggleBundlingAcc = (sku: string) => {
    const baseSelected = Array.from(effectiveSelectedBundleSkus);
    setSelectedBundleSkus((prev) => {
      const next =
        Object.keys(prev).length > 0
          ? { ...prev }
          : Object.fromEntries(baseSelected.map((s) => [s, true]));
      next[sku] = !next[sku];
      return next;
    });
  };

  const selectedBundleAccessoryItems = useMemo(() => {
    if (!inspectedDeviceMeta) return [];
    const items: Array<{
      sku: string;
      name: string;
      price: number;
      brand: string;
    }> = [];
    const seen = new Set<string>();
    inspectedDeviceMeta.bundlingPlan.groups.forEach((grp) => {
      grp.options.forEach((opt) => {
        if (effectiveSelectedBundleSkus.has(opt.sku) && !seen.has(opt.sku)) {
          seen.add(opt.sku);
          const pwp = detectPwpPromoForAccessory({
            sku: opt.sku,
            name: `${opt.brand} ${opt.name}`,
            price: opt.price,
            deviceLob: inspectedDeviceMeta.lob,
            deviceSku: String(inspectedTarget?.item?.SAP_Article || ""),
            activePromos,
          });
          items.push({
            sku: opt.sku,
            name: `${opt.brand} - ${opt.name}`,
            price: pwp ? pwp.promoPrice : opt.price,
            brand: opt.brand,
          });
        }
      });
    });
    return items;
  }, [inspectedDeviceMeta, effectiveSelectedBundleSkus, inspectedTarget, activePromos]);

  const accSnBySku = useMemo(() => {
    const map = new Map<string, string>();
    accessories.forEach((a: any) => {
      const key = normalizeSkuKey(a?.SAP_Article ?? "");
      const sn = String(a?.Serial_Number ?? "").trim();
      if (key && sn) map.set(key, sn);
    });
    return map;
  }, [accessories]);

  const emitAddableItems = (
    items: AddableCartItem[],
    feedbackLabel: string,
    rawDevice?: MasterDevice,
    rawAcc?: AccessoryItem
  ) => {
    if (onAddBundleToCart) {
      onAddBundleToCart(items);
      handleFeedback(feedbackLabel);
      return;
    }
    if (rawDevice) {
      onAddDeviceToCart(rawDevice);
      handleFeedback(feedbackLabel);
      return;
    }
    if (rawAcc) {
      onAddAccToCart(rawAcc);
      handleFeedback(feedbackLabel);
    }
  };

  if (!isOpen) return null;

  const totalFound =
    matchedResults.matchedDevices.length +
    matchedResults.matchedAcc.length +
    matchedResults.matchedVas.length;

  const isPageMode = mode === "page";

  const cardShellClass = isPageMode
    ? "w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col"
    : "w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]";

  const innerContent = (
    <div
      data-testid={isPageMode ? "check-price-page" : "barcode-modal-dialog"}
      className={cardShellClass}
    >
      {/* Header */}
      <div className="bg-slate-950 text-white px-4 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="p-1.5 sm:p-2 rounded-xl bg-blue-500/15 text-blue-400 shrink-0">
            <ScanBarcode className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold truncate">
              Scan Barcode
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              Kamera, scanner Bluetooth, UPC / SN / SKU / Article Mapemall, atau pilih varian produk
            </p>
          </div>
        </div>
        {!isPageMode && (
          <button
            type="button"
            aria-label="Tutup modal barcode"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Body */}
      <div
        className={`p-3.5 sm:p-5 space-y-4 ${
          isPageMode ? "" : "overflow-y-auto"
        }`}
      >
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
              className={`relative rounded-xl overflow-hidden bg-black aspect-video max-h-[340px] border-2 transition-colors ${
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
                  <span>Menyiapkan scanner...</span>
                </>
              ) : cameraStatus === "detected" ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Barcode terbaca: {scanSuccessCode}</span>
                </>
              ) : (
                <>
                  <ScanBarcode className="w-3.5 h-3.5 shrink-0" />
                  <span>Arahkan barcode ke kotak hijau</span>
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
              autoFocus={!isPageMode}
              data-testid="barcode-search-input"
              value={query}
              onChange={(e) => { setInspectedTarget(null); setSelectedItemId(""); setQueryIsScan(false); setQuery(e.target.value); }}
              placeholder="Scan / ketik UPC, SN, Barcode, atau SKU..."
              className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-xl text-base sm:text-sm bg-slate-50 dark:bg-slate-800 border-2 border-blue-500/70 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              data-testid="barcode-camera-toggle-btn"
              onClick={cameraActive ? stopCamera : startCameraScanner}
              className={`flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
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
              className="flex-1 sm:flex-initial min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border border-slate-300 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 shrink-0 transition disabled:opacity-60"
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
            <span>{addedFeedback} {directCart ? "— cek ringkasan keranjang customer." : "siap dimasukkan ke Keranjang Tujuan."}</span>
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
                {matchedResults.ambiguous ? <>Kode <strong>{query}</strong> terdaftar pada beberapa artikel. Jangan gunakan kode ini; pilih produk berdasarkan artikel yang benar.</> : <>Kode <strong>{query}</strong> tidak ditemukan pada stok SOH &gt; 0.</>}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {matchedResults.matchedDevices.map((d: any) => {
                  const readyQty = lookupSohQty(
                    sohQtyBySku,
                    d.SAP_Article,
                    d.UPC,
                    d.Barcode_EAN
                  );
                  const devUpc = String(d.UPC || d.Barcode_EAN || "").trim();
                  const pricing = computePriceCheckBreakdown({
                    kind: "DEVICE",
                    item: d,
                    activePromos,
                  });
                  const isFocused =
                    inspectedTarget?.kind === "DEVICE" &&
                    inspectedTarget.item?.SAP_Article === d.SAP_Article;
                  return (
                    <div
                      key={d.Device_ID}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 transition ${
                        isFocused
                          ? "bg-blue-50/80 dark:bg-blue-950/30 border-blue-500"
                          : "bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setInspectedTarget({ kind: "DEVICE", item: d })}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-blue-600 dark:text-blue-400">
                          <Smartphone className="w-3 h-3 shrink-0" />
                          <span>SKU: {d.SAP_Article}</span>
                          {devUpc && <span>• UPC: {devUpc}</span>}
                          {readyQty !== undefined && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-sans font-bold">
                              SOH: {readyQty}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold whitespace-normal break-words mt-0.5 text-slate-900 dark:text-white">
                          {formatDeviceDisplayName(d.Model_Varian, d.Storage)}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatIDR(pricing.activePrice)}
                          </span>
                          {pricing.nominalDiskon > 0 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300">
                              Hemat {formatIDR(pricing.nominalDiskon)}
                            </span>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={isCartLocked}
                        onClick={() =>
                          emitAddableItems(
                            [
                              {
                                id: d.Device_ID || d.SAP_Article,
                                sku: d.SAP_Article,
                                name: formatDeviceDisplayName(d.Model_Varian, d.Storage),
                                category: "Device",
                                segmen: d.Segmen_Target,
                                brand: "Apple",
                                price: pricing.activePrice,
                                qty: 1,
                              },
                            ],
                            formatDeviceDisplayName(d.Model_Varian, d.Storage),
                            d
                          )
                        }
                        className="px-2.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isCartLocked ? "BOD" : "Cart"}</span>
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
                  const pricing = computePriceCheckBreakdown({
                    kind: "ACC",
                    item: a,
                    activePromos,
                  });
                  const isFocused =
                    inspectedTarget?.kind === "ACC" &&
                    inspectedTarget.item?.SAP_Article === a.SAP_Article;
                  return (
                    <div
                      key={a.Acc_ID}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 transition ${
                        isFocused
                          ? "bg-blue-50/80 dark:bg-blue-950/30 border-blue-500"
                          : "bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setInspectedTarget({ kind: "ACC", item: a })}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-amber-600 dark:text-amber-400">
                          <Shield className="w-3 h-3 shrink-0" />
                          <span>SKU: {a.SAP_Article}</span>
                          {accSn && <span>• SN: {accSn}</span>}
                          {readyQty !== undefined && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-sans font-bold">
                              SOH: {readyQty}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold whitespace-normal break-words mt-0.5 text-slate-900 dark:text-white">
                          {a.Merek} - {a.Nama_Produk}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatIDR(pricing.activePrice)}
                          </span>
                          {pricing.nominalDiskon > 0 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300">
                              Hemat {formatIDR(pricing.nominalDiskon)}
                            </span>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={isCartLocked}
                        onClick={() =>
                          emitAddableItems(
                            [
                              {
                                id: a.Acc_ID || `ACC-${a.SAP_Article}`,
                                sku: a.SAP_Article,
                                name: `${a.Merek} - ${a.Nama_Produk}`,
                                category: "Accessory",
                                brand: a.Merek,
                                price: pricing.activePrice,
                                qty: 1,
                              },
                            ],
                            a.Nama_Produk,
                            undefined,
                            a
                          )
                        }
                        className="px-2.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isCartLocked ? "BOD" : "Cart"}</span>
                      </button>
                    </div>
                  );
                })}

                {matchedResults.matchedVas.map((v, idx) => {
                  const vp = getVasEffectivePricing(v);
                  const dur = normalizeVasDuration(v.durasiTenor);
                  const isFocused =
                    inspectedTarget?.kind === "VAS" &&
                    inspectedTarget.item.sku === v.sku;
                  return (
                    <div
                      key={`${v.sku || idx}-vas`}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 transition ${
                        isFocused
                          ? "bg-teal-50/80 dark:bg-teal-950/30 border-teal-500"
                          : "bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setInspectedTarget({ kind: "VAS", item: v })}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-teal-700 dark:text-teal-300">
                          <span>SKU: {v.sku}</span>
                          {v.articleMapemall && <span>• MAP: {v.articleMapemall}</span>}
                          <span className="px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-800 dark:text-teal-200 font-sans font-bold">
                            {dur.shortLabel}
                          </span>
                        </div>
                        <div className="text-xs font-bold whitespace-normal break-words mt-0.5 text-slate-900 dark:text-white">
                          {v.provider} - {v.namaLayananVas}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatIDR(vp.activePrice)}
                          </span>
                          {vp.discountAmount > 0 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300">
                              Hemat {formatIDR(vp.discountAmount)}
                            </span>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={isCartLocked}
                        onClick={() => {
                          if (onAddVasToCart) {
                            onAddVasToCart(v);
                            handleFeedback(v.namaLayananVas);
                          } else {
                            emitAddableItems(
                              [
                                {
                                  id: `VAS-${v.sku}`,
                                  sku: v.sku,
                                  name: `${v.provider} - ${v.namaLayananVas}`,
                                  category: "VAS",
                                  brand: v.provider,
                                  price: vp.activePrice,
                                  qty: 1,
                                },
                              ],
                              v.namaLayananVas
                            );
                          }
                        }}
                        className="px-2.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isCartLocked ? "BOD" : "Cart"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* KARTU CEK HARGA TERFOKUS + ESSENTIAL BUNDLING OTOMATIS (KHUSUS DEVICE) */}
        {inspectedTarget && inspectedPricing && (() => {
          if (inspectedTarget.kind === "VAS") {
            const v = inspectedTarget.item;
            const vp = getVasEffectivePricing(v);
            const dur = normalizeVasDuration(v.durasiTenor);
            return (
              <div
                data-testid="check-price-card-vas"
                className="rounded-2xl border-2 border-teal-500/40 bg-gradient-to-br from-teal-50/80 via-white to-slate-50 dark:from-teal-950/30 dark:via-slate-900 dark:to-slate-900 p-4 sm:p-5 space-y-4 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-teal-600 text-white">
                        VAS Provider
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {v.provider}
                      </span>
                      {v.statusLayanan && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          {v.statusLayanan}
                        </span>
                      )}
                      <CopyableSku sku={v.sku} prefix="SKU: " className="text-[11px]" />
                      {v.articleMapemall && (
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          • Article Mapemall: {v.articleMapemall}
                        </span>
                      )}
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                      {v.namaLayananVas}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {v.kategoriVas} · {dur.label}
                      {v.tipeLayananKuota ? ` · ${v.tipeLayananKuota}` : ""}
                    </p>
                  </div>

                  <div className="sm:text-right shrink-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Harga Jual Aktif
                    </div>
                    <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatIDR(vp.activePrice)}
                    </div>
                  </div>
                </div>

                {/* Harga Normal, Aktif, Diskon */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 p-3 rounded-xl bg-white/90 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Harga Normal (SRP)</div>
                    <div
                      className={`text-xs sm:text-sm font-bold tabular-nums mt-0.5 ${
                        vp.discountAmount > 0
                          ? "line-through text-slate-400"
                          : "text-slate-800 dark:text-slate-200"
                      }`}
                    >
                      {formatIDR(vp.normalPrice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Harga Aktif</div>
                    <div className="text-xs sm:text-sm font-extrabold text-teal-600 dark:text-teal-400 tabular-nums mt-0.5">
                      {formatIDR(vp.activePrice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Nominal Diskon</div>
                    <div
                      className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 ${
                        vp.discountAmount > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-500"
                      }`}
                    >
                      {vp.discountAmount > 0 ? `Hemat ${formatIDR(vp.discountAmount)}` : "Rp 0"}
                    </div>
                  </div>
                </div>

                {/* 16-column Detail Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Kompatibilitas Device</div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{v.kompatibilitasDevice || "-"}</div>
                  </div>
                  <div className="rounded-xl bg-white/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Tier Harga VAS</div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{v.tierHargaVas || "-"}</div>
                  </div>
                  <div className="rounded-xl bg-white/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Promo &amp; BR</div>
                    <div className="font-semibold text-amber-700 dark:text-amber-300">{v.keteranganPromoBr || "-"}</div>
                  </div>
                  <div className="rounded-xl bg-white/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Rekomendasi Bundling Store</div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{v.rekomendasiBundling || "-"}</div>
                  </div>
                  <div className="sm:col-span-2 rounded-xl bg-white/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Benefit &amp; Cakupan Layanan</div>
                    <div className="font-medium text-slate-700 dark:text-slate-200 leading-relaxed">{v.benefitCakupan || "-"}</div>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    data-testid="check-price-add-vas-btn"
                    disabled={isCartLocked}
                    onClick={() => {
                      if (onAddVasToCart) {
                        onAddVasToCart(v);
                        handleFeedback(v.namaLayananVas);
                      } else {
                        emitAddableItems(
                          [
                            {
                              id: `VAS-${v.sku}`,
                              sku: v.sku,
                              name: `${v.provider} - ${v.namaLayananVas}`,
                              category: "VAS",
                              brand: v.provider,
                              price: vp.activePrice,
                              qty: 1,
                            },
                          ],
                          v.namaLayananVas
                        );
                      }
                    }}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{isCartLocked ? "Terkunci (BOD)" : "Masukkan ke Keranjang"}</span>
                  </button>
                </div>
              </div>
            );
          }

          const isDevice = inspectedTarget.kind === "DEVICE";
          const item = inspectedTarget.item;
          const readyQty = isDevice
            ? lookupSohQty(sohQtyBySku, item.SAP_Article, item.UPC, item.Barcode_EAN)
            : lookupSohQty(
                sohQtyBySku,
                item.SAP_Article,
                item.Serial_Number,
                item.Barcode_EAN
              );
          const codeExtra = isDevice
            ? item.UPC || item.Barcode_EAN
            : item.Serial_Number || item.Barcode_EAN;
          const displayTitle = isDevice
            ? `${formatDeviceDisplayName(item.Model_Varian, item.Storage)}${
                item.Warna && item.Warna !== "-" ? ` • ${item.Warna}` : ""
              }`
            : `${item.Merek} - ${item.Nama_Produk}`;

          const bundlingPlan = inspectedDeviceMeta?.bundlingPlan || null;
          const visibleGroups =
            bundlingPlan && activeBundleGroupKey !== "ALL"
              ? bundlingPlan.groups.filter((g) => g.key === activeBundleGroupKey)
              : bundlingPlan?.groups || [];
          const accSubtotal = selectedBundleAccessoryItems.reduce(
            (sum, x) => sum + x.price,
            0
          );
          const qoalaPrice = activeQoalaOption?.price || 0;
          const grandTotal = inspectedPricing.activePrice + qoalaPrice + accSubtotal;

          return (
            <div className="space-y-4">
              {/* Kartu Cek Harga Utama */}
              <div
                data-testid="check-price-card"
                className="rounded-2xl border-2 border-blue-500/40 bg-gradient-to-br from-blue-50/80 via-white to-slate-50 dark:from-blue-950/30 dark:via-slate-900 dark:to-slate-900 p-4 sm:p-5 space-y-3.5 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                          isDevice
                            ? "bg-blue-600 text-white"
                            : "bg-amber-500 text-slate-950"
                        }`}
                      >
                        {isDevice ? "Unit Apple" : "Aksesoris"}
                      </span>
                      <CopyableSku
                        sku={item.SAP_Article}
                        prefix="SKU: "
                        className="text-[11px]"
                      />
                      {codeExtra && (
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          • {isDevice ? "UPC" : "SN"}: {codeExtra}
                        </span>
                      )}
                      {readyQty !== undefined && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                          SOH: {readyQty}
                        </span>
                      )}
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                      {displayTitle}
                    </h3>
                  </div>

                  <div className="sm:text-right shrink-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Harga Promo
                    </div>
                    <div
                      data-testid="check-price-active-price"
                      className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums"
                    >
                      {formatIDR(inspectedPricing.activePrice)}
                    </div>
                  </div>
                </div>

                {/* Grid Harga Normal, Harga Promo, Nominal Diskon */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 p-3 rounded-xl bg-white/90 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Harga Normal
                    </div>
                    <div
                      className={`text-xs sm:text-sm font-bold tabular-nums sm:mt-0.5 ${
                        inspectedPricing.nominalDiskon > 0
                          ? "line-through text-slate-400"
                          : "text-slate-800 dark:text-slate-200"
                      }`}
                    >
                      {formatIDR(inspectedPricing.normalPrice)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:block pt-2 border-t border-slate-200/70 dark:border-slate-700/70 sm:pt-0 sm:border-t-0">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Harga Promo
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold text-blue-600 dark:text-blue-400 tabular-nums sm:mt-0.5">
                      {formatIDR(inspectedPricing.activePrice)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:block pt-2 border-t border-slate-200/70 dark:border-slate-700/70 sm:pt-0 sm:border-t-0">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Nominal Diskon
                    </div>
                    <div
                      data-testid="check-price-discount-amount"
                      className={`text-xs sm:text-sm font-extrabold tabular-nums sm:mt-0.5 ${
                        inspectedPricing.nominalDiskon > 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-500"
                      }`}
                    >
                      {inspectedPricing.nominalDiskon > 0
                        ? `Hemat ${formatIDR(inspectedPricing.nominalDiskon)}`
                        : "Rp 0"}
                    </div>
                  </div>
                </div>

                {isDevice && (directCart || !activeQoalaOption) && <button type="button" disabled={isCartLocked} onClick={()=>emitAddableItems([{id:item.Device_ID||item.SAP_Article,sku:item.SAP_Article,name:item.Model_Varian,category:"Device",segmen:item.Segmen_Target,brand:"Apple",price:inspectedPricing.activePrice,qty:1}],item.Model_Varian,item)} className="min-h-[44px] rounded-xl bg-blue-600 px-4 py-2 text-white font-bold text-sm">+ Unit Saja</button>}
                {/* Tombol Aksi Aksesoris (Non-Device: tanpa Essential Bundling) */}
                {!isDevice && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      data-testid="check-price-add-acc-btn"
                      disabled={isCartLocked}
                      onClick={() =>
                        emitAddableItems(
                          [
                            {
                              id: item.Acc_ID || `ACC-${item.SAP_Article}`,
                              sku: item.SAP_Article,
                              name: `${item.Merek} - ${item.Nama_Produk}`,
                              category: "Accessory",
                              brand: item.Merek,
                              price: inspectedPricing.activePrice,
                              qty: 1,
                            },
                          ],
                          item.Nama_Produk,
                          undefined,
                          item
                        )
                      }
                      className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {isCartLocked ? "Terkunci (BOD)" : "Masukkan ke Keranjang"}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Essential Bundling Otomatis (HANYA untuk Device) */}
              {isDevice && bundlingPlan && activeQoalaOption && inspectedDeviceMeta && (
                <section
                  data-testid="check-price-essential-bundling"
                  aria-label="Essential Bundling"
                  className="rounded-2xl bg-teal-50/90 border border-teal-300 border-l-4 border-l-teal-500 text-teal-950 dark:bg-teal-950/60 dark:border-teal-500/45 dark:border-l-4 dark:border-l-teal-400 dark:text-teal-50 p-4 sm:p-5 shadow-md space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-teal-200 dark:border-teal-500/30">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                          Essential Bundling • {bundlingPlan.lob} ({bundlingPlan.segment})
                        </span>
                      </div>
                      <h4 className="text-sm sm:text-base font-extrabold mt-0.5 text-teal-950 dark:text-white">
                        {inspectedDeviceMeta.modelGroup}
                      </h4>
                    </div>

                    <div className="sm:text-right shrink-0">
                      <div className="text-[11px] text-slate-600 dark:text-teal-200/80">
                        Total Estimasi (Unit + Qoala {activeQoalaOption.duration}B +{" "}
                        {selectedBundleAccessoryItems.length} Acc)
                      </div>
                      <div
                        data-testid="check-price-bundle-grand-total"
                        className="text-lg sm:text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums"
                      >
                        {formatIDR(grandTotal)}
                      </div>
                    </div>
                  </div>

                  {/* Proteksi Qoala 12 / 18 / 24 Bulan (Default 24★) */}
                  <div className="p-3 rounded-xl bg-white border border-teal-200/90 dark:bg-slate-900/75 dark:border-teal-500/35 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                          {activeQoalaOption.name}
                        </div>
                        <div className="text-[11px] text-teal-700 dark:text-teal-300">
                          Tier {activeQoalaOption.rangeLabel} • SKU: {activeQoalaOption.sku}
                        </div>
                      </div>
                      <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                        <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatIDR(activeQoalaOption.price)}
                        </div>
                        <button
                          type="button"
                          data-testid="check-price-add-qoala-btn"
                          disabled={isCartLocked}
                          aria-label={`Tambah ${activeQoalaOption.name} ke keranjang`}
                          onClick={(e) => {
                            e.stopPropagation();
                            emitAddableItems(
                              [
                                {
                                  id: `QOALA-${activeQoalaOption.sku}`,
                                  sku: activeQoalaOption.sku,
                                  name: activeQoalaOption.name,
                                  category: "Qoala",
                                  brand: "Qoala",
                                  price: Number(activeQoalaOption.price || 0),
                                  qty: 1,
                                },
                              ],
                              activeQoalaOption.name
                            );
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 disabled:text-white text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 whitespace-nowrap shadow-sm transition"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span>{isCartLocked ? "Terkunci (BOD)" : "Keranjang"}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-teal-200/70 dark:border-teal-500/25">
                      {bundlingPlan.qoalaOptions.map((qOpt) => {
                        const isSel = qOpt.duration === activeQoalaOption.duration;
                        return (
                          <button
                            key={qOpt.duration}
                            type="button"
                            aria-pressed={isSel}
                            onClick={() => setSelectedQoalaDuration(qOpt.duration)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1.5 border transition ${
                              isSel
                                ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                                : "bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 dark:hover:bg-teal-800/50"
                            }`}
                          >
                            <span>{qOpt.duration} Bln</span>
                            {qOpt.isRecommended && (
                              <span
                                className={`px-1 py-0.5 rounded text-[9px] font-black uppercase ${
                                  isSel
                                    ? "bg-white/20 text-white"
                                    : "bg-amber-400 text-slate-950"
                                }`}
                              >
                                ★ Rekomendasi
                              </span>
                            )}
                            <span className="font-mono opacity-85">
                              ({formatIDR(qOpt.price)})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Aksesoris Kompatibel SOH > 0 */}
                  {bundlingPlan.groups.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-nowrap sm:flex-wrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        <button
                          type="button"
                          onClick={() => setActiveBundleGroupKey("ALL")}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition ${
                            activeBundleGroupKey === "ALL"
                              ? "bg-teal-600 text-white border-teal-600"
                              : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 dark:hover:bg-teal-800/50"
                          }`}
                        >
                          Semua ({bundlingPlan.groups.length})
                        </button>
                        {bundlingPlan.groups.map((grp) => (
                          <button
                            key={grp.key}
                            type="button"
                            onClick={() => setActiveBundleGroupKey(grp.key)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 border transition ${
                              activeBundleGroupKey === grp.key
                                ? "bg-teal-600 text-white border-teal-600"
                                : "bg-white text-teal-900 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/40 dark:text-teal-100 dark:border-teal-500/30 dark:hover:bg-teal-800/50"
                            }`}
                          >
                            {grp.key === "airpods" && <Headphones className="w-3 h-3" />}
                            <span>{grp.label}</span>
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {visibleGroups.map((grp) => (
                          <div
                            key={grp.key}
                            className="rounded-xl bg-white border border-teal-200/80 text-slate-900 dark:bg-slate-900/75 dark:border-teal-500/30 dark:text-slate-100 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-teal-950 dark:text-teal-50">
                                {grp.label}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-teal-500/20 dark:text-teal-200">
                                {grp.options.length} Opsi
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              {grp.options.map((opt) => {
                                const isChecked = effectiveSelectedBundleSkus.has(opt.sku);
                                const pwp = detectPwpPromoForAccessory({
                                  sku: opt.sku,
                                  name: `${opt.brand} ${opt.name}`,
                                  price: opt.price,
                                  deviceLob: inspectedDeviceMeta.lob,
                                  deviceSku: item.SAP_Article,
                                  activePromos,
                                });
                                const sn = accSnBySku.get(normalizeSkuKey(opt.sku));
                                const sohQty = lookupSohQty(sohQtyBySku, opt.sku);

                                return (
                                  <div key={opt.sku}>
                                  <button
                                    type="button"
                                    aria-pressed={isChecked}
                                    onClick={() => toggleBundlingAcc(opt.sku)}
                                    className={`w-full text-left p-2 rounded-lg border flex items-center justify-between gap-2 transition ${
                                      isChecked
                                        ? "bg-teal-50 border-teal-500 dark:bg-teal-500/20 dark:border-teal-400/60"
                                        : "bg-slate-50/70 border-teal-200/60 hover:bg-teal-50/70 dark:bg-slate-950/50 dark:border-teal-500/20 dark:hover:bg-teal-900/30"
                                    }`}
                                  >
                                    <div className="flex items-start gap-2 min-w-0 flex-1">
                                      <span
                                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                          isChecked
                                            ? "bg-teal-600 border-teal-600 text-white"
                                            : "border-teal-400 dark:border-teal-500/60"
                                        }`}
                                      >
                                        {isChecked && <Check className="w-3 h-3" />}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1">
                                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 dark:bg-teal-500/20 dark:text-teal-200">
                                            {opt.brand}
                                          </span>
                                          {opt.isBestSeller && (
                                            <BestSellerBadge />
                                          )}
                                          {pwp && (
                                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-500 text-white dark:bg-emerald-400 dark:text-slate-950">
                                              {pwp.badgeText}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-xs font-semibold text-slate-900 dark:text-white whitespace-normal break-words mt-0.5">
                                          {opt.name}
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-600 dark:text-teal-200/75 whitespace-normal break-words">
                                          SKU: {opt.sku}
                                          {sn ? ` • SN: ${sn}` : ""}
                                          {sohQty !== undefined ? ` • SOH: ${sohQty}` : ""}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                        {formatIDR(pwp ? pwp.promoPrice : opt.price)}
                                      </div>
                                      {pwp && (
                                        <div className="text-[10px] text-slate-400 dark:text-teal-200/60 line-through whitespace-nowrap">
                                          {formatIDR(opt.price)}
                                        </div>
                                      )}
                                    </div>
                                  </button>
                                  {isPageMode&&<ProductAdvantages sku={opt.sku} brand={opt.brand} category={String(accessories.find(a=>normalizeSkuKey(a.SAP_Article)===normalizeSkuKey(opt.sku))?.Kategori_Aksesoris??opt.categoryLabel)} name={opt.name}/>}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Breakdown Harga + 4 Tombol Aksi Wajib */}
                  <div className="pt-3 border-t border-teal-200 dark:border-teal-500/30 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-white rounded-xl p-2.5 border border-teal-200/80 dark:bg-slate-900/75 dark:border-teal-500/30">
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-teal-200/75">Harga Unit</div>
                        <div className="font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatIDR(inspectedPricing.activePrice)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-teal-200/75">
                          Qoala ({activeQoalaOption.duration}B)
                        </div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatIDR(qoalaPrice)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-teal-200/75">
                          Aksesoris ({selectedBundleAccessoryItems.length})
                        </div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatIDR(accSubtotal)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-teal-200/75">Total Estimasi</div>
                        <div className="font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatIDR(grandTotal)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        {onNavigateToCompatibleAccessories && (
                          <button
                            type="button"
                            data-testid="check-price-to-acc-btn"
                            onClick={() =>
                              onNavigateToCompatibleAccessories({
                                lob: inspectedDeviceMeta.lob,
                                model: inspectedDeviceMeta.modelGroup,
                                sku: item.SAP_Article,
                                price: inspectedPricing.activePrice,
                              })
                            }
                            className="min-h-[38px] px-3 py-2 rounded-xl bg-white text-teal-900 border border-teal-300 hover:bg-teal-100 dark:bg-teal-900/50 dark:text-teal-100 dark:border-teal-500/40 dark:hover:bg-teal-800/60 text-xs font-bold inline-flex items-center gap-1.5 transition"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" />
                            <span>Lihat Aksesoris Kompatibel</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onNavigateToComparison && (
                          <button
                            type="button"
                            data-testid="check-price-to-compare-btn"
                            onClick={() =>
                              onNavigateToComparison({
                                lob: inspectedDeviceMeta.lob,
                                model: inspectedDeviceMeta.modelGroup,
                                sku: item.SAP_Article,
                                price: inspectedPricing.activePrice,
                                deviceId: item.Device_ID,
                              })
                            }
                            className="min-h-[38px] px-3 py-2 rounded-xl bg-white text-teal-900 border border-teal-300 hover:bg-teal-100 dark:bg-teal-900/50 dark:text-teal-100 dark:border-teal-500/40 dark:hover:bg-teal-800/60 text-xs font-bold inline-flex items-center gap-1.5 transition"
                          >
                            <Layers className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" />
                            <span>Bandingkan / Upgrade</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        {!directCart && (
                        <button
                          type="button"
                          data-testid="check-price-add-unit-btn"
                          disabled={isCartLocked}
                          onClick={() =>
                            emitAddableItems(
                              [
                                {
                                  id: item.Device_ID || item.SAP_Article,
                                  sku: item.SAP_Article,
                                  name: `${item.Model_Varian}${
                                    item.Storage && item.Storage !== "-" ? ` (${item.Storage})` : ""
                                  }`,
                                  category: "Device",
                                  segmen: item.Segmen_Target,
                                  brand: "Apple",
                                  price: inspectedPricing.activePrice,
                                  qty: 1,
                                },
                              ],
                              `${item.Model_Varian}${
                                item.Storage && item.Storage !== "-" ? ` (${item.Storage})` : ""
                              }`,
                              item
                            )
                          }
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white text-teal-900 border border-teal-300 hover:bg-teal-100 disabled:opacity-45 dark:bg-teal-900/50 dark:text-teal-100 dark:border-teal-500/40 dark:hover:bg-teal-800/60 text-xs font-bold transition"
                        >
                          {isCartLocked ? "Terkunci (BOD)" : "+ Unit Saja"}
                        </button>
                        )}

                        <button
                          type="button"
                          data-testid="check-price-add-bundle-btn"
                          disabled={isCartLocked}
                          onClick={() => {
                            const bundleItems: AddableCartItem[] = [
                              {
                                id: item.Device_ID || item.SAP_Article,
                                sku: item.SAP_Article,
                                name: `${item.Model_Varian}${
                                  item.Storage && item.Storage !== "-" ? ` (${item.Storage})` : ""
                                }`,
                                category: "Device",
                                segmen: item.Segmen_Target,
                                brand: "Apple",
                                price: inspectedPricing.activePrice,
                                qty: 1,
                              },
                              {
                                id: `QOALA-${activeQoalaOption.sku}`,
                                sku: activeQoalaOption.sku,
                                name: activeQoalaOption.name,
                                category: "Qoala",
                                brand: "Qoala",
                                price: Number(activeQoalaOption.price || 0),
                                qty: 1,
                              },
                              ...selectedBundleAccessoryItems.map((acc) => ({
                                id: `ACC-${acc.sku}`,
                                sku: acc.sku,
                                name: acc.name,
                                category: "Accessory" as const,
                                brand: acc.brand,
                                price: acc.price,
                                qty: 1,
                              })),
                            ];
                            emitAddableItems(
                              bundleItems,
                              `${item.Model_Varian} + Essential Bundling`,
                              item
                            );
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-400 disabled:text-white text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow transition"
                        >
                          <ShoppingBag className="w-4 h-4" />
                          <span>
                            {isCartLocked
                              ? "Jalankan BOD untuk Cart"
                              : "+ Unit & Essential Bundling"}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>
          );
        })()}

        {/* FITUR PILIHAN PRODUK BERTINGKAT (SOH READY) */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              <Filter className="w-3.5 h-3.5" />
              <span>Pilihan Produk</span>
            </div>
            <div className="flex items-center gap-2">
              {productGroup === "VAS" && (
                <button
                  type="button"
                  data-testid="vas-filter-reset-btn"
                  onClick={() => {
                    setSelectedBrand("ALL");
                    setSelectedCategory("ALL");
                    setSelectedVasDuration("ALL");
                    setSelectedItemId("");
                    setQuery("");
                  }}
                  className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 underline underline-offset-2"
                >
                  Reset Filter
                </button>
              )}
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                {productGroup === "VAS" ? "Provider (Non-Qoala)" : "Cek Stok SOH > 0"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-testid="barcode-tab-device"
              onClick={() => setProductGroup("DEVICE")}
              className={`min-h-[40px] py-2 rounded-xl text-xs font-bold border transition ${
                productGroup === "DEVICE"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              Device ({devices.length})
            </button>
            <button
              type="button"
              data-testid="barcode-tab-acc"
              onClick={() => setProductGroup("ACC")}
              className={`min-h-[40px] py-2 rounded-xl text-xs font-bold border transition ${
                productGroup === "ACC"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              Aksesoris ({accessories.length})
            </button>
            <button
              type="button"
              data-testid="barcode-tab-vas"
              onClick={() => setProductGroup("VAS")}
              className={`min-h-[40px] py-2 rounded-xl text-xs font-bold border transition ${
                productGroup === "VAS"
                  ? "bg-teal-600 text-white border-teal-600"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              VAS ({providerVasList.length})
            </button>
          </div>

          {productGroup === "VAS" ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Provider / Brand
                </label>
                <select
                  data-testid="vas-provider-select"
                  value={selectedBrand}
                  onChange={(e) => setSelectedBrand(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                >
                  <option value="ALL">Semua Provider</option>
                  {vasCascade.providers.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Kategori VAS
                </label>
                <select
                  data-testid="vas-category-select"
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                >
                  <option value="ALL">Semua Kategori</option>
                  {vasCascade.categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Durasi / Tenor Kontrak
                </label>
                <select
                  data-testid="vas-duration-select"
                  value={selectedVasDuration}
                  onChange={(e) => setSelectedVasDuration(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                >
                  <option value="ALL">Semua Durasi</option>
                  {vasCascade.durations.map((dur) => (
                    <option key={dur.key} value={dur.key}>
                      {dur.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  {productGroup === "DEVICE" ? "Kategori Device" : "Kategori Acc"}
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
                  Merek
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
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Pilih Produk ({filteredDropdownItems.length})
            </label>
            <select
              data-testid="check-price-variant-select"
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
            >
              <option value="">-- Pilih Produk --</option>
              {productGroup === "DEVICE"
                ? filteredDropdownItems.map((d: any, idx: number) => (
                    <option key={d.Device_ID} value={d.Device_ID}>
                      {dropdownOptionLabels[idx] || formatBarcodeDeviceOptionLabel(d)}
                    </option>
                  ))
                : productGroup === "ACC"
                ? filteredDropdownItems.map((a: any, idx: number) => (
                    <option key={a.Acc_ID} value={a.Acc_ID}>
                      {dropdownOptionLabels[idx] || formatBarcodeAccOptionLabel(a)}
                    </option>
                  ))
                : (filteredDropdownItems as MasterVasItem[]).map((v, idx) => (
                    <option key={`${v.sku || idx}`} value={`${v.sku || idx}`}>
                      {dropdownOptionLabels[idx]}
                    </option>
                  ))}
            </select>
            {productGroup === "VAS" && providerVasList.length === 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                Belum ada data layanan VAS Provider yang tersedia. Upload sheet PRICELIST VAS dari tombol Upload Data di sidebar.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (isPageMode) {
    return innerContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/75 backdrop-blur-sm">
      {innerContent}
    </div>
  );
}
