import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { apiGetChats, apiGetFriends, apiGetOlderMessages } from "../../api/client";
import {
  APIError,
  ChatHistoryByFriend,
  Friend,
  GetChatsResponse,
  GetFriendsResponse,
  GetOlderChatsResponse,
  IChat,
  MessageTranslatedPayload,
} from "@gossip/shared";
import { notify } from "../../utils/notify";
import { getApiErrorMessage } from "../../api/api-error";

export interface ChatState {
  friends: Friend[];
  chats: ChatHistoryByFriend;
  pending: boolean;
  chatsPending: boolean;
  hasMoreByFriend: Record<string, boolean>;
  loadingOlderByFriend: Record<string, boolean>;
}

const initialState: ChatState = {
  friends: [],
  chats: {},
  pending: false,
  chatsPending: false,
  hasMoreByFriend: {},
  loadingOlderByFriend: {},
};

export const fetchFriends = createAsyncThunk<
  GetFriendsResponse,
  { authtoken?: string },
  { rejectValue: APIError }
>("chat/fetchFriends", async ({ authtoken }, { rejectWithValue }) => {
  try {
    return await apiGetFriends(authtoken);
  } catch (error: unknown) {
    const message = getApiErrorMessage(error);
    notify.error("Getting Friends", message);
    return rejectWithValue({ error: message });
  }
});

export const fetchChats = createAsyncThunk<
  GetChatsResponse,
  { authtoken?: string },
  { rejectValue: APIError }
>("chat/fetchChats", async ({ authtoken }, { rejectWithValue }) => {
  try {
    return await apiGetChats(authtoken);
  } catch (error: unknown) {
    const message = getApiErrorMessage(error);
    notify.error("Getting Chat Data", message);
    return rejectWithValue({ error: message });
  }
});

export const fetchOlderMessages = createAsyncThunk<
  GetOlderChatsResponse & { friendUid: string },
  { friendUid: string; before?: string; limit?: number; authtoken?: string },
  { rejectValue: APIError }
>(
  "chat/fetchOlderMessages",
  async ({ friendUid, before, limit = 20, authtoken }, { rejectWithValue }) => {
    try {
      const data = await apiGetOlderMessages(friendUid, before, limit, authtoken);
      return { ...data, friendUid };
    } catch (error: unknown) {
      const message = getApiErrorMessage(error);
      notify.error("Loading Older Messages", message);
      return rejectWithValue({ error: message });
    }
  },
);

const chatSlice = createSlice({
  name: "chat",
  initialState,
  reducers: {
    setFriendOnline: (state, action: PayloadAction<string>) => {
      const uid = action.payload;
      state.friends = state.friends.map((item) => {
        if (item?.uid === uid) {
          return { ...item, online: true };
        }
        return item;
      });
    },
    setFriendOffline: (state, action: PayloadAction<string>) => {
      const uid = action.payload;
      state.friends = state.friends.map((item) => {
        if (item?.uid === uid) {
          return { ...item, online: false };
        }
        return item;
      });
    },
    addChat: (
      state,
      action: PayloadAction<{ friendUid: string; chat: IChat }>,
    ) => {
      const { friendUid, chat } = action.payload;
      if (!state.chats[friendUid]) {
        state.chats[friendUid] = { messages: [] };
      }
      state.chats[friendUid].messages.push(chat);
    },
    addFriend: (state, action: PayloadAction<Friend>) => {
      const exists = state.friends.some((f) => f.uid === action.payload.uid);
      if (!exists) {
        state.friends.push(action.payload);
      }
    },
    setSeenMessages: (state, action: PayloadAction<string>) => {
      const uid = action.payload;
      const bucket = state.chats[uid];
      if (!bucket) return;
      bucket.messages = bucket.messages.map((item) =>
        item.receiverUid === uid ? { ...item, seen: true } : item,
      );
    },
    setReceivedMessages: (state, action: PayloadAction<string>) => {
      const uid = action.payload;
      const bucket = state.chats[uid];
      if (!bucket) return;
      bucket.messages = bucket.messages.map((item) =>
        item.receiverUid === uid && item.seen !== true
          ? { ...item, seen: false }
          : item,
      );
    },
    setMultipleTranslatedMessages: (
      state,
      action: PayloadAction<{
        messages: Array<{ id: string; translatedText: string }>;
        language: string;
      }>,
    ) => {
      const { messages, language } = action.payload;
      const translationMap = new Map(
        messages.map((m) => [m.id, m.translatedText]),
      );

      for (const bucket of Object.values(state.chats)) {
        bucket.messages = bucket.messages.map((chat) => {
          const chatId = chat.id;
          const translatedText = chatId ? translationMap.get(chatId) : undefined;
          if (!translatedText) return chat;

          const existingList = chat.translatedText || [];
          const filtered = existingList.filter((t) => t.language !== language);
          return {
            ...chat,
            translatedText: [...filtered, { language, translatedText }],
          };
        });
      }
    },
    applyMessageTranslations: (
      state,
      action: PayloadAction<MessageTranslatedPayload>,
    ) => {
      const { friendUid, language, translations } = action.payload;
      const bucket = state.chats[friendUid];
      if (!bucket || translations.length === 0) return;

      const translationMap = new Map(
        translations.map((t) => [t.id, t.translatedText]),
      );

      bucket.messages = bucket.messages.map((chat) => {
        const translatedText = chat.id
          ? translationMap.get(chat.id)
          : undefined;
        if (!translatedText) return chat;

        const existingList = chat.translatedText || [];
        return {
          ...chat,
          translatedText: [
            ...existingList.filter((t) => t && t.language !== language),
            { language, translatedText },
          ],
        };
      });
    },
    setSingleTranslatedMessage: (
      state,
      action: PayloadAction<{
        id: string;
        translatedText: string;
        language: string;
      }>,
    ) => {
      const { id, translatedText, language } = action.payload;
      for (const bucket of Object.values(state.chats)) {
        const idx = bucket.messages.findIndex((chat) => chat.id === id);
        if (idx === -1) continue;

        const chat = bucket.messages[idx];
        const existingList = chat.translatedText || [];
        bucket.messages[idx] = {
          ...chat,
          translatedText: [
            ...existingList.filter((t) => t && t.language !== language),
            { translatedText, language },
          ],
        };
        break;
      }
    },
    clearChat: (state) => {
      state.friends = [];
      state.chats = {};
      state.pending = false;
      state.chatsPending = false;
      state.hasMoreByFriend = {};
      state.loadingOlderByFriend = {};
    },
  },
  extraReducers: (builder) => {
    builder.addCase(fetchFriends.pending, (state) => {
      state.pending = true;
    });
    builder.addCase(fetchFriends.fulfilled, (state, action) => {
      state.friends = action.payload?.friends ?? [];
      state.pending = false;
    });
    builder.addCase(fetchFriends.rejected, (state) => {
      state.pending = false;
    });
    builder.addCase(fetchChats.pending, (state) => {
      state.chatsPending = true;
    });
    builder.addCase(fetchChats.fulfilled, (state, action) => {
      const chats = action.payload?.chats ?? {};
      state.chats = chats;
      state.hasMoreByFriend = Object.fromEntries(
        Object.entries(chats).map(([uid, bucket]) => [
          uid,
          (bucket?.messages?.length ?? 0) >= 20,
        ]),
      );
      state.chatsPending = false;
    });
    builder.addCase(fetchChats.rejected, (state) => {
      state.chatsPending = false;
    });
    builder.addCase(fetchOlderMessages.pending, (state, action) => {
      state.loadingOlderByFriend[action.meta.arg.friendUid] = true;
    });
    builder.addCase(fetchOlderMessages.fulfilled, (state, action) => {
      const { friendUid, messages, hasMore } = action.payload;
      state.loadingOlderByFriend[friendUid] = false;
      state.hasMoreByFriend[friendUid] = hasMore;

      const existing = state.chats[friendUid]?.messages ?? [];
      const existingIds = new Set(
        existing.map((m) => m.id).filter(Boolean),
      );
      const uniqueOlder = messages.filter((m) => {
        const id = m.id;
        return !id || !existingIds.has(id);
      });

      state.chats[friendUid] = {
        messages: [...uniqueOlder, ...existing],
      };
    });
    builder.addCase(fetchOlderMessages.rejected, (state, action) => {
      state.loadingOlderByFriend[action.meta.arg.friendUid] = false;
    });
  },
});

export const {
  setFriendOnline,
  setFriendOffline,
  addChat,
  addFriend,
  setSeenMessages,
  setReceivedMessages,
  clearChat,
  setMultipleTranslatedMessages,
  applyMessageTranslations,
  setSingleTranslatedMessage,
} = chatSlice.actions;

export default chatSlice.reducer;
