import type { NextFunction, Request, Response } from "express";
import {
  createUser,
  emailExists,
  findUserByEmail,
  findUserByUid,
} from "../repository/user.repository.js";
import { nanoid } from "nanoid";
import {
  SendEmailOtpReq,
  SendEmailOtpResponse,
  SigninReq,
  SignupReq,
  VerifyEmailOtpReq,
  VerifyEmailOtpResponse,
  GetUserResponse,
} from "@gossip/shared";
import { compareHash, getHash } from "../services/bcrypt.service.js";
import { generateToken } from "../services/jwt.service.js";
import { generateEmailOtp, sendEmailOtp } from "../services/email.service.js";
import { processAndUploadImage } from "../services/image.service.js";
import { JWTPayload } from "../types/auth.types.js";
import {
  EmailAlreadyExistsError,
  InvalidCredentialsError,
  InvalidVerificationSessionError,
} from "../errors/index.js";
import { otpStore } from "../store/otpStore.js";
import { emailVerificationSessionStore } from "../store/emailVerificationSessionStore.js";
import { removeFile } from "../utils/file.js";

export const getUser = async (
  req: Request,
  res: Response<GetUserResponse | { error: string }, JWTPayload>,
  next: NextFunction,
) => {
  try {
    const user = await findUserByUid(res.locals.uid);

    return res.status(200).json({
      msg: "Sussessfully Login",
      user: {
        profile: user.profile,
        username: user.username,
        firstname: user.firstname,
        lastname: user.lastname,
        email: user.email,
        uid: user.uid,
        settings: user.settings,
      },
    });
  } catch (e) {
    next(e);
  }
};

export const signupUser = async (
  req: Request<{}, {}, SignupReq>,
  res: Response<
    { authtoken: string; uid: string },
    { verifiedEmail?: string; verificationSessionId?: string }
  >,
  next: NextFunction,
) => {
  let url = "";
  try {
    const { verifiedEmail, verificationSessionId } = res.locals;
    if (!verifiedEmail || !verificationSessionId) {
      throw new InvalidVerificationSessionError(
        "Email verification session is required",
      );
    }

    emailVerificationSessionStore.verifySessionEmail(
      verificationSessionId,
      req.body.email,
    );

    const existingUser = await emailExists(verifiedEmail);
    if (existingUser) {
      throw new EmailAlreadyExistsError();
    }
    if (req.file) {
      const inputImagePath = req.file.path;
      const outputImagePath = `${inputImagePath}.png`;

      url = await processAndUploadImage(inputImagePath, outputImagePath);
    }
    const password = await getHash(req.body.password);
    const newUser = await createUser({
      profile: req.file ? url : "",
      username: req.body.username,
      firstname: req.body.firstname,
      lastname: req.body.lastname,
      email: verifiedEmail,
      password: password,
      uid: nanoid(5),
      settings: req.body.settings,
    });
    emailVerificationSessionStore.consumeSession(verificationSessionId);
    const authtoken = generateToken<JWTPayload>({
      id: newUser.uid,
      uid: newUser.uid,
    });
    req.log.info({ uid: newUser.uid }, "User Created Successfully");
    res.status(201).json({ authtoken: authtoken, uid: newUser.uid });
  } catch (error) {
    next(error);
  } finally {
    await removeFile(req.file?.path).catch(() => {});
  }
};

export const signinUser = async (
  req: Request<{}, {}, SigninReq>,
  res: Response,
  next: NextFunction,
) => {
  try {
    const user = await findUserByEmail(req.body.email);

    if (!user) {
      throw new InvalidCredentialsError();
    }
    const passwordCompare = await compareHash(req.body.password, user.password);
    if (!passwordCompare) {
      throw new InvalidCredentialsError();
    }

    const authtoken = generateToken<JWTPayload>({
      id: user.uid,
      uid: user.uid,
    });
    req.log.info({ uid: user.uid }, "Login Successful");
    res.status(200).json({
      authtoken,
      msg: "Login Successful",
      profile: user.profile,
      username: user.username,
      fullname: { firstname: user.firstname, lastname: user.lastname },
      uid: user.uid,
      settings: user.settings,
    });
  } catch (error) {
    next(error);
  }
};

export const sendEmailOtpController = async (
  req: Request<{}, {}, SendEmailOtpReq>,
  res: Response<SendEmailOtpResponse>,
  next: NextFunction,
) => {
  try {
    const normalizedEmail = req.body.email.trim().toLowerCase();
    const existingUser = await emailExists(normalizedEmail);
    if (existingUser) {
      throw new EmailAlreadyExistsError("this email is already exits");
    }

    const otp = generateEmailOtp();
    otpStore.setOtp(normalizedEmail, otp);
    await sendEmailOtp(normalizedEmail, otp);
    req.log.info("OTP Email sent successfully");
    return res.status(200).json({
      message: "Email sent successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const verifyEmailOtpController = (
  req: Request<{}, {}, VerifyEmailOtpReq>,
  res: Response<VerifyEmailOtpResponse>,
  next: NextFunction,
) => {
  try {
    otpStore.verifyOtp(req.body.email, req.body.otp);
    const sessionId = emailVerificationSessionStore.createSession(
      req.body.email,
    );
    req.log.info("Email OTP verified successfully");
    return res.status(200).json({
      message: "Email verified successfully",
      sessionId,
    });
  } catch (error) {
    next(error);
  }
};
