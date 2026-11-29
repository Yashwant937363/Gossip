import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSelector, useDispatch } from "react-redux";
import SendChat from "./SendChat/SendChat";
import ReceivedChat from "./ReceiveChat/Received";
import { useNavigate } from "react-router-dom";
import ChatDate from "./ChatDate";
import {
  fetchOlderMessages,
  setMultipleTranslatedMessages,
} from "../../../store/slices/ChatSlice";
import { RootState, AppDispatch } from "../../../store/store";
import { ChevronDown } from "react-bootstrap-icons";
import { apiTranslate } from "../../../api/client";

function pickAdaptiveLimit(velocityPxPerSec: number): number {
  if (velocityPxPerSec >= 700) return 50;
  if (velocityPxPerSec >= 250) return 35;
  return 20;
}

export default function ChatContainer() {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const openedchat = useSelector(
    (state: RootState) => state.UIState.openedchat,
  );
  const fromuid = useSelector((state: RootState) => state.user.uid);
  const username = useSelector((state: RootState) => state.user.username);
  const chats = useSelector((state: RootState) => state.chat.chats);
  const hasMore = useSelector((state: RootState) =>
    openedchat?.uid
      ? (state.chat.hasMoreByFriend[openedchat.uid] ?? false)
      : false,
  );
  const loadingOlder = useSelector((state: RootState) =>
    openedchat?.uid
      ? (state.chat.loadingOlderByFriend[openedchat.uid] ?? false)
      : false,
  );
  const userTranslateLanguage = useSelector(
    (state: RootState) => state.user.settings.translation.language,
  );
  const alwaysTranslate = useSelector(
    (state: RootState) => state.user.settings.translation.alwaysTranslate,
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const [userchat, setUserChats] = useState<any[]>([]);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [newMessagesCount, setNewMessagesCount] = useState(0);

  const isNearBottomRef = useRef(true);
  const prevOpenedChatRef = useRef<string | null>(null);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const scrollMetricsRef = useRef({
    top: 0,
    time: 0,
    velocityPxPerSec: 0,
  });
  const pendingPrependRef = useRef<{
    prevScrollHeight: number;
    prevScrollTop: number;
  } | null>(null);

  const scrollToBottom = (behavior: ScrollBehavior = "auto") => {
    if (containerRef.current) {
      containerRef.current.scrollTo({
        top: containerRef.current.scrollHeight,
        behavior,
      });
    }
  };

  const handleScroll = () => {
    if (!containerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
    const distanceFromBottom = scrollHeight - (scrollTop + clientHeight);
    const isNear = distanceFromBottom < 120;
    isNearBottomRef.current = isNear;

    if (isNear) {
      setShowScrollDown(false);
      setNewMessagesCount(0);
    } else {
      setShowScrollDown(true);
    }

    // Track upward scroll velocity and prefetch older messages adaptively
    const now = performance.now();
    const prev = scrollMetricsRef.current;
    const dt = (now - prev.time) / 1000;
    const dy = prev.top - scrollTop; // positive when scrolling up

    let velocity = prev.velocityPxPerSec;
    if (dt > 0 && dt < 0.5 && dy > 0) {
      velocity = 0.7 * velocity + 0.3 * (dy / dt);
    } else if (dt >= 0.5 || dy < 0) {
      velocity = 0;
    }
    scrollMetricsRef.current = { top: scrollTop, time: now, velocityPxPerSec: velocity };

    const secondsToTop = velocity > 0 ? scrollTop / velocity : Infinity;
    const shouldPrefetch = scrollTop <= 120 || (dy > 0 && secondsToTop <= 1.2);

    if (
      shouldPrefetch &&
      openedchat?.uid &&
      hasMore &&
      !loadingOlder &&
      !pendingPrependRef.current &&
      userchat.length > 0
    ) {
      const oldest = userchat[0];
      const before = oldest?.createdAt
        ? new Date(oldest.createdAt).toISOString()
        : undefined;
      pendingPrependRef.current = {
        prevScrollHeight: scrollHeight,
        prevScrollTop: scrollTop,
      };
      dispatch(
        fetchOlderMessages({
          friendUid: openedchat.uid,
          before,
          limit: pickAdaptiveLimit(velocity),
        }),
      );
    }
  };

  useLayoutEffect(() => {
    if (!pendingPrependRef.current || !containerRef.current || loadingOlder) {
      return;
    }
    const { prevScrollHeight, prevScrollTop } = pendingPrependRef.current;
    const newScrollHeight = containerRef.current.scrollHeight;
    if (newScrollHeight > prevScrollHeight) {
      containerRef.current.scrollTop =
        newScrollHeight - prevScrollHeight + prevScrollTop;
    }
    pendingPrependRef.current = null;
  }, [userchat, loadingOlder]);

  const handleScrollDownClick = () => {
    scrollToBottom("smooth");
    setNewMessagesCount(0);
    setShowScrollDown(false);
  };

  useEffect(() => {
    if (!openedchat?.uid) return;

    const filteredChats = chats[openedchat.uid]?.messages ?? [];
    setUserChats(filteredChats);

    const isNewChat = prevOpenedChatRef.current !== openedchat.uid;
    const lastMessage = filteredChats[filteredChats.length - 1];
    const lastMessageId = lastMessage?._id?.toString() || null;
    const hasNewBottomMessage =
      Boolean(lastMessageId) && lastMessageId !== prevLastMessageIdRef.current;

    if (isNewChat) {
      // Switched / opened a new conversation: reset counters and scroll down
      pendingPrependRef.current = null;
      scrollMetricsRef.current = { top: 0, time: 0, velocityPxPerSec: 0 };
      setNewMessagesCount(0);
      setShowScrollDown(false);
      isNearBottomRef.current = true;
      setTimeout(() => {
        scrollToBottom("auto");
      }, 50);
    } else if (hasNewBottomMessage) {
      // Brand new message added at bottom (ignores prepended older messages)
      const isSentByMe = lastMessage?.senderUid === fromuid;

      if (isSentByMe || isNearBottomRef.current) {
        setTimeout(() => {
          scrollToBottom("smooth");
        }, 50);
        setNewMessagesCount(0);
      } else {
        setNewMessagesCount((prev) => prev + 1);
        setShowScrollDown(true);
      }
    }

    prevOpenedChatRef.current = openedchat.uid;
    prevLastMessageIdRef.current = lastMessageId;

    // If always translate is on, call backend POST /api/ai/translate
    if (
      alwaysTranslate &&
      userTranslateLanguage &&
      userTranslateLanguage !== "original"
    ) {
      const neededTranslations = filteredChats.filter(
        (chat) =>
          chat.receiverUid === fromuid &&
          chat.type === "text" &&
          (!chat.translatedText ||
            !chat.translatedText.some(
              (t) => t?.language === userTranslateLanguage,
            )),
      );

      const inputTexts = neededTranslations.map((chat) => ({
        id: chat._id?.toString() || "",
        text: chat.text,
      }));

      if (inputTexts.length > 0) {
        apiTranslate({
          messages: inputTexts,
          to: userTranslateLanguage,
        })
          .then((res) => {
            if (res?.messages) {
              dispatch(setMultipleTranslatedMessages(res));
            }
          })
          .catch((err) => {
            console.error("Multi-message translation failed:", err);
          });
      }
    }
  }, [
    chats,
    openedchat,
    alwaysTranslate,
    userTranslateLanguage,
    fromuid,
    dispatch,
  ]);

  const isSameDate = (d1: Date, d2: Date) =>
    d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate();

  const getConversationForDate = (date: Date) => {
    return userchat
      .filter(
        (item) =>
          isSameDate(new Date(item.createdAt), date) && item.type === "text",
      )
      .map((item) => ({
        username: item.senderUid === fromuid ? username : openedchat.username,
        message: item.text,
      }));
  };

  let lastRenderedDate: Date | null = null;

  return (
    <div className="relative flex-1 flex flex-col overflow-hidden">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 flex flex-col gap-2 relative bg-bg5"
      >
        {loadingOlder && (
          <div className="flex flex-col gap-2 py-2 animate-pulse" aria-busy="true">
            <div className="self-start h-8 w-44 rounded-2xl rounded-tl-sm bg-bg15" />
            <div className="self-end h-8 w-56 rounded-2xl rounded-tr-sm bg-bg20" />
            <div className="self-start h-8 w-36 rounded-2xl rounded-tl-sm bg-bg15" />
          </div>
        )}
        {userchat.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full opacity-60 text-center select-none">
            <p className="text-sm font-semibold">
              No messages in this chat yet
            </p>
            <span className="text-xs mt-1">
              Send a message to get the conversation started!
            </span>
          </div>
        ) : (
          userchat.map((item, index) => {
            const currentDate = new Date(item.createdAt);
            const shouldRenderDate =
              !lastRenderedDate || !isSameDate(lastRenderedDate, currentDate);

            if (shouldRenderDate) {
              lastRenderedDate = currentDate;
            }
            const compareDates = (previousDate, currentDate) => {
              return (
                !previousDate ||
                previousDate.getDate() !== currentDate.getDate() ||
                previousDate.getMonth() !== currentDate.getMonth() ||
                previousDate.getFullYear() !== currentDate.getFullYear()
              );
            };

            const myPosition = () => {
              if (index === 0 || shouldRenderDate) {
                //first chat
                return "first";
              } else if (index === userchat.length - 1) {
                //last chat
                return userchat[index - 1].senderUid === item.senderUid
                  ? "last"
                  : "first";
              }
              //between chat
              const nextChatDate = new Date(userchat[index + 1].createdAt);
              const isNextChatDataDifferent = compareDates(
                currentDate,
                nextChatDate,
              );
              return userchat[index - 1].senderUid === item.senderUid
                ? userchat[index + 1].senderUid === item.senderUid &&
                  !isNextChatDataDifferent
                  ? "between"
                  : "last"
                : "first";
            };

            const isSender = item.senderUid === fromuid;
            const translatedObj = isSender
              ? null
              : item.translatedText?.find(
                  (t: any) => t?.language === userTranslateLanguage,
                );

            const handleImageClick = () => {
              if (item.type === "image") {
                navigate("viewimage", {
                  state: { message: item.text },
                });
              }
            };
            const position = myPosition();
            return (
              <React.Fragment key={item._id || index}>
                {shouldRenderDate && (
                  <ChatDate
                    date={currentDate}
                    userchat={userchat}
                    getConversation={getConversationForDate}
                  />
                )}

                {isSender ? (
                  <SendChat
                    message={item.text}
                    type={item.type}
                    time={item.createdAt}
                    status={item.seen}
                    onImageClick={handleImageClick}
                    position={position}
                  />
                ) : (
                  <ReceivedChat
                    chatid={item._id}
                    message={item.text}
                    translatedMessage={translatedObj}
                    type={item.type}
                    time={item.createdAt}
                    position={position}
                    onImageClick={handleImageClick}
                  />
                )}
              </React.Fragment>
            );
          })
        )}
      </div>

      {/* Floating Scroll Down button with New Messages Badge */}
      {showScrollDown && (
        <button
          type="button"
          onClick={handleScrollDownClick}
          className="absolute bottom-4 right-6 z-30 flex items-center gap-1.5 px-3 py-2 rounded-full bg-themeColor text-themeMode shadow-2xl hover:scale-105 active:scale-95 transition-all cursor-pointer font-semibold text-xs border border-bg20 animate-fadein"
          title="Scroll to bottom"
        >
          <ChevronDown className="text-base" />
          {newMessagesCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold shadow-sm animate-pulse">
              {newMessagesCount > 99 ? "99+" : newMessagesCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
