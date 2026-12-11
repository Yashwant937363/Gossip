import type { NextFunction, Request, Response } from "express";
import {
  searchUsers as searchUsersInDb,
  findUsersByUids,
} from "../repository/user.repository.js";
import { getPendingRequestsForUser } from "../repository/friend-request.repository.js";
import type { JWTPayload } from "../types/auth.types.js";
import { APIError, SearchUsersResponse } from "@gossip/shared";

export const searchUsers = async (
  req: Request,
  res: Response<SearchUsersResponse | APIError, JWTPayload>,
  next: NextFunction,
) => {
  try {
    const query = req.query.q as string;

    if (!query?.trim()) {
      return res.status(400).json({ error: "Search query is required" });
    }

    const users = await searchUsersInDb(query, res.locals.uid);
    req.log.info({ userid: res.locals.uid }, "Sucess Search Users");
    return res.status(200).json({ users });
  } catch (error) {
    next(error);
  }
};

export const getPendingFriendRequests = async (
  req: Request,
  res: Response<any, JWTPayload>,
  next: NextFunction,
) => {
  try {
    const pending = await getPendingRequestsForUser(res.locals.uid);
    if (pending.length === 0) {
      return res.status(200).json({ requests: [] });
    }
    const senderUids = pending.map((r) => r.senderUid);
    const users = await findUsersByUids(senderUids);
    req.log?.info?.(
      { userid: res.locals.uid, count: users.length },
      "Fetched pending friend requests",
    );
    return res.status(200).json({ requests: users });
  } catch (error) {
    next(error);
  }
};
