import React, { useEffect, useRef, useState } from "react";
import EmojiPicker from "@emoji-mart/react";
import data from "@emoji-mart/data";
import { EmojiSmileFill, FileImage, SendFill, X } from "react-bootstrap-icons";
import { useLocation, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { useSelector } from "react-redux";
import { RootState } from "../../../store/store";

interface MessageBarProps {
  submitMessage: (message: string) => void;
}

export default function MessageBar({ submitMessage }: MessageBarProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const themeMode = useSelector((state: RootState) => state.theme.themeMode);
  const [isEmojiOpened, setEmojiOpened] = useState(false);
  const [message, setMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const emojiBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isEmojiOpened) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        pickerRef.current?.contains(target) ||
        emojiBtnRef.current?.contains(target)
      ) {
        return;
      }
      setEmojiOpened(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEmojiOpened(false);
        emojiBtnRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isEmojiOpened]);

  const sendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message || message.trim() === "") return;
    submitMessage(message);
    setMessage("");
    inputRef.current?.focus();
  };

  const emojiSelected = (emojiData: { native?: string }) => {
    setMessage((prev) => prev + (emojiData.native || ""));
  };

  return (
    <form
      onSubmit={sendMessage}
      className="relative flex items-center gap-2 w-full"
    >
      {/* Emoji picker popup */}
      {isEmojiOpened && (
        <div
          ref={pickerRef}
          className="gossip-emoji-picker absolute bottom-14 left-0 z-50 shadow-2xl rounded-2xl overflow-hidden border border-bg20 bg-bg10"
        >
          <EmojiPicker
            data={data}
            onEmojiSelect={emojiSelected}
            icons="solid"
            previewPosition="none"
            searchPosition="none"
            theme={themeMode === "white" ? "light" : "dark"}
          />
        </div>
      )}

      {/* Image attachment button (hidden in chatbot) */}
      {!pathname.includes("/chatbot") && (
        <button
          type="button"
          onClick={() => navigate("sendimage")}
          className="p-2 rounded-xl text-textColor opacity-75 hover:opacity-100 hover:bg-bg15 transition-[color,background-color,opacity] duration-150 cursor-pointer flex-shrink-0"
          title="Send image"
          aria-label="Send image"
        >
          <FileImage className="text-xl" />
        </button>
      )}

      {/* Main input wrapper */}
      <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-2xl bg-bg15/80 border border-bg20 focus-within:border-themeColor/70 transition-colors duration-150">
        <button
          ref={emojiBtnRef}
          type="button"
          onClick={() => setEmojiOpened((prev) => !prev)}
          aria-label={isEmojiOpened ? "Close emoji picker" : "Open emoji picker"}
          aria-expanded={isEmojiOpened}
          className="w-6 h-6 inline-flex items-center justify-center text-textColor opacity-75 hover:opacity-100 transition-opacity cursor-pointer flex-shrink-0"
        >
          {isEmojiOpened ? (
            <motion.span
              className="inline-flex items-center justify-center w-[18px] h-[18px]"
              initial={{ rotate: 0 }}
              animate={{ rotate: 90 }}
            >
              <X className="w-[18px] h-[18px]" />
            </motion.span>
          ) : (
            <EmojiSmileFill className="w-[18px] h-[18px]" />
          )}
        </button>

        <input
          ref={inputRef}
          type="text"
          value={message}
          placeholder="Type a message..."
          onChange={(e) => setMessage(e.target.value)}
          className="w-full bg-transparent text-sm text-textColor placeholder-textColor/40 focus:outline-none"
        />
      </div>

      {/* Send button */}
      <button
        type="submit"
        disabled={!message.trim()}
        style={{
          backgroundColor: "var(--theme-color)",
          color: "var(--on-theme-color)",
        }}
        className="p-2.5 rounded-xl shadow-md hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100 transition-[transform,opacity] duration-150 cursor-pointer flex-shrink-0"
        title="Send"
        aria-label="Send message"
      >
        <SendFill className="text-base" />
      </button>
    </form>
  );
}
