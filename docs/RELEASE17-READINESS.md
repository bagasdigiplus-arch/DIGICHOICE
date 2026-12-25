# DIGICHOICE Revisi 17 — production readiness, not a live release

## What is protected in this candidate
- Operational state (batch, SOH, promo, meta/version) is committed with one
  Sheets v4 batchUpdate; the in-memory plan performs no real writes beforehand.
  Reads use the same script lock. A rejected batch leaves every old tab intact;
  a lost response after commit yields a stale-version conflict on retry.
- Private operational and catalog spreadsheets are explicitly pinned; same
  workbook, missing properties, or non-private sharing fail closed.
- Staff roster is fetched from the private operational workbook by server POST;
  catalog tab reads use a role-checked allowlist endpoint, never a public CSV
  on production bootstrap. Shared private master is authoritative.
- Draft Netlify configuration supports isolated preview and the same production
  preflight. No provider account, paid plan, domain, or live deployment changed.
- Legacy chunked catalog writes disabled; production pricelist upload uses the
  validated private master bundle, not partial raw-tab replacement.
- Framework pinned to the maintained Next 15 security patch, React 19.

## Source snapshot inspection (25 Dec 2026)
The original Master Database currently has 19 tabs, authoritative legacy blob
version 268, master revision 43, 9 chunks. The owner-private backup has matching
tab names and the same version/revision/chunk count. No source data edited.
Its roster is named "9. Master Staff" (gid 1602587998); migration copies it into
the canonical private roster tab. Verified actual catalog GIDs, including
Master Promo Acc, Master VAS and Produk Best Seller.
Immediate owner-private copies are only a snapshot, not a cutover: recheck the
current original version under a maintenance lock before switching production.

## Cutover gate (do not run against active operational data during store hours)
1. Bagas confirms the free commercial-eligible hosting account separate from
   Dwimas's almost-exhausted M238 quota, and retains control of deployment.
   Netlify Free currently supports business projects and Next.js; 300 shared
   monthly credits, no guarantee against usage suspension. No auto recharge.
2. Back up original workbook and script deployment under Bagas's owner account
   in owner-private Drive. Record active schema, version, and checksum without
   printing staff/customer data. Keep original version frozen only during
   approved cutover. Do not overwrite or clear legacy/split tabs.
3. Set up **two owner-private** workbook copies: operational staging and catalog
   (keep catalog tab GIDs, original source formulas or verified evaluated
   values). The Apps Script editor's stagePrivateOperationalMigration function
   accepts explicitly pinned DC_MIGRATION_SOURCE_ID and DC_MIGRATION_STAGE_ID,
   checks the latter is private and not live, only copies six operational tabs
   into a blank or identical target and verifies the SHA-256 of both. If source
   changed, discard the migration result and repeat into a fresh private stage.
   Does not change any pointer or source data.
4. For a legacy-only stage, configure its own isolated script and run
   migrateLegacyStateToSplitTabs there — never on authoritative split data.
   Configure DC_OPS_SPREADSHEET_ID and DC_CATALOG_SPREADSHEET_ID separately;
   enable Sheets v4 advanced service. Preserve source and stage checksums.
5. Test actual Google Apps Script on synthetic rows with a rejected batch, retry,
   lost response, last unit, checklist and completed sale. Test private staff
   auth, complete master upload and changes in second hosted browser.
   Test classic and mobile with the same backend. Do not use store transactions.
6. Stage production with separate source, strong session secret and staff
   passcode, private catalog ID, DIGICHOICE_SHARED_MASTER=1, mobile flag only
   after verification. Verify production config (not preview config).
7. Before changing public sharing on original mixed spreadsheet, verify all
   legitimate legacy dependencies and authorize a maintenance window; old
   public roster and operational tabs are not protected by hiding. Restrict
   original only when no legacy frontend depends on public CSV.
8. The old website must remain intact until a separate production approval.
   No live migration, sharing change, promotion or paid upgrade has occurred.

Official links:
- https://www.netlify.com/platform/
- https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/
- https://nextjs.org/blog/december-2026-security-release
- https://developers.google.com/workspace/sheets/api/guides/batch
