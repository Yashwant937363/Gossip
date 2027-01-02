import { EmptyMessageError, NotFriendsError } from "../errors/index.js";
import {
  createChatMessage,
  findIncomingMessagesByIds,
  markMessagesAsSeen,
} from "../repository/chat.repository.js";
import { isFriend } from "../repository/friend.repository.js";
import {
  enqueueAutoTranslationsIfNeeded,
  resolveUserSettings,
} from "../services/chat-translation.service.js";
import { getTranslationWorker } from "../services/translation-worker.service.js";
import type { UserStore } from "../store/sessionStore.js";
import type {
  ClientHandler,
  TypedServer,
  TypedSocket,
} from "../types/socket.types.js";

import {
  ClientToServerEvents,
  IChat,
  ServertoClientEvents,
  socketSuccess,
} from "@gossip/shared";
import { onSocketEvent } from "../utils/on-socket-event.js";

export default function registerChatHandlers(
  _io: TypedServer,
  socket: TypedSocket,
  usersStore: UserStore,
): void {
  const sendMessage: ClientHandler<ClientToServerEvents.SendMessage> = async (
    { touid, message, type },
    ack,
  ) => {
    const fromuid = socket.data.uid;

    if (type === "text" && message.trim() === "") {
      throw new EmptyMessageError();
    }

    if (!(await isFriend(fromuid, touid))) {
      throw new NotFriendsError();
    }

    const receiver = usersStore.getUser(touid);

    const newChat: IChat = await createChatMessage({
      senderUid: fromuid,
      receiverUid: touid,
      text: message,
      type: type,
      seen: false,
      translatedText: [],
    });

    if (receiver) {
      socket.to(touid).emit(ServertoClientEvents.ReceiveMessage, newChat);
    }
    ack(socketSuccess(newChat));

    const targetLanguage = receiver?.settings.translation.language;
    if (
      receiver?.settings.translation.alwaysTranslate &&
      targetLanguage &&
      targetLanguage !== "original" &&
      type === "text" &&
      newChat.id
    ) {
      getTranslationWorker().enqueue([
        {
          id: newChat.id,
          text: message,
          receiverUid: touid,
          friendUid: fromuid,
          language: targetLanguage,
        },
      ]);
    }
  };

  const receiverSeenMessages: ClientHandler<
    ClientToServerEvents.SeenMessages
  > = async ({ fromuid }) => {
    const touid = socket.data.uid;
    await markMessagesAsSeen(fromuid, touid);
    socket.to(fromuid).emit(ServertoClientEvents.SeenMessages, { uid: touid });
  };

  const requestTranslations: ClientHandler<
    ClientToServerEvents.RequestTranslations
  > = async ({ friendUid, messageIds }) => {
    const uid = socket.data.uid;
    if (!friendUid || !Array.isArray(messageIds) || messageIds.length === 0) {
      return;
    }

    const settings = await resolveUserSettings(socket.data.id, uid);
    const targetLanguage = settings?.translation?.language;
    if (
      !settings?.translation?.alwaysTranslate ||
      !targetLanguage ||
      targetLanguage === "original"
    ) {
      return;
    }

    const cappedIds = messageIds.slice(0, 50);
    const messages = await findIncomingMessagesByIds(
      uid,
      friendUid,
      cappedIds,
    );
    enqueueAutoTranslationsIfNeeded(uid, settings, messages);
  };

  onSocketEvent(socket, ClientToServerEvents.SendMessage, sendMessage);
  onSocketEvent(
    socket,
    ClientToServerEvents.SeenMessages,
    receiverSeenMessages,
  );
  onSocketEvent(
    socket,
    ClientToServerEvents.RequestTranslations,
    requestTranslations,
  );
}
