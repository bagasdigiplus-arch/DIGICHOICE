import { SEED_QOALA_PLANS } from "../data/seedData";

export interface LiveQoalaPlan {
  id: string;
  SKU: string;
  Kategori: string; // "12 Bulan" | "18 Bulan" | "24 Bulan"
  Nama_Item: string;
  SRP: number;      // Gimmick harga normal (+25% dari spreadsheet)
  Promo: number;    // Harga Promo / Net asli dari Google Sheets
  Min_Device: number;
  Max_Device: number;
}

// Endpoint langsung ke tab "5. Proteksi Qoala" berdasarkan nama sheet
const PUBLISHED_SHEET_BASE =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vSMZKZA-DhA8Ku0mKea1m5snrB19oxVxQpt0UfR0u0yMe4gZCYYJN_NELRwM0qHfzz7PJTpVTNJquZN/gviz/tq";
const QOALA_TAB_NAME = "3 Proteksi Qoala";
const LOCAL_CACHE_KEY = "ascg_live_qoala_cache_v1";

const parseRupiah = (raw: string): number => {
  if (!raw) return 0;
  return Number(raw.replace(/[^0-9]/g, "")) || 0;
};

// Parser CSV yang aman terhadap tanda koma di dalam angka (mis. "Rp 1,315,000")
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

export function transformQoalaCsvToPlans(csvText: string): LiveQoalaPlan[] {
  const rows = parseCsvRows(csvText);
  const plans: LiveQoalaPlan[] = [];

  for (const row of rows) {
    const rangeStr = (row[0] || "").trim();
    const descStr = (row[1] || "").trim();

    // Lewati baris judul & baris header kolom
    if (
      !descStr ||
      /PRICE LIST|QOALA Description|Harga Unit/i.test(descStr) ||
      /Harga Unit/i.test(rangeStr)
    ) {
      continue;
    }

    const tierCode = descStr.toUpperCase().replace(/\s+/g, "");
    const nums = (rangeStr.match(/\d[\d.,]*/g) || []).map((n) =>
      Number(n.replace(/[.,]/g, ""))
    );
    const minDevice = nums[0] ?? 0;
    const maxDevice = nums[1] ?? 999999999;

    const tenors = [
      { label: "12 Bulan", suffix: "12M", net: parseRupiah(row[2] || "") },
      { label: "18 Bulan", suffix: "18M", net: parseRupiah(row[3] || "") },
      { label: "24 Bulan", suffix: "24M", net: parseRupiah(row[4] || "") },
    ];

    for (const t of tenors) {
      if (t.net <= 0) continue;
      plans.push({
        id: `qoala-${tierCode.toLowerCase()}-${t.suffix}`,
        SKU: `${tierCode}-${t.suffix}`,
        Kategori: t.label,
        Nama_Item: `Proteksi Qoala ${tierCode} (${t.label})`,
        SRP: Math.round(t.net * 1.25), // Gimmick harga normal +25%
        Promo: t.net,                  // Harga asli dari tab 3 Proteksi Qoala
        Min_Device: minDevice,
        Max_Device: maxDevice,
      });
    }
  }

  return plans;
}

/**
 * Mengambil data terbaru langsung dari tab "3 Proteksi Qoala" di Google Sheets.
 * Jika offline, otomatis fallback ke cache terakhir atau SEED_QOALA_PLANS.
 */
export async function fetchLiveQoalaPlans(): Promise<{
  plans: LiveQoalaPlan[];
  source: "LIVE_SHEET" | "CACHE" | "SEED";
  updatedAt: string;
}> {
  try {
    const url = `${PUBLISHED_SHEET_BASE}?tqx=out:csv&sheet=${encodeURIComponent(
      QOALA_TAB_NAME
    )}&t=${Date.now()}`;

    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const csvText = await res.text();
    const parsed = transformQoalaCsvToPlans(csvText);

    if (parsed.length > 0) {
      const updatedAt = new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      });
      if (typeof window !== "undefined") {
        localStorage.setItem(
          LOCAL_CACHE_KEY,
          JSON.stringify({ plans: parsed, updatedAt })
        );
      }
      return { plans: parsed, source: "LIVE_SHEET", updatedAt };
    }
  } catch (err) {
    console.warn("Gagal fetch live Google Sheet Qoala, menggunakan fallback:", err);
  }

  // Fallback 1: Cache terakhir di browser
  if (typeof window !== "undefined") {
    const cached = localStorage.getItem(LOCAL_CACHE_KEY);
    if (cached) {
      try {
        const parsedCache = JSON.parse(cached);
        if (Array.isArray(parsedCache.plans) && parsedCache.plans.length > 0) {
          return {
            plans: parsedCache.plans,
            source: "CACHE",
            updatedAt: parsedCache.updatedAt || "Offline Cache",
          };
        }
      } catch {}
    }
  }

  // Fallback 2: Seed Data lokal
  return {
    plans: SEED_QOALA_PLANS as LiveQoalaPlan[],
    source: "SEED",
    updatedAt: "Default Seed",
  };
}
