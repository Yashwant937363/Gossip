import type { NextFunction, Request, Response } from "express";
import { uploadImage } from "../services/cloudinary.service.js";
import { UsersStore } from "../store/sessionStore.js";
import { removeFile } from "../utils/file.js";
import {
  APIError,
  GetChatsResponse,
  GetFriendsResponse,
  GetOlderChatsResponse,
  UploadChatImageResponse,
} from "@gossip/shared";
import {
  findUserById,
  findUsersByUids,
} from "../repository/user.repository.js";
import { getFriendUids } from "../repository/friend.repository.js";
import {
  getOlderChatsBetweenUsers,
  getUserChatHistory,
} from "../repository/chat.repository.js";
import { autoTranslateMessagesIfNeeded } from "../services/chat-translation.service.js";
import { JWTPayload } from "../types/auth.types.js";
import { measureExecutionTime } from "../utils/mesure-execution-time.js";

export const getFriends = async (
  req: Request,
  res: Response<GetFriendsResponse | { error: string }, JWTPayload>,
  next: NextFunction,
) => {
  try {
    const user = await measureExecutionTime(
      "findUserById",
      () => findUserById(res.locals.id),
      req,
    );

    const uid = user.uid;
    const friendUids = await measureExecutionTime(
      "getFriendsUids",
      () => getFriendUids(uid),
      req,
    );

    if (friendUids.length === 0) {
      return res.json({
        error: "no friends found",
      });
    }

    const offlineUids = [
      ...new Set(
        friendUids.filter((friendUid) => !UsersStore.getUser(friendUid)),
      ),
    ];

    const databaseUsers = await measureExecutionTime(
      "findUsersByUids",
      () => findUsersByUids(offlineUids),
      req,
    );

    const databaseUserMap = new Map(
      databaseUsers.map((dbUser) => [dbUser.uid, dbUser]),
    );

    const newFriends = friendUids.map((friendUid) => {
      const onlineUser = UsersStore.getUser(friendUid);

      if (onlineUser) {
        return {
          uid: onlineUser.uid,
          profile: onlineUser.profile,
          username: onlineUser.username,
          online: true,
        };
      }

      const databaseUser = databaseUserMap.get(friendUid);
      if (!databaseUser) {
        return {
          uid: friendUid,
          profile: "",
          username: "Unknown",
          online: false,
        };
      }
      return {
        uid: friendUid,
        profile: databaseUser.profile,
        username: databaseUser.username,
        online: false,
      };
    });

    req.log.info({ id: user.id }, "Friends Fetch Successful");
    res.status(200).json({ friends: newFriends });
  } catch (error) {
    next(error);
  }
};

export const getChats = async (
  req: Request,
  res: Response<GetChatsResponse | APIError, JWTPayload>,
  next: NextFunction,
) => {
  try {
    const user = await measureExecutionTime(
      "findUserById",
      () => findUserById(res.locals.id),
      req,
    );

    const uid = user.uid;
    const chats = await measureExecutionTime(
      "getUserChatHistory",
      () => getUserChatHistory(uid),
      req,
    );

    const allChats = Object.values(chats).flatMap(
      (bucket) => bucket.messages,
    );
    await autoTranslateMessagesIfNeeded(uid, user.settings, allChats, req.log);

    req.log.info({ id: user.id }, "Chats Fetch Successful");
    res.status(200).json({ chats });
  } catch (error) {
    next(error);
  }
};

export const getOlderMessages = async (
  req: Request<{ friendUid: string }, {}, {}, { before?: string; limit?: string }>,
  res: Response<GetOlderChatsResponse | APIError, JWTPayload>,
  next: NextFunction,
) => {
  try {
    const { friendUid } = req.params;
    if (!friendUid || friendUid.trim() === "") {
      return res.status(400).json({ error: "Friend UID is required" });
    }

    let beforeDate: Date | undefined;
    if (req.query.before) {
      const parsed = new Date(req.query.before);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: "Invalid 'before' timestamp" });
      }
      beforeDate = parsed;
    }

    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 50)
        : 20;

    const user = await measureExecutionTime(
      "findUserById",
      () => findUserById(res.locals.id),
      req,
    );

    const uid = user.uid;
    const result = await measureExecutionTime(
      "getOlderChatsBetweenUsers",
      () => getOlderChatsBetweenUsers(uid, friendUid, beforeDate, limit),
      req,
    );

    await autoTranslateMessagesIfNeeded(
      uid,
      user.settings,
      result.messages,
      req.log,
    );

    req.log.info({ id: user.id, friendUid }, "Older Messages Fetch Successful");
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const uploadChatImage = async (
  req: Request,
  res: Response<UploadChatImageResponse | APIError, JWTPayload>,
  next: NextFunction,
) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided" });
    }

    const secureUrl = await uploadImage(req.file.path);

    req.log.info({ id: res.locals.id }, "Image Uploaded Successfully");
    return res.status(200).json({ success: true, url: secureUrl });
  } catch (error) {
    next(error);
  } finally {
    await removeFile(req.file?.path).catch(() => {});
  }
};
