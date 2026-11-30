import { AppError } from "./appError";

export class InvalidOtpError extends AppError {
  constructor(message = "Invalid OTP") {
    super(message, 400, "INVALID_OTP");
  }
}

export class OtpExpiredError extends AppError {
  constructor(message = "OTP has expired. Please request a new one") {
    super(message, 400, "OTP_EXPIRED");
  }
}

export class OtpNotFoundError extends AppError {
  constructor(message = "No OTP found for this email. Please request one") {
    super(message, 400, "OTP_NOT_FOUND");
  }
}

export class OtpMaxAttemptsError extends AppError {
  constructor(
    message = "Maximum OTP verification attempts exceeded. Please request a new OTP",
  ) {
    super(message, 429, "OTP_MAX_ATTEMPTS_EXCEEDED");
  }
}

export class InvalidVerificationSessionError extends AppError {
  constructor(message = "Invalid or expired email verification session") {
    super(message, 401, "INVALID_VERIFICATION_SESSION");
  }
}
