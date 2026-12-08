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

test("normalizeGeminiConverterUrl preserves valid Gemini Skill URLs and enforces safe https/http fallback", () => {
  assert.equal(
    DEFAULT_GEMINI_CONVERTER_URL,
    "https://gemini.google.com/customize/skills/d/1XY0_DkJ90wjed8hdTo6kjSQFJKMnQN-x?usp=sharing"
  );
  assert.equal(
    normalizeGeminiConverterUrl("https://gemini.google.com/customize/skills/d/custom-id"),
    "https://gemini.google.com/customize/skills/d/custom-id"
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

test("loadSavedGeminiConverterUrl and saveGeminiConverterUrl persist custom Gemini Skill URL", () => {
  const storage = createMemoryStorage();
  assert.equal(loadSavedGeminiConverterUrl(storage), DEFAULT_GEMINI_CONVERTER_URL);

  const customUrl = "https://gemini.google.com/customize/skills/d/custom123";
  const saved = saveGeminiConverterUrl(customUrl, storage);
  assert.equal(saved, customUrl);
  assert.equal(storage.getItem(GEMINI_CONVERTER_URL_STORAGE_KEY), customUrl);
  assert.equal(loadSavedGeminiConverterUrl(storage), customUrl);

  const reset = saveGeminiConverterUrl("   ", storage);
  assert.equal(reset, DEFAULT_GEMINI_CONVERTER_URL);
  assert.equal(storage.getItem(GEMINI_CONVERTER_URL_STORAGE_KEY), null);
});

test("prompt text and toast match Gemini Skill .xlsx workflow copy", () => {
  assert.equal(
    GEMINI_CONVERTER_PROMPT_TEXT,
    "Konversi file promo mentah terlampir menggunakan skill digichoice-promo-converter ke format template Excel (.xlsx) standar DigiChoice siap unduh."
  );
  assert.ok(GEMINI_PROMPT_COPIED_TOAST.includes("Prompt Tersalin"));
});
