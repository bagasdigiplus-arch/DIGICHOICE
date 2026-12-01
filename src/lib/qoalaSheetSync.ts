import { SEED_QOALA_TIERS } from "@/data/seedData";
import { GOOGLE_SHEET_CSV_URLS } from "@/config/sheets";
import { QoalaTier } from "@/types/ascg";

export interface LiveQoalaTier extends QoalaTier {
  Range_Harga?: string;
  SRP_12_Bln?: number;
  SRP_18_Bln?: number;
  SRP_24_Bln?: number;
}

const LOCAL_CACHE_KEY = "ascg_live_qoala_tiers_v1";

const parseRupiah = (raw: string): number => {
  if (!raw) return 0;
  return Number(raw.replace(/[^0-9]/g, "")) || 0;
};

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = "";
    } else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && nextChar === "\n") i++;
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== "")) rows.push(currentRow);
      currentRow = [];
      currentCell = "";
    } else {
      currentCell += char;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c !== "")) rows.push(currentRow);
  }

  return rows;
}

export function parseQoalaCsvToTiers(csvText: string): LiveQoalaTier[] {
  const rows = parseCsvRows(csvText);
  const byCode = new Map<string, LiveQoalaTier>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rangeStr = (row[0] || "").trim();
    const descStr = (row[1] || "").trim();

    if (
      !descStr ||
      /PRICE LIST|QOALA Description|Harga Unit|SKEMA PROTEKSI|PLAN ID|RATA-RATA/i.test(
        `${rangeStr} ${descStr}`
      ) ||
      /^QOA-/i.test(rangeStr)
    ) {
      continue;
    }

    const kodeTier = descStr.toUpperCase().replace(/\s+/g, "");
    if (!/^KLA[A-Z]+$/.test(kodeTier) || byCode.has(kodeTier)) {
      continue;
    }

    const seedMatch = SEED_QOALA_TIERS.find((s) => s.Kode_Tier === kodeTier);
    const nums = (rangeStr.match(/\d[\d.,]*/g) || []).map((n) =>
      Number(n.replace(/[.,]/g, ""))
    );
    const minHarga = nums[0] ?? seedMatch?.Min_Harga ?? 0;
    const maxHarga = nums[1] ?? seedMatch?.Max_Harga ?? 999999999;

    const net12 = parseRupiah(row[2] || "");
    const net18 = parseRupiah(row[3] || "");
    const net24 = parseRupiah(row[4] || "");

    if (net12 <= 0 && net18 <= 0 && net24 <= 0) continue;

    byCode.set(kodeTier, {
      Tier_ID: seedMatch?.Tier_ID || `QOALA-${kodeTier}`,
      Kode_Tier: kodeTier as QoalaTier["Kode_Tier"],
      Nama_Paket: seedMatch?.Nama_Paket || `Qoala ${kodeTier}`,
      Range_Harga: rangeStr,
      Min_Harga: minHarga,
      Max_Harga: maxHarga,
      SKU_12_Bln: seedMatch?.SKU_12_Bln || `${kodeTier}-12M`,
      Premi_12_Bln: net12,
      SRP_12_Bln: Math.round(net12 * 1.25),
      SKU_18_Bln: seedMatch?.SKU_18_Bln || `${kodeTier}-18M`,
      Premi_18_Bln: net18,
      SRP_18_Bln: Math.round(net18 * 1.25),
      SKU_24_Bln: seedMatch?.SKU_24_Bln || `${kodeTier}-24M`,
      Premi_24_Bln: net24,
      SRP_24_Bln: Math.round(net24 * 1.25),
      Deductible: seedMatch?.Deductible || "10% dari nilai klaim",
      Cakupan: seedMatch?.Cakupan || "Full Protection",
    });
  }

  return Array.from(byCode.values());
}

export async function fetchLiveQoalaTiers(): Promise<LiveQoalaTier[]> {
  try {
    const baseUrl = GOOGLE_SHEET_CSV_URLS.PROTEKSI_QOALA;
    if (baseUrl) {
      const separator = baseUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${baseUrl}${separator}t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const csvText = await res.text();
        const parsed = parseQoalaCsvToTiers(csvText);

        if (parsed.length > 0) {
          if (typeof window !== "undefined") {
            window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(parsed));
          }
          return parsed;
        }
      }
    }
  } catch {
    // Fallback quietly to cache or seed data
  }

  if (typeof window !== "undefined") {
    try {
      const cached = window.localStorage.getItem(LOCAL_CACHE_KEY);
      if (cached) {
        const parsedCache = JSON.parse(cached);
        if (Array.isArray(parsedCache) && parsedCache.length > 0) {
          return parsedCache;
        }
      }
    } catch {
      // Ignore cache error
    }
  }

  return SEED_QOALA_TIERS as LiveQoalaTier[];
}
