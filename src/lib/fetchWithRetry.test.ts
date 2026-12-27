import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeRetryBackoffMs,
  fetchWithTimeoutRetry,
  formatFriendlySyncError,
  shouldIgnoreLocalCacheDailyOps,
  shouldRetryHttpStatus,
} from "./fetchWithRetry";
import {
  SHEETS_FETCH_MAX_RETRIES,
  SHEETS_FETCH_TIMEOUT_MS,
  STORE_OPS_MAX_RETRIES,
  STORE_OPS_TIMEOUT_MS,
  STORE_OPS_MUTATION_TIMEOUT_MS,
} from "../config/sheets";

describe("fetchWithRetry config constants", () => {
  it("keeps Sheets timeout and allows real backend round trips without blind retries", () => {
    assert.ok(SHEETS_FETCH_TIMEOUT_MS >= 8_000 && SHEETS_FETCH_TIMEOUT_MS <= 10_000);
    assert.equal(SHEETS_FETCH_MAX_RETRIES, 2);
    assert.equal(STORE_OPS_TIMEOUT_MS, 35_000);
    assert.equal(STORE_OPS_MUTATION_TIMEOUT_MS,85_000);
    assert.equal(STORE_OPS_MAX_RETRIES, 0);
  });
});

describe("shouldRetryHttpStatus", () => {
  it("retries 5xx responses only", () => {
    assert.equal(shouldRetryHttpStatus(500), true);
    assert.equal(shouldRetryHttpStatus(502), true);
    assert.equal(shouldRetryHttpStatus(503), true);
    assert.equal(shouldRetryHttpStatus(504), true);
  });

  it("never retries 400, 401, 403, 409, or other non-5xx statuses", () => {
    for (const status of [200, 204, 304, 400, 401, 403, 404, 409, 422, 429]) {
      assert.equal(shouldRetryHttpStatus(status), false, `expected no retry for ${status}`);
    }
  });
});

describe("computeRetryBackoffMs", () => {
  it("applies exponential backoff with bounded jitter", () => {
    const noJitter1 = computeRetryBackoffMs(1, { baseDelayMs: 200, maxDelayMs: 2000, random: () => 0 });
    const noJitter2 = computeRetryBackoffMs(2, { baseDelayMs: 200, maxDelayMs: 2000, random: () => 0 });
    const maxJitter1 = computeRetryBackoffMs(1, { baseDelayMs: 200, maxDelayMs: 2000, random: () => 1 });

    assert.equal(noJitter1, 200);
    assert.equal(noJitter2, 400);
    assert.equal(maxJitter1, 270); // 200 + 35%
  });
});

describe("fetchWithTimeoutRetry", () => {
  it("does not retry 400, 401, 403, or 409", async () => {
    for (const status of [400, 401, 403, 409]) {
      let calls = 0;
      const res = await fetchWithTimeoutRetry(
        "https://example.test/api",
        undefined,
        {
          timeoutMs: 1000,
          maxRetries: 2,
          sleepFn: async () => {},
          fetchFn: async () => {
            calls += 1;
            return new Response("err", { status });
          },
        }
      );
      assert.equal(res.status, status);
      assert.equal(calls, 1, `status ${status} must not be retried`);
    }
  });

  it("retries up to 2 times on 5xx and succeeds on the 3rd attempt", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const res = await fetchWithTimeoutRetry(
      "https://example.test/api",
      undefined,
      {
        timeoutMs: 1000,
        maxRetries: 2,
        baseDelayMs: 100,
        random: () => 0,
        sleepFn: async (ms) => {
          sleeps.push(ms);
        },
        fetchFn: async () => {
          calls += 1;
          if (calls < 3) {
            return new Response("temporary", { status: 503 });
          }
          return new Response("ok", { status: 200 });
        },
      }
    );
    assert.equal(res.status, 200);
    assert.equal(calls, 3);
    assert.deepEqual(sleeps, [100, 200]);
  });

  it("retries on network error and stops after maxRetries", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        fetchWithTimeoutRetry("https://example.test/api", undefined, {
          timeoutMs: 1000,
          maxRetries: 2,
          sleepFn: async () => {},
          fetchFn: async () => {
            calls += 1;
            throw new TypeError("Failed to fetch");
          },
        }),
      /Failed to fetch/
    );
    assert.equal(calls, 3);
  });

  it("aborts slow requests using AbortController timeout", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        fetchWithTimeoutRetry("https://example.test/slow", undefined, {
          timeoutMs: 100,
          maxRetries: 1,
          sleepFn: async () => {},
          fetchFn: async (_input, init) => {
            calls += 1;
            return await new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => {
                const err = new Error("The operation was aborted");
                err.name = "AbortError";
                reject(err);
              });
            });
          },
        }),
      (err: unknown) => err instanceof Error && err.name === "AbortError"
    );
    assert.equal(calls, 2);
  });
});

describe("shouldIgnoreLocalCacheDailyOps", () => {
  it("never lets local cache overwrite active server bodCompletedDate or hydrated state", () => {
    assert.equal(
      shouldIgnoreLocalCacheDailyOps({
        isLocalCache: true,
        serverHasHydrated: true,
        currentBodCompletedDate: "2026-12-25",
        incomingBodCompletedDate: "",
      }),
      true
    );
    assert.equal(
      shouldIgnoreLocalCacheDailyOps({
        isLocalCache: true,
        serverHasHydrated: false,
        currentBodCompletedDate: "2026-12-25",
        incomingBodCompletedDate: "2026-12-24",
      }),
      true
    );
    assert.equal(
      shouldIgnoreLocalCacheDailyOps({
        isLocalCache: true,
        serverHasHydrated: false,
        currentBodCompletedDate: "",
        incomingBodCompletedDate: "2026-12-25",
      }),
      false
    );
    assert.equal(
      shouldIgnoreLocalCacheDailyOps({
        isLocalCache: false,
        serverHasHydrated: true,
        currentBodCompletedDate: "2026-12-25",
        incomingBodCompletedDate: "",
      }),
      false
    );
  });
});

describe("formatFriendlySyncError", () => {
  it("produces plain-language Indonesian without technical jargon", () => {
    const cases = [
      formatFriendlySyncError({ statusCode: 401, context: "store_ops" }),
      formatFriendlySyncError({ statusCode: 403, context: "store_ops" }),
      formatFriendlySyncError({ statusCode: 409, context: "store_ops" }),
      formatFriendlySyncError({ statusCode: 503, context: "sheets" }),
      formatFriendlySyncError({ statusCode: 0, context: "store_ops", isTimeout: true }),
      formatFriendlySyncError({ statusCode: 0, context: "auth", isNetwork: true }),
    ];
    for (const msg of cases) {
      assert.ok(msg.length > 20);
      assert.ok(!/non-JSON|endpoint|payload|APPS_SCRIPT|clearContents|masterRevision/i.test(msg), msg);
    }
  });
});
