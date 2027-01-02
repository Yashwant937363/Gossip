import Groq from "groq-sdk";
import {
  applyRateLimitHeaders,
  createEmptyBucket,
  resetExpiredWindows,
  resolveModelLimits,
} from "./bucket.js";
import {
  DEFAULT_COOLDOWN_MS,
  DEFAULT_SAFETY_BUFFER_RATIO,
  FALLBACK_MODEL_LIMITS,
} from "./defaults.js";
import { classifyGroqError } from "./error-classifier.js";
import { GroqPoolExhaustedError } from "./errors.js";
import { selectBestKey } from "./selector.js";
import type {
  BucketState,
  GroqClientLike,
  GroqPoolChatParams,
  GroqPoolChatResult,
  GroqPoolOptions,
  KeyModelStats,
  KeyStats,
  ModelFailureReason,
} from "./types.js";
import { estimateRequestTokens, maskApiKey, parseApiKeys } from "./utils.js";

interface KeyEntry {
  keyIndex: number;
  keyPreview: string;
  client: GroqClientLike;
  disabled: boolean;
  disabledReason?: string;
  buckets: Map<string, BucketState>;
}

export interface GroqPool {
  /**
   * Executes a non-streaming chat completion across the configured API keys
   * and fallback models using model-first, least-used key selection.
   */
  chat(params: GroqPoolChatParams): Promise<GroqPoolChatResult>;
  /**
   * Returns sanitized per-key/per-model token usage snapshots (keys are masked).
   */
  getStats(): KeyStats[];
}

function minPositive(
  current: number | null,
  candidate: number | null | undefined,
): number | null {
  if (candidate === null || candidate === undefined || candidate <= 0) {
    return current;
  }
  return current === null || candidate < current ? candidate : current;
}

/**
 * Creates a reusable in-memory Groq API key & token pool.
 *
 * Composes pure helpers from `./bucket`, `./selector`, and `./error-classifier`
 * with injected client factory and clock for deterministic testing.
 */
export function createGroqPool(options: GroqPoolOptions): GroqPool {
  const keys = parseApiKeys(options.apiKeys);
  if (keys.length === 0) {
    throw new Error("createGroqPool requires at least one non-empty API key.");
  }

  const defaultCooldownMs = options.defaultCooldownMs ?? DEFAULT_COOLDOWN_MS;
  const safetyBufferRatio =
    options.safetyBufferRatio ?? DEFAULT_SAFETY_BUFFER_RATIO;
  const fallbackLimits = options.defaultModelLimits ?? FALLBACK_MODEL_LIMITS;
  const nowFn = options.now ?? (() => Date.now());
  const clientFactory: (apiKey: string) => GroqClientLike =
    options.clientFactory ??
    ((apiKey: string) => new Groq({ apiKey }) as unknown as GroqClientLike);

  const entries: KeyEntry[] = keys.map((apiKey, keyIndex) => ({
    keyIndex,
    keyPreview: maskApiKey(apiKey),
    client: clientFactory(apiKey),
    disabled: false,
    buckets: new Map<string, BucketState>(),
  }));

  const getLimits = (model: string) =>
    resolveModelLimits(model, options.modelLimits, fallbackLimits);

  function getBucket(entry: KeyEntry, model: string, now: number): BucketState {
    const existing = entry.buckets.get(model);
    const refreshed = existing
      ? resetExpiredWindows(existing, now)
      : createEmptyBucket(now);
    entry.buckets.set(model, refreshed);
    return refreshed;
  }

  function releaseInFlight(
    entry: KeyEntry,
    model: string,
    estimatedTokens: number,
    now: number,
  ): BucketState {
    const bucket = getBucket(entry, model, now);
    const updated: BucketState = {
      ...bucket,
      inFlightTokens: Math.max(0, bucket.inFlightTokens - estimatedTokens),
    };
    entry.buckets.set(model, updated);
    return updated;
  }

  async function chat(params: GroqPoolChatParams): Promise<GroqPoolChatResult> {
    const { models, estimatedTokens: overrideEstimate, ...rest } = params;

    if (!models || models.length === 0) {
      throw new Error("pool.chat requires at least one model in `models`.");
    }

    const estimatedTokens =
      overrideEstimate !== undefined &&
      Number.isFinite(overrideEstimate) &&
      overrideEstimate > 0
        ? Math.ceil(overrideEstimate)
        : estimateRequestTokens(rest, safetyBufferRatio);

    const reasons: ModelFailureReason[] = [];
    let globalEarliestRetryMs: number | null = null;

    for (const model of models) {
      const limits = getLimits(model);
      const attemptedKeys = new Set<number>();
      let modelLastError: string | null = null;
      let modelEarliestRetryMs: number | null = null;

      while (true) {
        const now = nowFn();
        const candidates = entries.map((entry) => ({
          keyIndex: entry.keyIndex,
          disabled: entry.disabled,
          bucket: getBucket(entry, model, now),
        }));

        const selection = selectBestKey(
          candidates,
          limits,
          estimatedTokens,
          attemptedKeys,
          now,
        );

        if (selection.keyIndex === null) {
          globalEarliestRetryMs = minPositive(
            globalEarliestRetryMs,
            selection.earliestRetryMs,
          );
          globalEarliestRetryMs = minPositive(
            globalEarliestRetryMs,
            modelEarliestRetryMs,
          );
          const retryAfterMs =
            modelEarliestRetryMs ?? selection.earliestRetryMs;
          reasons.push({
            model,
            reason: modelLastError ?? selection.skipReason ?? "Exhausted",
            ...(retryAfterMs !== null ? { retryAfterMs } : {}),
          });
          break;
        }

        const entry = entries[selection.keyIndex];
        attemptedKeys.add(entry.keyIndex);

        const reserved = getBucket(entry, model, now);
        entry.buckets.set(model, {
          ...reserved,
          inFlightTokens: reserved.inFlightTokens + estimatedTokens,
        });

        try {
          const { data: completion, response } =
            await entry.client.chat.completions
              .create({ ...rest, model })
              .withResponse();

          const finishedAt = nowFn();
          const released = releaseInFlight(
            entry,
            model,
            estimatedTokens,
            finishedAt,
          );
          const actualTokens =
            completion.usage?.total_tokens ?? estimatedTokens;
          const synced = applyRateLimitHeaders(
            {
              ...released,
              tpmUsed: released.tpmUsed + actualTokens,
              tpdUsed: released.tpdUsed + actualTokens,
            },
            response?.headers,
            finishedAt,
          );
          entry.buckets.set(model, synced);

          return {
            completion,
            model,
            keyIndex: entry.keyIndex,
            estimatedTokens,
            actualTokens,
          };
        } catch (error) {
          const failedAt = nowFn();
          const released = releaseInFlight(
            entry,
            model,
            estimatedTokens,
            failedAt,
          );
          const classified = classifyGroqError(error, defaultCooldownMs);

          if (classified.kind === "rate_limit") {
            const synced = applyRateLimitHeaders(
              {
                ...released,
                cooldownUntil: failedAt + classified.retryAfterMs,
              },
              classified.headers,
              failedAt,
            );
            entry.buckets.set(model, synced);

            modelLastError = `HTTP 429 rate limited (${classified.message})`;
            modelEarliestRetryMs = minPositive(
              modelEarliestRetryMs,
              classified.retryAfterMs,
            );
            globalEarliestRetryMs = minPositive(
              globalEarliestRetryMs,
              classified.retryAfterMs,
            );
            continue;
          }

          if (classified.kind === "auth_error") {
            entry.disabled = true;
            entry.disabledReason = `HTTP ${classified.status}: ${classified.message}`;
            modelLastError = entry.disabledReason;
            continue;
          }

          throw error;
        }
      }
    }

    throw new GroqPoolExhaustedError(reasons, globalEarliestRetryMs);
  }

  function getStats(): KeyStats[] {
    const now = nowFn();
    return entries.map((entry) => {
      const models: KeyModelStats[] = [];
      for (const model of entry.buckets.keys()) {
        const bucket = getBucket(entry, model, now);
        const limits = getLimits(model);
        models.push({
          model,
          tpmUsed: bucket.tpmUsed,
          tpmLimit: bucket.headerLimitTokens ?? limits.tpm,
          tpdUsed: bucket.tpdUsed,
          tpdLimit: limits.tpd,
          inFlightTokens: bucket.inFlightTokens,
          cooldownUntil: bucket.cooldownUntil,
          minuteResetAt: bucket.minuteResetAt,
          dayResetAt: bucket.dayResetAt,
          headerRemainingTokens: bucket.headerRemainingTokens,
        });
      }

      return {
        keyIndex: entry.keyIndex,
        keyPreview: entry.keyPreview,
        disabled: entry.disabled,
        ...(entry.disabledReason
          ? { disabledReason: entry.disabledReason }
          : {}),
        models,
      };
    });
  }

  return { chat, getStats };
}

/**
 * Convenience helper that builds a pool from `process.env.GROQ_API_KEYS`
 * (comma-separated), falling back to `process.env.GROQ_API_KEY`.
 */
export function createGroqPoolFromEnv(
  options: Omit<GroqPoolOptions, "apiKeys"> = {},
): GroqPool {
  const apiKeys = process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY || "";
  return createGroqPool({
    ...options,
    apiKeys,
  });
}
