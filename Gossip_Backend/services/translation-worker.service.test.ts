import { GroqPoolExhaustedError } from "@gossip/groq-pool";
import type { MessageTranslatedPayload } from "@gossip/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTranslationWorker,
  type TranslationJobItem,
  type TranslationWorkerLogger,
} from "./translation-worker.service.js";

function makeLogger(): TranslationWorkerLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function makeItem(
  id: string,
  overrides: Partial<TranslationJobItem> = {},
): TranslationJobItem {
  return {
    id,
    text: `hello message ${id}`,
    receiverUid: "userA",
    friendUid: "userB",
    language: "marathi",
    ...overrides,
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("createTranslationWorker", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("batches messages for the same language across users and fans results back out safely", async () => {
    vi.useFakeTimers();

    const translateBatch = vi.fn(async (messages, language) => ({
      language,
      messages: [
        ...messages.map((m: { id: string; text: string }) => ({
          id: m.id,
          translatedText: `[${language}] ${m.text}`,
        })),
        // Hallucinated unknown ID should be ignored cleanly.
        { id: "unknown-id", translatedText: "should be dropped" },
      ],
    }));
    const saveTranslations = vi.fn(async () => {});
    const emitTranslated = vi.fn<
      (uid: string, payload: MessageTranslatedPayload) => void
    >();
    const logger = makeLogger();

    const worker = createTranslationWorker({
      translateBatch,
      saveTranslations,
      emitTranslated,
      logger,
      flushDelayMs: 150,
    });

    worker.enqueue([
      makeItem("m1", { receiverUid: "userA", friendUid: "userB" }),
      makeItem("m2", { receiverUid: "userA", friendUid: "userC" }),
      makeItem("m3", { receiverUid: "userD", friendUid: "userE" }),
    ]);

    expect(translateBatch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(150);
    await flushMicrotasks();

    // Single batched LLM call for all 3 users sharing "marathi".
    expect(translateBatch).toHaveBeenCalledTimes(1);
    expect(translateBatch.mock.calls[0][0]).toHaveLength(3);

    // Fan-out emitted to each (receiverUid, friendUid) conversation.
    expect(saveTranslations).toHaveBeenCalledTimes(3);
    expect(emitTranslated).toHaveBeenCalledTimes(3);
    expect(emitTranslated).toHaveBeenCalledWith("userA", {
      friendUid: "userB",
      language: "marathi",
      translations: [{ id: "m1", translatedText: "[marathi] hello message m1" }],
    });
    expect(emitTranslated).toHaveBeenCalledWith("userA", {
      friendUid: "userC",
      language: "marathi",
      translations: [{ id: "m2", translatedText: "[marathi] hello message m2" }],
    });
    expect(emitTranslated).toHaveBeenCalledWith("userD", {
      friendUid: "userE",
      language: "marathi",
      translations: [{ id: "m3", translatedText: "[marathi] hello message m3" }],
    });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(worker.getStats().trackedCount).toBe(0);
  });

  it("deduplicates queued and in-flight messages using the tracked Set", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const translateBatch = vi.fn(async (messages, language) => {
      await gate;
      return {
        language,
        messages: messages.map((m: { id: string; text: string }) => ({
          id: m.id,
          translatedText: `tr:${m.text}`,
        })),
      };
    });

    const worker = createTranslationWorker({
      translateBatch,
      saveTranslations: vi.fn(async () => {}),
      emitTranslated: vi.fn(),
      logger: makeLogger(),
      maxBatchSize: 1,
    });

    expect(worker.enqueue([makeItem("m1"), makeItem("m1")])).toBe(1);
    // Still in-flight — must still be rejected.
    expect(worker.enqueue([makeItem("m1")])).toBe(0);
    expect(worker.getStats().trackedCount).toBe(1);

    release();
    await flushMicrotasks();

    // Cleared after completion so memory does not leak.
    expect(worker.getStats().trackedCount).toBe(0);
  });

  it("respects maxBatchSize and bounded concurrency", async () => {
    let inFlight = 0;
    let maxObserved = 0;
    const resolvers: Array<() => void> = [];

    const translateBatch = vi.fn(async (messages, language) => {
      inFlight += 1;
      maxObserved = Math.max(maxObserved, inFlight);
      await new Promise<void>((resolve) => resolvers.push(resolve));
      inFlight -= 1;
      return {
        language,
        messages: messages.map((m: { id: string; text: string }) => ({
          id: m.id,
          translatedText: `tr:${m.text}`,
        })),
      };
    });

    const worker = createTranslationWorker({
      translateBatch,
      saveTranslations: vi.fn(async () => {}),
      emitTranslated: vi.fn(),
      logger: makeLogger(),
      concurrency: 2,
      maxBatchSize: 2,
    });

    worker.enqueue([
      makeItem("1"),
      makeItem("2"),
      makeItem("3"),
      makeItem("4"),
      makeItem("5"),
      makeItem("6"),
    ]);

    expect(maxObserved).toBe(2);
    expect(worker.getStats().activeBatches).toBe(2);
    expect(worker.getStats().readyBatches).toBe(1);

    // Finish first two batches -> third starts immediately.
    resolvers.shift()!();
    resolvers.shift()!();
    await flushMicrotasks();

    expect(translateBatch).toHaveBeenCalledTimes(3);
    resolvers.shift()!();
    await flushMicrotasks();

    expect(worker.getStats().activeBatches).toBe(0);
    expect(worker.getStats().trackedCount).toBe(0);
  });

  it("retries on GroqPoolExhaustedError and succeeds on next attempt", async () => {
    vi.useFakeTimers();

    const translateBatch = vi
      .fn()
      .mockRejectedValueOnce(
        new GroqPoolExhaustedError(
          [{ model: "openai/gpt-oss-120b", reason: "429" }],
          1_000,
        ),
      )
      .mockResolvedValueOnce({
        language: "hindi",
        messages: [{ id: "m1", translatedText: "नमस्ते" }],
      });
    const emitTranslated = vi.fn();

    const worker = createTranslationWorker({
      translateBatch,
      saveTranslations: vi.fn(async () => {}),
      emitTranslated,
      logger: makeLogger(),
      maxRetries: 2,
      flushDelayMs: 50,
    });

    worker.enqueue([makeItem("m1", { language: "hindi" })]);
    await vi.advanceTimersByTimeAsync(50);
    await flushMicrotasks();

    expect(translateBatch).toHaveBeenCalledTimes(1);
    expect(worker.getStats().trackedCount).toBe(1);

    await vi.advanceTimersByTimeAsync(1_000);
    await flushMicrotasks();

    expect(translateBatch).toHaveBeenCalledTimes(2);
    expect(emitTranslated).toHaveBeenCalledTimes(1);
    expect(worker.getStats().trackedCount).toBe(0);
  });

  it("drops batch cleanly and clears tracked keys after permanent error", async () => {
    const logger = makeLogger();
    const worker = createTranslationWorker({
      translateBatch: vi.fn(async () => {
        throw new Error("boom");
      }),
      saveTranslations: vi.fn(async () => {}),
      emitTranslated: vi.fn(),
      logger,
      maxBatchSize: 1,
    });

    worker.enqueue([makeItem("m1")]);
    await flushMicrotasks();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(worker.getStats().trackedCount).toBe(0);
  });
});
