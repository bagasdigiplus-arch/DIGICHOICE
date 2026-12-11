"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Filter,
  Plus,
  ScanBarcode,
  Search,
  Shield,
  Smartphone,
  X,
} from "lucide-react";
import { AccessoryItem, AppleLobCategory, MasterDevice } from "@/types/ascg";
import { normalizeSkuKey } from "@/lib/storeOperations";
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
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  // Fitur Pilihan Bertingkat (Revisi 1 Poin 3)
  const [productGroup, setProductGroup] = useState<"DEVICE" | "ACC">("DEVICE");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");
  const [selectedItemId, setSelectedItemId] = useState<string>("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  // Lifecycle kamera hanya bergantung pada isOpen (bukan referensi inline onClose)
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCameraError(null);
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

  // Pasang stream ke videoRef dan jalankan loop BarcodeDetector secara deterministik saat cameraActive === true
  useEffect(() => {
    if (!cameraActive || !videoRef.current || !streamRef.current) return;
    const videoEl = videoRef.current;
    videoEl.srcObject = streamRef.current;
    videoEl.play().catch(() => {});

    const DetectorClass = (window as any).BarcodeDetector;
    if (DetectorClass) {
      if (scanTimerRef.current) {
        window.clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      const detector = new DetectorClass({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"],
      });
      scanTimerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const barcodes = await detector.detect(videoRef.current);
          if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
            setQuery(String(barcodes[0].rawValue).trim());
            stopCamera();
          }
        } catch {
          // Abaikan frame blur
        }
      }, 350);
    }

    return () => {
      if (scanTimerRef.current) {
        window.clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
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
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Browser tidak mendukung kamera. Gunakan scanner Bluetooth atau fitur pilihan di bawah.");
      return;
    }
    // Bersihkan stream lama sebelum meminta stream baru
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (!isOpenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);

      const DetectorClass = (window as any).BarcodeDetector;
      if (!DetectorClass) {
        setCameraError(
          "Kamera aktif sebagai viewfinder. Auto-scan barcode mendukung Chrome/Edge; pada Safari silakan gunakan scanner Bluetooth atau pilihan produk di bawah."
        );
      }
    } catch {
      setCameraError("Izin kamera ditolak atau kamera tidak tersedia.");
      stopCamera();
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

  // Hasil Pencarian Teks / Barcode EAN / UPC (Device) / SN (Aksesoris)
  const matchedResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { matchedDevices: [], matchedAcc: [] };

    const matchedDevices = devices.filter((d: any) =>
      [d.UPC, d.Barcode_EAN, d.UPC_EAN, d.EAN, d.SAP_Article, d.Device_ID, d.Model_Varian]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );

    const matchedAcc = accessories.filter((a: any) =>
      [
        a.Serial_Number,
        a.SN,
        a.Barcode_EAN,
        a.UPC_EAN,
        a.EAN,
        a.SAP_Article,
        a.Acc_ID,
        a.Nama_Produk,
        a.Merek,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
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
          {cameraActive && (
            <div className="relative rounded-xl overflow-hidden bg-black aspect-video border-2 border-blue-500">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-64 h-28 border-2 border-emerald-400 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-center">
                  <div className="w-full h-0.5 bg-red-500 animate-pulse" />
                </div>
              </div>
            </div>
          )}

          {cameraError && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
              {cameraError}
            </div>
          )}

          {/* Input Scan + Tombol Kamera */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Scan atau ketik UPC (Device) / SN (Aksesoris) / Barcode / SKU..."
                className="w-full pl-10 pr-3 py-2.5 rounded-xl text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border-2 border-blue-500/70 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={cameraActive ? stopCamera : startCameraScanner}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition ${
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
                    const readyQty = sohQtyBySku?.get(normalizeSkuKey(d.SAP_Article));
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
                    const readyQty = sohQtyBySku?.get(normalizeSkuKey(a.SAP_Article));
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
                    {sohQtyBySku && sohQtyBySku.has(normalizeSkuKey(selectedDropdownObject.SAP_Article)) && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-sans font-bold">
                        SOH Ready: {sohQtyBySku.get(normalizeSkuKey(selectedDropdownObject.SAP_Article))}
                      </span>
                    )}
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
