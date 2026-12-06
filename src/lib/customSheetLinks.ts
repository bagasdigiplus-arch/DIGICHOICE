// src/lib/customSheetLinks.ts

export interface CustomSheetLinks {
  promoBankSheetUrl: string;
  bnplSheetUrl: string;
}

export const CUSTOM_SHEET_LINKS_STORAGE_KEY = "digi_choice_custom_sheet_links_v1";

export const EMPTY_CUSTOM_SHEET_LINKS: CustomSheetLinks = {
  promoBankSheetUrl: "",
  bnplSheetUrl: "",
};

/**
 * Mengubah tautan Google Sheets standar (/edit#gid=..., /view?gid=..., atau URL spreadsheet)
 * menjadi URL export CSV yang dapat diambil oleh aplikasi maupun server sync.
 */
export function normalizeGoogleSheetCsvUrl(rawInput: string): string {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) return "";

  // Sudah berupa endpoint CSV Google Sheets atau CSV eksternal
  if (
    /\/export\?.*format=csv/i.test(trimmed) ||
    /\/gviz\/tq\?.*tqx=out:csv/i.test(trimmed) ||
    /\.csv($|\?)/i.test(trimmed)
  ) {
    return trimmed;
  }

  const docMatch = trimmed.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
  if (docMatch?.[1]) {
    const spreadsheetId = docMatch[1];
    const gidMatch = trimmed.match(/[?&#]gid=(\d+)/i);
    const gid = gidMatch?.[1] || "0";
    return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${encodeURIComponent(
      gid
    )}`;
  }

  // Jika user hanya mengisi ID spreadsheet mentah
  if (/^[a-zA-Z0-9_-]{25,}$/.test(trimmed)) {
    return `https://docs.google.com/spreadsheets/d/${trimmed}/export?format=csv&gid=0`;
  }

  return trimmed;
}

export function loadCustomSheetLinks(): CustomSheetLinks {
  if (typeof window === "undefined") return { ...EMPTY_CUSTOM_SHEET_LINKS };
  try {
    const raw = window.localStorage.getItem(CUSTOM_SHEET_LINKS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_CUSTOM_SHEET_LINKS };
    const parsed = JSON.parse(raw) as Partial<CustomSheetLinks>;
    return {
      promoBankSheetUrl: String(parsed?.promoBankSheetUrl || "").trim(),
      bnplSheetUrl: String(parsed?.bnplSheetUrl || "").trim(),
    };
  } catch {
    return { ...EMPTY_CUSTOM_SHEET_LINKS };
  }
}

export function saveCustomSheetLinks(links: Partial<CustomSheetLinks>): CustomSheetLinks {
  const current = loadCustomSheetLinks();
  const next: CustomSheetLinks = {
    promoBankSheetUrl:
      links.promoBankSheetUrl !== undefined
        ? String(links.promoBankSheetUrl || "").trim()
        : current.promoBankSheetUrl,
    bnplSheetUrl:
      links.bnplSheetUrl !== undefined
        ? String(links.bnplSheetUrl || "").trim()
        : current.bnplSheetUrl,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CUSTOM_SHEET_LINKS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  return next;
}
