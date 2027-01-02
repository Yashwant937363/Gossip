import type { HeadersLike } from "./types.js";
import { parseDurationToMs, readHeader } from "./utils.js";

export type ClassifiedGroqError =
  | {
      kind: "rate_limit";
      retryAfterMs: number;
      headers: HeadersLike | undefined;
      message: string;
    }
  | {
      kind: "auth_error";
      status: 401 | 403;
      message: string;
    }
  | {
      kind: "fatal";
      message: string;
    };

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const err = error as { status?: unknown; statusCode?: unknown };
  if (typeof err.status === "number") return err.status;
  if (typeof err.statusCode === "number") return err.statusCode;
  return undefined;
}

function getErrorHeaders(error: unknown): HeadersLike | undefined {
  if (!error || typeof error !== "object") return undefined;
  const err = error as { headers?: HeadersLike };
  return err.headers;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

/**
 * Classifies an error thrown by `groq-sdk` so the pool can decide whether to
 * cool down & retry (429), disable the key (401/403), or rethrow immediately.
 */
export function classifyGroqError(
  error: unknown,
  defaultCooldownMs: number,
): ClassifiedGroqError {
  const status = getHttpStatus(error);
  const message = getErrorMessage(error);

  if (status === 429) {
    const headers = getErrorHeaders(error);
    const parsedWait =
      parseDurationToMs(readHeader(headers, "retry-after")) ??
      parseDurationToMs(readHeader(headers, "x-ratelimit-reset-tokens")) ??
      defaultCooldownMs;
    return {
      kind: "rate_limit",
      retryAfterMs: Math.max(1, parsedWait),
      headers,
      message,
    };
  }

  if (status === 401 || status === 403) {
    return {
      kind: "auth_error",
      status,
      message,
    };
  }

  return {
    kind: "fatal",
    message,
  };
}
