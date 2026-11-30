import { z } from "zod";
import { baseUserSchema, publicUserSchema } from "./user.schema";
import { userSettingsSchema } from "./settings.schema";

export const signupReqSchema = baseUserSchema.omit({ settings: true }).extend({
  settings: userSettingsSchema.optional().default({
    translation: { language: "original", alwaysTranslate: false },
    summarization: { format: "paragraph" },
  }),
  password: z.string(),
});

export type SignupReq = z.infer<typeof signupReqSchema>;

export const signupResponseSchema = z.object({
  authtoken: z.string(),
  uid: z.string(),
});
export type SignupResponse = z.infer<typeof signupResponseSchema>;

export const signinReqSchema = baseUserSchema.pick({ email: true }).extend({
  password: z.string().min(1, "Password is required"),
});
export type SigninReq = z.infer<typeof signinReqSchema>;

export const signinResponseSchema = publicUserSchema.extend({
  authtoken: z.string(),
  msg: z.string(),
});
export type SigninResponse = z.infer<typeof signinResponseSchema>;

export const sendEmailOtpReqSchema = baseUserSchema.pick({ email: true });
export type SendEmailOtpReq = z.infer<typeof sendEmailOtpReqSchema>;

export const sendEmailOtpResponseSchema = z.object({
  message: z.string(),
});
export type SendEmailOtpResponse = z.infer<typeof sendEmailOtpResponseSchema>;

export const verifyEmailOtpReqSchema = baseUserSchema
  .pick({ email: true })
  .extend({
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "OTP must be a 6-digit code"),
  });
export type VerifyEmailOtpReq = z.infer<typeof verifyEmailOtpReqSchema>;

export const verifyEmailOtpResponseSchema = z.object({
  message: z.string(),
  sessionId: z.string(),
});
export type VerifyEmailOtpResponse = z.infer<
  typeof verifyEmailOtpResponseSchema
>;

export const getUserResponseSchema = z.object({
  msg: z.string(),
  user: publicUserSchema,
});

export type GetUserResponse = z.infer<typeof getUserResponseSchema>;
