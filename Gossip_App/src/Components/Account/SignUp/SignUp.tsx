import React, { useState } from "react";
import { useForm } from "react-hook-form";
import {
  CameraFill,
  Envelope,
  Eye,
  EyeSlash,
  Lock,
  Person,
  PersonBadge,
} from "react-bootstrap-icons";
import {
  setProfile,
  setSignUpDetails,
  signUpUser,
} from "../../../store/slices/UserSlice";
import { useDispatch, useSelector } from "react-redux";
import { useToggle } from "../../Hooks/useToggle";
import { apiSendEmailOtp, apiVerifyEmailOtp } from "../../../api/client";
import { getApiErrorMessage } from "../../../api/api-error";
import { RootState, AppDispatch } from "../../../store/store";
import { notify } from "../../../utils/notify";

interface SignUpProps {
  signup?: boolean;
}

export default function SignUp({}: SignUpProps) {
  const dispatch = useDispatch<AppDispatch>();
  const [showPass, togglePass] = useToggle(false);
  const profile = useSelector((state: RootState) => state.user.profile);
  const [otpLoading, setOtpLoading] = useState(false);
  const [isVerified, setVerified] = useState(false);
  const [verificationSessionId, setVerificationSessionId] =
    useState<string>("");
  const [inputOTP, setInputOTP] = useState("");
  const [otpSent, setOtpSent] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
    trigger,
  } = useForm<{
    profile: FileList;
    username: string;
    firstname: string;
    lastname: string;
    email: string;
    password: string;
    otp: string;
  }>();

  const handleSendEmailOtp = async () => {
    const email = watch("email");
    if (!email || email.trim() === "") {
      notify.warning("Validation", "Please enter email first");
      return;
    }
    setOtpLoading(true);
    try {
      const response = await apiSendEmailOtp(email.trim());
      setOtpSent(true);
      setVerified(false);
      setVerificationSessionId("");
      notify.success("OTP Sent", response.message || "OTP sent to your email");
    } catch (err: unknown) {
      notify.error(
        "OTP Failed",
        getApiErrorMessage(err, "Failed to send OTP"),
      );
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOTP = async () => {
    const email = watch("email");
    if (!email || email.trim() === "") {
      notify.warning("Validation", "Please enter email first");
      return;
    }
    if (!inputOTP || inputOTP.trim() === "") {
      notify.warning("Validation", "Please enter the received OTP");
      return;
    }
    setOtpLoading(true);
    try {
      const response = await apiVerifyEmailOtp(email.trim(), inputOTP.trim());
      setVerificationSessionId(response.sessionId);
      setVerified(true);
      notify.success("Verified", response.message || "Email Verification Successful");
    } catch (err: unknown) {
      notify.error(
        "Invalid OTP",
        getApiErrorMessage(err, "OTP verification failed"),
      );
    } finally {
      setOtpLoading(false);
    }
  };

  const onSubmit = (data: {
    profile: FileList;
    username: string;
    firstname: string;
    lastname: string;
    email: string;
    password: string;
  }) => {
    if (!isVerified || !verificationSessionId) {
      notify.warning("Verification Required", "Please verify your email first");
      return;
    }

    const username = data.username.trim();
    const firstname = data.firstname.trim();
    const lastname = data.lastname.trim();

    const signUpData = new FormData();
    if (data.profile?.[0]) {
      signUpData.append("profile", data.profile[0]);
    }
    signUpData.append("username", username);
    signUpData.append("firstname", firstname);
    signUpData.append("lastname", lastname);
    signUpData.append("email", data.email.trim());
    signUpData.append("password", data.password);

    dispatch(
      setSignUpDetails({
        profile: profile,
        firstname,
        lastname,
        username,
        email: data.email,
      }),
    );
    dispatch(signUpUser({ signUpData, sessionId: verificationSessionId }));
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="w-full max-w-sm sm:max-w-md p-6 sm:p-8 rounded-b-2xl bg-bg10/90 backdrop-blur-md border border-t-0 border-bg20 shadow-2xl text-textColor flex flex-col gap-4"
    >
      {/* Profile picture upload */}
      <div className="flex flex-col items-center justify-center my-1">
        <label
          htmlFor="profile"
          className="relative w-20 h-20 rounded-full border-2 border-dashed border-themeColor flex items-center justify-center cursor-pointer overflow-hidden bg-bg15/50 hover:bg-bg15 transition-all group"
        >
          {profile ? (
            <img
              src={profile}
              alt="Avatar preview"
              className="w-full h-full object-cover"
            />
          ) : (
            <Person className="text-3xl text-textColor opacity-70 group-hover:scale-110 transition-transform" />
          )}
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <CameraFill className="text-white text-base" />
          </div>
          <input
            type="file"
            id="profile"
            accept="image/*"
            className="hidden"
            {...register("profile", {
              onChange: (e) => {
                if (e.target.files?.[0]) {
                  dispatch(setProfile(URL.createObjectURL(e.target.files[0])));
                }
              },
            })}
          />
        </label>
        <span className="text-xs opacity-70 mt-1">Upload Avatar</span>
      </div>

      {/* Username */}
      <div className="flex flex-col gap-1">
        <label htmlFor="username" className="text-sm font-medium opacity-90">
          Username
        </label>
        <div className="relative flex items-center">
          <input
            type="text"
            id="username"
            placeholder="Choose a username"
            className="w-full bg-transparent border-b border-bg20 focus:border-themeColor text-textColor pl-3 pr-10 py-1.5 text-sm focus:outline-none transition-colors"
            {...register("username", {
              required: "Username is required",
              minLength: { value: 1, message: "Min 1 character" },
            })}
          />
          <PersonBadge className="absolute right-3 text-textColor opacity-60" />
        </div>
        {errors.username && (
          <span className="text-xs text-rose-400">
            {errors.username.message}
          </span>
        )}
      </div>

      {/* Firstname and Lastname */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="firstname"
            className="text-sm font-medium opacity-90"
          >
            First Name
          </label>
          <input
            type="text"
            id="firstname"
            placeholder="First name"
            className="w-full bg-transparent border-b border-bg20 focus:border-themeColor text-textColor px-3 py-1.5 text-sm focus:outline-none transition-colors"
            {...register("firstname", {
              required: "First name is required",
              validate: (v) => v.trim().length > 0 || "First name is required",
            })}
          />
          {errors.firstname && (
            <span className="text-xs text-rose-400">
              {errors.firstname.message}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="lastname" className="text-sm font-medium opacity-90">
            Last Name
          </label>
          <input
            type="text"
            id="lastname"
            placeholder="Last name"
            className="w-full bg-transparent border-b border-bg20 focus:border-themeColor text-textColor px-3 py-1.5 text-sm focus:outline-none transition-colors"
            {...register("lastname", {
              required: "Last name is required",
              validate: (v) => v.trim().length > 0 || "Last name is required",
            })}
          />
          {errors.lastname && (
            <span className="text-xs text-rose-400">
              {errors.lastname.message}
            </span>
          )}
        </div>
      </div>

      {/* Email and OTP */}
      <div className="flex flex-col gap-1">
        <label
          htmlFor="signup-email"
          className="text-sm font-medium opacity-90"
        >
          Email
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 flex items-center">
            <input
              type="email"
              id="signup-email"
              placeholder="Enter your email"
              disabled={isVerified}
              className="w-full bg-transparent border-b border-bg20 focus:border-themeColor text-textColor pl-3 pr-10 py-1.5 text-sm focus:outline-none transition-colors disabled:opacity-60"
              {...register("email", {
                required: "Email is required",
                pattern: {
                  value: /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,4}$/,
                  message: "Invalid email",
                },
              })}
            />
            <Envelope className="absolute right-3 text-textColor opacity-60" />
          </div>

          {!isVerified ? (
            <button
              type="button"
              onClick={handleSendEmailOtp}
              disabled={otpLoading}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-bg20 hover:bg-themeColor hover:text-themeMode transition-all whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {otpLoading ? "Sending..." : otpSent ? "Resend" : "Send OTP"}
            </button>
          ) : (
            <span className="text-xs font-semibold text-emerald-400 px-2 py-1 bg-emerald-500/10 rounded-lg">
              ✓ Verified
            </span>
          )}
        </div>
        {errors.email && (
          <span className="text-xs text-rose-400">{errors.email.message}</span>
        )}

        {/* OTP Input box */}
        {otpSent && !isVerified && (
          <div className="flex items-center gap-2 mt-2 p-2 rounded-xl bg-bg5/80 border border-bg20">
            <input
              type="text"
              placeholder="Enter OTP"
              value={inputOTP}
              onChange={(e) => setInputOTP(e.target.value)}
              className="flex-1 bg-transparent border-b border-bg20 focus:border-themeColor text-textColor px-2 py-1 text-sm focus:outline-none"
            />
            <button
              type="button"
              onClick={handleVerifyOTP}
              disabled={otpLoading}
              className="px-3 py-1 text-xs font-semibold rounded-lg bg-themeColor text-themeMode cursor-pointer hover:opacity-90 disabled:opacity-50"
            >
              Verify OTP
            </button>
          </div>
        )}
      </div>

      {/* Password */}
      <div className="flex flex-col gap-1">
        <label
          htmlFor="signup-password"
          className="text-sm font-medium opacity-90"
        >
          Password
        </label>
        <div className="relative flex items-center">
          <input
            type={showPass ? "text" : "password"}
            id="signup-password"
            placeholder="At least 8 characters"
            className="w-full bg-transparent border-b border-bg20 focus:border-themeColor text-textColor pl-3 pr-16 py-1.5 text-sm focus:outline-none transition-colors"
            {...register("password", {
              onBlur: () => trigger("password"),
              required: "Password is required",
              minLength: { value: 8, message: "Min 8 characters required" },
            })}
          />
          <div className="absolute right-3 flex items-center gap-2">
            <button
              type="button"
              onClick={togglePass}
              className="text-textColor opacity-70 hover:opacity-100 transition-opacity"
            >
              {showPass ? <Eye /> : <EyeSlash />}
            </button>
            <Lock className="text-textColor opacity-60" />
          </div>
        </div>
        {errors.password && (
          <span className="text-xs text-rose-400">
            {errors.password.message}
          </span>
        )}
      </div>

      <button
        type="submit"
        className="w-full py-2.5 mt-3 rounded-xl font-semibold bg-themeColor text-themeMode shadow-md hover:opacity-95 active:scale-95 transition-all cursor-pointer"
      >
        Create Account
      </button>
    </form>
  );
}
