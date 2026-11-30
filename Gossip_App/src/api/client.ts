import axios from "axios";
import Cookies from "js-cookie";
import {
  AnalyzeImageInput,
  ChatbotInput,
  ChatbotResult,
  GetChatsResponse,
  GetFriendsResponse,
  GetOlderChatsResponse,
  GetUserResponse,
  ImageAnalysisResult,
  SearchUserItem,
  SearchUsersResponse,
  SendEmailOtpResponse,
  SigninReq,
  SigninResponse,
  SignupResponse,
  SummarizationInput,
  SummarizationResult,
  TranslateMessagesInput,
  TranslateMessagesResult,
  UploadChatImageResponse,
  VerifyEmailOtpResponse,
} from "@gossip/shared";

const SERVER_URL =
  import.meta.env.VITE_API_SERVER_URL || "http://localhost:5000";

export const getAuthToken = (): string => {
  return Cookies.get("authtoken") || "";
};

export const api = axios.create({
  baseURL: SERVER_URL,
});

api.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Auth APIs
export const apiSignUp = async (formData: FormData, sessionId: string) => {
  const response = await api.post<SignupResponse>(
    "/api/auth/signup",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
        Authorization: `Bearer ${sessionId}`,
      },
    },
  );
  return response.data;
};

export const apiSignIn = async (signInData: SigninReq) => {
  const response = await api.post<SigninResponse>(
    "/api/auth/signin",
    signInData,
  );
  return response.data;
};

export const apiGetUser = async (token?: string) => {
  const authToken = token || getAuthToken();
  const response = await api.post<GetUserResponse>(
    "/api/auth/getuser",
    {},
    {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    },
  );
  return response.data;
};

export const apiSendEmailOtp = async (
  email: string,
): Promise<SendEmailOtpResponse> => {
  const response = await api.post<SendEmailOtpResponse>(
    "/api/auth/send-email-otp",
    { email },
  );
  return response.data;
};

export const apiVerifyEmailOtp = async (
  email: string,
  otp: string,
): Promise<VerifyEmailOtpResponse> => {
  const response = await api.post<VerifyEmailOtpResponse>(
    "/api/auth/verify-email-otp",
    { email, otp },
  );
  return response.data;
};

// Chat APIs
export const apiUploadImage = async (file: File | Blob) => {
  const formData = new FormData();
  formData.append("image", file);
  const response = await api.post<UploadChatImageResponse>(
    "/api/chat/upload",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response.data;
};

function requireAuthToken(token?: string): string {
  const authToken = (token ?? getAuthToken()).trim();
  if (!authToken) {
    throw new Error("Authentication token is missing");
  }
  return authToken;
}

export const apiGetFriends = async (
  token?: string,
): Promise<GetFriendsResponse> => {
  const authToken = requireAuthToken(token);
  const response = await api.post<GetFriendsResponse>(
    "/api/chat/getFriends",
    {},
    {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    },
  );
  return response.data;
};

export const apiGetChats = async (
  token?: string,
): Promise<GetChatsResponse> => {
  const authToken = requireAuthToken(token);
  const response = await api.get<GetChatsResponse>("/api/chat/getChats", {
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
  });
  return response.data;
};

export const apiGetOlderMessages = async (
  friendUid: string,
  before?: string,
  limit = 20,
  token?: string,
): Promise<GetOlderChatsResponse> => {
  const authToken = requireAuthToken(token);
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set("before", before);

  const response = await api.get<GetOlderChatsResponse>(
    `/api/chat/messages/${encodeURIComponent(friendUid)}?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    },
  );
  return response.data;
};

export const apiGetFriendRequests = async (token?: string) => {
  const authToken = token || getAuthToken();
  const response = await api.get<{ requests: SearchUserItem[] }>(
    "/api/user/requests",
    {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    },
  );
  return response.data;
};

// User APIs
export const apiSearchUsers = async (query: string) => {
  const response = await api.get<SearchUsersResponse>(
    `/api/user/search?q=${encodeURIComponent(query)}`,
  );
  return response.data;
};

// AI APIs
export const apiChatbot = async (data: ChatbotInput) => {
  const response = await api.post<ChatbotResult>("/api/ai/chatbot", data);
  return response.data;
};

export const apiAnalyzeImage = async (data: AnalyzeImageInput) => {
  const response = await api.post<ImageAnalysisResult>(
    "/api/ai/analyze-image",
    data,
  );
  return response.data;
};

export const apiTranslate = async (data: TranslateMessagesInput) => {
  const response = await api.post<TranslateMessagesResult>(
    "/api/ai/translate",
    data,
  );
  return response.data;
};

export const apiSummarize = async (data: SummarizationInput) => {
  const response = await api.post<SummarizationResult>(
    "/api/ai/summarize",
    data,
  );
  return response.data;
};
