import { beforeEach, describe, expect, it, vi } from "vitest";
import { getChats, getFriends, getOlderMessages } from "./chat.controller.js";
import * as userRepo from "../repository/user.repository.js";
import * as friendRepo from "../repository/friend.repository.js";
import * as chatRepo from "../repository/chat.repository.js";
import * as translationWorker from "../services/translation-worker.service.js";
import { UsersStore } from "../store/sessionStore.js";

const mockEnqueue = vi.fn().mockReturnValue(1);

vi.mock("../repository/user.repository.js");
vi.mock("../repository/friend.repository.js");
vi.mock("../repository/chat.repository.js");
vi.mock("../services/translation-worker.service.js", () => ({
  getTranslationWorker: vi.fn(() => ({
    enqueue: mockEnqueue,
    flushAll: vi.fn(),
    getStats: vi.fn(),
  })),
}));

describe("getFriends", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    UsersStore.clear();
  });

  it("returns friend list with online status without querying chat history or user DB", async () => {
    vi.mocked(friendRepo.getFriendUids).mockResolvedValue(["u2000"]);
    vi.mocked(userRepo.findUsersByUids).mockResolvedValue([
      { uid: "u2000", username: "Bob", profile: "" },
    ] as any);

    const req = { log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1", uid: "u1000" }, status } as any;
    const next = vi.fn();

    await getFriends(req, res, next);

    expect(userRepo.findUserByUid).not.toHaveBeenCalled();
    expect(chatRepo.getUserChatHistory).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({
      friends: [
        { uid: "u2000", username: "Bob", profile: "", online: false },
      ],
    });
    expect(next).not.toHaveBeenCalled();
  });
});

describe("getChats auto-translation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    UsersStore.clear();
  });

  it("returns chats immediately and enqueues untranslated received text messages when alwaysTranslate is enabled", async () => {
    vi.mocked(userRepo.findUserSettingsByUid).mockResolvedValue({
      translation: { language: "spanish", alwaysTranslate: true },
      summarization: { format: "paragraph" },
    });

    const mockChats = {
      u2000: {
        messages: [
          {
            id: "msg-1",
            senderUid: "u2000",
            receiverUid: "u1000",
            text: "Hello!",
            type: "text",
            translatedText: [],
          },
          {
            id: "msg-2",
            senderUid: "u1000",
            receiverUid: "u2000",
            text: "Sent by me",
            type: "text",
            translatedText: [],
          },
          {
            id: "msg-3",
            senderUid: "u2000",
            receiverUid: "u1000",
            text: "Already translated",
            type: "text",
            translatedText: [{ language: "spanish", translatedText: "Ya traducido" }],
          },
        ],
      },
    };
    vi.mocked(chatRepo.getUserChatHistory).mockResolvedValue(mockChats as any);

    const req = { log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1", uid: "u1000" }, status } as any;
    const next = vi.fn();

    await getChats(req, res, next);

    expect(translationWorker.getTranslationWorker).toHaveBeenCalled();
    expect(mockEnqueue).toHaveBeenCalledWith([
      {
        id: "msg-1",
        text: "Hello!",
        receiverUid: "u1000",
        friendUid: "u2000",
        language: "spanish",
      },
    ]);
    expect(chatRepo.saveMessageTranslations).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ chats: mockChats });
    expect(next).not.toHaveBeenCalled();
  });

  it("does not enqueue translations when alwaysTranslate is disabled", async () => {
    vi.mocked(userRepo.findUserSettingsByUid).mockResolvedValue({
      translation: { language: "spanish", alwaysTranslate: false },
      summarization: { format: "paragraph" },
    });

    vi.mocked(chatRepo.getUserChatHistory).mockResolvedValue({
      u2000: {
        messages: [
          {
            id: "msg-1",
            senderUid: "u2000",
            receiverUid: "u1000",
            text: "Hello!",
            type: "text",
            translatedText: [],
          },
        ],
      },
    } as any);

    const req = { log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1", uid: "u1000" }, status } as any;
    const next = vi.fn();

    await getChats(req, res, next);

    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(200);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("getOlderMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 400 when 'before' query param is invalid", async () => {
    const req = {
      params: { friendUid: "u2000" },
      query: { before: "not-a-date" },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1" }, status } as any;
    const next = vi.fn();

    await getOlderMessages(req, res, next);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({ error: "Invalid 'before' timestamp" });
  });

  it("fetches paginated older messages with clamped limit and returns hasMore", async () => {
    vi.mocked(userRepo.findUserSettingsByUid).mockResolvedValue({
      translation: { language: "original", alwaysTranslate: false },
      summarization: { format: "paragraph" },
    });

    const olderResult = {
      messages: [
        {
          id: "old-1",
          senderUid: "u2000",
          receiverUid: "u1000",
          text: "Old message",
          type: "text",
          translatedText: [],
        },
      ],
      hasMore: true,
    };
    vi.mocked(chatRepo.getOlderChatsBetweenUsers).mockResolvedValue(
      olderResult as any,
    );

    const req = {
      params: { friendUid: "u2000" },
      query: { before: "2026-11-28T10:00:00.000Z", limit: "100" },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1", uid: "u1000" }, status } as any;
    const next = vi.fn();

    await getOlderMessages(req, res, next);

    expect(chatRepo.getOlderChatsBetweenUsers).toHaveBeenCalledWith(
      "u1000",
      "u2000",
      new Date("2026-11-28T10:00:00.000Z"),
      50,
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith(olderResult);
  });
});
