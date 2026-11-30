import {
  InvalidOtpError,
  OtpExpiredError,
  OtpMaxAttemptsError,
  OtpNotFoundError,
} from "../errors/index.js";

export interface OtpEntry {
  otp: string;
  attempts: number;
  expiresAt: number;
}

export interface OtpStoreOptions {
  ttlMs?: number;
  maxAttempts?: number;
  nowFn?: () => number;
}

const DEFAULT_OTP_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_OTP_ATTEMPTS = 5;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * In-memory OTP store tracking generated 6-digit OTPs, attempt counts, and expiration per email.
 */
export class OtpStore {
  private readonly entries = new Map<string, OtpEntry>();
  private readonly ttlMs: number;
  private readonly maxAttempts: number;
  private readonly nowFn: () => number;

  constructor(options: OtpStoreOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_OTP_TTL_MS;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_OTP_ATTEMPTS;
    this.nowFn = options.nowFn ?? Date.now;
  }

  /** Store or replace the OTP for an email address, resetting its attempt count and expiry. */
  setOtp(email: string, otp: string): void {
    const key = normalizeEmail(email);
    this.entries.set(key, {
      otp: otp.trim(),
      attempts: 0,
      expiresAt: this.nowFn() + this.ttlMs,
    });
  }

  /** Verify an OTP for an email address while enforcing expiry and maximum attempts. */
  verifyOtp(email: string, otp: string): void {
    const key = normalizeEmail(email);
    const entry = this.entries.get(key);

    if (!entry) {
      throw new OtpNotFoundError();
    }

    if (this.nowFn() > entry.expiresAt) {
      this.entries.delete(key);
      throw new OtpExpiredError();
    }

    if (entry.attempts >= this.maxAttempts) {
      this.entries.delete(key);
      throw new OtpMaxAttemptsError();
    }

    entry.attempts += 1;

    if (entry.otp === otp.trim()) {
      this.entries.delete(key);
      return;
    }

    if (entry.attempts >= this.maxAttempts) {
      this.entries.delete(key);
      throw new OtpMaxAttemptsError();
    }

    const remainingAttempts = this.maxAttempts - entry.attempts;
    throw new InvalidOtpError(
      `Invalid OTP. ${remainingAttempts} attempt(s) remaining`,
    );
  }

  getEntry(email: string): OtpEntry | undefined {
    return this.entries.get(normalizeEmail(email));
  }

  clear(): void {
    this.entries.clear();
  }
}

export const otpStore = new OtpStore();
