import type { Dispatch } from "@reduxjs/toolkit";
import {
  ClientToServerEvents,
  type IChat,
  type MessageTranslatedPayload,
  ServertoClientEvents,
} from "@gossip/shared";
import {
  addChat,
  applyMessageTranslations,
  setSeenMessages,
} from "../store/slices/ChatSlice";
import type { AppDispatch } from "../store/store";
import { type AppSocket, socket } from "./client";

export function sendMessage({
  touid,
  message,
  dispatch,
  type = "text",
}: {
  touid: string;
  message: string | any;
  dispatch: Dispatch;
  type: "text" | "image";
}): Promise<any> {
  return new Promise((resolve, reject) => {
    socket.emit(
      ClientToServerEvents.SendMessage,
      { touid, message, type },
      (ack) => {
        if (ack.success == false) {
          reject(new Error(ack.error || "Message has not been sent"));
        } else {
          if (ack.data) {
            dispatch(addChat({ friendUid: touid, chat: ack.data }));
          }
          resolve(ack);
        }
      },
    );
  });
}

export function seenMessages({ fromuid }: { fromuid: string }): void {
  socket.emit(ClientToServerEvents.SeenMessages, { fromuid });
}

export function requestTranslations({
  friendUid,
  messageIds,
}: {
  friendUid: string;
  messageIds: string[];
}): void {
  if (!friendUid || messageIds.length === 0) return;
  socket.emit(ClientToServerEvents.RequestTranslations, {
    friendUid,
    messageIds,
  });
}

export function registerChatListeners(
  appSocket: AppSocket,
  dispatch: AppDispatch,
): () => void {
  const onReceiveMessage = (newChat: IChat) => {
    dispatch(addChat({ friendUid: newChat.senderUid, chat: newChat }));
  };

  const onSeenMessages = ({ uid }: { uid: string }) => {
    dispatch(setSeenMessages(uid));
  };

  const onMessageTranslated = (payload: MessageTranslatedPayload) => {
    dispatch(applyMessageTranslations(payload));
  };

  appSocket.on(ServertoClientEvents.ReceiveMessage, onReceiveMessage);
  appSocket.on(ServertoClientEvents.SeenMessages, onSeenMessages);
  appSocket.on(ServertoClientEvents.MessageTranslated, onMessageTranslated);

  return () => {
    appSocket.off(ServertoClientEvents.ReceiveMessage, onReceiveMessage);
    appSocket.off(ServertoClientEvents.SeenMessages, onSeenMessages);
    appSocket.off(ServertoClientEvents.MessageTranslated, onMessageTranslated);
  };
}
