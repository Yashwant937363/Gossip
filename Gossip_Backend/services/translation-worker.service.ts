import { GroqPoolExhaustedError } from "@gossip/groq-pool";
import type { MessageTranslatedPayload } from "@gossip/shared";
import { logger as defaultLogger } from "../config/logger.js";
import { saveMessageTranslations } from "../repository/chat.repository.js";
import {
  extractBatchWithinBudget,
  fanOutTranslations,
  makeDedupeKey,
  sumEstimatedBatchTokens,
} from "./translation-worker.batching.js";
import {
  createGroqPoolTranslateRunner,
  type TranslateBatchFn,
} from "./translation-worker.runner.js";

export {
  estimateTranslationItemTokens,
  fanOutTranslations,
} from "./translation-worker.batching.js";
export {
  createGroqPoolTranslateRunner,
  TRANSLATION_MODELS,
} from "./translation-worker.runner.js";

const DEFAULT_RETRY_DELAY_MS = 5_000;

export interface TranslationJobItem {
  id: string;
  text: string;
  receiverUid: string;
  friendUid: string;
  language: string;
}

export interface TranslationWorkerStats {
  pendingCount: number;
  trackedCount: number;
  activeBatches: number;
  readyBatches: number;
}

export interface TranslationWorkerLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
}

export interface TranslationWorkerOptions {
  translateBatch: TranslateBatchFn;
  saveTranslations: (
    language: string,
    messages: Array<{ id: string; translatedText: string }>,
    receiverUid: string,
  ) => Promise<void>;
  emitTranslated: (
    receiverUid: string,
    payload: MessageTranslatedPayload,
  ) => void;
  logger?: TranslationWorkerLogger;
  concurrency?: number;
  maxBatchSize?: number;
  maxBatchTokens?: number;
  flushDelayMs?: number;
  maxRetries?: number;
}

interface PendingBatch {
  language: string;
  items: TranslationJobItem[];
  attempt: number;
}

export interface TranslationWorker {
  /** Queues one or more messages for background translation (deduplicated). */
  enqueue(items: TranslationJobItem[]): number;
  /** Forces all pending language buffers into the execution queue immediately. */
  flushAll(): void;
  /** Returns current queue/in-flight counters for debugging and observability. */
  getStats(): TranslationWorkerStats;
}

/**
 * Creates an in-process translation worker that micro-batches messages across
 * users/friends by `targetLanguage`, calls Groq via `@gossip/groq-pool`, persists
 * results, and emits `chat:messagetranslated` to each recipient's socket room.
 */
export function createTranslationWorker(
  options: TranslationWorkerOptions,
): TranslationWorker {
  const {
    translateBatch,
    saveTranslations,
    emitTranslated,
    logger = defaultLogger,
    concurrency = 3,
    maxBatchSize = 40,
    maxBatchTokens = 6_000,
    flushDelayMs = 200,
    maxRetries = 2,
  } = options;

  /** O(1) dedupe set holding both queued and in-flight (or retrying) message keys. */
  const trackedKeys = new Set<string>();
  /** Buffered items grouped by normalized target language. */
  const pendingByLanguage = new Map<string, TranslationJobItem[]>();
  /** Debounce flush timers per target language. */
  const flushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Batches ready to execute once a concurrency slot frees up. */
  const readyQueue: PendingBatch[] = [];

  let activeBatches = 0;

  function releaseKeys(items: TranslationJobItem[]): void {
    for (const item of items) {
      trackedKeys.delete(makeDedupeKey(item));
    }
  }

  function clearFlushTimer(language: string): void {
    const timer = flushTimers.get(language);
    if (timer) {
      clearTimeout(timer);
      flushTimers.delete(language);
    }
  }

  function scheduleFlush(language: string): void {
    if (flushTimers.has(language)) return;
    const timer = setTimeout(() => {
      flushTimers.delete(language);
      flushLanguage(language);
    }, flushDelayMs);
    timer.unref?.();
    flushTimers.set(language, timer);
  }

  function flushLanguage(language: string): void {
    const queue = pendingByLanguage.get(language);
    if (!queue) return;

    while (queue.length > 0) {
      const batch = extractBatchWithinBudget(
        queue,
        maxBatchSize,
        maxBatchTokens,
      );
      if (batch.length === 0) break;
      readyQueue.push({ language, items: batch, attempt: 0 });
    }

    if (queue.length === 0) {
      pendingByLanguage.delete(language);
      clearFlushTimer(language);
    }

    drainQueue();
  }

  function enqueue(rawItems: TranslationJobItem[]): number {
    let accepted = 0;
    const touchedLanguages = new Set<string>();

    for (const raw of rawItems) {
      const language = raw.language.trim().toLowerCase();
      if (!raw.id || !raw.text.trim() || !language || language === "original") {
        continue;
      }

      const item: TranslationJobItem = { ...raw, language };
      const key = makeDedupeKey(item);
      if (trackedKeys.has(key)) continue;

      trackedKeys.add(key);
      let queue = pendingByLanguage.get(language);
      if (!queue) {
        queue = [];
        pendingByLanguage.set(language, queue);
      }
      queue.push(item);
      touchedLanguages.add(language);
      accepted += 1;
    }

    for (const language of touchedLanguages) {
      const queue = pendingByLanguage.get(language);
      if (!queue) continue;

      if (
        queue.length >= maxBatchSize ||
        sumEstimatedBatchTokens(queue) >= maxBatchTokens
      ) {
        clearFlushTimer(language);
        flushLanguage(language);
      } else {
        scheduleFlush(language);
      }
    }

    return accepted;
  }

  function flushAll(): void {
    for (const language of [...pendingByLanguage.keys()]) {
      clearFlushTimer(language);
      flushLanguage(language);
    }
  }

  async function processBatch(batch: PendingBatch): Promise<void> {
    const { language, items, attempt } = batch;

    try {
      const result = await translateBatch(
        items.map((item) => ({ id: item.id, text: item.text })),
        language,
      );

      const { groups, unknownIdCount } = fanOutTranslations(
        items,
        result.messages,
      );

      if (unknownIdCount > 0) {
        logger.warn(
          { language, unknownIdCount },
          "Translation worker ignored unknown IDs returned by LLM",
        );
      }

      const resolvedLanguage = result.language || language;
      for (const group of groups) {
        await saveTranslations(
          resolvedLanguage,
          group.translations,
          group.receiverUid,
        );
        emitTranslated(group.receiverUid, {
          friendUid: group.friendUid,
          language: resolvedLanguage,
          translations: group.translations,
        });
      }

      releaseKeys(items);
    } catch (err) {
      if (err instanceof GroqPoolExhaustedError && attempt < maxRetries) {
        const delayMs = Math.max(
          250,
          err.retryAfterMs ?? DEFAULT_RETRY_DELAY_MS,
        );
        logger.warn(
          {
            language,
            attempt: attempt + 1,
            maxRetries,
            delayMs,
            batchSize: items.length,
          },
          "Groq pool exhausted during translation batch; scheduling retry",
        );
        const timer = setTimeout(() => {
          readyQueue.push({ language, items, attempt: attempt + 1 });
          drainQueue();
        }, delayMs);
        timer.unref?.();
        return;
      }

      logger.error(
        { err, language, batchSize: items.length, attempt },
        "Translation worker batch failed permanently; dropping batch",
      );
      releaseKeys(items);
    }
  }

  function drainQueue(): void {
    while (activeBatches < concurrency && readyQueue.length > 0) {
      const batch = readyQueue.shift()!;
      activeBatches += 1;
      void processBatch(batch).finally(() => {
        activeBatches -= 1;
        drainQueue();
      });
    }
  }

  function getStats(): TranslationWorkerStats {
    let pendingCount = 0;
    for (const queue of pendingByLanguage.values()) {
      pendingCount += queue.length;
    }
    return {
      pendingCount,
      trackedCount: trackedKeys.size,
      activeBatches,
      readyBatches: readyQueue.length,
    };
  }

  return { enqueue, flushAll, getStats };
}

let emitHandler: (
  receiverUid: string,
  payload: MessageTranslatedPayload,
) => void = () => {};
let singletonWorker: TranslationWorker | null = null;

/** Registers the Socket.io emitter (`io.to(receiverUid).emit(...)`) at server bootstrap. */
export function setTranslationEmitHandler(
  handler: (receiverUid: string, payload: MessageTranslatedPayload) => void,
): void {
  emitHandler = handler;
}

/** Lazily initializes and returns the default singleton translation worker. */
export function getTranslationWorker(): TranslationWorker {
  if (!singletonWorker) {
    singletonWorker = createTranslationWorker({
      translateBatch: createGroqPoolTranslateRunner(),
      saveTranslations: saveMessageTranslations,
      emitTranslated: (receiverUid, payload) =>
        emitHandler(receiverUid, payload),
    });
  }
  return singletonWorker;
}
