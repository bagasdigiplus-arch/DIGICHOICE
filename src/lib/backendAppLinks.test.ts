import test from "node:test";
import assert from "node:assert/strict";
import { resolveBackendAppLinks } from "./backendAppLinks";
import { DEFAULT_GEMINI_CONVERTER_URL } from "./geminiConverterLink";
import { GOOGLE_SHEET_CSV_URLS } from "../config/sheets";

test("resolveBackendAppLinks returns safe defaults when env overrides are absent", () => {
  const links = resolveBackendAppLinks({});
  assert.equal(links.geminiConverterUrl, DEFAULT_GEMINI_CONVERTER_URL);
  assert.equal(links.promoBankSheetUrl, GOOGLE_SHEET_CSV_URLS.PROMO_BANK);
  assert.equal(links.bnplSheetUrl, GOOGLE_SHEET_CSV_URLS.PROMO_CC_BNPL);
  assert.equal(links.promoBankConfigured, Boolean(GOOGLE_SHEET_CSV_URLS.PROMO_BANK));
  assert.equal(links.bnplUsingCustomSheet, Boolean(GOOGLE_SHEET_CSV_URLS.BNPL_PROMO));
});

test("resolveBackendAppLinks applies backend env overrides and normalizes Google Sheet edit URLs", () => {
  const links = resolveBackendAppLinks({
    GEMINI_SKILL_CONVERTER_URL: "https://gemini.google.com/customize/skills/d/backend-override",
    PROMO_BANK_SHEET_URL:
      "https://docs.google.com/spreadsheets/d/abc123XYZ/edit?usp=sharing#gid=778899",
    BNPL_SHEET_URL:
      "https://docs.google.com/spreadsheets/d/xyz987ABC/edit#gid=112233",
  });

  assert.equal(
    links.geminiConverterUrl,
    "https://gemini.google.com/customize/skills/d/backend-override"
  );
  assert.equal(
    links.promoBankSheetUrl,
    "https://docs.google.com/spreadsheets/d/abc123XYZ/export?format=csv&gid=778899"
  );
  assert.equal(
    links.bnplSheetUrl,
    "https://docs.google.com/spreadsheets/d/xyz987ABC/export?format=csv&gid=112233"
  );
  assert.equal(links.promoBankConfigured, true);
  assert.equal(links.bnplUsingCustomSheet, true);
});
