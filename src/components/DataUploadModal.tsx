"use client";

import React, { useState, useRef } from "react";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Download,
  RefreshCw,
  Database,
  Layers,
  Sparkles,
} from "lucide-react";
import {
  MasterDevice,
  AccessoryItem,
  BankPromo,
  BnplProvider,
  TradeInDevice,
  QoalaTier,
  AppleLobCategory,
  SegmenTarget,
} from "@/types/ascg";
import { formatRupiah } from "@/utils/formatters";
import { DEFAULT_QOALA_TIERS } from "@/utils/csvParser";

export type UploadDatasetType =
  | "ALL_SHEETS"
  | "DEVICES"
  | "ACCESSORIES"
  | "QOALA"
  | "PROMO_CC"
  | "BNPL"
  | "TRADE_IN";

interface DataUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: MasterDevice[];
  accessories: AccessoryItem[];
  bankPromos: BankPromo[];
  bnplProviders: BnplProvider[];
  tradeInDevices: TradeInDevice[];
  qoalaTiers: QoalaTier[];
  onApplyDevices: (updated: MasterDevice[]) => void;
  onApplyAccessories: (updated: AccessoryItem[]) => void;
  onApplyBankPromos: (updated: BankPromo[]) => void;
  onApplyBnpl: (updated: BnplProvider[]) => void;
  onApplyTradeIn: (updated: TradeInDevice[]) => void;
  onApplyQoala: (updated: QoalaTier[]) => void;
  onResetAllToDefault: () => void;
}

const DATASET_META: Record<
  UploadDatasetType,
  {
    label: string;
    desc: string;
    acceptedCols: string;
  }
> = {
  ALL_SHEETS: {
    label: "Full Master Workbook (Semua Tab Google Sheets Sekaligus)",
    desc: "Upload 1 file .xlsx hasil download dari Google Sheets Anda untuk menarik 100% data Master Devices, Master Accessories, Pricelist Qoala, Promo CC/BNPL, dan Trade-In sekaligus.",
    acceptedCols: "1. Master Devices, PRICE LIST APPLE DEVICE, 3. Master Accessories, PRICE LIST ACCESSORIES, PRICE LIST QOALA, 5 Promo CC BNPL, 6 TradeIn Laku6",
  },
  DEVICES: {
    label: "Master Devices (1.127+ SKU Apple Devices)",
    desc: "Mendukung langsung tab '1. Master Devices' (SKU / Article Code, Nama Produk Lengkap, Harga Normal (SRP), Harga Jual Aktif) maupun 'PRICE LIST APPLE DEVICE'.",
    acceptedCols: "SKU / Article Code, Nama Produk Lengkap, Kategori / LOB, Kapasitas / Ukuran, Harga Normal (SRP), Harga Jual Aktif",
  },
  ACCESSORIES: {
    label: "Master Accessories (4.204+ SKU Aksesoris)",
    desc: "Mendukung langsung tab '3. Master Accessories' maupun 'PRICE LIST ACCESSORIES' tanpa batas jumlah baris.",
    acceptedCols: "SKU / Article Code, Brand / Merek, Kategori Aksesoris, Nama Produk Lengkap, Harga Normal (SRP), Harga Jual Aktif",
  },
  QOALA: {
    label: "Proteksi Qoala (8 Tier / 24 Paket 12, 18 & 24 Bulan)",
    desc: "Mendukung langsung tab 'PRICE LIST QOALA' (Harga Unit Gadget, QOALA Description, 12 Months, 18 Months, 24 Months) maupun '5. Proteksi Qoala'.",
    acceptedCols: "Harga Unit Gadget, QOALA Description, 12 Months, 18 Months, 24 Months",
  },
  PROMO_CC: {
    label: "Promo Kartu Kredit & Bank (0% / Cashback)",
    desc: "Mendukung tab '5 Promo CC BNPL' maupun template Bank_ID, Nama_Bank, Tenor_Tersedia, Min_Transaksi.",
    acceptedCols: "Metode Pembayaran, Nama Bank / Provider, Tenor Cicilan, Min. Transaksi, Benefit / Promo",
  },
  BNPL: {
    label: "BNPL / PayLater (Kredivo, Home Credit, Indodana, SPayLater)",
    desc: "Mendukung tab '5 Promo CC BNPL' maupun template BNPL_ID, Nama_Provider, Tenor_Tersedia.",
    acceptedCols: "Metode Pembayaran, Nama Bank / Provider, Tenor Cicilan, Bunga / Admin",
  },
  TRADE_IN: {
    label: "Trade-In Laku6 (Valuasi & Top-Up Bonus)",
    desc: "Mendukung tab '6 TradeIn Laku6' maupun template TradeIn_ID, Tipe_Device_Lama, Harga_Grade_A, Bonus_TopUp.",
    acceptedCols: "Tipe Device / Model, Kapasitas, Harga Grade A / Estimasi, Bonus Top-Up",
  },
};

function cleanNum(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? Math.round(val) : 0;
  if (!val) return 0;
  let s = String(val).trim();
  if (!s || s === "-" || s.startsWith("#")) return 0;
  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(s)) {
    return Math.round(Number(s));
  }
  s = s.replace(/rp/gi, "").replace(/\s+/g, "");
  s = s.replace(/[.,]00$/, "");
  const digits = s.replace(/[^0-9-]/g, "");
  const num = Number(digits);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

function detectLob(rawCat: string, model: string): AppleLobCategory {
  const combined = `${rawCat} ${model}`.toUpperCase();
  if (combined.includes("IPHONE") || combined.includes("SMARTPHONE")) return "iPhone";
  if (combined.includes("IPAD")) return "iPad";
  if (
    combined.includes("MACBOOK") ||
    combined.includes("IMAC") ||
    combined.includes("MAC MINI") ||
    combined.includes("MAC STUDIO") ||
    /\b(MBA|MBP|MBN|MAC)\b/.test(combined)
  ) {
    return "MacBook";
  }
  if (combined.includes("WATCH")) return "Apple Watch";
  return "AirPods";
}

function detectSegmen(lob: AppleLobCategory, text: string): SegmenTarget {
  const u = text.toUpperCase();
  if (lob === "Apple Watch" || lob === "AirPods") return "Ecosystem";
  if (u.includes("PRO") || u.includes("MAX") || u.includes("ULTRA") || u.includes("STUDIO")) {
    return "Pro/Flagship";
  }
  return "Base/Entry";
}

function extractStorage(text: string): string {
  const m = text.match(/\b(32GB|64GB|128GB|256GB|512GB|1TB|2TB|4TB|8TB|38MM|40MM|41MM|42MM|44MM|45MM|46MM|49MM)\b/i);
  return m ? m[1].toUpperCase() : "-";
}

function sheetToObjects(worksheet: XLSX.WorkSheet): Record<string, unknown>[] {
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1 });
  let headerIdx = 0;

  for (let i = 0; i < Math.min(12, rawMatrix.length); i++) {
    const row = rawMatrix[i] || [];
    const rowStr = row.map((c) => String(c || "").trim().toLowerCase()).join("|");
    if (
      rowStr.includes("sku / article code") ||
      rowStr.includes("nama produk lengkap") ||
      rowStr.includes("sap article") ||
      rowStr.includes("sap_article") ||
      rowStr.includes("device_id") ||
      rowStr.includes("acc_id") ||
      rowStr.includes("qoala description") ||
      rowStr.includes("harga unit gadget") ||
      rowStr.includes("tier_id") ||
      rowStr.includes("bank_id") ||
      rowStr.includes("bnpl_id") ||
      rowStr.includes("tradein_id") ||
      rowStr.includes("metode pembayaran") ||
      rowStr.includes("tipe_device_lama")
    ) {
      headerIdx = i;
      break;
    }
  }

  const headers = (rawMatrix[headerIdx] || []).map((h, idx) =>
    h ? String(h).trim().replace(/\s+/g, " ") : `col_${idx}`
  );

  const rows: Record<string, unknown>[] = [];
  for (let r = headerIdx + 1; r < rawMatrix.length; r++) {
    const rowArr = rawMatrix[r] || [];
    if (rowArr.every((cell) => cell === null || cell === undefined || String(cell).trim() === "")) {
      continue;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = rowArr[cIdx];
    });
    rows.push(obj);
  }
  return rows;
}

function parseDeviceObjects(
  rows: Record<string, unknown>[],
  existingDevices: MasterDevice[]
): { list: MasterDevice[]; matchedCount: number; newCount: number } {
  const bySku = new Map<string, MasterDevice>();
  existingDevices.forEach((d) => {
    const key = (d.SAP_Article || d.Device_ID).toUpperCase();
    bySku.set(key, { ...d });
  });

  let matchedCount = 0;
  let newCount = 0;

  rows.forEach((r, idx) => {
    const sap = String(
      r["SKU / Article Code"] || r["SAP Article"] || r["SAP_Article"] || r["SKU"] || ""
    ).trim();
    const devId = String(r["Device_ID"] || "").trim();
    const desc = String(
      r["Nama Produk Lengkap"] ||
        r["SAPDescription"] ||
        r["SAP Description"] ||
        r["Model_Varian"] ||
        r["Model"] ||
        ""
    ).trim();

    if (!sap && !devId) return;
    if (
      sap === "SKU / Article Code" ||
      sap === "SAP Article" ||
      sap === "0" ||
      sap.startsWith("#") ||
      sap.toUpperCase().includes("MASTER DATABASE")
    ) {
      return;
    }

    const normalPrice = cleanNum(
      r["Harga Normal (SRP)"] ?? r["Normal Price"] ?? r["MSRP_Normal"] ?? r["SRP"]
    );
    const promoPrice =
      cleanNum(
        r["Harga Jual Aktif"] ??
          r["Promotion Price"] ??
          r["Harga_SRP_Promo"] ??
          r["Promo"]
      ) || normalPrice;

    if (normalPrice <= 0 && promoPrice <= 0) return;

    const lookupKey = (sap || devId).toUpperCase();
    const existing = bySku.get(lookupKey);
    const rawCat = String(r["Kategori / LOB"] || r["Category"] || r["Kategori"] || "").trim();
    const lob = detectLob(rawCat, desc || existing?.Model_Varian || sap);
    const modelName = desc || existing?.Model_Varian || sap;
    const segmen = detectSegmen(lob, modelName);
    const storage =
      String(r["Kapasitas / Ukuran"] || r["Storage"] || "").trim() ||
      existing?.Storage ||
      extractStorage(modelName);

    const record: MasterDevice = {
      Device_ID: existing?.Device_ID || devId || `MD-DEV-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: sap || existing?.SAP_Article || devId,
      Barcode_EAN:
        String(r["Clean SKU / MPN"] || r["Barcode_EAN"] || "").trim() ||
        existing?.Barcode_EAN ||
        sap.replace(/\//g, "-"),
      Kategori: lob,
      Seri_Keluarga:
        String(r["Model Series"] || r["Seri_Keluarga"] || "").trim() ||
        existing?.Seri_Keluarga ||
        modelName,
      Model_Varian: modelName,
      Segmen_Target: segmen,
      Storage: storage,
      Warna: String(r["Warna / Finish"] || r["Warna"] || existing?.Warna || "").trim() || undefined,
      MSRP_Normal: normalPrice || promoPrice,
      Harga_SRP_Promo: promoPrice || normalPrice,
      Nominal_Diskon:
        cleanNum(r["Nominal Diskon"]) ||
        Math.max(0, (normalPrice || promoPrice) - (promoPrice || normalPrice)),
      Periode_Promo:
        String(r["Periode & Kode Promo"] || r["Remarks"] || existing?.Periode_Promo || "").trim() ||
        undefined,
      Status_SKU:
        String(r["Status SKU"] || r["EOL Status"] || existing?.Status_SKU || "Active").trim() ||
        "Active",
      Tahun_Rilis: String(r["Tahun Rilis"] || existing?.Tahun_Rilis || "").trim() || undefined,
      Casing_Compatibility_Tier:
        segmen === "Pro/Flagship" ? "Pro Series" : "Base Series",
      Layar_Refresh_Rate:
        String(r["Layar & Refresh Rate"] || r["Layar_Refresh_Rate"] || existing?.Layar_Refresh_Rate || "-").trim(),
      Chipset_AI:
        String(r["Chipset & AI"] || r["Chipset_AI"] || existing?.Chipset_AI || "-").trim(),
      Kamera_Utama:
        String(r["Kamera Utama"] || r["Kamera_Utama"] || existing?.Kamera_Utama || "-").trim(),
      Baterai_Port:
        String(r["Baterai & Port"] || r["Baterai_Port"] || existing?.Baterai_Port || "-").trim(),
      Material:
        String(r["Material"] || existing?.Material || "-").trim(),
      Key_Selling_Points:
        String(r["Key Selling Points"] || existing?.Key_Selling_Points || "").trim() || undefined,
      Rekomendasi_Bundling:
        String(r["Rekomendasi Bundling"] || existing?.Rekomendasi_Bundling || "").trim() || undefined,
    };

    if (existing) matchedCount++;
    else newCount++;

    bySku.set(lookupKey, record);
  });

  return {
    list: Array.from(bySku.values()),
    matchedCount,
    newCount,
  };
}

function parseAccessoryObjects(
  rows: Record<string, unknown>[],
  existingAccessories: AccessoryItem[]
): { list: AccessoryItem[]; matchedCount: number; newCount: number } {
  const bySku = new Map<string, AccessoryItem>();
  existingAccessories.forEach((a) => {
    const key = (a.SAP_Article || a.Acc_ID).toUpperCase();
    bySku.set(key, { ...a });
  });

  let matchedCount = 0;
  let newCount = 0;

  rows.forEach((r, idx) => {
    const sap = String(
      r["SKU / Article Code"] || r["SAP Article"] || r["SAP_Article"] || r["SKU"] || ""
    ).trim();
    const accId = String(r["Acc_ID"] || r["Accessory_ID"] || "").trim();
    const desc = String(
      r["Nama Produk Lengkap"] ||
        r["SAP Description"] ||
        r["SAPDescription"] ||
        r["Nama_Produk"] ||
        r["Accessory_Name"] ||
        ""
    ).trim();

    if (!sap && !accId) return;
    if (
      sap === "SKU / Article Code" ||
      sap === "SAP Article" ||
      sap === "0" ||
      sap.startsWith("#") ||
      sap.toUpperCase().includes("MASTER DATABASE")
    ) {
      return;
    }

    const msrp = cleanNum(
      r["Harga Normal (SRP)"] ??
        r["Reference SRP"] ??
        r["Harga_Normal"] ??
        r["Harga_MSRP"] ??
        r["SRP"]
    );
    const promo =
      cleanNum(
        r["Harga Jual Aktif"] ??
          r["Repricing Cash"] ??
          r["Current SRP Cash"] ??
          r["Harga_Promo"] ??
          r["Harga_Jual_Promo"]
      ) || msrp;

    if (msrp <= 0 && promo <= 0) return;

    const lookupKey = (sap || accId).toUpperCase();
    const existing = bySku.get(lookupKey);
    const brand =
      String(r["Brand / Merek"] || r["Brand"] || r["Merek"] || existing?.Merek || "APPLE").trim();
    const category =
      String(
        r["Kategori Aksesoris"] || r["Category"] || r["Kategori_Aksesoris"] || existing?.Kategori_Aksesoris || "Aksesoris"
      ).trim();
    const tier =
      String(r["Tier Harga"] || r["Tier_Casing"] || existing?.Tier_Casing || "").trim() ||
      (promo <= 550000
        ? "Entry / Value Tier"
        : promo <= 900000
        ? "Mid Protection Tier"
        : "Premium / Original Tier");

    const isBest =
      existing?.Label_Best_Seller === "BEST SELLER" ||
      ["APPLE", "UNIQ", "ZAGG", "PANZERGLASS"].includes(brand.toUpperCase());

    const record: AccessoryItem = {
      Acc_ID: existing?.Acc_ID || accId || `MA-ACC-${String(idx + 1).padStart(4, "0")}`,
      SAP_Article: sap || existing?.SAP_Article || accId,
      Barcode_EAN:
        String(r["Article Mapemall"] || r["Barcode_EAN"] || existing?.Barcode_EAN || sap).trim(),
      Kategori_Aksesoris: category,
      LOB_Target: existing?.LOB_Target || "iPhone",
      Tier_Casing: tier,
      Merek: brand,
      Nama_Produk: desc || existing?.Nama_Produk || sap,
      Varian: String(r["Varian / Spesifikasi"] || r["Varian"] || existing?.Varian || "").trim() || undefined,
      Label_Best_Seller: isBest ? "BEST SELLER" : "Regular",
      Tag_Value_Utama: [category, brand].filter(Boolean),
      Kompatibilitas_Segmen:
        String(r["Kompatibilitas Device"] || r["Kompatibilitas_Segmen"] || existing?.Kompatibilitas_Segmen || "Universal Apple").trim(),
      Harga_Normal: msrp || promo,
      Harga_Promo: promo || msrp,
      Nominal_Diskon:
        cleanNum(r["Nominal Diskon"]) ||
        Math.max(0, (msrp || promo) - (promo || msrp)),
      Keterangan_Promo:
        String(r["Keterangan Promo"] || r["Remarks"] || existing?.Keterangan_Promo || "").trim() || undefined,
      Status_SKU:
        String(r["Status SKU"] || existing?.Status_SKU || "Active").trim() || "Active",
      Material_Proteksi:
        String(r["Material & Fitur Utama"] || r["Material_Proteksi"] || existing?.Material_Proteksi || "-").trim(),
    };

    if (existing) matchedCount++;
    else newCount++;

    bySku.set(lookupKey, record);
  });

  return {
    list: Array.from(bySku.values()),
    matchedCount,
    newCount,
  };
}

function parseQoalaObjects(rows: Record<string, unknown>[]): QoalaTier[] {
  const parsed: QoalaTier[] = [];

  rows.forEach((r, idx) => {
    const rawCode = String(
      r["QOALA Description"] || r["Kode_Tier"] || r["Tier_ID"] || r["Nama_Paket"] || ""
    )
      .trim()
      .toUpperCase();
    if (!rawCode) return;

    const base = DEFAULT_QOALA_TIERS.find((d) => {
      const short = d.Kode_Tier.replace(/^KLA/, "");
      return rawCode.includes(d.Kode_Tier) || rawCode.includes(short);
    });

    // Parse "Harga Unit Gadget" seperti "Rp 5.000.001 - Rp 10.000.000"
    let minHarga = cleanNum(r["Min_Harga"]);
    let maxHarga = cleanNum(r["Max_Harga"]);
    const rangeStr = String(r["Harga Unit Gadget"] || r["Range_Harga"] || "").trim();
    if (rangeStr && rangeStr.includes("-")) {
      const parts = rangeStr.split("-");
      minHarga = cleanNum(parts[0]);
      maxHarga = cleanNum(parts[1]);
    }

    const premi12 = cleanNum(r["12 Months"] ?? r["Premi_12_Bln"] ?? r["12 Bulan"]);
    const premi18 = cleanNum(r["18 Months"] ?? r["Premi_18_Bln"] ?? r["18 Bulan"]);
    const premi24 = cleanNum(r["24 Months"] ?? r["Premi_24_Bln"] ?? r["24 Bulan"]);

    if (premi12 <= 0 && premi24 <= 0 && !base) return;

    const kodeTier = base?.Kode_Tier || rawCode.replace(/[^A-Z0-9]/g, "") || `QOALA-${idx + 1}`;
    const finalMin = minHarga || base?.Min_Harga || 0;
    const finalMax = maxHarga || base?.Max_Harga || 150000000;

    parsed.push({
      Tier_ID: base?.Tier_ID || String(r["Tier_ID"] || `QOA-${String(idx + 1).padStart(2, "0")}`),
      Kode_Tier: kodeTier as QoalaTier["Kode_Tier"],
      Nama_Paket:
        String(r["Nama_Paket"] || "").trim() ||
        base?.Nama_Paket ||
        `Qoala ${kodeTier} (${rangeStr || formatRupiah(finalMin)})`,
      Min_Harga: finalMin,
      Max_Harga: finalMax,
      Premi_12_Bln: premi12 || base?.Premi_12_Bln || 0,
      Premi_18_Bln: premi18 || base?.Premi_18_Bln || 0,
      Premi_24_Bln: premi24 || base?.Premi_24_Bln || 0,
      SKU_12_Bln: String(r["SKU_12_Bln"] || `${kodeTier}-12M`),
      SKU_18_Bln: String(r["SKU_18_Bln"] || `${kodeTier}-18M`),
      SKU_24_Bln: String(r["SKU_24_Bln"] || `${kodeTier}-24M`),
      Deductible: base?.Deductible || "10% dari nilai klaim",
      Cakupan:
        String(r["Cakupan"] || "").trim() ||
        base?.Cakupan ||
        "Full Protection: Layar pecah, cairan, & kehilangan akibat kekerasan",
    });
  });

  if (parsed.length === 0) return [];
  return DEFAULT_QOALA_TIERS.map(
    (def) => parsed.find((p) => p.Kode_Tier === def.Kode_Tier) || def
  ).concat(
    parsed.filter((p) => !DEFAULT_QOALA_TIERS.some((d) => d.Kode_Tier === p.Kode_Tier))
  );
}

export default function DataUploadModal({
  isOpen,
  onClose,
  devices,
  accessories,
  bankPromos,
  bnplProviders,
  tradeInDevices,
  qoalaTiers,
  onApplyDevices,
  onApplyAccessories,
  onApplyBankPromos,
  onApplyBnpl,
  onApplyTradeIn,
  onApplyQoala,
  onResetAllToDefault,
}: DataUploadModalProps) {
  const [selectedType, setSelectedType] = useState<UploadDatasetType>("ALL_SHEETS");
  const [fileName, setFileName] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [previewSummary, setPreviewSummary] = useState<{
    matchedCount: number;
    newCount: number;
    totalParsed: number;
    details: string[];
    sampleChanges: { id: string; name: string; oldPrice?: number; newPrice: number }[];
  } | null>(null);
  const [pendingBundle, setPendingBundle] = useState<{
    devices?: MasterDevice[];
    accessories?: AccessoryItem[];
    qoala?: QoalaTier[];
    bankPromos?: BankPromo[];
    bnpl?: BnplProvider[];
    tradeIn?: TradeInDevice[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const readWorkbookSheets = async (
    file: File
  ): Promise<{ name: string; rows: Record<string, unknown>[] }[]> => {
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "csv") {
      const text = await file.text();
      const parsed = Papa.parse<Record<string, unknown>>(text, {
        header: true,
        skipEmptyLines: true,
      });
      return [{ name: file.name, rows: parsed.data || [] }];
    }

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    return workbook.SheetNames.map((sheetName) => ({
      name: sheetName,
      rows: sheetToObjects(workbook.Sheets[sheetName]),
    }));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg("");
    setPreviewSummary(null);
    setPendingBundle(null);
    setFileName(file.name);

    try {
      const sheets = await readWorkbookSheets(file);
      if (!sheets.length || sheets.every((s) => s.rows.length === 0)) {
        setErrorMsg("File kosong atau format header tidak dikenali.");
        return;
      }

      const findSheets = (keywords: string[]) =>
        sheets.filter((s) =>
          keywords.some((kw) => s.name.toLowerCase().includes(kw.toLowerCase()))
        );

      // 1. MODE FULL WORKBOOK (SEMUA TAB SEKALIGUS)
      if (selectedType === "ALL_SHEETS") {
        const bundle: NonNullable<typeof pendingBundle> = {};
        const details: string[] = [];
        const samples: { id: string; name: string; oldPrice?: number; newPrice: number }[] = [];
        let totalMatched = 0;
        let totalNew = 0;
        let totalRows = 0;

        // Devices (gabungkan PRICE LIST APPLE DEVICE + 1. Master Devices jika ada)
        const devSheets = findSheets(["price list apple device", "master devices", "device"]);
        if (devSheets.length > 0) {
          let currDevices = [...devices];
          devSheets.forEach((sh) => {
            totalRows += sh.rows.length;
            const res = parseDeviceObjects(sh.rows, currDevices);
            currDevices = res.list;
            totalMatched += res.matchedCount;
            totalNew += res.newCount;
          });
          if (currDevices.length > 0) {
            bundle.devices = currDevices;
            details.push(`Devices: ${currDevices.length.toLocaleString("id-ID")} SKU siap diterapkan`);
            currDevices.slice(-3).forEach((d) =>
              samples.push({ id: d.SAP_Article, name: d.Model_Varian, newPrice: d.Harga_SRP_Promo })
            );
          }
        }

        // Accessories (gabungkan PRICE LIST ACCESSORIES + 3. Master Accessories jika ada)
        const accSheets = findSheets(["price list accessories", "master accessories", "accessor"]);
        if (accSheets.length > 0) {
          let currAcc = [...accessories];
          accSheets.forEach((sh) => {
            totalRows += sh.rows.length;
            const res = parseAccessoryObjects(sh.rows, currAcc);
            currAcc = res.list;
            totalMatched += res.matchedCount;
            totalNew += res.newCount;
          });
          if (currAcc.length > 0) {
            bundle.accessories = currAcc;
            details.push(`Accessories: ${currAcc.length.toLocaleString("id-ID")} SKU siap diterapkan`);
            currAcc.slice(-3).forEach((a) =>
              samples.push({ id: a.SAP_Article, name: a.Nama_Produk, newPrice: a.Harga_Promo })
            );
          }
        }

        // Qoala
        const qoalaSheets = findSheets(["proteksi qoala", "price list qoala", "qoala"]);
        if (qoalaSheets.length > 0) {
          for (const sh of qoalaSheets) {
            totalRows += sh.rows.length;
            const qList = parseQoalaObjects(sh.rows);
            if (qList.length > 0) {
              bundle.qoala = qList;
              totalMatched += qList.length;
              details.push(`Qoala: ${qList.length} Tier (${qList.length * 3} paket durasi) siap diterapkan`);
              qList.slice(0, 2).forEach((q) =>
                samples.push({ id: q.Kode_Tier, name: q.Nama_Paket, newPrice: q.Premi_12_Bln })
              );
              break;
            }
          }
        }

        // Promo CC & BNPL
        const promoSheets = findSheets(["promo cc", "bnpl"]);
        if (promoSheets.length > 0) {
          const parsedBanks: BankPromo[] = [];
          const parsedBnpl: BnplProvider[] = [];
          promoSheets.forEach((sh) => {
            totalRows += sh.rows.length;
            sh.rows.forEach((r, i) => {
              const metode = String(r["Metode Pembayaran"] || "").trim();
              const nama = String(
                r["Nama Bank / Provider"] || r["Nama_Bank"] || r["Nama_Provider"] || ""
              ).trim();
              if (!nama) return;
              const tenors = String(r["Tenor Cicilan"] || r["Tenor_Tersedia"] || "3,6,12,24")
                .match(/\d+/g)
                ?.map(Number) || [3, 6, 12, 24];
              const benefit = String(
                r["Benefit / Promo"] || r["Catatan_Promo"] || "Cicilan 0%"
              ).trim();

              if (metode.toUpperCase().includes("BNPL") || metode.toUpperCase().includes("PAYLATER")) {
                parsedBnpl.push({
                  BNPL_ID: `BNPL-${i + 1}`,
                  Nama_Provider: nama,
                  Tenor_Tersedia: tenors,
                  Bunga_Bulanan_Pct: benefit.includes("0%") ? 0 : 1.99,
                  Biaya_Admin: 0,
                  Min_DP_Pct: 0,
                });
              } else {
                parsedBanks.push({
                  Bank_ID: `BANK-${i + 1}`,
                  Nama_Bank: nama,
                  Tenor_Tersedia: tenors,
                  Bunga_Pct: 0,
                  Min_Transaksi: cleanNum(r["Min. Transaksi"] ?? r["Min_Transaksi"]) || 1000000,
                  Catatan_Promo: benefit,
                });
              }
            });
          });
          if (parsedBanks.length > 0) {
            bundle.bankPromos = parsedBanks;
            details.push(`Promo Bank CC: ${parsedBanks.length} program`);
          }
          if (parsedBnpl.length > 0) {
            bundle.bnpl = parsedBnpl;
            details.push(`BNPL / PayLater: ${parsedBnpl.length} provider`);
          }
        }

        // Trade-In
        const tiSheets = findSheets(["tradein", "trade-in", "laku6"]);
        if (tiSheets.length > 0) {
          const parsedTi: TradeInDevice[] = [];
          tiSheets.forEach((sh) => {
            totalRows += sh.rows.length;
            sh.rows.forEach((r, i) => {
              const cols = Object.values(r);
              const model = String(
                r["Tipe_Device_Lama"] || r["Tipe Device"] || r["Model"] || cols[0] || ""
              ).trim();
              const gradeA = cleanNum(
                r["Harga_Grade_A"] ?? r["Harga Grade A"] ?? r["Estimasi Trade-In"] ?? cols[2]
              );
              if (!model || gradeA <= 0) return;
              parsedTi.push({
                TradeIn_ID: String(r["TradeIn_ID"] || `TI-${i + 1}`),
                Tipe_Device_Lama: `${model} ${String(r["Kapasitas"] || cols[1] || "").trim()}`.trim(),
                Harga_Grade_A: gradeA,
                Bonus_TopUp: cleanNum(r["Bonus_TopUp"] ?? r["Bonus Top-Up"] ?? cols[4]),
              });
            });
          });
          if (parsedTi.length > 0) {
            bundle.tradeIn = parsedTi;
            details.push(`Trade-In: ${parsedTi.length} tipe device`);
          }
        }

        if (details.length === 0) {
          setErrorMsg("Tidak ada tab yang cocok dengan struktur Master Database ASCG.");
          return;
        }

        setPendingBundle(bundle);
        setPreviewSummary({
          matchedCount: totalMatched,
          newCount: totalNew,
          totalParsed: totalRows,
          details,
          sampleChanges: samples.slice(0, 8),
        });
        return;
      }

      // 2. MODE PER MODUL TUNGGAL
      if (selectedType === "DEVICES") {
        const targetSheets = findSheets(["price list apple device", "master devices", "device"]);
        const sheetsToUse = targetSheets.length > 0 ? targetSheets : [sheets[0]];
        let currDevices = [...devices];
        let matchedCount = 0;
        let newCount = 0;
        let totalRows = 0;

        sheetsToUse.forEach((sh) => {
          totalRows += sh.rows.length;
          const res = parseDeviceObjects(sh.rows, currDevices);
          currDevices = res.list;
          matchedCount += res.matchedCount;
          newCount += res.newCount;
        });

        setPendingBundle({ devices: currDevices });
        setPreviewSummary({
          matchedCount,
          newCount,
          totalParsed: totalRows,
          details: [`Total ${currDevices.length.toLocaleString("id-ID")} Master Devices siap diterapkan`],
          sampleChanges: currDevices.slice(-8).map((d) => ({
            id: d.SAP_Article,
            name: d.Model_Varian,
            newPrice: d.Harga_SRP_Promo,
          })),
        });
      } else if (selectedType === "ACCESSORIES") {
        const targetSheets = findSheets(["price list accessories", "master accessories", "accessor"]);
        const sheetsToUse = targetSheets.length > 0 ? targetSheets : [sheets[0]];
        let currAcc = [...accessories];
        let matchedCount = 0;
        let newCount = 0;
        let totalRows = 0;

        sheetsToUse.forEach((sh) => {
          totalRows += sh.rows.length;
          const res = parseAccessoryObjects(sh.rows, currAcc);
          currAcc = res.list;
          matchedCount += res.matchedCount;
          newCount += res.newCount;
        });

        setPendingBundle({ accessories: currAcc });
        setPreviewSummary({
          matchedCount,
          newCount,
          totalParsed: totalRows,
          details: [`Total ${currAcc.length.toLocaleString("id-ID")} Master Accessories siap diterapkan`],
          sampleChanges: currAcc.slice(-8).map((a) => ({
            id: a.SAP_Article,
            name: a.Nama_Produk,
            newPrice: a.Harga_Promo,
          })),
        });
      } else if (selectedType === "QOALA") {
        const targetSheets = findSheets(["proteksi qoala", "price list qoala", "qoala"]);
        const sheetsToUse = targetSheets.length > 0 ? targetSheets : [sheets[0]];
        let qList: QoalaTier[] = [];
        let totalRows = 0;

        for (const sh of sheetsToUse) {
          totalRows += sh.rows.length;
          const parsed = parseQoalaObjects(sh.rows);
          if (parsed.length > 0) {
            qList = parsed;
            break;
          }
        }

        if (qList.length === 0) {
          setErrorMsg("Tidak ditemukan baris tier Qoala yang valid di file ini.");
          return;
        }

        setPendingBundle({ qoala: qList });
        setPreviewSummary({
          matchedCount: qList.length,
          newCount: 0,
          totalParsed: totalRows,
          details: [`${qList.length} Tier Qoala (${qList.length * 3} paket 12/18/24 bulan)`],
          sampleChanges: qList.map((q) => ({
            id: q.Kode_Tier,
            name: q.Nama_Paket,
            newPrice: q.Premi_12_Bln,
          })),
        });
      } else if (selectedType === "PROMO_CC") {
        const targetSheets = findSheets(["promo cc", "bnpl"]);
        const sh = targetSheets[0] || sheets[0];
        const parsedBanks: BankPromo[] = sh.rows
          .filter((r) => r["Nama_Bank"] || r["Bank_ID"] || r["Nama Bank / Provider"])
          .map((r, i) => ({
            Bank_ID: String(r["Bank_ID"] || `BNK-${i + 1}`),
            Nama_Bank: String(r["Nama_Bank"] || r["Nama Bank / Provider"] || "Bank Partner"),
            Tenor_Tersedia: String(r["Tenor_Tersedia"] || r["Tenor Cicilan"] || "3,6,12,24")
              .split(",")
              .map((n) => Number(n.trim()))
              .filter((n) => n > 0),
            Bunga_Pct: cleanNum(r["Bunga_Pct"]),
            Min_Transaksi: cleanNum(r["Min_Transaksi"] ?? r["Min. Transaksi"]) || 3000000,
            Catatan_Promo: String(r["Catatan_Promo"] || r["Benefit / Promo"] || "Cicilan 0%"),
          }));
        setPendingBundle({ bankPromos: parsedBanks });
        setPreviewSummary({
          matchedCount: parsedBanks.length,
          newCount: 0,
          totalParsed: sh.rows.length,
          details: [`${parsedBanks.length} Program Bank CC siap diterapkan`],
          sampleChanges: parsedBanks.slice(0, 6).map((b) => ({
            id: b.Bank_ID,
            name: `${b.Nama_Bank} (${b.Catatan_Promo})`,
            newPrice: b.Min_Transaksi,
          })),
        });
      } else if (selectedType === "BNPL") {
        const targetSheets = findSheets(["bnpl", "promo cc"]);
        const sh = targetSheets[0] || sheets[0];
        const parsedBnpl: BnplProvider[] = sh.rows
          .filter((r) => r["Nama_Provider"] || r["BNPL_ID"] || r["Nama Bank / Provider"])
          .map((r, i) => ({
            BNPL_ID: String(r["BNPL_ID"] || `BNPL-${i + 1}`),
            Nama_Provider: String(r["Nama_Provider"] || r["Nama Bank / Provider"] || "PayLater"),
            Tenor_Tersedia: String(r["Tenor_Tersedia"] || r["Tenor Cicilan"] || "3,6,12")
              .split(",")
              .map((n) => Number(n.trim()))
              .filter((n) => n > 0),
            Bunga_Bulanan_Pct: cleanNum(r["Bunga_Bulanan_Pct"]),
            Biaya_Admin: cleanNum(r["Biaya_Admin"]),
            Min_DP_Pct: cleanNum(r["Min_DP_Pct"]),
          }));
        setPendingBundle({ bnpl: parsedBnpl });
        setPreviewSummary({
          matchedCount: parsedBnpl.length,
          newCount: 0,
          totalParsed: sh.rows.length,
          details: [`${parsedBnpl.length} Provider BNPL siap diterapkan`],
          sampleChanges: parsedBnpl.slice(0, 6).map((p) => ({
            id: p.BNPL_ID,
            name: `${p.Nama_Provider} (${p.Bunga_Bulanan_Pct}%/bln)`,
            newPrice: p.Biaya_Admin,
          })),
        });
      } else if (selectedType === "TRADE_IN") {
        const targetSheets = findSheets(["tradein", "trade-in", "laku6"]);
        const sh = targetSheets[0] || sheets[0];
        const parsedTi: TradeInDevice[] = sh.rows
          .filter((r) => r["Tipe_Device_Lama"] || r["TradeIn_ID"] || r["Tipe Device"])
          .map((r, i) => ({
            TradeIn_ID: String(r["TradeIn_ID"] || `TI-${i + 1}`),
            Tipe_Device_Lama: String(r["Tipe_Device_Lama"] || r["Tipe Device"] || "iPhone Trade-In"),
            Harga_Grade_A: cleanNum(r["Harga_Grade_A"] ?? r["Harga Grade A"]),
            Bonus_TopUp: cleanNum(r["Bonus_TopUp"] ?? r["Bonus Top-Up"]),
          }));
        setPendingBundle({ tradeIn: parsedTi });
        setPreviewSummary({
          matchedCount: parsedTi.length,
          newCount: 0,
          totalParsed: sh.rows.length,
          details: [`${parsedTi.length} Tipe Device Trade-In siap diterapkan`],
          sampleChanges: parsedTi.slice(0, 6).map((t) => ({
            id: t.TradeIn_ID,
            name: t.Tipe_Device_Lama,
            newPrice: t.Harga_Grade_A + t.Bonus_TopUp,
          })),
        });
      }
    } catch (err) {
      setErrorMsg(`Gagal membaca file: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  };

  const handleApply = () => {
    if (!pendingBundle) return;
    if (pendingBundle.devices && pendingBundle.devices.length > 0) {
      onApplyDevices(pendingBundle.devices);
    }
    if (pendingBundle.accessories && pendingBundle.accessories.length > 0) {
      onApplyAccessories(pendingBundle.accessories);
    }
    if (pendingBundle.qoala && pendingBundle.qoala.length > 0) {
      onApplyQoala(pendingBundle.qoala);
    }
    if (pendingBundle.bankPromos && pendingBundle.bankPromos.length > 0) {
      onApplyBankPromos(pendingBundle.bankPromos);
    }
    if (pendingBundle.bnpl && pendingBundle.bnpl.length > 0) {
      onApplyBnpl(pendingBundle.bnpl);
    }
    if (pendingBundle.tradeIn && pendingBundle.tradeIn.length > 0) {
      onApplyTradeIn(pendingBundle.tradeIn);
    }

    setPendingBundle(null);
    setPreviewSummary(null);
    setFileName("");
    onClose();
  };

  const handleDownloadTemplate = () => {
    let dataRows: Record<string, unknown>[] = [];
    if (selectedType === "DEVICES" || selectedType === "ALL_SHEETS") {
      dataRows = devices as unknown as Record<string, unknown>[];
    } else if (selectedType === "ACCESSORIES") {
      dataRows = accessories as unknown as Record<string, unknown>[];
    } else if (selectedType === "PROMO_CC") {
      dataRows = bankPromos as unknown as Record<string, unknown>[];
    } else if (selectedType === "BNPL") {
      dataRows = bnplProviders as unknown as Record<string, unknown>[];
    } else if (selectedType === "TRADE_IN") {
      dataRows = tradeInDevices as unknown as Record<string, unknown>[];
    } else if (selectedType === "QOALA") {
      dataRows = qoalaTiers as unknown as Record<string, unknown>[];
    }

    const ws = XLSX.utils.json_to_sheet(dataRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, selectedType);
    XLSX.writeFile(wb, `ASCG_Master_${selectedType}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center">
              <Database className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base font-bold">Excel &amp; CSV Master Data Sync Hub</h2>
              <p className="text-xs text-slate-300">
                Upload 1 file Excel Google Sheets untuk sinkronisasi penuh Devices, Accessories, Qoala, Promo &amp; Trade-In
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Dataset Selector */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              1. Pilih Mode Sinkronisasi Excel / CSV
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(DATASET_META) as UploadDatasetType[]).map((key) => {
                const active = selectedType === key;
                return (
                  <button
                    key={key}
                    onClick={() => {
                      setSelectedType(key);
                      setPreviewSummary(null);
                      setPendingBundle(null);
                      setErrorMsg("");
                      setFileName("");
                    }}
                    className={`px-3 py-2.5 rounded-xl border text-left transition text-xs font-semibold flex items-center gap-2 ${
                      active
                        ? "bg-blue-50 border-blue-600 text-blue-700 shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    } ${key === "ALL_SHEETS" ? "col-span-2 sm:col-span-3" : ""}`}
                  >
                    {key === "ALL_SHEETS" ? (
                      <Sparkles className="w-4 h-4 shrink-0 text-blue-600" />
                    ) : (
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {key === "ALL_SHEETS"
                        ? "FULL WORKBOOK (Import Semua Tab Sekaligus)"
                        : key.replace("_", " ")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Info & Template Download */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {DATASET_META[selectedType].label}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  {DATASET_META[selectedType].desc}
                </p>
              </div>
              <button
                onClick={handleDownloadTemplate}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel Saat Ini
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">Tab / Kolom Didukung:</span>{" "}
              {DATASET_META[selectedType].acceptedCols}
            </p>
          </div>

          {/* Dropzone / Upload Box */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              2. Upload File Excel (.xlsx / .xls) atau CSV (.csv)
            </label>
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-6 text-center cursor-pointer bg-slate-50/60 hover:bg-blue-50/40 transition"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="w-11 h-11 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto mb-3">
                <Upload className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                {fileName ? fileName : "Klik untuk memilih file Excel / CSV dari komputer"}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Mendukung file penuh Google Sheets (Master Database - Apple Smart Choice Guide) maupun CSV per tab
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {previewSummary && (
            <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>File Berhasil Diparsing ({previewSummary.totalParsed.toLocaleString("id-ID")} baris)</span>
                </div>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  {previewSummary.matchedCount.toLocaleString("id-ID")} cocok •{" "}
                  {previewSummary.newCount.toLocaleString("id-ID")} SKU baru
                </span>
              </div>

              {previewSummary.details.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {previewSummary.details.map((d, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                    >
                      {d}
                    </span>
                  ))}
                </div>
              )}

              {previewSummary.sampleChanges.length > 0 && (
                <div className="bg-white rounded-lg border border-emerald-100 divide-y divide-slate-100 text-xs">
                  {previewSummary.sampleChanges.map((chg, idx) => (
                    <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="truncate">
                        <span className="font-mono text-[11px] text-slate-400 mr-2">{chg.id}</span>
                        <span className="font-semibold text-slate-800">{chg.name}</span>
                      </div>
                      <div className="shrink-0 font-semibold text-emerald-700">
                        {chg.oldPrice !== undefined && (
                          <span className="line-through text-slate-400 mr-2">
                            {formatRupiah(chg.oldPrice)}
                          </span>
                        )}
                        {formatRupiah(chg.newPrice)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            onClick={() => {
              onResetAllToDefault();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reset ke Data Bawaan
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              Batal
            </button>
            <button
              disabled={!pendingBundle}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 disabled:bg-slate-300 text-white text-xs font-bold hover:bg-blue-700 transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Terapkan ke Master Database App
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
