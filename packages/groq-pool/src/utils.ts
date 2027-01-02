import type { ChatCompletionCreateParamsNonStreaming } from "groq-sdk/resources/chat/completions.js";
import {
  DEFAULT_SAFETY_BUFFER_RATIO,
  IMAGE_TOKEN_OVERHEAD,
} from "./defaults.js";
import type { HeadersLike } from "./types.js";

/**
 * Parses a comma-separated string or array of API keys into a deduplicated
 * list of trimmed, non-empty keys.
 */
export function parseApiKeys(input: string | string[]): string[] {
  const rawList = Array.isArray(input) ? input : input.split(",");
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawList) {
    const key = raw.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }

  return result;
}

/**
 * Masks an API key for safe logging/stats (e.g. `gsk_...abcd`).
 */
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return "***";
  return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
}

/**
 * Estimates total tokens for a chat completion request using a simple
 * `~4 chars/token` heuristic plus fixed overhead for image parts and
 * optional `max_tokens`, scaled by a safety buffer.
 */
export function estimateRequestTokens(
  params: Pick<
    ChatCompletionCreateParamsNonStreaming,
    "messages" | "max_tokens" | "max_completion_tokens"
  >,
  safetyBufferRatio: number = DEFAULT_SAFETY_BUFFER_RATIO,
): number {
  let chars = 0;
  let imageCount = 0;

  for (const message of params.messages || []) {
    // Small per-message framing overhead
    chars += 16;

    const content = message.content;
    if (typeof content === "string") {
      chars += content.length;
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (part.type === "text" && typeof part.text === "string") {
          chars += part.text.length;
        } else if (part.type === "image_url") {
          imageCount += 1;
        }
      }
    }
  }

  const inputEstimate =
    Math.ceil(chars / 4) + imageCount * IMAGE_TOKEN_OVERHEAD;
  const outputEstimate =
    params.max_completion_tokens ?? params.max_tokens ?? 256;
  const rawTotal = inputEstimate + outputEstimate;
  const safeRatio = Number.isFinite(safetyBufferRatio) && safetyBufferRatio >= 0
    ? safetyBufferRatio
    : 0;

  return Math.max(1, Math.ceil(rawTotal * (1 + safeRatio)));
}

/**
 * Parses durations from Groq rate-limit headers such as:
 * - `"12s"`, `"250ms"`, `"1m30s"`, `"2h5m10.5s"`
 * - plain numeric seconds like `"30"` (standard `Retry-After`)
 */
export function parseDurationToMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0
      ? Math.ceil(seconds * 1000)
      : null;
  }

  const unitRegex = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let match: RegExpExecArray | null;
  let totalMs = 0;
  let matched = false;

  while ((match = unitRegex.exec(trimmed)) !== null) {
    matched = true;
    const value = Number(match[1]);
    const unit = match[2];
    if (!Number.isFinite(value) || value < 0) continue;

    switch (unit) {
      case "h":
        totalMs += value * 3_600_000;
        break;
      case "m":
        totalMs += value * 60_000;
        break;
      case "s":
        totalMs += value * 1_000;
        break;
      case "ms":
        totalMs += value;
        break;
    }
  }

  return matched ? Math.ceil(totalMs) : null;
}

/**
 * Reads a header value case-insensitively from either a Web `Headers` object
 * or a plain Node header record.
 */
export function readHeader(
  headers: HeadersLike | null | undefined,
  name: string,
): string | null {
  if (!headers) return null;

  if (typeof headers.get === "function") {
    const value = headers.get(name);
    if (value !== null && value !== undefined) return String(value);
  }

  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower && value !== undefined && value !== null) {
      return String(value);
    }
  }

  return null;
}
