import { beforeEach, describe, expect, it, vi } from "vitest";
import { getChats, getFriends, getOlderMessages } from "./chat.controller.js";
import * as userRepo from "../repository/user.repository.js";
import * as friendRepo from "../repository/friend.repository.js";
import * as chatRepo from "../repository/chat.repository.js";
import * as groqService from "../services/groq.service.js";
import { UsersStore } from "../store/sessionStore.js";

vi.mock("../repository/user.repository.js");
vi.mock("../repository/friend.repository.js");
vi.mock("../repository/chat.repository.js");
vi.mock("../services/groq.service.js");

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

    expect(userRepo.findUserById).not.toHaveBeenCalled();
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

  it("translates untranslated received text messages when alwaysTranslate is enabled and persists them", async () => {
    vi.mocked(userRepo.findUserById).mockResolvedValue({
      id: "mongo-u1",
      uid: "u1000",
      settings: {
        translation: { language: "spanish", alwaysTranslate: true },
        summarization: { format: "paragraph" },
      },
    } as any);

    const mockChats = {
      u2000: {
        messages: [
          {
            _id: { toString: () => "msg-1" },
            senderUid: "u2000",
            receiverUid: "u1000",
            text: "Hello!",
            type: "text",
            translatedText: [],
          },
          {
            _id: { toString: () => "msg-2" },
            senderUid: "u1000",
            receiverUid: "u2000",
            text: "Sent by me",
            type: "text",
            translatedText: [],
          },
        ],
      },
    };
    vi.mocked(chatRepo.getUserChatHistory).mockResolvedValue(mockChats as any);
    vi.mocked(groqService.translateMessages).mockResolvedValue({
      language: "spanish",
      messages: [{ id: "msg-1", translatedText: "¡Hola!" }],
    });

    const req = { log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1", uid: "u1000" }, status } as any;
    const next = vi.fn();

    await getChats(req, res, next);

    expect(groqService.translateMessages).toHaveBeenCalledWith({
      messages: [{ id: "msg-1", text: "Hello!" }],
      to: "spanish",
    });
    expect(chatRepo.saveMessageTranslations).toHaveBeenCalledWith(
      "spanish",
      [{ id: "msg-1", translatedText: "¡Hola!" }],
      "u1000",
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(mockChats.u2000.messages[0].translatedText).toEqual([
      { language: "spanish", translatedText: "¡Hola!" },
    ]);
    expect(next).not.toHaveBeenCalled();
  });

  it("still returns chats if auto-translation fails", async () => {
    vi.mocked(userRepo.findUserById).mockResolvedValue({
      id: "mongo-u1",
      uid: "u1000",
      settings: {
        translation: { language: "spanish", alwaysTranslate: true },
        summarization: { format: "paragraph" },
      },
    } as any);

    vi.mocked(chatRepo.getUserChatHistory).mockResolvedValue({
      u2000: {
        messages: [
          {
            _id: { toString: () => "msg-1" },
            senderUid: "u2000",
            receiverUid: "u1000",
            text: "Hello!",
            type: "text",
            translatedText: [],
          },
        ],
      },
    } as any);
    vi.mocked(groqService.translateMessages).mockRejectedValue(
      new Error("Groq timeout"),
    );

    const req = { log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as any;
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res = { locals: { id: "mongo-u1", uid: "u1000" }, status } as any;
    const next = vi.fn();

    await getChats(req, res, next);

    expect(req.log.warn).toHaveBeenCalled();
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
    vi.mocked(userRepo.findUserById).mockResolvedValue({
      id: "mongo-u1",
      uid: "u1000",
      settings: {
        translation: { language: "original", alwaysTranslate: false },
        summarization: { format: "paragraph" },
      },
    } as any);

    const olderResult = {
      messages: [
        {
          _id: { toString: () => "old-1" },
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
