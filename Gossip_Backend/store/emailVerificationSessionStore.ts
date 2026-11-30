import crypto from "crypto";
import { InvalidVerificationSessionError } from "../errors/index.js";

export interface VerificationSession {
  email: string;
  attempts: number;
  expiresAt: number;
}

export interface EmailVerificationSessionStoreOptions {
  ttlMs?: number;
  maxAttempts?: number;
  nowFn?: () => number;
}

const DEFAULT_SESSION_TTL_MS = 15 * 60 * 1000;
const DEFAULT_MAX_SESSION_ATTEMPTS = 5;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * In-memory store mapping email verification session IDs to verified emails with TTL and attempt limits.
 */
export class EmailVerificationSessionStore {
  private readonly sessions = new Map<string, VerificationSession>();
  private readonly ttlMs: number;
  private readonly maxAttempts: number;
  private readonly nowFn: () => number;

  constructor(options: EmailVerificationSessionStoreOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_SESSION_TTL_MS;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_SESSION_ATTEMPTS;
    this.nowFn = options.nowFn ?? Date.now;
  }

  /** Create a new verification session for a verified email and return its unique session ID. */
  createSession(email: string): string {
    const sessionId = crypto.randomUUID();
    this.sessions.set(sessionId, {
      email: normalizeEmail(email),
      attempts: 0,
      expiresAt: this.nowFn() + this.ttlMs,
    });
    return sessionId;
  }

  /** Retrieve the verified email for an active session without consuming it. */
  getVerifiedEmail(sessionId: string): string | null {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return null;
    }

    if (
      this.nowFn() > session.expiresAt ||
      session.attempts >= this.maxAttempts
    ) {
      this.sessions.delete(sessionId);
      return null;
    }

    return session.email;
  }

  /**
   * Verify that the provided email matches the session's verified email.
   * Increments attempts on mismatch and invalidates the session if maxAttempts is reached.
   */
  verifySessionEmail(sessionId: string, email: string): string {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new InvalidVerificationSessionError();
    }

    if (this.nowFn() > session.expiresAt) {
      this.sessions.delete(sessionId);
      throw new InvalidVerificationSessionError();
    }

    if (session.attempts >= this.maxAttempts) {
      this.sessions.delete(sessionId);
      throw new InvalidVerificationSessionError(
        "Maximum verification session attempts exceeded. Please verify your email again",
      );
    }

    if (session.email === normalizeEmail(email)) {
      return session.email;
    }

    session.attempts += 1;
    if (session.attempts >= this.maxAttempts) {
      this.sessions.delete(sessionId);
      throw new InvalidVerificationSessionError(
        "Maximum verification session attempts exceeded. Please verify your email again",
      );
    }

    throw new InvalidVerificationSessionError(
      "Email does not match the verified session",
    );
  }

  /** Remove a verification session after signup completes. */
  consumeSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  getSession(sessionId: string): VerificationSession | undefined {
    return this.sessions.get(sessionId);
  }

  clear(): void {
    this.sessions.clear();
  }
}

export const emailVerificationSessionStore =
  new EmailVerificationSessionStore();
