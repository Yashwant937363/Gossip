import React, { useEffect } from "react";
import {
  CameraVideoFill,
  ChevronLeft,
  PersonFill,
} from "react-bootstrap-icons";
import { useDispatch, useSelector } from "react-redux";
import { changeOpenedChat } from "../../../store/slices/UISlice";
import { setSeenMessages } from "../../../store/slices/ChatSlice";
import { Outlet, useNavigate, useParams } from "react-router-dom";
import MessageBar from "./MessageBar";
import ChatContainer from "./ChatContainer";
import {
  requestTranslations,
  seenMessages,
  sendMessage,
} from "../../../socket";
import {
  initializeVideoCall,
  setChannel,
} from "../../../store/slices/CallSlice";
import { sendOutgoingVideoCall } from "../../../socket";
import { RootState, AppDispatch } from "../../../store/store";
import { notify } from "../../../utils/notify";

export default function ChatWindow() {
  const dispatch = useDispatch<AppDispatch>();
  const fromuid = useSelector((state: RootState) => state.user.uid);
  const openedchat = useSelector(
    (state: RootState) => state.UIState.openedchat,
  );
  const chats = useSelector((state: RootState) => state.chat.chats);
  const friends = useSelector((state: RootState) => state.chat.friends);
  const translationSettings = useSelector(
    (state: RootState) => state.user.settings?.translation,
  );
  const alwaysTranslate = translationSettings?.alwaysTranslate ?? false;
  const targetLanguage = translationSettings?.language ?? "original";
  const navigate = useNavigate();
  const { uid } = useParams<{ uid: string }>();

  const submitMessage = async (message: string) => {
    if (!message || message.trim() === "" || !openedchat?.uid) return;
    const touid = openedchat.uid;
    await sendMessage({
      touid,
      message,
      dispatch,
      type: "text",
    });
  };

  const clearOpenedChat = () => {
    dispatch(changeOpenedChat(false));
    navigate("/chat/");
  };

  const handleVideoCall = async () => {
    if (!openedchat?.uid) return;
    const response = await sendOutgoingVideoCall({
      fromuid,
      touid: openedchat.uid,
    });
    if (response.success === false) {
      notify.error("Call Failed", response.error);
      return;
    }
    dispatch(initializeVideoCall({ type: "video", caller: openedchat }));
    dispatch(setChannel(fromuid));
  };

  useEffect(() => {
    if (!uid) return;
    const friend = friends.find((f) => f.uid === uid);
    if (friend) {
      dispatch(changeOpenedChat(friend));
    }

    if (fromuid && uid) {
      seenMessages({ fromuid: uid });
    }

    return () => {
      dispatch(changeOpenedChat(false));
    };
  }, [uid, friends, fromuid, dispatch]);

  useEffect(() => {
    if (!fromuid || !uid) return;
    const friendChats = chats[uid]?.messages ?? [];
    if (friendChats.length > 0) {
      const lastIncoming = [...friendChats]
        .reverse()
        .find((m) => m.receiverUid === fromuid && m.senderUid === uid);

      if (lastIncoming && !lastIncoming.seen) {
        seenMessages({ fromuid: uid });
        dispatch(setSeenMessages(uid));
      }
    }
  }, [chats, fromuid, uid, dispatch]);

  useEffect(() => {
    if (!fromuid || !uid || !alwaysTranslate || targetLanguage === "original") {
      return;
    }
    const friendChats = chats[uid]?.messages ?? [];
    const untranslatedIds = friendChats
      .filter(
        (m) =>
          Boolean(m.id) &&
          m.receiverUid === fromuid &&
          m.senderUid === uid &&
          m.type === "text" &&
          !(m.translatedText || []).some((t) => t?.language === targetLanguage),
      )
      .map((m) => m.id as string);

    if (untranslatedIds.length > 0) {
      requestTranslations({ friendUid: uid, messageIds: untranslatedIds });
    }
    // Intentionally scoped to chat open / translation preference changes;
    // new incoming messages are enqueued by the server on send.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, fromuid, alwaysTranslate, targetLanguage]);

  if (!openedchat) {
    return (
      <div className="flex items-center justify-center h-full opacity-60 text-sm">
        Select a conversation to start chatting
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-45px)] w-full bg-bg5 text-textColor relative overflow-hidden animate-fadein">
      <Outlet />

      {/* Chat header */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-bg10/90 backdrop-blur-md border-b border-bg20 shadow-sm z-10">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={clearOpenedChat}
            className="md:hidden p-1 rounded-lg hover:bg-bg20 transition-colors cursor-pointer"
            aria-label="Back"
          >
            <ChevronLeft className="text-xl" />
          </button>

          <div className="relative w-10 h-10 rounded-full overflow-hidden bg-bg15 border border-bg20 flex items-center justify-center">
            {openedchat.profile ? (
              <img
                src={openedchat.profile}
                alt={openedchat.username}
                className="w-full h-full object-cover"
              />
            ) : (
              <PersonFill className="text-xl text-textColor opacity-70" />
            )}
          </div>

          <div>
            <h2 className="font-bold text-sm tracking-wide text-themeColor">
              {openedchat.username}
            </h2>
            <span
              className={`text-[11px] font-medium ${
                openedchat.online ? "text-emerald-400" : "text-gray-400"
              }`}
            >
              {openedchat.online ? "Online" : "Offline"}
            </span>
          </div>
        </div>

        {/* Video Call button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleVideoCall}
            className="p-2.5 rounded-xl bg-bg15 hover:bg-themeColor hover:text-themeMode transition-all cursor-pointer shadow-sm"
            title="Start Video Call"
          >
            <CameraVideoFill className="text-base" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <ChatContainer />

      {/* Input */}
      <div className="relative z-20 p-3 bg-bg10/90 border-t border-bg20 backdrop-blur-md">
        <MessageBar submitMessage={submitMessage} />
      </div>
    </div>
  );
}
