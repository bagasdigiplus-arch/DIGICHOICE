export const DEFAULT_GEMINI_CONVERTER_URL = "https://gemini.google.com/app";

export const GEMINI_CONVERTER_URL_STORAGE_KEY =
  "digichoice_gemini_converter_url_v1";

export const GEMINI_CONVERTER_PROMPT_TEXT =
  "Konversi file promo mentah terlampir sesuai aturan blok tabel dan update langsung ke tab 10. Master Promo Acc di Master Database - DigiChoice";

export const GEMINI_PROMPT_COPIED_TOAST =
  "Prompt instruksi tersalin! Silakan paste & upload file promo di chat Gemini";

export function normalizeGeminiConverterUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return DEFAULT_GEMINI_CONVERTER_URL;
  }

  const candidate =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) &&
    /^gemini\.google\.com(\/|$|\?|#)/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_GEMINI_CONVERTER_URL;
    }
    return parsed.toString();
  } catch {
    return DEFAULT_GEMINI_CONVERTER_URL;
  }
}

export function loadSavedGeminiConverterUrl(
  storage?: Pick<Storage, "getItem"> | null
): string {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.localStorage
      : null;

  if (!targetStorage) {
    return DEFAULT_GEMINI_CONVERTER_URL;
  }

  try {
    const saved = targetStorage.getItem(GEMINI_CONVERTER_URL_STORAGE_KEY);
    if (!saved || !saved.trim()) {
      return DEFAULT_GEMINI_CONVERTER_URL;
    }
    return normalizeGeminiConverterUrl(saved);
  } catch {
    return DEFAULT_GEMINI_CONVERTER_URL;
  }
}

export function saveGeminiConverterUrl(
  rawUrl: string,
  storage?: Pick<Storage, "setItem" | "removeItem"> | null
): string {
  const trimmed = String(rawUrl || "").trim();
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.localStorage
      : null;

  if (!trimmed) {
    if (targetStorage) {
      try {
        targetStorage.removeItem(GEMINI_CONVERTER_URL_STORAGE_KEY);
      } catch {}
    }
    return DEFAULT_GEMINI_CONVERTER_URL;
  }

  const normalized = normalizeGeminiConverterUrl(trimmed);
  if (targetStorage) {
    try {
      targetStorage.setItem(GEMINI_CONVERTER_URL_STORAGE_KEY, normalized);
    } catch {}
  }
  return normalized;
}
