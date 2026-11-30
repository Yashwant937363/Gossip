import { describe, expect, it } from "vitest";
import { EmailVerificationSessionStore } from "./emailVerificationSessionStore.js";
import { InvalidVerificationSessionError } from "../errors/index.js";

describe("EmailVerificationSessionStore", () => {
  it("creates a session for normalized email and retrieves it", () => {
    const store = new EmailVerificationSessionStore();
    const sessionId = store.createSession(" User@Example.com ");

    expect(sessionId).toBeTruthy();
    expect(store.getVerifiedEmail(sessionId)).toBe("user@example.com");
    expect(store.verifySessionEmail(sessionId, "USER@example.com")).toBe(
      "user@example.com",
    );
  });

  it("returns null and throws when session is expired", () => {
    let now = 1000;
    const store = new EmailVerificationSessionStore({
      ttlMs: 5000,
      nowFn: () => now,
    });
    const sessionId = store.createSession("user@example.com");

    now = 6001;
    expect(store.getVerifiedEmail(sessionId)).toBeNull();
    expect(() =>
      store.verifySessionEmail(sessionId, "user@example.com"),
    ).toThrow(InvalidVerificationSessionError);
  });

  it("increments attempts on email mismatch and invalidates session at maxAttempts", () => {
    const store = new EmailVerificationSessionStore({ maxAttempts: 2 });
    const sessionId = store.createSession("user@example.com");

    expect(() =>
      store.verifySessionEmail(sessionId, "wrong1@example.com"),
    ).toThrow(InvalidVerificationSessionError);
    expect(store.getSession(sessionId)?.attempts).toBe(1);

    expect(() =>
      store.verifySessionEmail(sessionId, "wrong2@example.com"),
    ).toThrow(InvalidVerificationSessionError);
    expect(store.getSession(sessionId)).toBeUndefined();
    expect(store.getVerifiedEmail(sessionId)).toBeNull();
  });

  it("removes session when consumed", () => {
    const store = new EmailVerificationSessionStore();
    const sessionId = store.createSession("user@example.com");

    store.consumeSession(sessionId);
    expect(store.getVerifiedEmail(sessionId)).toBeNull();
  });
});
