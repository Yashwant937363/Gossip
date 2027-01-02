import type { ModelLimits } from "./types.js";

/**
 * Known Groq model IDs with built-in TPM/TPD defaults.
 * Pass values from this enum (or a custom string if Groq adds a new model)
 * to `pool.chat({ models: [...] })`.
 */
export enum GroqModel {
  /** Flagship open-weights reasoning/chat model — best for complex chat, translation, and summarization. (Free: 8K TPM / 200K TPD) */
  GptOss120b = "openai/gpt-oss-120b",
  /** Smaller, faster GPT-OSS model — good fallback for lightweight chat and translation tasks. (Free: 8K TPM / 200K TPD) */
  GptOss20b = "openai/gpt-oss-20b",
  /** Safety & moderation classifier based on GPT-OSS 20B — evaluates content policy and safety checks. (Free: 2K TPM / 200K TPD) */
  GptOssSafeguard20b = "openai/gpt-oss-safeguard-20b",
  /** Qwen 3.8 27B multimodal model — great for vision/image analysis and general chat/JSON tasks. (Free: 8K TPM / 200K TPD) */
  Qwen38_27b = "qwen/qwen3.8-27b",
  /** Llama Prompt Guard 2 (86M) — higher-accuracy prompt injection and jailbreak detection. (Free: 15K TPM / 500K TPD) */
  LlamaPromptGuard2_86m = "meta-llama/llama-prompt-guard-2-86m",
  /** Llama Prompt Guard 2 (22M) — ultra-fast, lightweight prompt injection and jailbreak detection. (Free: 15K TPM / 500K TPD) */
  LlamaPromptGuard2_22m = "meta-llama/llama-prompt-guard-2-22m",
  /** Orpheus v1 English — text-to-speech model for English audio generation. (Free: 1.2K TPM / 3.6K TPD) */
  OrpheusV1English = "canopylabs/orpheus-v1-english",
  /** Orpheus Arabic (Saudi) — text-to-speech model for Saudi Arabic audio generation. (Free: 1.2K TPM / 3.6K TPD) */
  OrpheusArabicSaudi = "canopylabs/orpheus-arabic-saudi",
}

/**
 * Baseline free-tier TPM/TPD limits derived from official Groq documentation.
 * Callers can override any entry via `GroqPoolOptions.modelLimits`.
 * At runtime, actual limits/remaining capacity are also synced from Groq's
 * `x-ratelimit-*` response headers whenever available.
 *
 * Note: Audio-only models (`whisper-large-v3`, `whisper-large-v3-turbo`) use
 * ASH/ASD limits rather than TPM/TPD and are excluded from chat completion defaults.
 */
export const DEFAULT_GROQ_MODEL_LIMITS: Record<GroqModel, ModelLimits> = {
  [GroqModel.GptOss120b]: { tpm: 8_000, tpd: 200_000 },
  [GroqModel.GptOss20b]: { tpm: 8_000, tpd: 200_000 },
  [GroqModel.GptOssSafeguard20b]: { tpm: 2_000, tpd: 200_000 },
  [GroqModel.Qwen38_27b]: { tpm: 8_000, tpd: 200_000 },
  [GroqModel.LlamaPromptGuard2_86m]: { tpm: 15_000, tpd: 500_000 },
  [GroqModel.LlamaPromptGuard2_22m]: { tpm: 15_000, tpd: 500_000 },
  [GroqModel.OrpheusV1English]: { tpm: 1_200, tpd: 3_600 },
  [GroqModel.OrpheusArabicSaudi]: { tpm: 1_200, tpd: 3_600 },
};

export const FALLBACK_MODEL_LIMITS: ModelLimits = {
  tpm: 6_000,
  tpd: 100_000,
};

export const DEFAULT_COOLDOWN_MS = 60_000;
export const DEFAULT_SAFETY_BUFFER_RATIO = 0.15;
export const IMAGE_TOKEN_OVERHEAD = 512;
