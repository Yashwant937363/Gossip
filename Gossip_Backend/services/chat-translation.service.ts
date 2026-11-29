import type { IChat, UserSettings } from "@gossip/shared";
import type { Logger } from "pino";
import { saveMessageTranslations } from "../repository/chat.repository.js";
import { translateMessages } from "./groq.service.js";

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
      id: chat._id?.toString() || "",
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
      const chatId = chat._id?.toString();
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
