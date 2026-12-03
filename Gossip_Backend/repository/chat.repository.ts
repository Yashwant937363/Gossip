import {
  type ChatHistoryByFriend,
  type GetOlderChatsResponse,
  IChat,
} from "@gossip/shared";
import mongoose, { type FilterQuery } from "mongoose";
import Chat, { type ChatType } from "../models/chat.model.js";

export type CreateChatMessageInput = Omit<
  IChat,
  "_id" | "createdAt" | "updatedAt"
>;
export async function createChatMessage(
  chatData: CreateChatMessageInput,
): Promise<ChatType> {
  return (await Chat.create(chatData)) as ChatType;
}

export async function markMessagesAsSeen(
  senderUid: string,
  receiverUid: string,
) {
  return await Chat.updateMany(
    { senderUid, receiverUid, seen: { $ne: true } },
    { seen: true },
  );
}

export async function markDeliveredMessages(receiverUid: string) {
  return await Chat.updateMany({ receiverUid, seen: null }, { seen: false });
}

export async function getUserChatHistory(
  uid: string,
  perFriendLimit = 20,
): Promise<ChatHistoryByFriend> {
  const results = await Chat.aggregate<ChatHistoryByFriend>([
    {
      $match: {
        $or: [{ senderUid: uid }, { receiverUid: uid }],
      },
    },
    {
      $group: {
        _id: {
          $cond: [{ $eq: ["$senderUid", uid] }, "$receiverUid", "$senderUid"],
        },
        messages: {
          $topN: {
            n: perFriendLimit,
            sortBy: { createdAt: -1 },
            output: "$$ROOT",
          },
        },
      },
    },
    {
      $set: {
        messages: {
          $sortArray: {
            input: "$messages",
            sortBy: { createdAt: 1 },
          },
        },
      },
    },
    {
      $group: {
        _id: null,
        friends: {
          $push: {
            k: "$_id",
            v: {
              messages: "$messages",
            },
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        friends: 1,
      },
    },
    {
      $sort: { createdAt: 1 },
    },
    {
      $replaceRoot: {
        newRoot: {
          $arrayToObject: "$friends",
        },
      },
    },
  ]);

  return results[0] ?? {};
}

export async function getOlderChatsBetweenUsers(
  uid: string,
  friendUid: string,
  before?: Date,
  limit = 20,
): Promise<GetOlderChatsResponse> {
  const filter: FilterQuery<IChat> = {
    $or: [
      { senderUid: uid, receiverUid: friendUid },
      { senderUid: friendUid, receiverUid: uid },
    ],
    ...(before ? { createdAt: { $lt: before } } : {}),
  };

  const docs = await Chat.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit + 1)
    .select({ __v: 0 })
    .lean<IChat[]>();

  const hasMore = docs.length > limit;
  const messages = (hasMore ? docs.slice(0, limit) : docs).reverse();

  return {
    messages,
    hasMore,
  };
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
    (t) => t.id && mongoose.Types.ObjectId.isValid(t.id),
  );

  if (validTranslations.length === 0) return;

  const bulkOps = validTranslations.map((item) => ({
    updateOne: {
      filter: {
        _id: new mongoose.Types.ObjectId(item.id),
        $or: [{ senderUid: ownerUid }, { receiverUid: ownerUid }],
      },
      update: [
        {
          $set: {
            translatedText: {
              $concatArrays: [
                {
                  $filter: {
                    input: { $ifNull: ["$translatedText", []] },
                    as: "translation",
                    cond: {
                      $ne: ["$$translation.language", language],
                    },
                  },
                },
                [
                  {
                    language: { $literal: language },
                    translatedText: { $literal: item.translatedText },
                  },
                ],
              ],
            },
          },
        },
      ],
    },
  }));

  return Chat.bulkWrite(bulkOps, { ordered: false });
}
