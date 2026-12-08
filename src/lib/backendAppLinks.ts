import { GOOGLE_SHEET_CSV_URLS } from "@/config/sheets";
import { normalizeGoogleSheetCsvUrl } from "./customSheetLinks";
import {
  DEFAULT_GEMINI_CONVERTER_URL,
  normalizeGeminiConverterUrl,
} from "./geminiConverterLink";

export interface BackendAppLinksConfig {
  geminiConverterUrl: string;
  promoBankSheetUrl: string;
  bnplSheetUrl: string;
  promoBankConfigured: boolean;
  bnplUsingCustomSheet: boolean;
}

export function resolveBackendAppLinks(
  env: Record<string, string | undefined> = process.env
): BackendAppLinksConfig {
  const rawGeminiUrl =
    env.GEMINI_SKILL_CONVERTER_URL ||
    env.NEXT_PUBLIC_GEMINI_SKILL_CONVERTER_URL ||
    DEFAULT_GEMINI_CONVERTER_URL;

  const rawPromoBankUrl = String(
    env.PROMO_BANK_SHEET_URL ||
      env.NEXT_PUBLIC_CSV_PROMO_BANK ||
      GOOGLE_SHEET_CSV_URLS.PROMO_BANK ||
      ""
  ).trim();

  const rawCustomBnplUrl = String(
    env.BNPL_SHEET_URL ||
      env.NEXT_PUBLIC_CSV_BNPL ||
      GOOGLE_SHEET_CSV_URLS.BNPL_PROMO ||
      ""
  ).trim();

  const resolvedBnplUrl =
    rawCustomBnplUrl || String(GOOGLE_SHEET_CSV_URLS.PROMO_CC_BNPL || "").trim();

  return {
    geminiConverterUrl: normalizeGeminiConverterUrl(rawGeminiUrl),
    promoBankSheetUrl: normalizeGoogleSheetCsvUrl(rawPromoBankUrl),
    bnplSheetUrl: normalizeGoogleSheetCsvUrl(resolvedBnplUrl),
    promoBankConfigured: Boolean(rawPromoBankUrl),
    bnplUsingCustomSheet: Boolean(rawCustomBnplUrl),
  };
}
