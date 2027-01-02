import {
  type ChatHistoryByFriend,
  type GetOlderChatsResponse,
  type IChat,
  type ITranslatedChat,
  type MessageType,
  type SeenChatType,
} from "@gossip/shared";
import { prisma } from "../config/database.js";
import { Prisma } from "../generated/prisma/client.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CreateChatMessageInput = Omit<
  IChat,
  "id" | "createdAt" | "updatedAt"
>;

export async function createChatMessage(
  chatData: CreateChatMessageInput,
): Promise<IChat> {
  const created = await prisma.chat.create({
    data: {
      senderUid: chatData.senderUid,
      receiverUid: chatData.receiverUid,
      text: chatData.text,
      seen: chatData.seen,
      type: chatData.type,
    },
    include: {
      translations: {
        select: { language: true, translatedText: true },
      },
    },
  });

  return {
    id: created.id,
    senderUid: created.senderUid,
    receiverUid: created.receiverUid,
    text: created.text,
    seen: created.seen as SeenChatType,
    type: created.type as MessageType,
    translatedText: created.translations,
    createdAt: created.createdAt,
    updatedAt: created.updatedAt,
  };
}

export async function markMessagesAsSeen(
  senderUid: string,
  receiverUid: string,
) {
  return await prisma.chat.updateMany({
    where: {
      senderUid,
      receiverUid,
      OR: [{ seen: false }, { seen: null }],
    },
    data: { seen: true },
  });
}

export async function markDeliveredMessages(receiverUid: string) {
  return await prisma.chat.updateMany({
    where: { receiverUid, seen: null },
    data: { seen: false },
  });
}

interface ChatHistoryRow {
  id: string;
  senderUid: string;
  receiverUid: string;
  friendUid: string;
  text: string;
  seen: SeenChatType;
  type: MessageType;
  createdAt: Date;
  updatedAt: Date;
  translatedText: ITranslatedChat[];
}

export async function getUserChatHistory(
  uid: string,
  perFriendLimit = 20,
): Promise<ChatHistoryByFriend> {
  const rows = await prisma.$queryRaw<ChatHistoryRow[]>`
    WITH ranked AS (
      SELECT
        c.id,
        c.sender_uid,
        c.receiver_uid,
        c.text,
        c.seen,
        c.type,
        c.created_at,
        c.updated_at,
        CASE WHEN c.sender_uid = ${uid} THEN c.receiver_uid ELSE c.sender_uid END AS friend_uid,
        ROW_NUMBER() OVER (
          PARTITION BY CASE WHEN c.sender_uid = ${uid} THEN c.receiver_uid ELSE c.sender_uid END
          ORDER BY c.created_at DESC
        ) AS rn
      FROM chats c
      WHERE c.sender_uid = ${uid} OR c.receiver_uid = ${uid}
    )
    SELECT
      r.id,
      r.sender_uid AS "senderUid",
      r.receiver_uid AS "receiverUid",
      r.friend_uid AS "friendUid",
      r.text,
      r.seen,
      r.type,
      r.created_at AS "createdAt",
      r.updated_at AS "updatedAt",
      COALESCE(
        json_agg(
          json_build_object('language', ct.language, 'translatedText', ct.translated_text)
        ) FILTER (WHERE ct.id IS NOT NULL),
        '[]'
      ) AS "translatedText"
    FROM ranked r
    LEFT JOIN chat_translations ct ON ct.chat_id = r.id
    WHERE r.rn <= ${perFriendLimit}
    GROUP BY
      r.id, r.sender_uid, r.receiver_uid, r.friend_uid,
      r.text, r.seen, r.type, r.created_at, r.updated_at
    ORDER BY r.friend_uid, r.created_at ASC
  `;

  const history: ChatHistoryByFriend = {};
  for (const row of rows) {
    if (!history[row.friendUid]) {
      history[row.friendUid] = { messages: [] };
    }
    history[row.friendUid].messages.push({
      id: row.id,
      senderUid: row.senderUid,
      receiverUid: row.receiverUid,
      text: row.text,
      seen: row.seen,
      type: row.type,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      translatedText: row.translatedText,
    });
  }

  return history;
}

export async function getOlderChatsBetweenUsers(
  uid: string,
  friendUid: string,
  before?: Date,
  limit = 20,
): Promise<GetOlderChatsResponse> {
  const docs = await prisma.chat.findMany({
    where: {
      OR: [
        { senderUid: uid, receiverUid: friendUid },
        { senderUid: friendUid, receiverUid: uid },
      ],
      ...(before ? { createdAt: { lt: before } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    include: {
      translations: {
        select: { language: true, translatedText: true },
      },
    },
  });

  const hasMore = docs.length > limit;
  const page = (hasMore ? docs.slice(0, limit) : docs).reverse();

  const messages: IChat[] = page.map((doc) => ({
    id: doc.id,
    senderUid: doc.senderUid,
    receiverUid: doc.receiverUid,
    text: doc.text,
    seen: doc.seen as SeenChatType,
    type: doc.type as MessageType,
    translatedText: doc.translations,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }));

  return {
    messages,
    hasMore,
  };
}

export async function findIncomingMessagesByIds(
  receiverUid: string,
  senderUid: string,
  ids: string[],
): Promise<IChat[]> {
  const validIds = [...new Set(ids.filter((id) => id && UUID_REGEX.test(id)))];
  if (validIds.length === 0) return [];

  const docs = await prisma.chat.findMany({
    where: {
      id: { in: validIds },
      receiverUid,
      senderUid,
      type: "text",
    },
    include: {
      translations: {
        select: { language: true, translatedText: true },
      },
    },
  });

  return docs.map((doc) => ({
    id: doc.id,
    senderUid: doc.senderUid,
    receiverUid: doc.receiverUid,
    text: doc.text,
    seen: doc.seen as SeenChatType,
    type: doc.type as MessageType,
    translatedText: doc.translations,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }));
}

export interface MessageTranslationUpdate {
  id: string;
  translatedText: string;
}

export async function saveMessageTranslations(
  language: string,
  translations: MessageTranslationUpdate[],
  ownerUid: string,
) {
  if (!translations || translations.length === 0) return;

  const validTranslations = translations.filter(
    (t) => t.id && UUID_REGEX.test(t.id),
  );
  if (validTranslations.length === 0) return;

  const values = Prisma.join(
    validTranslations.map(
      (item) => Prisma.sql`(${item.id}::uuid, ${item.translatedText})`,
    ),
  );

  await prisma.$executeRaw`
    INSERT INTO chat_translations (id, chat_id, language, translated_text)
    SELECT gen_random_uuid(), c.id, ${language}, v.translated_text
    FROM (VALUES ${values}) AS v(chat_id, translated_text)
    JOIN chats c ON c.id = v.chat_id
    WHERE c.sender_uid = ${ownerUid} OR c.receiver_uid = ${ownerUid}
    ON CONFLICT (chat_id, language)
    DO UPDATE SET translated_text = EXCLUDED.translated_text
  `;
}
