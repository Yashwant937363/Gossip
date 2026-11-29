import { Router } from "express";
import {
  getChats,
  getFriends,
  getOlderMessages,
  uploadChatImage,
} from "../controllers/chat.controller.js";
import authUser from "../middlewares/authUser.middleware.js";
import upload from "../middlewares/upload.middleware.js";

const router = Router();

router.post("/getFriends", authUser, getFriends);
router.get("/getChats", authUser, getChats);
router.get("/messages/:friendUid", authUser, getOlderMessages);
router.post("/upload", authUser, upload.single("image"), uploadChatImage);

export default router;
