import type { ModelFailureReason } from "./types.js";

/**
 * Thrown when no API key across any requested model can serve a request
 * (all keys are exhausted, on cooldown, disabled, or failed with 429).
 */
export class GroqPoolExhaustedError extends Error {
  public readonly retryAfterMs: number | null;
  public readonly reasons: ModelFailureReason[];

  constructor(
    reasons: ModelFailureReason[],
    retryAfterMs: number | null = null,
    message?: string,
  ) {
    const waitHint =
      retryAfterMs !== null
        ? ` Earliest retry in ${Math.ceil(retryAfterMs / 1000)}s.`
        : "";
    super(
      message ||
        `All Groq API keys and fallback models are exhausted.${waitHint}`,
    );
    this.name = "GroqPoolExhaustedError";
    this.retryAfterMs = retryAfterMs;
    this.reasons = reasons;
  }
}
