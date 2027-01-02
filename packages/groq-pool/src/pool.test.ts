import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
} from "groq-sdk/resources/chat/completions.js";
import { describe, expect, it, vi } from "vitest";
import {
  applyRateLimitHeaders,
  createEmptyBucket,
  DAY_MS,
  getBucketHeadroom,
  MINUTE_MS,
  resetExpiredWindows,
  resolveModelLimits,
} from "./bucket.js";
import { GroqModel } from "./defaults.js";
import { classifyGroqError } from "./error-classifier.js";
import { GroqPoolExhaustedError } from "./errors.js";
import { createGroqPool } from "./pool.js";
import { selectBestKey } from "./selector.js";
import type { GroqClientLike, HeadersLike } from "./types.js";
import {
  estimateRequestTokens,
  maskApiKey,
  parseApiKeys,
  parseDurationToMs,
} from "./utils.js";

function makeCompletion(
  model: string,
  totalTokens = 100,
  content = "ok",
): ChatCompletion {
  return {
    id: `chatcmpl-${model}-${totalTokens}`,
    object: "chat.completion",
    created: 1_700_000_000,
    model,
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        logprobs: null,
        message: { role: "assistant", content },
      },
    ],
    usage: {
      prompt_tokens: Math.floor(totalTokens / 2),
      completion_tokens: Math.ceil(totalTokens / 2),
      total_tokens: totalTokens,
    },
  };
}

function makeGroqPromise(
  completion: ChatCompletion,
  headers: HeadersLike = {},
) {
  const promise = Promise.resolve(completion) as Promise<ChatCompletion> & {
    withResponse: () => Promise<{
      data: ChatCompletion;
      response: { headers: HeadersLike };
    }>;
  };
  promise.withResponse = () =>
    Promise.resolve({ data: completion, response: { headers } });
  return promise;
}

function makeRejectPromise(error: unknown) {
  const promise = Promise.reject(error) as Promise<ChatCompletion> & {
    withResponse: () => Promise<never>;
  };
  // Prevent unhandled rejection warning when caller only awaits .withResponse()
  promise.catch(() => {});
  promise.withResponse = () => Promise.reject(error);
  return promise;
}

function makeHttpError(
  status: number,
  message: string,
  headers?: HeadersLike,
) {
  return Object.assign(new Error(message), { status, headers });
}

describe("utils", () => {
  it("parses, trims, filters empties, and deduplicates comma-separated API keys", () => {
    expect(parseApiKeys(" k1 , k2,,k1,  k3 ")).toEqual(["k1", "k2", "k3"]);
    expect(parseApiKeys(["a", " a ", "", "b"])).toEqual(["a", "b"]);
  });

  it("masks API keys without exposing the middle", () => {
    expect(maskApiKey("gsk_1234567890abcd")).toBe("gsk_...abcd");
    expect(maskApiKey("short")).toBe("***");
  });

  it("estimates text and image tokens with safety buffer", () => {
    const textOnly = estimateRequestTokens(
      { messages: [{ role: "user", content: "hello world" }], max_tokens: 100 },
      0,
    );
    const withImage = estimateRequestTokens(
      {
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "hello world" },
              {
                type: "image_url",
                image_url: { url: "https://example.com/a.png" },
              },
            ],
          },
        ],
        max_tokens: 100,
      },
      0,
    );
    expect(withImage - textOnly).toBe(512);
  });

  it("parses Groq rate-limit durations and numeric Retry-After", () => {
    expect(parseDurationToMs("30")).toBe(30_000);
    expect(parseDurationToMs("250ms")).toBe(250);
    expect(parseDurationToMs("12s")).toBe(12_000);
    expect(parseDurationToMs("1m30s")).toBe(90_000);
    expect(parseDurationToMs("2h5m")).toBe(7_500_000);
    expect(parseDurationToMs("")).toBeNull();
    expect(parseDurationToMs("not-a-duration")).toBeNull();
  });
});

describe("bucket helpers", () => {
  it("resolves model limits with override > known default > fallback", () => {
    expect(resolveModelLimits(GroqModel.GptOss120b)).toEqual({
      tpm: 8_000,
      tpd: 200_000,
    });
    expect(
      resolveModelLimits(GroqModel.GptOss120b, {
        [GroqModel.GptOss120b]: { tpm: 20_000 },
      }),
    ).toEqual({ tpm: 20_000, tpd: 200_000 });
    expect(resolveModelLimits("custom/new-model")).toEqual({
      tpm: 6_000,
      tpd: 100_000,
    });
  });

  it("resets expired minute, day, and cooldown windows purely", () => {
    const start = 1_000;
    const bucket = {
      ...createEmptyBucket(start),
      tpmUsed: 5_000,
      tpdUsed: 50_000,
      cooldownUntil: start + 5_000,
      headerRemainingTokens: 100,
    };

    const afterMinute = resetExpiredWindows(bucket, start + MINUTE_MS);
    expect(afterMinute.tpmUsed).toBe(0);
    expect(afterMinute.headerRemainingTokens).toBeNull();
    expect(afterMinute.cooldownUntil).toBe(0);
    expect(afterMinute.tpdUsed).toBe(50_000);
    // Original unchanged
    expect(bucket.tpmUsed).toBe(5_000);

    const afterDay = resetExpiredWindows(bucket, start + DAY_MS);
    expect(afterDay.tpdUsed).toBe(0);
  });

  it("prefers headerRemainingTokens when present and subtracts inFlightTokens", () => {
    const bucket = {
      ...createEmptyBucket(0),
      tpmUsed: 500,
      tpdUsed: 500,
      inFlightTokens: 200,
      headerRemainingTokens: 1_000,
    };
    const headroom = getBucketHeadroom(bucket, { tpm: 8_000, tpd: 200_000 });
    expect(headroom.tpmRemaining).toBe(800);
    expect(headroom.tpdRemaining).toBe(199_300);
    expect(headroom.effective).toBe(800);
  });

  it("applies x-ratelimit headers cleanly", () => {
    const start = 1_000;
    const updated = applyRateLimitHeaders(
      createEmptyBucket(start),
      {
        "x-ratelimit-remaining-tokens": "4200",
        "x-ratelimit-limit-tokens": "8000",
        "x-ratelimit-reset-tokens": "15s",
      },
      start,
    );
    expect(updated.headerRemainingTokens).toBe(4_200);
    expect(updated.headerLimitTokens).toBe(8_000);
    expect(updated.minuteResetAt).toBe(start + 15_000);
  });
});

describe("selector & error-classifier", () => {
  it("picks the candidate with the most remaining headroom", () => {
    const now = 1_000;
    const result = selectBestKey(
      [
        {
          keyIndex: 0,
          disabled: false,
          bucket: { ...createEmptyBucket(now), tpmUsed: 4_000 },
        },
        {
          keyIndex: 1,
          disabled: false,
          bucket: { ...createEmptyBucket(now), tpmUsed: 500 },
        },
      ],
      { tpm: 8_000, tpd: 200_000 },
      1_000,
      new Set(),
      now,
    );
    expect(result.keyIndex).toBe(1);
  });

  it("classifies 429, 401/403, and fatal errors", () => {
    const rl = classifyGroqError(
      makeHttpError(429, "limit hit", { "retry-after": "12" }),
      60_000,
    );
    expect(rl.kind).toBe("rate_limit");
    if (rl.kind === "rate_limit") {
      expect(rl.retryAfterMs).toBe(12_000);
    }

    expect(classifyGroqError(makeHttpError(401, "bad key"), 60_000).kind).toBe(
      "auth_error",
    );
    expect(classifyGroqError(makeHttpError(403, "denied"), 60_000).kind).toBe(
      "auth_error",
    );
    expect(classifyGroqError(makeHttpError(500, "boom"), 60_000).kind).toBe(
      "fatal",
    );
  });
});

describe("createGroqPool", () => {
  it("throws when no non-empty API keys are provided", () => {
    expect(() => createGroqPool({ apiKeys: " , " })).toThrow();
  });

  it("selects the least-used key for the primary model", async () => {
    const calls: Array<{ apiKey: string; model: string }> = [];
    const pool = createGroqPool({
      apiKeys: "gsk_key_one_1111, gsk_key_two_2222",
      clientFactory: (apiKey): GroqClientLike => ({
        chat: {
          completions: {
            create: (params) => {
              calls.push({ apiKey, model: params.model });
              return makeGroqPromise(makeCompletion(params.model, 1_500));
            },
          },
        },
      }),
    });

    const first = await pool.chat({
      models: [GroqModel.GptOss120b],
      messages: [{ role: "user", content: "hi" }],
      estimatedTokens: 200,
    });
    const second = await pool.chat({
      models: [GroqModel.GptOss120b],
      messages: [{ role: "user", content: "hi again" }],
      estimatedTokens: 200,
    });

    expect(first.keyIndex).toBe(0);
    expect(second.keyIndex).toBe(1);
    expect(calls).toHaveLength(2);

    const stats = pool.getStats();
    expect(stats[0].keyPreview).toBe("gsk_...1111");
    expect(stats[1].keyPreview).toBe("gsk_...2222");
  });

  it("falls back to the next model when no key fits the primary model", async () => {
    let now = 10_000;
    const pool = createGroqPool({
      apiKeys: ["gsk_only_key_9999"],
      now: () => now,
      modelLimits: {
        [GroqModel.GptOss120b]: { tpm: 500, tpd: 5_000 },
        [GroqModel.GptOss20b]: { tpm: 5_000, tpd: 50_000 },
      },
      clientFactory: (): GroqClientLike => ({
        chat: {
          completions: {
            create: (params) =>
              makeGroqPromise(makeCompletion(params.model, 400)),
          },
        },
      }),
    });

    const first = await pool.chat({
      models: [GroqModel.GptOss120b, GroqModel.GptOss20b],
      messages: [{ role: "user", content: "hello" }],
      estimatedTokens: 300,
    });
    expect(first.model).toBe(GroqModel.GptOss120b);

    // Remaining TPM on primary is 100 < 300 estimate -> falls back to GptOss20b
    const second = await pool.chat({
      models: [GroqModel.GptOss120b, GroqModel.GptOss20b],
      messages: [{ role: "user", content: "hello" }],
      estimatedTokens: 300,
    });
    expect(second.model).toBe(GroqModel.GptOss20b);

    // After minute resets, primary is eligible again
    now += MINUTE_MS;
    const third = await pool.chat({
      models: [GroqModel.GptOss120b, GroqModel.GptOss20b],
      messages: [{ role: "user", content: "hello" }],
      estimatedTokens: 300,
    });
    expect(third.model).toBe(GroqModel.GptOss120b);
  });

  it("puts key on cooldown on 429 and fails over to the next key", async () => {
    const now = 50_000;
    const createSpies: Record<
      string,
      ReturnType<typeof vi.fn<GroqClientLike["chat"]["completions"]["create"]>>
    > = {
      key1: vi.fn<GroqClientLike["chat"]["completions"]["create"]>(() =>
        makeRejectPromise(
          makeHttpError(429, "rate limited", { "retry-after": "20" }),
        ),
      ),
      key2: vi.fn<GroqClientLike["chat"]["completions"]["create"]>(
        (params: ChatCompletionCreateParamsNonStreaming) =>
          makeGroqPromise(makeCompletion(params.model, 120)),
      ),
    };

    const pool = createGroqPool({
      apiKeys: ["key1", "key2"],
      now: () => now,
      clientFactory: (apiKey): GroqClientLike => ({
        chat: { completions: { create: createSpies[apiKey] } },
      }),
    });

    const result = await pool.chat({
      models: [GroqModel.GptOss120b],
      messages: [{ role: "user", content: "test" }],
      estimatedTokens: 100,
    });

    expect(result.keyIndex).toBe(1);
    expect(createSpies.key1).toHaveBeenCalledTimes(1);
    expect(createSpies.key2).toHaveBeenCalledTimes(1);
    expect(pool.getStats()[0].models[0].cooldownUntil).toBe(now + 20_000);
  });

  it("disables keys permanently on 401/403 and fails over", async () => {
    const pool = createGroqPool({
      apiKeys: ["bad_key", "good_key"],
      clientFactory: (apiKey): GroqClientLike => ({
        chat: {
          completions: {
            create: (params) =>
              apiKey === "bad_key"
                ? makeRejectPromise(makeHttpError(401, "invalid api key"))
                : makeGroqPromise(makeCompletion(params.model, 50)),
          },
        },
      }),
    });

    const res = await pool.chat({
      models: [GroqModel.GptOss120b],
      messages: [{ role: "user", content: "test" }],
      estimatedTokens: 50,
    });

    expect(res.keyIndex).toBe(1);
    const stats = pool.getStats();
    expect(stats[0].disabled).toBe(true);
    expect(stats[0].disabledReason).toContain("401");
  });

  it("reserves in-flight tokens so concurrent calls split across keys", async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const usedKeys: string[] = [];

    const pool = createGroqPool({
      apiKeys: ["k1", "k2"],
      clientFactory: (apiKey): GroqClientLike => ({
        chat: {
          completions: {
            create: (params) => {
              usedKeys.push(apiKey);
              const data = makeCompletion(params.model, 500);
              const promise = (async () => {
                if (apiKey === "k1") await firstGate;
                return data;
              })() as Promise<ChatCompletion> & {
                withResponse: () => Promise<{
                  data: ChatCompletion;
                  response: { headers: HeadersLike };
                }>;
              };
              promise.withResponse = async () => {
                if (apiKey === "k1") await firstGate;
                return { data, response: { headers: {} } };
              };
              return promise;
            },
          },
        },
      }),
    });

    const p1 = pool.chat({
      models: [GroqModel.GptOss120b],
      messages: [{ role: "user", content: "first" }],
      estimatedTokens: 1_000,
    });
    const p2 = pool.chat({
      models: [GroqModel.GptOss120b],
      messages: [{ role: "user", content: "second" }],
      estimatedTokens: 1_000,
    });

    releaseFirst();
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1.keyIndex).toBe(0);
    expect(r2.keyIndex).toBe(1);
    expect(usedKeys).toEqual(["k1", "k2"]);
    expect(pool.getStats()[0].models[0].inFlightTokens).toBe(0);
    expect(pool.getStats()[1].models[0].inFlightTokens).toBe(0);
  });

  it("throws GroqPoolExhaustedError with earliest retryAfterMs and reasons", async () => {
    const pool = createGroqPool({
      apiKeys: ["k1"],
      now: () => 0,
      clientFactory: (): GroqClientLike => ({
        chat: {
          completions: {
            create: (params) =>
              makeRejectPromise(
                makeHttpError(429, "limit", {
                  "retry-after":
                    params.model === GroqModel.GptOss120b ? "30" : "10",
                }),
              ),
          },
        },
      }),
    });

    try {
      await pool.chat({
        models: [GroqModel.GptOss120b, GroqModel.GptOss20b],
        messages: [{ role: "user", content: "test" }],
        estimatedTokens: 100,
      });
      expect.unreachable("Expected GroqPoolExhaustedError");
    } catch (error) {
      expect(error).toBeInstanceOf(GroqPoolExhaustedError);
      const exhausted = error as GroqPoolExhaustedError;
      expect(exhausted.retryAfterMs).toBe(10_000);
      expect(exhausted.reasons).toHaveLength(2);
    }
  });

  it("rethrows non-429/401/403 errors immediately without exhausting other keys", async () => {
    let calls = 0;
    const pool = createGroqPool({
      apiKeys: ["k1", "k2"],
      clientFactory: (): GroqClientLike => ({
        chat: {
          completions: {
            create: () => {
              calls += 1;
              return makeRejectPromise(makeHttpError(500, "server error"));
            },
          },
        },
      }),
    });

    await expect(
      pool.chat({
        models: [GroqModel.GptOss120b],
        messages: [{ role: "user", content: "test" }],
        estimatedTokens: 50,
      }),
    ).rejects.toThrow("server error");
    expect(calls).toBe(1);
  });
});
