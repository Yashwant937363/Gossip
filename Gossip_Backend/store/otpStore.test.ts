import { describe, expect, it } from "vitest";
import { OtpStore } from "./otpStore.js";
import {
  InvalidOtpError,
  OtpExpiredError,
  OtpMaxAttemptsError,
  OtpNotFoundError,
} from "../errors/index.js";

describe("OtpStore", () => {
  it("verifies a valid OTP and consumes it after verification", () => {
    const store = new OtpStore();
    store.setOtp("User@Example.com", "123456");

    expect(() => store.verifyOtp(" user@example.com ", "123456")).not.toThrow();
    expect(store.getEntry("user@example.com")).toBeUndefined();
    expect(() => store.verifyOtp("user@example.com", "123456")).toThrow(
      OtpNotFoundError,
    );
  });

  it("throws OtpNotFoundError when no OTP exists for email", () => {
    const store = new OtpStore();
    expect(() => store.verifyOtp("missing@example.com", "123456")).toThrow(
      OtpNotFoundError,
    );
  });

  it("throws OtpExpiredError and deletes entry when OTP has expired", () => {
    let now = 1000;
    const store = new OtpStore({ ttlMs: 5000, nowFn: () => now });
    store.setOtp("user@example.com", "123456");

    now = 6001;
    expect(() => store.verifyOtp("user@example.com", "123456")).toThrow(
      OtpExpiredError,
    );
    expect(store.getEntry("user@example.com")).toBeUndefined();
  });

  it("tracks invalid attempts and throws OtpMaxAttemptsError once limit is reached", () => {
    const store = new OtpStore({ maxAttempts: 3 });
    store.setOtp("user@example.com", "123456");

    expect(() => store.verifyOtp("user@example.com", "000000")).toThrow(
      new InvalidOtpError("Invalid OTP. 2 attempt(s) remaining"),
    );
    expect(store.getEntry("user@example.com")?.attempts).toBe(1);

    expect(() => store.verifyOtp("user@example.com", "111111")).toThrow(
      new InvalidOtpError("Invalid OTP. 1 attempt(s) remaining"),
    );
    expect(store.getEntry("user@example.com")?.attempts).toBe(2);

    expect(() => store.verifyOtp("user@example.com", "222222")).toThrow(
      OtpMaxAttemptsError,
    );
    expect(store.getEntry("user@example.com")).toBeUndefined();
  });

  it("resets attempts and expiry when setOtp is called again (resend)", () => {
    let now = 1000;
    const store = new OtpStore({
      ttlMs: 5000,
      maxAttempts: 2,
      nowFn: () => now,
    });
    store.setOtp("user@example.com", "123456");
    expect(() => store.verifyOtp("user@example.com", "000000")).toThrow(
      InvalidOtpError,
    );

    now = 4000;
    store.setOtp("user@example.com", "654321");
    expect(store.getEntry("user@example.com")?.attempts).toBe(0);

    now = 8000;
    expect(() => store.verifyOtp("user@example.com", "654321")).not.toThrow();
  });
});
