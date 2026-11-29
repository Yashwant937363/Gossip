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

### Key Baseline Achievements (20 Concurrent VUs — Post-Optimization Localhost):
- **Reliability:** **100.00% success rate** across **179 HTTP requests**, **46 Socket.IO connections**, and **180 WebSocket message ACKs** (**0** server-side application errors).
- **Client Latency (k6):**
  - **HTTP Overall:** Avg = **1.01 s**, Median ($p50$) = **467.14 ms**, $p95$ = **4.47 s** (down from `1.93 s` avg / `8.95 s` $p95$ pre-optimization).
  - **WebSocket Connect (`ws_connecting`):** Avg = **7.85 ms**, Median = **1.95 ms**, $p95$ = **23.79 ms**.
  - **WebSocket Message ACK (`ws_ack_duration_ms`):** Avg = **447.36 ms**, Median = **262 ms**, $p95$ = **1.29 s**.
- **Server Execution (Prometheus):**
  - **Socket Handshake & Setup (`socket_handshake_duration_seconds`):** Median ($p50$) = **270.83 ms** (nearly **2x faster** than `480.00 ms` pre-optimization).
  - **Socket Events (`chat:sendmessage`):** Median ($p50$) = **288.83 ms**, $p95$ = **1,914.53 ms**.
  - **Process Health:** Peak CPU = **12.87%**, RSS Memory = **191.13 MB**.

---

## 👥 Engineering Attribution: Candidate vs. AI Collaboration

| Engineering Domain | Candidate's Input (Yashwant) | AI Assistant's Input (Antigravity) |
| :--- | :--- | :--- |
| **External Dependency Isolation** | • Chose **Approach B (Env-Gated In-Process Adapter Swap)** with mocks disabled by default (`MOCK_AI=false`, `MOCK_UPLOAD=false`) so production behavior stays unchanged while load tests avoid Groq/Cloudinary rate limits. | • Implemented `mockGroqChat`, `simulateMockLatency` (±20% jitter), `validateImageUrl` mock bypass, `uploadImage` mock path, and Vitest unit tests (`groq.mock.test.ts`, `cloudinary.service.test.ts`). |
| **Data Modeling & Multi-Tenant Seeding** | • Defined multi-tenant graph scale (**1,500 users**, **5–20 friendships/user**, **40–150 messages/friendship**) and caught frontend email validation regex constraints (`.com` vs `.local`). | • Authored `Gossip_Backend/scripts/seed-loadtest.ts`, seeded **1,500 users**, **11,934 friendships**, and **1,134,211 chat messages**, and exported signed JWTs to `load-tests/users.json`. |
| **Observability & Metrics Design** | • Diagnosed that `socket_connection_duration_seconds` measured session lifetime rather than client readiness; mandated replacing it with **handshake & setup latency** (`socket_handshake_duration_seconds`).<br>• Added **MongoDB command monitoring** (`monitorCommands: true`) and `measureExecutionTime` logs to isolate DB vs. Node.js time.<br>• Fixed Grafana Cloud Loki & Prometheus Docker scrape config issues. | • Implemented `socket_handshake_duration_seconds` in `socket.metrics.ts`, `authSocket.middleware.ts`, and `index.ts`, updated Grafana provisioning, and built `load-tests/prometheus-summary.py`. |
| **Root-Cause Analysis & Optimization** | • Verified MongoDB query planner via `mongosh` `explain("executionStats")` (`12 ms` `SORT_MERGE` + `IXSCAN` on `1.13M` docs), proving the DB index itself wasn't slow.<br>• Executed controlled A/B tests (Render vs. Localhost, network switch, single-step changes) to isolate `getMore` round-trips, WAN RTT, and Mongoose hydration. | • Analyzed `app.log` timings, identified `getMore` cursor batching + Mongoose hydration + sequential `Promise` waits, and implemented parallel `markDeliveredPromise` in `user.socket.ts` + auto-translation persistence in `chat.controller.ts`. |
| **Parameterized Load Suite** | • Directed a realistic normal-user workload mix covering both HTTP hydration and persistent Socket.IO messaging + real-time/batch translation. | • Built `load-tests/gossip-load.js` supporting runtime `-e VUS=<number>`, `-e BASE_URL=...`, and proportional stages. |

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
- **Session Boot (100% once per VU):** `POST /api/auth/getuser` $\rightarrow$ Socket.IO JWT handshake $\rightarrow$ `POST /api/chat/getFriends` (hydrates friends + full chat history + auto-translation if `alwaysTranslate: true`).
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
| **20 VUs (Post-Opt)** ⭐ | Localhost (`:5000`) | **179** | **0.00%** (`0/179`) | **`1.01s / 4.47s`** | **100.00%** (`46/46`) | **`7.85ms`** | **`262ms / 1.29s`** | **`270.8ms / 2.31s`** | **`12.87% / 191.1 MB`** | **Mocks active (`500ms`), `.lean()`, `.batchSize(2000)`, parallel queries.** |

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
   - Re-enabled `alwaysTranslate` history translation in `getFriendsandChats` with `saveMessageTranslations` (`bulkWrite`) and a `try/catch` fallback so users always receive their friends/chats response.

---

## 💡 Next Steps & Production Recommendations

1. **Sync Indexes in `chat.model.ts` & Clean Legacy Indexes:**
   - Mirror `senderUid_1_createdAt_1` and `receiverUid_1_createdAt_1` in `Gossip_Backend/models/chat.model.ts`, drop the 2 orphaned legacy indexes (`Sender_ID_1`, `Receiver_ID_1` — **51.21 MB**), and add a partial index `{ receiverUid: 1 }` (`partialFilterExpression: { seen: null }`) for `markDeliveredMessages`.
2. **Paginate `getUserChatHistory`:**
   - Instead of returning `369.5 KB` (~2,000 messages) on every `/api/chat/getFriends` call, return only the latest *N* messages per friend on boot and lazy-load older messages per conversation.
3. **Continue Capacity Ramp (50 $\rightarrow$ 100 $\rightarrow$ 200+ VUs):**
   - Deploy the latest optimizations to Render and run progressive k6 stages (`-e VUS=50`, `100`, `200`, etc.) to map Gossip's production saturation curve.
