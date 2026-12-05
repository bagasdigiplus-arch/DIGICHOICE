import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GEMINI_CONVERTER_URL,
  GEMINI_CONVERTER_PROMPT_TEXT,
  GEMINI_CONVERTER_URL_STORAGE_KEY,
  GEMINI_PROMPT_COPIED_TOAST,
  loadSavedGeminiConverterUrl,
  normalizeGeminiConverterUrl,
  saveGeminiConverterUrl,
} from "./geminiConverterLink";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

test("normalizeGeminiConverterUrl preserves valid thread URLs and enforces safe https/http fallback", () => {
  assert.equal(
    normalizeGeminiConverterUrl("https://gemini.google.com/app/abc123def"),
    "https://gemini.google.com/app/abc123def"
  );
  assert.equal(
    normalizeGeminiConverterUrl("  gemini.google.com/app/thread99  "),
    "https://gemini.google.com/app/thread99"
  );
  assert.equal(normalizeGeminiConverterUrl(""), DEFAULT_GEMINI_CONVERTER_URL);
  assert.equal(
    normalizeGeminiConverterUrl("javascript:alert(1)"),
    DEFAULT_GEMINI_CONVERTER_URL
  );
  assert.equal(
    normalizeGeminiConverterUrl("not a valid url"),
    DEFAULT_GEMINI_CONVERTER_URL
  );
});

test("loadSavedGeminiConverterUrl and saveGeminiConverterUrl persist custom Gemini thread URL", () => {
  const storage = createMemoryStorage();
  assert.equal(loadSavedGeminiConverterUrl(storage), DEFAULT_GEMINI_CONVERTER_URL);

  const customUrl = "https://gemini.google.com/app/8d23f49a1234";
  const saved = saveGeminiConverterUrl(customUrl, storage);
  assert.equal(saved, customUrl);
  assert.equal(storage.getItem(GEMINI_CONVERTER_URL_STORAGE_KEY), customUrl);
  assert.equal(loadSavedGeminiConverterUrl(storage), customUrl);

  const reset = saveGeminiConverterUrl("   ", storage);
  assert.equal(reset, DEFAULT_GEMINI_CONVERTER_URL);
  assert.equal(storage.getItem(GEMINI_CONVERTER_URL_STORAGE_KEY), null);
});

test("prompt text and toast match required operational copy", () => {
  assert.equal(
    GEMINI_CONVERTER_PROMPT_TEXT,
    "Konversi file promo mentah terlampir sesuai aturan blok tabel dan update langsung ke tab 10. Master Promo Acc di Master Database - DigiChoice"
  );
  assert.equal(
    GEMINI_PROMPT_COPIED_TOAST,
    "Prompt instruksi tersalin! Silakan paste & upload file promo di chat Gemini"
  );
});
