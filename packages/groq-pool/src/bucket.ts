import {
  DEFAULT_GROQ_MODEL_LIMITS,
  FALLBACK_MODEL_LIMITS,
} from "./defaults.js";
import type { BucketState, HeadersLike, ModelLimits } from "./types.js";
import { parseDurationToMs, readHeader } from "./utils.js";

export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;

export interface BucketHeadroom {
  tpmRemaining: number;
  tpdRemaining: number;
  /** Tightest remaining budget across TPM and TPD. */
  effective: number;
}

export interface ParsedRateLimitHeaders {
  remainingTokens: number | null;
  limitTokens: number | null;
  resetMs: number | null;
}

function parseNonNegativeInt(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
}

/**
 * Resolves TPM/TPD limits for a model:
 * caller override -> built-in Groq default -> caller fallback -> FALLBACK_MODEL_LIMITS.
 */
export function resolveModelLimits(
  model: string,
  modelLimits?: Record<string, Partial<ModelLimits>>,
  fallbackLimits: ModelLimits = FALLBACK_MODEL_LIMITS,
): ModelLimits {
  const known =
    DEFAULT_GROQ_MODEL_LIMITS[
      model as keyof typeof DEFAULT_GROQ_MODEL_LIMITS
    ] ?? fallbackLimits;
  const override = modelLimits?.[model];
  return {
    tpm: override?.tpm ?? known.tpm,
    tpd: override?.tpd ?? known.tpd,
  };
}

export function createEmptyBucket(now: number): BucketState {
  return {
    tpmUsed: 0,
    tpdUsed: 0,
    minuteResetAt: now + MINUTE_MS,
    dayResetAt: now + DAY_MS,
    cooldownUntil: 0,
    inFlightTokens: 0,
    headerRemainingTokens: null,
    headerLimitTokens: null,
  };
}

/**
 * Returns a bucket with any expired minute/day/cooldown windows reset.
 * Pure — does not mutate the input bucket.
 */
export function resetExpiredWindows(
  bucket: BucketState,
  now: number,
): BucketState {
  const minuteExpired = now >= bucket.minuteResetAt;
  const dayExpired = now >= bucket.dayResetAt;
  const cooldownExpired = bucket.cooldownUntil > 0 && now >= bucket.cooldownUntil;

  if (!minuteExpired && !dayExpired && !cooldownExpired) {
    return bucket;
  }

  return {
    ...bucket,
    tpmUsed: minuteExpired ? 0 : bucket.tpmUsed,
    headerRemainingTokens: minuteExpired ? null : bucket.headerRemainingTokens,
    minuteResetAt: minuteExpired ? now + MINUTE_MS : bucket.minuteResetAt,
    tpdUsed: dayExpired ? 0 : bucket.tpdUsed,
    dayResetAt: dayExpired ? now + DAY_MS : bucket.dayResetAt,
    cooldownUntil: cooldownExpired ? 0 : bucket.cooldownUntil,
  };
}

/**
 * Computes remaining TPM, TPD, and effective headroom for a bucket,
 * accounting for currently in-flight token reservations.
 */
export function getBucketHeadroom(
  bucket: BucketState,
  limits: ModelLimits,
): BucketHeadroom {
  const tpmRemaining =
    bucket.headerRemainingTokens !== null
      ? Math.max(0, bucket.headerRemainingTokens - bucket.inFlightTokens)
      : Math.max(0, limits.tpm - bucket.tpmUsed - bucket.inFlightTokens);
  const tpdRemaining = Math.max(
    0,
    limits.tpd - bucket.tpdUsed - bucket.inFlightTokens,
  );
  return {
    tpmRemaining,
    tpdRemaining,
    effective: Math.min(tpmRemaining, tpdRemaining),
  };
}

export function parseRateLimitHeaders(
  headers: HeadersLike | undefined,
): ParsedRateLimitHeaders {
  if (!headers) {
    return { remainingTokens: null, limitTokens: null, resetMs: null };
  }
  return {
    remainingTokens: parseNonNegativeInt(
      readHeader(headers, "x-ratelimit-remaining-tokens"),
    ),
    limitTokens: parseNonNegativeInt(
      readHeader(headers, "x-ratelimit-limit-tokens"),
    ),
    resetMs: parseDurationToMs(readHeader(headers, "x-ratelimit-reset-tokens")),
  };
}

/**
 * Applies Groq `x-ratelimit-*` headers onto a bucket snapshot.
 * Pure — returns a new bucket object when headers contain updates.
 */
export function applyRateLimitHeaders(
  bucket: BucketState,
  headers: HeadersLike | undefined,
  now: number,
): BucketState {
  const parsed = parseRateLimitHeaders(headers);
  if (
    parsed.remainingTokens === null &&
    parsed.limitTokens === null &&
    (parsed.resetMs === null || parsed.resetMs <= 0)
  ) {
    return bucket;
  }

  return {
    ...bucket,
    headerRemainingTokens:
      parsed.remainingTokens !== null
        ? parsed.remainingTokens
        : bucket.headerRemainingTokens,
    headerLimitTokens:
      parsed.limitTokens !== null ? parsed.limitTokens : bucket.headerLimitTokens,
    minuteResetAt:
      parsed.resetMs !== null && parsed.resetMs > 0
        ? now + parsed.resetMs
        : bucket.minuteResetAt,
  };
}
