import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { verifySignupSession } from "./verifySignupSession.middleware.js";
import { emailVerificationSessionStore } from "../store/emailVerificationSessionStore.js";
import { InvalidVerificationSessionError } from "../errors/index.js";

function createMocks(authorization?: string) {
  const req = {
    headers: authorization ? { authorization } : {},
  } as unknown as Request;
  const res = { locals: {} } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next };
}

describe("verifySignupSession middleware", () => {
  afterEach(() => {
    emailVerificationSessionStore.clear();
  });

  it("passes InvalidVerificationSessionError when Authorization header is missing", () => {
    const { req, res, next } = createMocks();
    verifySignupSession(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBeInstanceOf(
      InvalidVerificationSessionError,
    );
  });

  it("passes InvalidVerificationSessionError when sessionId is unknown", () => {
    const { req, res, next } = createMocks("Bearer unknown-session-id");
    verifySignupSession(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBeInstanceOf(
      InvalidVerificationSessionError,
    );
  });

  it("attaches verifiedEmail and verificationSessionId when session is valid", () => {
    const sessionId =
      emailVerificationSessionStore.createSession("user@example.com");
    const { req, res, next } = createMocks(`Bearer ${sessionId}`);

    verifySignupSession(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(res.locals.verifiedEmail).toBe("user@example.com");
    expect(res.locals.verificationSessionId).toBe(sessionId);
  });
});
