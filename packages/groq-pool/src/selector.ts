import { getBucketHeadroom } from "./bucket.js";
import type { BucketState, ModelLimits } from "./types.js";

export interface KeyCandidate {
  keyIndex: number;
  disabled: boolean;
  /** Bucket already normalized for `now` (expired windows reset). */
  bucket: BucketState;
}

export interface KeySelectionResult {
  keyIndex: number | null;
  earliestRetryMs: number | null;
  skipReason: string | null;
}

/**
 * Pure least-used key selector for a single model.
 * Picks the eligible key with the highest `min(tpmRemaining, tpdRemaining)` headroom.
 */
export function selectBestKey(
  candidates: KeyCandidate[],
  limits: ModelLimits,
  estimatedTokens: number,
  attemptedKeys: ReadonlySet<number>,
  now: number,
): KeySelectionResult {
  let bestKeyIndex: number | null = null;
  let bestHeadroom = -1;
  let earliestRetryMs: number | null = null;
  let disabledCount = 0;
  let cooldownCount = 0;
  let capacityCount = 0;

  const recordWait = (waitMs: number) => {
    if (waitMs <= 0) return;
    if (earliestRetryMs === null || waitMs < earliestRetryMs) {
      earliestRetryMs = waitMs;
    }
  };

  for (const candidate of candidates) {
    if (attemptedKeys.has(candidate.keyIndex)) continue;

    if (candidate.disabled) {
      disabledCount += 1;
      continue;
    }

    const { bucket } = candidate;

    if (bucket.cooldownUntil > now) {
      cooldownCount += 1;
      recordWait(bucket.cooldownUntil - now);
      continue;
    }

    const headroom = getBucketHeadroom(bucket, limits);
    if (
      headroom.tpmRemaining < estimatedTokens ||
      headroom.tpdRemaining < estimatedTokens
    ) {
      capacityCount += 1;
      const waitMs =
        headroom.tpmRemaining < estimatedTokens
          ? Math.max(0, bucket.minuteResetAt - now)
          : Math.max(0, bucket.dayResetAt - now);
      recordWait(waitMs);
      continue;
    }

    if (headroom.effective > bestHeadroom) {
      bestHeadroom = headroom.effective;
      bestKeyIndex = candidate.keyIndex;
    }
  }

  if (bestKeyIndex !== null) {
    return { keyIndex: bestKeyIndex, earliestRetryMs, skipReason: null };
  }

  let skipReason = "No eligible API keys available";
  if (disabledCount === candidates.length) {
    skipReason = "All API keys are disabled (invalid credentials)";
  } else if (cooldownCount > 0 && capacityCount === 0) {
    skipReason = `All remaining keys are on rate-limit cooldown (${cooldownCount} cooling down)`;
  } else if (capacityCount > 0) {
    skipReason = `Insufficient TPM/TPD headroom for estimated ${estimatedTokens} tokens`;
  }

  return { keyIndex: null, earliestRetryMs, skipReason };
}
