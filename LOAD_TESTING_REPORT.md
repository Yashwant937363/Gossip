# 🚀 Production Load Testing & Performance Engineering Case Study — Gossip

**System Under Test:** Gossip Backend (Express.js + TypeScript + Socket.IO + MongoDB)  
**Deployment Infrastructure:** Render (`gossip-backend-nuqc.onrender.com`) & MongoDB Atlas (`Gossip` cluster) + Localhost Baseline  
**Observability Stack:** Prometheus (`@prometheus-io/client`), Grafana, Grafana Cloud Loki (`pino-loki`), k6 (Docker `grafana/k6`)  
**Author / Candidate:** Yashwant  
**Test Date:** 28–29 November 2026

---

## Executive Summary

This report documents the empirical performance engineering, observability instrumentation, and dual-protocol (HTTP REST + Socket.IO) load-testing campaign conducted on **Gossip**, a real-time chat and AI communication platform.

Unlike stateless CRUD REST APIs, Gossip operates across **two concurrent traffic planes**:
1. **HTTP REST Plane** (`POST /api/auth/getuser`, `POST /api/chat/getFriends`, `GET /api/user/search`, `POST /api/chat/upload`, `/api/ai/*`).
2. **Stateful WebSocket / Socket.IO Plane** (persistent connections, JWT handshake + session setup, `chat:sendmessage` with ACK, `chat:seenmessages`, real-time `alwaysTranslate`, and `settings:*`).

### Key Baseline Achievements (50 Concurrent VUs — Post-Optimization Localhost + Local MongoDB):
- **Reliability:** **100.00% success rate** across **705 HTTP requests** (`457/457` checks), **125 Socket.IO connections**, and **528 WebSocket message ACKs** (**0** server-side application errors).
- **Client Latency (k6):**
  - **HTTP Overall:** Avg = **101.27 ms**, Median ($p50$) = **33.19 ms**, $p90$ = **465.16 ms**, $p95$ = **562.07 ms** (down from `1.93 s` avg / `8.95 s` $p95$ at 20 VUs pre-optimization).
  - **WebSocket Connect (`ws_connecting`):** Avg = **9.46 ms**, Median = **3.37 ms**, $p95$ = **32.88 ms**.
  - **WebSocket Message ACK (`ws_ack_duration_ms`):** Avg = **28.64 ms**, Median = **14.00 ms**, $p95$ = **70.29 ms**.
- **Server Execution (Prometheus):**
  - **`POST /api/chat/getFriends`:** Avg = **30.63 ms**, Median ($p50$) = **23.32 ms**, $p95$ = **88.82 ms**.
  - **`GET /api/chat/getChats`:** Avg = **102.07 ms**, Median ($p50$) = **68.53 ms**, $p95$ = **553.57 ms**.
  - **`GET /api/chat/messages/:friendUid` (65% pagination rate):** Avg = **27.71 ms**, Median ($p50$) = **23.92 ms**, $p95$ = **61.00 ms**.
  - **Socket Handshake & Setup (`socket_handshake_duration_seconds`):** Median ($p50$) = **18.47 ms**, $p95$ = **46.88 ms**, $p99$ = **84.38 ms**.
  - **Socket Events (`chat:sendmessage`):** Median ($p50$) = **16.17 ms**, $p95$ = **56.96 ms**.
  - **Process Health:** CPU = **12.07%**, RSS Memory = **214.36 MB**.

---

## 👥 Engineering Attribution: Candidate vs. AI Collaboration

| Engineering Domain | Candidate's Input (Yashwant) | AI Assistant's Input (Antigravity) |
| :--- | :--- | :--- |
| **External Dependency Isolation** | • Chose **Approach B (Env-Gated In-Process Adapter Swap)** with mocks disabled by default (`MOCK_AI=false`, `MOCK_UPLOAD=false`) so production behavior stays unchanged while load tests avoid Groq/Cloudinary rate limits. | • Implemented `mockGroqChat`, `simulateMockLatency` (±20% jitter), `validateImageUrl` mock bypass, `uploadImage` mock path, and Vitest unit tests (`groq.mock.test.ts`, `cloudinary.service.test.ts`). |
| **Data Modeling & Multi-Tenant Seeding** | • Defined multi-tenant graph scale (**1,500 users**, **5–20 friendships/user**, **40–150 messages/friendship**) and caught frontend email validation regex constraints (`.com` vs `.local`). | • Authored `Gossip_Backend/scripts/seed-loadtest.ts`, seeded **1,500 users**, **11,934 friendships**, and **1,134,211 chat messages**, and exported signed JWTs to `load-tests/users.json`. |
| **Observability & Metrics Design** | • Diagnosed that `socket_connection_duration_seconds` measured session lifetime rather than client readiness; mandated replacing it with **handshake & setup latency** (`socket_handshake_duration_seconds`).<br>• Added **MongoDB command monitoring** (`monitorCommands: true`) and `measureExecutionTime` logs to isolate DB vs. Node.js time.<br>• Fixed Grafana Cloud Loki & Prometheus Docker scrape config issues. | • Implemented `socket_handshake_duration_seconds` in `socket.metrics.ts`, `authSocket.middleware.ts`, and `index.ts`, updated Grafana provisioning, and built `load-tests/prometheus-summary.py`. |
| **Root-Cause Analysis & Optimization** | • Verified MongoDB query planner via `mongosh` `explain("executionStats")` (`12 ms` `SORT_MERGE` + `IXSCAN` on `1.13M` docs), proving the DB index itself wasn't slow.<br>• Executed controlled A/B tests (Render vs. Localhost, Atlas vs. local MongoDB) to isolate `getMore` round-trips, WAN RTT, Mongoose hydration, and `findUserById` overhead.<br>• Approved embedding `uid` in JWT (no legacy session fallback) and mandated moving `resolveUserSettings` out of controllers into a backend service. | • Analyzed `app.log` timings, added `.lean()`, `.batchSize(2000)`, parallel `Promise.all`, and `getFriends`/`getChats`/`getOlderMessages` split + cursor pagination.<br>• Embedded `uid` in `JWTPayload` (`authUser` sets `res.locals.uid`), extracted `resolveUserSettings` into `chat-translation.service.ts`, and refreshed 1,500 JWTs in `load-tests/users.json`. |
| **Parameterized Load Suite** | • Directed a realistic normal-user workload mix covering HTTP hydration, persistent Socket.IO messaging, real-time/batch translation, and **65%** `GET /api/chat/messages/:friendUid` pagination. | • Built `load-tests/gossip-load.js` supporting runtime `-e VUS=<number>`, `-e BASE_URL=...`, proportional stages, and cursor-based `getOlderMessages` pagination. |

---

## 🏗️ Architecture & Infrastructure Topology

```
                       [ Load Generator ]
                 Docker k6 (`grafana/k6`)
            Dual-Protocol: HTTPS/HTTP + Socket.IO (WSS/WS)
                               │
                               ▼
              [ Gossip Backend (Express + Socket.IO) ]
           Render (`gossip-backend-nuqc.onrender.com`) / Localhost
        prom-client (`/metrics`) + pino-loki + Env-Gated Mocks
                               │
          Connection Pool + Compound Indexes (1.13M Chats)
                               ▼
                    [ MongoDB Atlas Cluster ]
           1,500 Users | 11,934 Friendships | 1,134,211 Chats
```

### Component Details:
1. **Application Backend:** Node.js + Express.js + Socket.IO + TypeScript (`Gossip_Backend/`), instrumented with `@prometheus-io/client` (`/metrics`) and Pino (`pino-loki`).
2. **Database:** MongoDB Atlas (`Gossip` database) with **1,134,459** `Chat` documents (`217.56 MB` BSON dataSize, `50.73 MB` compressed storageSize) and compound indexes `{ senderUid: 1, createdAt: 1 }` and `{ receiverUid: 1, createdAt: 1 }`.
3. **Observability Stack:** Local Docker Compose running Prometheus (`:9090`, 5s scrape interval) and Grafana (`:3001`) + Grafana Cloud Loki for live log aggregation, paired with `load-tests/prometheus-summary.py`.
4. **Load Injection:** `grafana/k6` running in Docker (`--network=host` for localhost, HTTPS/WSS for Render).

---

## 📊 Normal User Workload Profile & Empirical Test Results

Each Virtual User (VU) executes a full stateful session:
- **Session Boot (100% once per VU):** `POST /api/auth/getuser` $\rightarrow$ parallel `POST /api/chat/getFriends` + `GET /api/chat/getChats` (bounded initial history + `hasMore`/`nextCursor`) $\rightarrow$ **65%** pagination (`GET /api/chat/messages/:friendUid?before=<nextCursor>`) $\rightarrow$ Socket.IO JWT handshake.
- **Steady-State Loop (every `2.5s` over `20s–25s` open socket session):**
  - `chat:seenmessages`: **100%** upon receiving `chat:receivemessage`
  - `chat:sendmessage` (text): **40%** (triggers inline mock translation for the `20%` of users with `alwaysTranslate: true`)
  - `GET /api/user/search`: **15%**
  - `settings:translate:languageChange`: **5%**
  - `POST /api/ai/translate` (batch of up to 8 messages): **3%**
  - `POST /api/ai/chatbot`: **2%**
  - `POST /api/ai/summarize`: **1%**
  - `POST /api/chat/upload` + `chat:sendmessage` (`image`): **1%**
  - Idle think time (holding socket open + Engine.IO ping/pong): **33%**

### Multi-Environment Baseline Comparison Table:

| Test Run | Environment | HTTP Requests | HTTP Error Rate | HTTP Avg / $p95$ | WS Connect Rate | WS Connect Avg | WS ACK $p50$ / $p95$ | Handshake $p50$ / $p95$ | Server CPU / RSS | Notes |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **10 VUs** | Render (`nuqc`) | 49 | **0.00%** | `3.72s / 15.48s` | **100.00%** (`13/13`) | `1.21s` | `599ms / 3.99s` | `1.75s / 4.68s` | `0.72% / 128.9 MB` | Initial smoke test; identified `getFriends` I/O wait. |
| **20 VUs** | Render (`nuqc`) | 139 | **0.00%** | `3.15s / 10.52s` | **100.00%** (`36/36`) | `2.28s` | `1.00s / 4.07s` | `1.25s / 4.44s` | `8.54% / 118.7 MB` | `getFriends` avg `5,803ms`; CPU low (`8.54%`). |
| **20 VUs (Pre-Opt)** | Localhost (`:5000`) | 178 | `3.93%` (`7/178`) | `1.93s / 8.95s` | **100.00%** (`46/46`) | `55.53ms` | `329ms / 1.26s` | `480ms / 2.26s` | `15.86% / 178.5 MB` | Mocks were off (`6` live AI errors; Cloudinary `2.17s`). |
| **20 VUs (Post-Opt, Atlas)** | Localhost (`:5000`) | 179 | **0.00%** (`0/179`) | `1.01s / 4.47s` | **100.00%** (`46/46`) | `7.85ms` | `262ms / 1.29s` | `270.8ms / 2.31s` | `12.87% / 191.1 MB` | Mocks active (`500ms`), `.lean()`, `.batchSize(2000)`, parallel queries. |
| **20 VUs (Local DB + UID JWT)** | Localhost (`:5000`) | 246 | **0.00%** (`0/246`) | `112.97ms / 555.35ms` | **100.00%** (`50/50`) | `8.77ms` | `22ms / 168ms` | `22.10ms / 75.00ms` | `5.09% / 193.4 MB` | Local MongoDB + `getFriends`/`getChats` split + `uid` in JWT. |
| **50 VUs (Local DB + UID JWT)** | Localhost (`:5000`) | 637 | **0.00%** (`0/637`) | `123.61ms / 565.01ms` | **100.00%** (`125/125`) | `16.86ms` | `20ms / 156.79ms` | `23.02ms / 81.25ms` | `10.73% / 209.0 MB` | `getFriends` `38.86ms` $p50$, `getChats` `82.37ms` $p50$. |
| **50 VUs (Local DB + Pagination 65%)** ⭐ | Localhost (`:5000`) | **705** | **0.00%** (`0/705`) | **`101.27ms / 562.07ms`** | **100.00%** (`125/125`) | **`9.46ms`** | **`14ms / 70.29ms`** | **`18.47ms / 46.88ms`** | **`12.07% / 214.4 MB`** | **Includes `GET /api/chat/messages/:friendUid` (65% rate, `23.92ms` $p50$ / `61.00ms` $p95$).** |

---

## 🔬 Deep-Dive: Root-Cause Analysis of `getFriends` Latency

When `POST /api/chat/getFriends` took **2.1s–6.1s** on localhost despite `CPU = 8–15%`, we instrumented Mongoose with `monitorCommands: true` and ran `explain("executionStats")` in `mongosh`:

1. **MongoDB Index Planner Was Already Fast (`12 ms`):**
   - `db.chats.find({ $or: [{ senderUid: "L0017" }, { receiverUid: "L0017" }] }).sort({ createdAt: 1 })` used `SORT_MERGE` over `senderUid_1_createdAt_1` and `receiverUid_1_createdAt_1` (`1,994` keys/docs examined in **`12 ms`** server-side).
2. **Where the 2.09s – 6.11s Actually Went (`app.log` trace):**
   - **Multiple `getMore` Cursor Round-Trips:** MongoDB's default `find` batch size (`101` docs) forced `1` initial `find` (`270 ms`) + `2` sequential `getMore` calls (`706 ms + 241 ms`) over WAN to Atlas to fetch `1,994` docs (`369.5 KB`).
   - **Mongoose Document Hydration:** Constructing `1,994` full Mongoose documents added **`~307 ms`** of Node.js CPU time per request.
   - **Sequential Queries + WAN RTT:** `findUserById` $\rightarrow$ `getFriendsUids` $\rightarrow$ `findUsersByUids` $\rightarrow$ `getUserChatHistory` ran sequentially across `~110–400 ms` WAN round-trips to Atlas.

---

## 🛠️ Optimizations Implemented & Engineering Solutions

1. **Env-Gated External Service Mocks (`MOCK_AI` & `MOCK_UPLOAD`):**
   - Built in-process mock adapters in `groq.service.ts`, `validate-image-url.ts`, and `cloudinary.service.ts` with configurable jittered latency (`simulateMockLatency`), keeping Zod parsing, Multer, `sharp`, and MongoDB writes 100% active.
2. **Socket Handshake Latency Instrumentation (`socket_handshake_duration_seconds`):**
   - Replaced session lifetime (`socket_connection_duration_seconds`) with true handshake + `setupUserSession` readiness latency across `authSocket.middleware.ts`, `index.ts`, `socket.metrics.ts`, and Grafana.
3. **Eliminated `getMore` Round-Trips & Hydration Overhead:**
   - Added `.lean()` and `.batchSize(2000)` to `getUserChatHistory`, cutting hydration from `~307 ms` to `47–79 ms` and reducing cursor fetches from **3 round-trips to 1**.
4. **Query Parallelization:**
   - Parallelized `findUsersByUids` + `getUserChatHistory` in `chat.controller.ts` (`Promise.all`), and parallelized `markDeliveredMessages` + `getFriendUids` in `user.socket.ts` (cutting socket handshake `p50` from **480.00 ms** to **270.83 ms**).
5. **Auto-Translation Persistence & Graceful Fallback:**
   - Re-enabled `alwaysTranslate` history translation in `getChats` / `getOlderMessages` (`chat-translation.service.ts`) with `saveMessageTranslations` (`bulkWrite`) and a `try/catch` fallback so users always receive their chat history.
6. **Endpoint Split & Cursor-Based Chat Pagination:**
   - Split friend-list hydration (`POST /api/chat/getFriends`) from chat history (`GET /api/chat/getChats` returning bounded recent messages + `hasMore`/`nextCursor`) and added `GET /api/chat/messages/:friendUid` for lazy-loaded cursor pagination (`23.92 ms` $p50$ / `61.00 ms` $p95$ at 50 VUs).
7. **`uid` in JWT & In-Memory Settings Resolution (`resolveUserSettings`):**
   - Embedded `uid` in `JWTPayload` (`authUser` sets `res.locals.uid`), eliminating redundant `findUserById` queries in `getFriends` and `handleTranslate`, and added `resolveUserSettings` in `services/chat-translation.service.ts` to read active user settings from `UsersStore` in RAM before falling back to MongoDB.

---

## 💡 Next Steps & Production Recommendations

1. **Sync Indexes in `chat.model.ts` & Clean Legacy Indexes:**
   - Mirror `senderUid_1_createdAt_1` and `receiverUid_1_createdAt_1` in `Gossip_Backend/models/chat.model.ts`, drop the 2 orphaned legacy indexes (`Sender_ID_1`, `Receiver_ID_1` — **51.21 MB**), and add a partial index `{ receiverUid: 1 }` (`partialFilterExpression: { seen: null }`) for `markDeliveredMessages`.
2. **Continue Capacity Ramp (100 $\rightarrow$ 200+ VUs) & Deploy to Render:**
   - Run progressive k6 stages (`-e VUS=100`, `200`, etc.) locally and deploy the endpoint split, pagination, and `uid`-in-JWT optimizations to Render to measure production saturation.
