import type { TranslationJobItem } from "./translation-worker.service.js";

/** Approximate prompt overhead for `TRANSLATE_CHAT_SYSTEM_PROMPT` + JSON wrapper. */
export const SYSTEM_PROMPT_TOKEN_OVERHEAD = 650;

export interface TranslationFanOutGroup {
  receiverUid: string;
  friendUid: string;
  translations: Array<{ id: string; translatedText: string }>;
}

export interface TranslationFanOutResult {
  groups: TranslationFanOutGroup[];
  unknownIdCount: number;
}

export function makeDedupeKey(item: TranslationJobItem): string {
  return `${item.receiverUid}:${item.language}:${item.id}`;
}

/**
 * Rough token estimate for one message item (input + expected translated output
 * + JSON framing). Used solely to keep a micro-batch safely inside Groq's 8K TPM.
 */
export function estimateTranslationItemTokens(
  item: Pick<TranslationJobItem, "id" | "text">,
): number {
  const inputChars = item.id.length + item.text.length + 32;
  // Translations into Devanagari/other scripts can expand ~1.5-2x in tokens.
  return Math.ceil(inputChars / 4) * 2 + 24;
}

export function sumEstimatedBatchTokens(items: TranslationJobItem[]): number {
  return (
    SYSTEM_PROMPT_TOKEN_OVERHEAD +
    items.reduce((sum, item) => sum + estimateTranslationItemTokens(item), 0)
  );
}

/**
 * Pulls up to `maxBatchSize` items from `queue` without exceeding `maxBatchTokens`.
 * Always takes at least one item when `queue` is non-empty so oversized single
 * messages cannot stall the worker.
 */
export function extractBatchWithinBudget(
  queue: TranslationJobItem[],
  maxBatchSize: number,
  maxBatchTokens: number,
): TranslationJobItem[] {
  const batch: TranslationJobItem[] = [];
  let tokenTotal = SYSTEM_PROMPT_TOKEN_OVERHEAD;

  while (queue.length > 0 && batch.length < maxBatchSize) {
    const candidate = queue[0];
    const itemTokens = estimateTranslationItemTokens(candidate);

    if (batch.length > 0 && tokenTotal + itemTokens > maxBatchTokens) {
      break;
    }

    batch.push(queue.shift()!);
    tokenTotal += itemTokens;
  }

  return batch;
}

/**
 * Pure safe fan-out: matches returned LLM IDs strictly against the input batch
 * map, ignores unknown/hallucinated IDs, and groups valid results by
 * `(receiverUid, friendUid)` for persistence and Socket.io emission.
 */
export function fanOutTranslations(
  inputItems: TranslationJobItem[],
  responseMessages: Array<{ id: string; translatedText: string }>,
): TranslationFanOutResult {
  const inputMap = new Map(inputItems.map((item) => [item.id, item]));
  const groupMap = new Map<string, TranslationFanOutGroup>();
  let unknownIdCount = 0;

  for (const entry of responseMessages) {
    const original = inputMap.get(entry.id);
    if (!original) {
      unknownIdCount += 1;
      continue;
    }
    const groupKey = `${original.receiverUid}:${original.friendUid}`;
    let group = groupMap.get(groupKey);
    if (!group) {
      group = {
        receiverUid: original.receiverUid,
        friendUid: original.friendUid,
        translations: [],
      };
      groupMap.set(groupKey, group);
    }
    group.translations.push({
      id: entry.id,
      translatedText: entry.translatedText,
    });
  }

  return {
    groups: [...groupMap.values()],
    unknownIdCount,
  };
}
