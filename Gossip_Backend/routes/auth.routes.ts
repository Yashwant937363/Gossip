//api/auth/
import { Router } from "express";
import authUser from "../middlewares/authUser.middleware.js";
import { verifySignupSession } from "../middlewares/verifySignupSession.middleware.js";
import upload from "../middlewares/upload.middleware.js";
import { validateBody } from "../middlewares/validateBody.middleware.js";
import {
  sendEmailOtpReqSchema,
  signinReqSchema,
  signupReqSchema,
  verifyEmailOtpReqSchema,
} from "@gossip/shared";

import {
  getUser,
  signinUser,
  signupUser,
  sendEmailOtpController,
  verifyEmailOtpController,
} from "../controllers/auth.controller.js";

const router = Router();
router.post("/getuser", authUser, getUser);

router.post(
  "/signup",
  verifySignupSession,
  upload.single("profile"),
  validateBody(signupReqSchema),
  signupUser,
);

router.post(
  "/signin",
  upload.none(),
  validateBody(signinReqSchema),
  signinUser,
);

router.post(
  "/send-email-otp",
  validateBody(sendEmailOtpReqSchema),
  sendEmailOtpController,
);

router.post(
  "/verify-email-otp",
  validateBody(verifyEmailOtpReqSchema),
  verifyEmailOtpController,
);

export default router;
