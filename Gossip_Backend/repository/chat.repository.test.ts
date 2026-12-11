import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../config/database.js";
import { saveMessageTranslations } from "./chat.repository.js";

describe("saveMessageTranslations ownership filter", () => {
  const mockExecuteRaw = vi.spyOn(prisma, "$executeRaw");

  beforeEach(() => {
    vi.clearAllMocks();
    mockExecuteRaw.mockResolvedValue(1);
  });

  it("includes sender_uid/receiver_uid ownership condition in raw SQL upsert", async () => {
    const msgId = "11111111-1111-4111-8111-111111111111";

    await saveMessageTranslations(
      "es",
      [{ id: msgId, translatedText: "hola" }],
      "userA",
    );

    expect(mockExecuteRaw).toHaveBeenCalledOnce();
    const call = mockExecuteRaw.mock.calls[0];
    const sqlText = Array.isArray(call[0]) ? call[0].join("?") : String(call[0]);
    expect(sqlText).toContain("ON CONFLICT (chat_id, language)");
    expect(sqlText).toContain("c.sender_uid =");
    expect(sqlText).toContain("c.receiver_uid =");
    expect(call.slice(1)).toContain("es");
    expect(call.slice(1)).toContain("userA");
  });

  it("skips database call when no valid UUIDs are provided", async () => {
    await saveMessageTranslations(
      "es",
      [{ id: "not-a-uuid", translatedText: "hola" }],
      "userA",
    );

    expect(mockExecuteRaw).not.toHaveBeenCalled();
  });
});
