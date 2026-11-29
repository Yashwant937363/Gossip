# AGENTS.md — Gossip Monorepo Guide

This file gives AI coding agents a complete map of the **Gossip** repository, its commands, conventions, and what lives inside each file.

---

## 1. Monorepo Overview

**Gossip** is an npm workspaces monorepo (`package.json` at root) consisting of three workspaces:

- `Gossip_App/` — React 18 + Vite + TypeScript frontend (Redux Toolkit, Tailwind CSS, Socket.io client, Agora RTC, Three.js / React Three Fiber).
- `Gossip_Backend/` — Node.js (ESM) + Express + TypeScript backend (Socket.io, MongoDB/Mongoose, Groq SDK, Cloudinary, Pino, Prometheus).
- `packages/shared/` (`@gossip/shared`) — Single source of truth for shared TypeScript types and Zod validation schemas.

All three workspaces use `"type": "module"` (ESM).

---

## 2. Essential Commands

### Root (`./`)
- `npm run install:frontend` — Install `Gossip_App` and `@gossip/shared` dependencies.
- `npm run install:backend` — Install `Gossip_Backend` and `@gossip/shared` dependencies.
- `npm run build:frontend` — Run `tsc && vite build` in `Gossip_App/`.
- `npm run build:backend` — Run `tsup` in `Gossip_Backend/` (bundles into `Gossip_Backend/dist/index.js` with `@gossip/shared` inlined).
- `npm run start:backend` — Run `node dist/index.js` in `Gossip_Backend/`.
- `npm run dev:both` — Start frontend and backend dev servers concurrently.

### Backend (`Gossip_Backend/`)
- `npm run dev` — Start hot-reloading dev server (`tsx watch index.ts`).
- `npm run typecheck` — Type-check without emitting (`tsc --noEmit`).
- `npm run build` — Bundle with `tsup`.
- `npx vitest run` — Run all Vitest unit tests once (non-watch; `npm test` runs `vitest` in watch mode).

### Frontend (`Gossip_App/`)
- `npm run dev` — Start Vite dev server (`vite --host`).
- `npm run build` — Type-check and build production bundle (`tsc && vite build`).
- `npm run lint` — Run ESLint with `--max-warnings 0`.

---

## 3. Architecture & Coding Conventions

- **Shared Contracts**: Put shared request/response types, socket event payloads, and Zod schemas in `packages/shared/src/` and import them from `@gossip/shared`. Never duplicate shared types across frontend and backend.
- **Backend Layering**:
  - `routes/` → `middlewares/` → `controllers/` → `services/` & `repository/` → `models/`.
  - HTTP validation uses `validateBody(schema)` with Zod schemas; errors throw `AppError` subclasses (`errors/`) and flow to `handlers/globalErrorHandler.ts`.
  - Socket handlers use `onSocketEvent` (`utils/on-socket-event.ts`) and `safeSocketHandler` (`utils/socket-error-handler.ts`) for standardized error handling and metrics.
  - Logging uses `logger` from `config/logger.ts` (Pino), not `console.log`.
- **Verification**:
  - After backend edits, run `npm run typecheck` and `npx vitest run` in `Gossip_Backend/`.
  - After frontend edits, run `npm run lint` and `npm run build` in `Gossip_App/`.
- **Guardrails**:
  - Never read, print, or commit `.env` files or secrets (`MONGODB_URI`, `JWT_SECRET`, `GROQ_API_KEY`, `CLOUDINARY_*`, `EMAIL_PASS`).
  - Do not manually edit generated `dist/` directories.
  - Update `APIs.md` when changing REST endpoints or socket contracts.

---

## 4. File-by-File Reference

### Root (`/`)
- `package.json` — npm workspace configuration (`Gossip_App`, `Gossip_Backend`, `packages/*`) and root orchestration scripts.
- `README.md` — Monorepo architecture, local setup, environment variable examples, and Render deployment guide.
- `APIs.md` — REST API and Socket.io event documentation.
- `LOAD_TESTING_REPORT.md` — Production load testing, observability, and performance engineering case study.

### Load Testing (`load-tests/`)
- `load-tests/gossip-load.js` — Parameterized k6 dual-protocol (HTTP + Socket.IO) load test suite controlled at runtime via `-e VUS=<number>`, `-e BASE_URL=...`.
- `load-tests/prometheus-summary.py` — Python telemetry aggregator querying Prometheus for server-side HTTP, Socket.IO handshake, event, CPU, memory, and error metrics.
- `load-tests/users.json` — Gitignored generated credentials, signed JWTs, and friend lists for seeded load-test users.

---

### Shared Package (`packages/shared/src/`)
- `index.ts` — Barrel export re-exporting all schemas and types from `./schemas/*` and `./types/*`.
- `schemas/auth.schema.ts` — Zod schemas and inferred types for `signupReqSchema`, `signupResponseSchema`, `signinReqSchema`, `signinResponseSchema`.
- `schemas/groq.schema.ts` — Zod schemas and types for AI outputs: `imageAnalysisSchema`, `translatedMessageItemSchema`, `translateMessagesResponseSchema`, `bulletSummarySchema`, `paragraphSummarySchema`.
- `schemas/settings.schema.ts` — Zod schemas and types for `SUMMARIZATION_FORMATS`, `summarizationSettingsSchema`, `translationSettingsSchema`, `userSettingsSchema`.
- `schemas/user.schema.ts` — `baseUserSchema`, `publicUserSchema` (`IPublicUser`), `userPreviewSchema` (`UserPreview`, `SearchUserItem`).
- `types/chat.types.ts` — Chat domain types: `ITranslatedChat`, `SeenChat`, `MessageFormat`, `IChat`, `Friend`, `GetFriendsAndChatsResponse`.
- `types/error.types.ts` — `APIError` interface for standardized HTTP error responses.
- `types/friend-request.types.ts` — `FriendRequestStatus` enum, `IFriendRequest`, `SearchUsersResponse`.
- `types/groq.types.ts` — AI service types: `ToneValues`/`Tone`, `ChatMessage`, `AnalyzeImageInput`, `ChatbotResult`, `ChatbotInput`, `MessageToTranslate`, `TranslateMessagesInput`.
- `types/socket.types.ts` — Socket.io event name enums/types (`ClientToServerEventsTypes`, `ServertoClientEvents`), `SocketResponse` helpers (`socketSuccess`, `socketError`), `UserSession`, and payload interfaces (`SendMessagePayload`, `SeenMessagesPayload`, etc.).

---

### Backend (`Gossip_Backend/`)

#### Entry & Build
- `index.ts` — HTTP + Socket.io server bootstrap, DB connection, `io.use(authSocket)` auth middleware, and socket connection/disconnect lifecycle.
- `app.ts` — Express app setup: CORS, JSON parsing, `metricsMiddleware`, `/metrics` endpoint, route mounting (`/api/auth`, `/api/user`, `/api/chat`, `/api/ai`), and `globalErrorHandler`.
- `package.json` — Backend dependencies and scripts (`dev`, `build`, `typecheck`, `test`, `start`).
- `tsconfig.json` — TypeScript compiler configuration for backend.
- `tsup.config.ts` — `tsup` bundler config (inlines `@gossip/shared` into `dist/index.js`).
- `README.md` — Backend-specific notes.

#### `config/`
- `env.ts` — Typed environment variable loader (`env`), including load-test mock flags (`mockAi`, `mockAiLatencyMs`, `mockUpload`, `mockUploadLatencyMs`).
- `database.ts` — `connectDatabase(conStr)` / `disconnectDatabase()` Mongoose connection helpers with MongoDB `commandSucceeded` duration logging.
- `logger.ts` — Pino `logger` instance configuration.
- `groq.ts` — Groq SDK client initialization and `GROQ_MODELS` constants.
- `cloudinary.ts` — Cloudinary SDK configuration.
- `mailer.ts` — Nodemailer `transporter` configuration for OTP emails.

#### `routes/`
- `auth.routes.ts` — `/getuser`, `/signup`, `/signin`, `/send-email-otp`.
- `user.routes.ts` — `/search`, `/requests` (protected by `authUser`).
- `chat.routes.ts` — `/getFriends`, `/upload` (with Multer `upload.single("image")`).
- `ai.routes.ts` — `/chatbot`, `/analyze-image`, `/translate`, `/summarize` (protected by `authUser`).

#### `controllers/`
- `auth.controller.ts` — `getUser`, `signupUser`, `signinUser`, `sendEmailOtpController`.
- `user.controller.ts` — `searchUsers`, `getPendingFriendRequests`.
- `chat.controller.ts` — `getFriendsandChats` (with parallel DB queries & auto-translation), `uploadChatImage` (+ `chat.controller.test.ts`).
- `ai.controller.ts` — `handleChatbot`, `handleImageAnalyze`, `handleTranslate`, `handleSummarize`.

#### `models/`
- `user.model.ts` — Mongoose `User` model (`IUserDocument`).
- `chat.model.ts` — Mongoose `Chat` model (`ChatType`).
- `friend.model.ts` — Mongoose `Friend` model (`IFriend`).
- `friend-request.model.ts` — Mongoose `FriendRequest` model.

#### `repository/`
- `user.repository.ts` — User queries and mutations (`findUserById`, `findUserByEmail`, `findUserByUid`, `findUsersByUids`, `createUser`, `searchUsers`, `updateTranslationLanguage`).
- `chat.repository.ts` — Chat persistence (`createChatMessage`, `markMessagesAsSeen`, `markDeliveredMessages`, `getUserChatHistory`, `saveMessageTranslations`).
- `friend.repository.ts` — Friendship persistence (`addFriend`, `isFriend`, `getFriendUids`, `removeFriend`).
- `friend-request.repository.ts` — Friend request queries/updates (`findFriendRequestBetween`, `createFriendRequest`, `updateFriendRequestStatus`, `getPendingRequestsForUser`).

#### `services/`
- `groq.service.ts` — Groq LLM integration (`executeGroqChat`, `mockGroqChat`, `analyzeImage`, `generateChatbotReply`, `translateMessages`, `summarizeConversation`) (+ `groq.mock.test.ts`).
- `image.service.ts` — `processAndUploadImage` (Sharp processing + Cloudinary upload).
- `cloudinary.service.ts` — `uploadImage` wrapper around Cloudinary SDK (+ `cloudinary.service.test.ts`).
- `bcrypt.service.ts` — `getHash`, `compareHash` password hashing helpers (+ `bcrypt.service.test.ts`).
- `jwt.service.ts` — `generateToken`, `verifyToken` JWT helpers (+ `jwt.service.test.ts`).
- `email.service.ts` — `generateEmailOtp`, `sendEmailOtp` (+ `email.service.test.ts`).

#### `prompts/`
- `chatbot.prompt.ts` — `human_behavior_message` and `tone_templates` for AI chatbot personas.
- `analyze-image.prompt.ts` — `ANALYZE_IMAGE_SYSTEM_PROMPT` for vision analysis.
- `translate-chat.prompt.ts` — `TRANSLATE_CHAT_SYSTEM_PROMPT` for batch message translation.
- `summarization.prompt.ts` — System and format prompts (`output_bullet_points`, `output_paragraph`, `output_structured`) for conversation summaries.

#### `sockets/` & `store/`
- `sockets/user.socket.ts` — `setupUserSession`, `registerUserHandlers`, presence/online status, and friend request socket events.
- `sockets/chat.socket.ts` — `registerChatHandlers` for real-time messaging, delivery, and read receipts.
- `sockets/call.socket.ts` — `registerCallHandlers` for WebRTC/Agora video call signaling.
- `sockets/settings.socket.ts` — `registerSettingsHandlers` for user AI/translation/summarization settings updates.
- `store/sessionStore.ts` — `UserStore` / `ServerUserStore` (`userStore`) tracking active socket sessions in memory.

#### `middlewares/`
- `authUser.middleware.ts` — Express JWT authentication middleware (+ `authUser.middleware.test.ts`).
- `authSocket.middleware.ts` — Socket.io JWT authentication middleware (`authSocket`) (+ `authSocket.middleware.test.ts`).
- `validateBody.middleware.ts` — `validateBody(schema)` Zod request body validator (+ `validateBody.middleware.test.ts`).
- `upload.middleware.ts` — Multer file upload middleware.
- `metrics.middleware.ts` — `metricsMiddleware` for HTTP Prometheus instrumentation (+ `metrics.middleware.test.ts`).

#### `errors/` & `handlers/`
- `errors/appError.ts` — Base `AppError` class with HTTP status code and operational flag.
- `errors/chat.error.ts` — Chat-specific errors (`EmptyMessageError`).
- `errors/friend-request.error.ts` — Friend request errors (`InvalidUidError`, `AlreadyFriendsError`, `FriendRequestAlreadySentError`, `IncomingFriendRequestExistsError`, `FriendRequestNotFoundError`, `InvalidRequestRecipientError`).
- `errors/index.ts` — Barrel export + auth/general errors (`UserNotFoundError`, `InvalidCredentialsError`, `EmailAlreadyExistsError`, `ValidationError`, `ImageProcessingError`, `SendEmailOtpError`).
- `handlers/globalErrorHandler.ts` — Express `globalErrorHandler` formatting `AppError` and unexpected errors.

#### `metrics/` & `monitoring/`
- `metrics/index.ts` — Re-exports registry, HTTP metrics, and socket metrics.
- `metrics/registry.ts` — Prometheus `register`, `appErrorsTotal`, `appOperationsTotal`, `recordAppError`.
- `metrics/http.metrics.ts` — HTTP & AI request counters, gauges, histograms, and `recordHttpRequest`.
- `metrics/socket.metrics.ts` — Socket connection and event counters, gauges, and histograms (+ `socket-connection.metrics.test.ts`, `socket-event.metrics.test.ts`).
- `monitoring/prometheus.yml` — Prometheus scrape configuration.
- `monitoring/docker-compose.yml` — Docker Compose stack for Prometheus + Grafana.
- `monitoring/PROMETHEUS_MONITORING.md` — Guide for running and viewing monitoring metrics.
- `monitoring/grafana/provisioning/datasources/prometheus.yml` — Pre-provisioned Prometheus and Grafana Cloud Loki datasources.
- `monitoring/grafana/provisioning/dashboards/gossip_monitoring.json` — Grafana dashboard for HTTP, AI, Socket.IO handshake/events, system health, and Loki logs.

#### `scripts/`, `types/`, `utils/`, & `tests/`
- `scripts/seed-loadtest.ts` — Multi-tenant load-test database seeder (users, friendships, historical chats, and `load-tests/users.json` JWT export).
- `types/auth.types.ts` — `JWTPayload` interface.
- `types/metrics.types.ts` — `HttpRouteType`, `HttpErrorType`, `AppErrorSource`, `AppErrorSeverity`.
- `types/socket.types.ts` — `SocketData`, `InterServerEvents`, `ClientHandler`, `TypedServer`, `TypedSocket`.
- `utils/mock-delay.ts` — `simulateMockLatency(baseMs)` jittered async delay helper for load-test mocks.
- `utils/on-socket-event.ts` — `onSocketEvent` wrapper combining Zod/handler execution, error handling, and socket metrics.
- `utils/socket-error-handler.ts` — `handleSocketError` and `safeSocketHandler`.
- `utils/safe-parse-json.ts` — `safeParseJson` resilient JSON parser for LLM responses.
- `utils/validate-image-url.ts` — `validateImageUrl` SSRF/URL safety check before image analysis (skips external `HEAD` fetch when `MOCK_AI=true`).
- `tests/cloudinaryTesting.js`, `tests/firebaseTesting.js` — Standalone manual integration test scripts (not part of Vitest suite).

---

### Frontend (`Gossip_App/src/`)

#### Entry, API, Socket, & Utilities
- `main.tsx` — React root mount, Redux `<Provider>`, and router setup.
- `App.tsx` — Top-level routes, theme initialization, and global Socket.io listeners (presence, chat, calls, notifications).
- `index.css` — Tailwind CSS entry and global styles.
- `vite-env.d.ts` — Vite client/env TypeScript declarations.
- `types/index.ts` — Frontend-only types (`AIChatMessage`).
- `api/client.ts` — Axios `api` instance, `getAuthToken`, and REST helpers (`apiSignUp`, `apiSignIn`, `apiGetUser`, `apiSendEmailOtp`, `apiUploadImage`, `apiGetFriends`).
- `api/api-error.ts` — `getApiErrorMessage` error extractor for Axios/API responses.
- `socket/main.ts` — Typed Socket.io client (`socket`), `connectSocket`, `disconnectSocket`, `sendChatRequest`, `requestAnswer`, `sendMessage`, `seenMessages`.
- `socket/call.ts` — Video call socket emitters (`sendOutgoingVideoCall`, `socketCancelVideoCall`, `videoCallRingingReceiverSide`, `sendVideoCallAnswer`).
- `service/PeerService.ts` — WebRTC `PeerService` singleton for peer connection/offer/answer handling.
- `utils/notify.ts` — `injectNotificationDispatch` and `notify` helper to trigger toast notifications from outside React components.

#### Redux Store (`store/`)
- `store/store.ts` — Redux `store` configuration, `RootState`, and `AppDispatch`.
- `store/slices/UserSlice.ts` — `UserState`, async thunks (`signUpUser`, `signInUser`, `getUser`, `fetchFriendRequests`), and user/request reducers.
- `store/slices/ChatSlice.ts` — `ChatState`, `fetchFriends` thunk, active chat, and message/translation state.
- `store/slices/CallSlice.ts` — `CallState` (`initializeVideoCall`, `cancelVideoCall`, `setChannel`, `setCallType`).
- `store/slices/AIChatBotSlice.ts` — `AIChatBotState` (`addMessage`, `changeTone`, `clearMessages`).
- `store/slices/NotificationSlice.ts` — `NotificationState` (`addNotification`, `removeNotification`, `clearNotifications`).
- `store/slices/ThemeSlice.ts` — `ThemeState`, `ColorScheme`, `ColorStyleItem` (`setThemeMode`, `setThemeColor`, `setColors`).
- `store/slices/UISlice.ts` — `UIState` for sidebar/drawer/modal toggles.

#### UI Components (`Components/`)
- `About/About.tsx` — About page.
- `Account/Account.tsx`, `Account/ConnectedNodesBackground.tsx`, `Account/SignIn/SignIn.tsx`, `Account/SignUp/SignUp.tsx` — Authentication container, 3D/canvas background, sign-in form, and OTP-verified sign-up flow.
- `Buttons/GoBackButton/GoBackButton.tsx` — Reusable back navigation button.
- `Chat/Chat.tsx` — Main authenticated chat layout.
- `Chat/HomeLoader/HomeLoader.tsx` — Loading screen while initializing chat/user state.
- `Chat/Call/Call.tsx`, `Chat/Call/VideoCall.tsx`, `Chat/Call/IncomingCall.tsx`, `Chat/Call/Basics.tsx` — Agora RTC / WebRTC call UI, incoming call prompt, and call controls.
- `Chat/ChatWindow/ChatWindow.tsx`, `ChatContainer.tsx`, `ChatDate.tsx`, `MessageBar.tsx`, `SendChat/SendChat.tsx`, `ReceiveChat/Received.tsx` — Active conversation view, date grouping, message input, sent/received bubbles, and AI translation/summarization actions.
- `Chat/ChatWindow/ImageViewer/ImageViewer.tsx`, `ImageAnalysis.tsx` — Fullscreen image preview modal with AI image analysis drawer.
- `Chat/ImageEditor/ImageEditor.tsx`, `ImageEditor.css` — Syncfusion image editor integration for editing images before sending.
- `Chat/Sidebar/SideBar.tsx`, `SideProfile.tsx`, `ListItem.tsx`, `SeachPeople/SeachPeople.tsx`, `SeachItem.tsx`, `RequestItem.tsx` — Friend list sidebar, user profile header, user search, and friend request management.
- `ChatBot/ChatBot.tsx` — Standalone AI chatbot interface with selectable tone.
- `Home/Home.tsx`, `Home/HeroBackground.tsx`, `Home/WavingLine.tsx` — Landing page and animated Three.js/SVG hero visuals.
- `Hooks/useToggle.ts` — Reusable boolean toggle hook.
- `Navbar/navbar.tsx` — Top navigation bar.
- `NotFound/NotFound.tsx` — 404 fallback page.
- `Notifications/index.ts`, `NotificationContainer.tsx`, `NotificationCard.tsx` — Toast notification container and card UI.
- `Settings/Settings.tsx`, `SettingsSidebar/SettingsSidebar.tsx`, `Profile/Profile.tsx`, `Themes/Themes.tsx`, `AISettings/AISettings.tsx` — User settings layout, profile view, theme customizer, and AI translation/summarization preferences.
