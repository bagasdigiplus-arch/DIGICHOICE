# POS Mobile release candidate (not yet production-approved)

Approved M238-style mobile layout, top-right layout switch, desktop classic. The `/qa-demo` route uses sample data only.

Both `DIGICHOICE_SHARED_MASTER=0` and `NEXT_PUBLIC_DIGICHOICE_POS_MOBILE=0` default OFF. Current production is unchanged.

## Shared/master storage Revisi 16
The previous master bundle lived in local server memory/disk. Revisi 16 in `google-apps-script/Code.gs` uses an owner-private, immutable Google Drive snapshot with a verified SHA-256 checksum, a versioned pointer in Script Properties, and a shared script lock. Upload requires a verified previous revision; same-content retry is idempotent. Failed staging or pointer writes preserve the committed prior version. No customer data is placed in the master bundle; only normalized catalog, price and promo configuration. No existing snapshot or store tab is deleted.

A POS request reads the **latest private master** on each new CAS attempt, checks price & SKU against it, rejects ambiguous items and invalid Qoala, allocates batch number server-side, checks latest stock, and checks expected master version under the Apps Script lock before the write. No fallback to local storage or legacy write for POS. Browser session preserves request identity on uncertain response.

## Owner preflight (preview first, not a production migration yet)
1. Verify Bagas's Vercel project ownership/authorization and plan permitted for store operations. Existing production env secrets must remain unchanged.
2. In an **isolated test spreadsheet / Apps Script project**, deploy Revisi 16 as Web App using the owner's authorization (includes private Drive creation). Set a test-only SYNC_SECRET, and the matching test-only GOOGLE_APPS_SCRIPT_URL / GOOGLE_APPS_SCRIPT_SECRET for Preview. Do not link preview with production data.
3. Set **Preview only** `DIGICHOICE_SHARED_MASTER=1`. Use the SPV page to upload a synthetic full master (device and accessories together; VAS/Qoala optional). The authenticated health endpoint must show storageBackend apps_script, storageFormat split_v1, sharedMasterReady true, and a positive masterBundleVersion. Verify two independent browser contexts load the same version after refresh and after update; verify unauthorized, stale uploads, lost responses, and concurrent final-stock requests reject safely.
4. Set Preview `NEXT_PUBLIC_DIGICHOICE_POS_MOBILE=1`, build and test login, queue, manual member, stock cap, ETP checklist, no real data, desktop legacy. Verify interrupted writes to operational split tabs; the existing Apps Script split write process is not a single cross-sheet transaction and must be tested before release.
5. Once owner has approved and production master backup verified, owner can update **existing** Apps Script deployment to Revisi 16 as New version; unchanged URL, existing SYNC_SECRET, no spreadsheet clear. Delay any feature flag enable until production health and isolated test results are confirmed; seed shared master from authorized full production master with SPV, verify checksum/readback. Then build production with both flags and approve once. Preserve old deployment for rollback.

No Apps Script production redeployment, creation of real snapshots, master import, or Vercel production promotion was performed in this draft.

## Production build safety gate
The build now validates Vercel Production configuration before compiling. Missing staff passcode, missing/short/equal session secret, or missing/invalid Apps Script backend configuration block the deployment instead of serving a broken login. It also rejects Mobile POS enabled without shared master. The guard never logs secret values. Preview without production credentials remains available for isolated simulation. Passing the guard is necessary, not proof of backend migration or successful live login.
