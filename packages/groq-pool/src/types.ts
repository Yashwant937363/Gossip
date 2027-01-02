import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
} from "groq-sdk/resources/chat/completions.js";
import type { GroqModel } from "./defaults.js";

/**
 * Autocompletes with `GroqModel` enum values while still allowing custom
 * model ID strings for newly released Groq models.
 */
export type GroqModelId = GroqModel | (string & {});

export interface ModelLimits {
  /** Maximum tokens allowed per minute for this model (per organization/key). */
  tpm: number;
  /** Maximum tokens allowed per day for this model (per organization/key). */
  tpd: number;
}

export interface HeadersLike {
  get?(name: string): string | null;
  [key: string]: unknown;
}

export interface GroqResponseWithMeta<T> {
  data: T;
  response: {
    headers: HeadersLike;
  };
}

/**
 * Minimal Groq client shape required by the pool.
 * Implemented natively by `groq-sdk`'s `Groq` class, and easily mocked in tests.
 */
export interface GroqClientLike {
  chat: {
    completions: {
      create(
        params: ChatCompletionCreateParamsNonStreaming,
      ): Promise<ChatCompletion> & {
        withResponse(): Promise<GroqResponseWithMeta<ChatCompletion>>;
      };
    };
  };
}

export interface GroqPoolOptions {
  /** Comma-separated API keys string or array of API keys. */
  apiKeys: string | string[];
  /** Optional per-model TPM/TPD overrides merged onto DEFAULT_GROQ_MODEL_LIMITS. */
  modelLimits?: Record<string, Partial<ModelLimits>>;
  /** Fallback TPM/TPD limits for models not listed in defaults or overrides. */
  defaultModelLimits?: ModelLimits;
  /** Default cooldown applied on HTTP 429 when no Retry-After / reset header is present (ms). */
  defaultCooldownMs?: number;
  /** Multiplicative safety buffer applied to pre-flight token estimates (e.g. 0.15 = +15%). */
  safetyBufferRatio?: number;
  /** Optional factory to instantiate Groq clients (useful for unit tests). */
  clientFactory?: (apiKey: string) => GroqClientLike;
  /** Optional clock override (useful for deterministic unit tests). */
  now?: () => number;
}

export interface GroqPoolChatParams
  extends Omit<ChatCompletionCreateParamsNonStreaming, "model"> {
  /** Ordered list of model IDs to try (primary first, fallbacks after). */
  models: GroqModelId[];
  /** Optional caller-supplied token estimate overriding the built-in heuristic. */
  estimatedTokens?: number;
}

export interface GroqPoolChatResult {
  completion: ChatCompletion;
  model: string;
  keyIndex: number;
  estimatedTokens: number;
  actualTokens: number;
}

export interface BucketState {
  tpmUsed: number;
  tpdUsed: number;
  minuteResetAt: number;
  dayResetAt: number;
  cooldownUntil: number;
  inFlightTokens: number;
  /** Optional authoritative remaining tokens reported by Groq headers. */
  headerRemainingTokens: number | null;
  /** Optional authoritative token limit reported by Groq headers. */
  headerLimitTokens: number | null;
}

export interface ModelFailureReason {
  model: string;
  reason: string;
  retryAfterMs?: number;
}

export interface KeyModelStats {
  model: string;
  tpmUsed: number;
  tpmLimit: number;
  tpdUsed: number;
  tpdLimit: number;
  inFlightTokens: number;
  cooldownUntil: number;
  minuteResetAt: number;
  dayResetAt: number;
  headerRemainingTokens: number | null;
}

export interface KeyStats {
  keyIndex: number;
  /** Masked preview (e.g. `gsk_...1234`), never the raw API key. */
  keyPreview: string;
  disabled: boolean;
  disabledReason?: string;
  models: KeyModelStats[];
}
