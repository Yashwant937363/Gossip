import type { IChat, UserSettings } from "@gossip/shared";
import type { Logger } from "pino";
import { saveMessageTranslations } from "../repository/chat.repository.js";
import { findUserSettingsByUid } from "../repository/user.repository.js";
import { UsersStore } from "../store/sessionStore.js";
import { translateMessages } from "./groq.service.js";
import { getTranslationWorker } from "./translation-worker.service.js";

/**
 * Returns user settings from the in-memory socket session store when available,
 * falling back to MongoDB only if no active socket session is present.
 */
export async function resolveUserSettings(
  _userId: string,
  uid: string,
): Promise<Partial<UserSettings> | undefined> {
  const session = UsersStore.getUser(uid);
  if (session?.settings) {
    return session.settings;
  }
  return await findUserSettingsByUid(uid);
}

/**
 * Queues untranslated incoming text messages for background translation when
 * `alwaysTranslate` is enabled. Non-blocking — returns the number of jobs queued.
 */
export function enqueueAutoTranslationsIfNeeded(
  uid: string,
  settings: Partial<UserSettings> | undefined,
  messages: IChat[],
): number {
  const targetLanguage = settings?.translation?.language;
  if (
    !settings?.translation?.alwaysTranslate ||
    !targetLanguage ||
    targetLanguage === "original"
  ) {
    return 0;
  }

  const jobs = messages
    .filter(
      (chat) =>
        Boolean(chat.id) &&
        chat.receiverUid === uid &&
        chat.type === "text" &&
        !(chat.translatedText || []).some((t) => t?.language === targetLanguage),
    )
    .map((chat) => ({
      id: chat.id as string,
      text: chat.text,
      receiverUid: uid,
      friendUid: chat.senderUid,
      language: targetLanguage,
    }));

  if (jobs.length === 0) return 0;
  return getTranslationWorker().enqueue(jobs);
}

/**
 * Translates untranslated incoming text messages when `alwaysTranslate` is enabled,
 * persists the translations in MongoDB, and attaches them to `messages` in-place.
 * Failures are logged and swallowed so chat history responses still succeed.
 */
export async function autoTranslateMessagesIfNeeded(
  uid: string,
  settings: Partial<UserSettings> | undefined,
  messages: IChat[],
  log: Logger,
): Promise<void> {
  const targetLanguage = settings?.translation?.language;
  if (
    !settings?.translation?.alwaysTranslate ||
    !targetLanguage ||
    targetLanguage === "original"
  ) {
    return;
  }

  const inputTranslateText = messages
    .filter(
      (chat) =>
        chat.receiverUid === uid &&
        chat.type === "text" &&
        !(chat.translatedText || []).some((t) => t?.language === targetLanguage),
    )
    .map((chat) => ({
      id: chat.id || "",
      text: chat.text,
    }))
    .filter((item) => item.id !== "");

  if (inputTranslateText.length === 0) return;

  try {
    const translatedResult = await translateMessages({
      messages: inputTranslateText,
      to: targetLanguage,
    });

    if (translatedResult.messages.length === 0) return;

    await saveMessageTranslations(
      translatedResult.language,
      translatedResult.messages,
      uid,
    );

    const translationMap = new Map(
      translatedResult.messages.map((m) => [m.id, m.translatedText]),
    );

    for (const chat of messages) {
      const chatId = chat.id;
      const translatedText = chatId ? translationMap.get(chatId) : undefined;
      if (translatedText) {
        chat.translatedText = chat.translatedText || [];
        chat.translatedText.push({
          language: translatedResult.language,
          translatedText,
        });
      }
    }
  } catch (err) {
    log.warn({ err, uid }, "Auto-translation of chat history failed");
  }
}
