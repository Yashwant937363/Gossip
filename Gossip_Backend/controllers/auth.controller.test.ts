import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

vi.mock("../repository/user.repository.js", () => ({
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
  createUser: vi.fn(),
}));

vi.mock("../services/email.service.js", () => ({
  generateEmailOtp: vi.fn(() => "123456"),
  sendEmailOtp: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/bcrypt.service.js", () => ({
  getHash: vi.fn().mockResolvedValue("hashed-password"),
  compareHash: vi.fn(),
}));

vi.mock("../services/jwt.service.js", () => ({
  generateToken: vi.fn(() => "mock-jwt-token"),
}));

import {
  sendEmailOtpController,
  verifyEmailOtpController,
  signupUser,
} from "./auth.controller.js";
import {
  createUser,
  findUserByEmail,
} from "../repository/user.repository.js";
import { sendEmailOtp } from "../services/email.service.js";
import { otpStore } from "../store/otpStore.js";
import { emailVerificationSessionStore } from "../store/emailVerificationSessionStore.js";
import {
  EmailAlreadyExistsError,
  InvalidOtpError,
  InvalidVerificationSessionError,
} from "../errors/index.js";

function createResponseMocks(locals: Record<string, unknown> = {}) {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = { status, json, locals } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { res, status, json, next };
}

describe("Auth OTP & Signup Controllers", () => {
  afterEach(() => {
    otpStore.clear();
    emailVerificationSessionStore.clear();
    vi.clearAllMocks();
  });

  describe("sendEmailOtpController", () => {
    it("throws EmailAlreadyExistsError if email is already registered", async () => {
      vi.mocked(findUserByEmail).mockResolvedValueOnce({ id: "u1" } as never);
      const req = {
        body: { email: "User@Example.com" },
        log: { info: vi.fn() },
      } as unknown as Request;
      const { res, next } = createResponseMocks();

      await sendEmailOtpController(req, res, next);

      expect(findUserByEmail).toHaveBeenCalledWith("user@example.com");
      expect(sendEmailOtp).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(expect.any(EmailAlreadyExistsError));
    });

    it("stores OTP and sends email when email is not registered", async () => {
      vi.mocked(findUserByEmail).mockResolvedValueOnce(null as never);
      const req = {
        body: { email: "User@Example.com" },
        log: { info: vi.fn() },
      } as unknown as Request;
      const { res, status, json, next } = createResponseMocks();

      await sendEmailOtpController(req, res, next);

      expect(otpStore.getEntry("user@example.com")?.otp).toBe("123456");
      expect(sendEmailOtp).toHaveBeenCalledWith("user@example.com", "123456");
      expect(status).toHaveBeenCalledWith(200);
      expect(json).toHaveBeenCalledWith({ message: "Email sent successfully" });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("verifyEmailOtpController", () => {
    it("returns sessionId when OTP is valid", () => {
      otpStore.setOtp("user@example.com", "123456");
      const req = {
        body: { email: "user@example.com", otp: "123456" },
        log: { info: vi.fn() },
      } as unknown as Request;
      const { res, status, json, next } = createResponseMocks();

      verifyEmailOtpController(req, res, next);

      expect(status).toHaveBeenCalledWith(200);
      const payload = json.mock.calls[0][0];
      expect(payload.message).toBe("Email verified successfully");
      expect(payload.sessionId).toBeTruthy();
      expect(
        emailVerificationSessionStore.getVerifiedEmail(payload.sessionId),
      ).toBe("user@example.com");
      expect(next).not.toHaveBeenCalled();
    });

    it("passes InvalidOtpError to next when OTP is wrong", () => {
      otpStore.setOtp("user@example.com", "123456");
      const req = {
        body: { email: "user@example.com", otp: "000000" },
        log: { info: vi.fn() },
      } as unknown as Request;
      const { res, next } = createResponseMocks();

      verifyEmailOtpController(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.any(InvalidOtpError));
    });
  });

  describe("signupUser", () => {
    it("creates user with verifiedEmail and consumes sessionId", async () => {
      const sessionId =
        emailVerificationSessionStore.createSession("user@example.com");
      vi.mocked(findUserByEmail).mockResolvedValueOnce(null as never);
      vi.mocked(createUser).mockResolvedValueOnce({
        id: "user-1",
        uid: "abc12",
      } as never);

      const req = {
        body: {
          username: "johndoe",
          firstname: "John",
          lastname: "Doe",
          email: "user@example.com",
          password: "password123",
        },
        log: { info: vi.fn() },
      } as unknown as Request;
      const { res, status, json, next } = createResponseMocks({
        verifiedEmail: "user@example.com",
        verificationSessionId: sessionId,
      });

      await signupUser(req, res, next);

      expect(createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "user@example.com",
          username: "johndoe",
        }),
      );
      expect(emailVerificationSessionStore.getVerifiedEmail(sessionId)).toBeNull();
      expect(status).toHaveBeenCalledWith(201);
      expect(json).toHaveBeenCalledWith({
        authtoken: "mock-jwt-token",
        uid: "abc12",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("rejects signup when body email does not match session email", async () => {
      const sessionId =
        emailVerificationSessionStore.createSession("user@example.com");
      const req = {
        body: {
          username: "johndoe",
          firstname: "John",
          lastname: "Doe",
          email: "other@example.com",
          password: "password123",
        },
        log: { info: vi.fn() },
      } as unknown as Request;
      const { res, next } = createResponseMocks({
        verifiedEmail: "user@example.com",
        verificationSessionId: sessionId,
      });

      await signupUser(req, res, next);

      expect(createUser).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(
        expect.any(InvalidVerificationSessionError),
      );
      expect(emailVerificationSessionStore.getSession(sessionId)?.attempts).toBe(
        1,
      );
    });
  });
});
