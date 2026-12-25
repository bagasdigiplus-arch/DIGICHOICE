# POS Mobile release candidate (not yet production-approved)

The mobile layout uses the approved M238-style interface and an icon in the top-right to switch to the existing DigiChoice layout. Desktop stays classic by default. The isolated `/qa-demo` route uses sample data only; no demo data flows into the real page.

The real mode is **OFF by default**. Do not promote a demo deployment or enable `NEXT_PUBLIC_DIGICHOICE_POS_MOBILE=1` before:
1. Verify ownership/authorization of the DIGICHOICE Vercel project and a plan permitted for store operations.
2. Verify existing production auth variables, staff access, and Apps Script central storage without exposing secrets.
3. Finish durable master-bundle storage accessible by every server instance. The existing server's master bundle is local memory/disk, not a shared durable store. This candidate fails closed when the server cannot match the stored pricing version; it does not fix cross-instance master synchronization.
4. Verify an isolated real-backend environment with two separate browsers, concurrent final-stock requests, idempotent retry after lost confirmation, no ETP completion until all items are checked, and same catalog/price after reload. Test manual MAP input only; no real customer data in QA.
5. Verify migration of real source data and deploy with production environment variables only after the preceding checks. Keep the previous deployment available for rollback.

`SUBMIT_POS_CART` validates a request ID and operational date, constructs server-side item names and prices from the verified master, allocates the batch number under the existing CAS mutation workflow, checks authoritative SOH, and handles same-ID replay. No local fallback is permitted for this action. No changes applied to actual store data.
