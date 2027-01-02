import {
  createGroqPool,
  GroqModel,
  type GroqPool,
} from "@gossip/groq-pool";
import {
  translateMessagesResponseSchema,
  type TranslateMessagesResult,
} from "@gossip/shared";
import { env } from "../config/env.js";
import TRANSLATE_CHAT_SYSTEM_PROMPT from "../prompts/translate-chat.prompt.js";
import { safeParseJson } from "../utils/safe-parse-json.js";
import { mockGroqChat } from "./groq.service.js";

/** Benchmarked translation fallback chain (120B best Marathi/Hinglish, 20B fallback). */
export const TRANSLATION_MODELS: GroqModel[] = [
  GroqModel.GptOss120b,
  GroqModel.GptOss20b,
];

export type TranslateBatchFn = (
  messages: Array<{ id: string; text: string }>,
  language: string,
) => Promise<TranslateMessagesResult>;

/**
 * Default Groq pool runner used exclusively by the translation worker.
 * Preserves `MOCK_AI=true` behavior for load testing.
 */
export function createGroqPoolTranslateRunner(
  pool?: GroqPool,
): TranslateBatchFn {
  let cachedPool = pool;

  return async (messages, language) => {
    const payload = { messages, to: language };
    const chatMessages = [
      { role: "system" as const, content: TRANSLATE_CHAT_SYSTEM_PROMPT },
      { role: "user" as const, content: JSON.stringify(payload) },
    ];

    if (env.mockAi) {
      const raw = await mockGroqChat({
        model: TRANSLATION_MODELS[0],
        messages: chatMessages,
        response_format: { type: "json_object" },
      });
      return translateMessagesResponseSchema.parse(safeParseJson(raw));
    }

    if (!cachedPool) {
      cachedPool = createGroqPool({ apiKeys: env.groqApiKeys });
    }

    const res = await cachedPool.chat({
      models: TRANSLATION_MODELS,
      messages: chatMessages,
      response_format: { type: "json_object" },
    });

    const content = res.completion.choices[0]?.message?.content || "";
    return translateMessagesResponseSchema.parse(safeParseJson(content));
  };
}
