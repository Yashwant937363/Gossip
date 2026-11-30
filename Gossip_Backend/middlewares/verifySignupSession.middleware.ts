import type { NextFunction, Request, Response } from "express";
import { emailVerificationSessionStore } from "../store/emailVerificationSessionStore.js";
import { InvalidVerificationSessionError } from "../errors/index.js";

/**
 * Validates the signup email verification session ID from the Authorization Bearer header
 * and attaches `verifiedEmail` and `verificationSessionId` to `res.locals`.
 */
export const verifySignupSession = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const authHeader = req.headers["authorization"];
  const sessionId = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : undefined;

  if (!sessionId) {
    return next(
      new InvalidVerificationSessionError(
        "Email verification session is required",
      ),
    );
  }

  const verifiedEmail =
    emailVerificationSessionStore.getVerifiedEmail(sessionId);
  if (!verifiedEmail) {
    return next(new InvalidVerificationSessionError());
  }

  res.locals.verifiedEmail = verifiedEmail;
  res.locals.verificationSessionId = sessionId;
  next();
};
