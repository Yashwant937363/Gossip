# Gossip — Load Testing & Performance Engineering Summary

**Stack:** Express.js · TypeScript · Socket.IO · PostgreSQL 18 (Prisma 7 / Neon) · Fly.io (`shared-cpu-1x:512MB`) · Docker k6 · Prometheus / Grafana / Loki  
**Author:** Yashwant · **Dates:** 28 Nov – 23 Dec 2026 · **Repo:** [Yashwant937363/Gossip](https://github.com/Yashwant937363/Gossip)

---

### The Problem
**Gossip** is a dual-protocol real-time chat and AI platform serving concurrent **HTTP REST** and stateful **Socket.IO** traffic across **1.14M–1.52M chat messages** and **1,500 seeded users**. On the initial Render + MongoDB Atlas deployment, just **20 concurrent users** produced **`10.52 s` HTTP $p95$**, **`5.80 s` avg `getFriends` latency** *(then a combined query that also fetched full chat history)*, and **`1.25 s` WS Handshake $p50$**.

### Three Wins (Before → After)

| # | Win & Engineering Change | Before | After |
| :---: | :--- | :--- | :--- |
| **1** | **Unbounded Queries → Split & Pagination**<br>Eliminated cursor `getMore` round-trips & Mongoose hydration (`.lean()`, `.batchSize(2000)`, `Promise.all`), split the combined `getFriends` endpoint into `getFriends` + bounded `getChats`, embedded `uid` in JWT, and added cursor pagination (`limit + 1`). | **20 VUs (Render):**<br>HTTP $p95$ `10.52 s`<br>`getFriends` *(incl. chats)* avg `5.80 s`<br>WS Handshake $p50$ `1.25 s` | **20 VUs (Render):**<br>HTTP $p95$ **`750.26 ms` (14×)**<br>`getFriends` avg **`15.38 ms`**<br>`getChats` avg **`167.09 ms`** (`66.81 ms` $p50$)<br>WS Handshake $p50$ **`18.77 ms` (66×)**<br>*(150 VUs ceiling @ 100% success)* |
| **2** | **Postgres + Prisma 7 Migration, Partial Index & Pool Tuning**<br>Migrated 1.52M chats to PostgreSQL 18 (`UUIDv7` PK, `COLLATE "C"`), shrunk the unread `seen` index with `WHERE "seen" IS NULL`, and made `DB_POOL_MAX` configurable after isolating pool starvation at 250 VUs. | **250 VUs (`pool=10`):**<br>`getuser` $p99$ `10,000 ms`<br>`getChats` $p99$ `1,561 ms`<br>WS connect `92.76%` ✗<br>`seen` index `14 MB` | **250 VUs (`pool=25`):**<br>`getuser` $p99$ **`92.35 ms` (108×)**<br>`getChats` $p99$ **`455.99 ms` (3.4×)**<br>WS connect **`99.25%` ✓**<br>`seen` index **`16 kB` (~875×)**<br>*(400 VUs: `+41%` req/s, 30× fewer errors)* |
| **3** | **Selective LRU Cache (`gossipCache`) & Bottleneck Isolation**<br>Cached `user` (no password) & `friends` (`ReadonlySet<string>`) while skipping `messages`. Used non-DB `/api/chat/upload` as a control route to isolate ~2.3 s DB-wide stalls caused by running Neon temporarily at `1 CU` *(down from its default `2 CU` to save resources)*—not Node.js event-loop lag (`125 ms` $p99$). | **350–400 VUs (`1 CU`, no cache):**<br>`getuser` $p99$ `425.83 ms`<br>`getChats` $p99$ `2,360 ms`<br>`messages/:uid` $p99$ `3,203 ms`<br>WS Handshake $p99$ `1,713 ms` | **400 VUs (`gossipCache`, default `2 CU`):**<br>`getuser` $p99$ **`6.66 ms` (64×)**\*<br>`getChats` $p99$ **`481.95 ms` (4.9×)**<br>`messages/:uid` $p99$ **`171.76 ms` (19×)**<br>WS Handshake $p99$ **`245.16 ms` (7×)**<br>*(Indirectly unblocked uncached queries like `search`)* |

*\*`6.66 ms` measured in the uninterrupted 400 VU `gossipCache` run (`44.26 req/s`, `0.00%` HTTP error rate); `getChats`, `messages/:uid`, and WS Handshake $p99$ measured in the follow-up 400 VU run after restoring Neon's default `2 CU` ceiling with `pg_stat_statements` enabled.*

### One Limitation
**`getUserChatHistory` still accounts for >95% of total database execution time** (`66,510 ms` across `980` calls, `67.87 ms` mean in `pg_stat_statements`). Its `ROW_NUMBER()` window function scans ~824 pages (~6.4 MB) per call before keeping only the latest 20 messages per friend. Rewriting it as a `CROSS JOIN LATERAL` top-N query (`O(friends × 20)`) using the existing composite indexes is the highest-ROI optimization remaining.

> **Want the full evidence?** See the **[Appendix](#appendix-full-engineering-details--run-tables)** below for every k6/Prometheus run table, MongoDB vs. PostgreSQL microbenchmarks, storage analysis, `pg_stat_statements` timings, root-cause writeups, and the 13-item engineering decisions log.

---

## Appendix: Full Engineering Details & Run Tables

### A. Architecture & Infrastructure Topology (Final State)

```
                         [ Load Generator ]
                      Docker k6 (`grafana/k6`)
              Dual-Protocol: HTTPS/HTTP + Socket.IO (WSS)
                                │
                                ▼
              [ Gossip Backend (Express + Socket.IO) ]
           Fly.io `gossip-60tkgg` (sin) · 1× shared-cpu-1x:512MB
        concurrency: soft_limit=800 / hard_limit=1000 · DB_POOL_MAX=50
     gossipCache (LRU: user + friends, max 5000, TTL 10m) · Env-Gated Mocks
           prom-client (`/metrics`) + pino-loki (`LOG_LEVEL=debug`)
                                │
            Prisma 7 + `@prisma/adapter-pg` (`pg.Pool`)
                                ▼
                 [ Neon Serverless PostgreSQL 18 ]
        Project `Gossip` · `aws-ap-southeast-1` · 0.25–2 CU Autoscale
   1,511 Users | 11,991 Friendships | 1,519,746 Chats (427 MB) | pg_stat_statements
```

*Observability:* Local Docker Compose running Prometheus (`:9090`, 5s scrape interval) and Grafana (`:3001`) + Grafana Cloud Loki for log aggregation, summarized after every run via [prometheus-summary.py](https://github.com/Yashwant937363/Gossip/blob/main/load-tests/prometheus-summary.py) (`Avg`, `P50`, `P90`, `P95`, `P99`).

---

### B. Normal User Workload Profile

Each Virtual User (VU) executes a stateful dual-protocol session via [gossip-load.js](https://github.com/Yashwant937363/Gossip/blob/main/load-tests/gossip-load.js):
- **Session Boot (once per VU):** `POST /api/auth/getuser` → parallel `POST /api/chat/getFriends` + `GET /api/chat/getChats` (bounded top-20 per friend + `hasMore`/`nextCursor`) → **65%** `GET /api/chat/messages/:friendUid?before=<nextCursor>` pagination → Socket.IO JWT handshake.
- **Steady-State Loop (every `2.5s` over `25s` open socket session):**
  - `chat:seenmessages`: **100%** upon receiving `chat:receivemessage`
  - `chat:sendmessage` (text): **40%** (triggers inline mock translation for the `20%` with `alwaysTranslate: true`)
  - `GET /api/user/search`: **15%**
  - `settings:translate:languageChange`: **5%**
  - `POST /api/ai/translate` (batch of up to 8): **3%**
  - `POST /api/ai/chatbot`: **2%**
  - `POST /api/ai/summarize`: **1%**
  - `POST /api/chat/upload` + `chat:sendmessage` (`image`): **1%**
  - Idle think time (socket held open + Engine.IO ping/pong): **33%**

---

### C. Engineering Attribution: Candidate vs. AI Collaboration

| Engineering Domain | Candidate's Input (Yashwant) | AI Assistant's Input (Antigravity) |
| :--- | :--- | :--- |
| **External Dependency Isolation** | • Chose **Approach B (Env-Gated In-Process Adapter Swap)** with mocks disabled by default (`MOCK_AI=false`, `MOCK_UPLOAD=false`) so production stays untouched while load tests avoid Groq/Cloudinary rate limits. | • Implemented `mockGroqChat`, `simulateMockLatency` (±20% jitter), `validateImageUrl` mock bypass, `uploadImage` mock path, and Vitest unit tests. |
| **Multi-Tenant Data Modeling** | • Defined realistic graph scale (**1,500 users**, **5–20 friendships/user**, **40–150 messages/friendship**) and caught frontend email regex constraint (`.com` vs `.local`). | • Built & migrated `Gossip_Backend/scripts/seed-loadtest.ts` (MongoDB `1.13M` chats → PostgreSQL `1.52M` chats) and exported signed JWTs to `load-tests/users.json`. |
| **Observability & Diagnostics** | • Caught that `socket_connection_duration_seconds` measured session lifetime instead of client readiness; mandated **`socket_handshake_duration_seconds`**.<br>• Added MongoDB command monitoring (`monitorCommands: true`) and requested **P90** in `prometheus-summary.py`.<br>• Enabled `pg_stat_statements` on Neon and investigated Grafana uptime gaps. | • Implemented `socket_handshake_duration_seconds`, updated Grafana dashboards, added P90/P99 reporting to [prometheus-summary.py](https://github.com/Yashwant937363/Gossip/blob/main/load-tests/prometheus-summary.py), and correlated Prometheus time-series + Neon metadata to isolate DB stalls vs. Fly trial restarts. |
| **Database & Schema Engineering** | • Drove the PostgreSQL + Prisma 7 migration to test relational tradeoffs empirically (`User.uid` as PK, **`Chat.id` as `UUIDv7`** for 1 GB RAM + 2M+ rows).<br>• Questioned index size disparity (`85 MB` PG vs `21.09 MB` MongoDB) and approved converting `seen` to a **partial index (`WHERE seen IS NULL`)**.<br>• Verified MongoDB `explain("executionStats")` and diagnosed missing indexes on Railway. | • Authored 6 Prisma migrations (incl. `COLLATE "C"` canonical ordering fix & `chats_receiver_uid_seen_null_idx` **`14 MB → 16 kB`**), rewrote repositories & transactional `acceptFriendRequest`, and built Mongo-vs-PG microbenchmarks. |
| **Connection Pooling & Caching** | • Requested env-driven **`DB_POOL_MAX`** in `database.ts` after diagnosing pool saturation at 250 VUs; tuned pool limits in Fly secrets.<br>• Designed the typed single-instance `LRUCache` pattern (`GossipCache`) and moved `lru-cache` into `Gossip_Backend`. | • Wired `env.dbPoolMax` into `PrismaPg`, refined `Gossip_Backend/store/cache.ts` (`CachedUser` without `password`, `ReadonlySet<string>` for `friends`, `max: 5000`, `ttl: 10 min`, skipping `messages`), and invalidated caches on mutations. |
| **Infrastructure & Root-Cause Rigor** | • Configured single-machine Fly.io sizing (`shared-cpu-1x:512 MB`, `soft_limit=800`, `hard_limit=1000`, region `sin`), compared Render vs. Railway vs. Fly, and restored Neon from the downgraded `0.25–1 CU` cap back to its default `0.25–2 CU`.<br>• Demanded explaining **why** P99 spiked (not just accepting summary numbers). | • Diagnosed Fly Trial 5-minute `SIGINT` auto-stop explaining Grafana `DOWN` gaps & `EOF` bursts, proved Neon throttling stalls using `/api/chat/upload` as a non-DB control route, and extracted `pg_stat_statements` SQL timings. |

---

### D. Complete Empirical Run Tables

#### D1. Phase 1 — MongoDB Optimization, Render Ceiling & Localhost Baseline (28–30 Nov 2026)

| Test Run | Environment | HTTP Reqs (Err%) | Client HTTP Avg / $p95$ | WS Connect | WS ACK $p50$ / $p95$ | Handshake $p50$ / $p95$ | CPU / RSS | Notes |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **10 VUs** | Render (`nuqc`) | 49 (`0.00%`) | `3.72s / 15.48s` | `100%` (`13/13`) | `599ms / 3.99s` | `1.75s / 4.68s` | `0.72% / 128.9 MB` | Smoke test; spotted unbounded `getFriends` payload (~585 KB/user). |
| **20 VUs (Pre-Opt)** | Render (`nuqc`) | 139 (`0.00%`) | `3.15s / 10.52s` | `100%` (`36/36`) | `1.00s / 4.07s` | `1.25s / 4.44s` | `8.54% / 118.7 MB` | `getFriends` avg `5,803 ms`; low CPU proved I/O & query wait. |
| **20 VUs (Pre-Opt)** | Localhost (`:5000`) | 178 (`3.93%`) | `1.93s / 8.95s` | `100%` (`46/46`) | `329ms / 1.26s` | `480ms / 2.26s` | `15.86% / 178.5 MB` | Mocks off (`6` live Groq errors; Cloudinary `2.17s`). |
| **20 VUs (Post-Opt, Atlas)** | Localhost (`:5000`) | 179 (`0.00%`) | `1.01s / 4.47s` | `100%` (`46/46`) | `262ms / 1.29s` | `270.8ms / 2.31s` | `12.87% / 191.1 MB` | Mocks on + `.lean()` + `.batchSize(2000)` + parallel queries. |
| **20 VUs (Local DB + Split)** | Localhost (`:5000`) | 246 (`0.00%`) | `112.97ms / 555.35ms` | `100%` (`50/50`) | `22ms / 168ms` | `22.10ms / 75.00ms` | `5.09% / 193.4 MB` | Split `getFriends`/`getChats` + `$topN: 20` + `uid` in JWT. |
| **50 VUs (+65% Pagination)** | Localhost (`:5000`) | 705 (`0.00%`) | `101.27ms / 562.07ms` | `100%` (`125/125`) | `14ms / 70.29ms` | `18.47ms / 46.88ms` | `12.07% / 214.4 MB` | `getOlderMessages`: `23.92 ms` $p50$ / `61.00 ms` $p95$. |
| **20 VUs (Post-Opt)** | Render (`nuqc`) | 278 (`0.00%`) | **`283.54ms / 750.26ms`** | `100%` (`49/49`) | `149ms / 431.2ms` | **`18.77ms / 127.5ms`** | `2.26% / 119.9 MB` | **14× faster** HTTP $p95$; **66× faster** handshake $p50$. |
| **100 VUs (2m)** | Render (`nuqc`) | 1,679 (`0.00%`) | `2.05s / 7.74s` | `100%` (`298/298`) | `502ms / 1.19s` | `218.42ms / 879.73ms` | `6.28% / 135.1 MB` | Server P50s `91–338 ms`; ingress queuing drives client $p95$. |
| **150 VUs (2m, Ceiling)** | Render (`nuqc`) | 2,032 (`0.00%`) | `4.19s / 13.21s` | **`100%` (`376/376`)** | `589ms / 1.79s` | `262.87ms / 967.44ms` | `8.82% / 144.3 MB` | Max 100%-reliable Render concurrency; `1,322/1,322` ACKs. |
| **200 VUs (2m, Saturated)** | Render (`nuqc`) | 1,948 (`1.07%`) | `6.79s / 18.44s` | **`90.00%`** (`351/390`) ✗ | `600ms / 2.79s` | `317.40ms / 3.78s` | `6.71% / 146.8 MB` | `21` TCP resets; crossed WS threshold (`<95%`). |
| **150 VUs (2m)** ⭐ | Localhost (`:5000`) | **3,376 (`0.24%`)** | **`204.77ms / 784.74ms`** | **`100%` (`588/588`)** | **`39ms / 266.84ms`** | **`37.50ms / 184.31ms`** | `1.71% / 219.1 MB` | **13× lower** HTTP med & $p99$ vs Render; proved Render vCPU/ingress limit. |

*(At 150 VUs on Render, `getChats` server P50/P99 was `362.43 ms / 2,412 ms` vs. `85.53 ms / 976.35 ms` on localhost.)*

#### D2. Phase 2 — MongoDB Native Driver vs. PostgreSQL (`pg.Pool`) Microbenchmark (1 Dec 2026)

Exact data parity (**1,512 users**, **11,939 friendships**, **1,138,396 chats**, **45,653 translations**, `uid=L00nu`, 50 iterations each):  
**Total Wall Time:** PostgreSQL = **`2,548.73 ms`** vs. MongoDB Native (`MongoClient`) = **`2,648.26 ms`**

| Query | MongoDB Avg | Postgres Avg | Postgres $p95$ | Faster |
| :--- | ---: | ---: | ---: | :--- |
| `findUserById` | 1.776 ms | **0.949 ms** | 1.670 ms | **Postgres (1.9×)** |
| `findUserByUid` | 3.499 ms | **1.054 ms** | 1.782 ms | **Postgres (3.3×)** |
| `findUserByEmail` | 2.814 ms | **1.152 ms** | 1.689 ms | **Postgres (2.4×)** |
| `findUsersByUids` | 2.175 ms | **1.113 ms** | 2.063 ms | **Postgres (2.0×)** |
| `searchUsers` (`pg_trgm` GIN vs. `RegExp`) | 2.036 ms | **0.790 ms** | 1.166 ms | **Postgres (2.6×)** |
| `getFriendUids` | **2.107 ms** | 2.232 ms | 3.124 ms | MongoDB (1.06×) |
| `isFriend` | 1.716 ms | **0.632 ms** | 0.913 ms | **Postgres (2.7×)** |
| `getPendingRequestsForUser` | 1.578 ms | **1.010 ms** | 1.510 ms | **Postgres (1.6×)** |
| `getUserChatHistory` (20/friend) | 16.658 ms | 16.303 ms | 20.576 ms | **~Tied** |
| `getOlderChatsBetweenUsers` (20) | 4.169 ms | 4.393 ms | 6.356 ms | **~Tied** |
| `markDeliveredMessages` | 1.597 ms | **0.855 ms** | 1.198 ms | **Postgres (1.9×)** |
| `markMessagesAsSeen` (`seen IS DISTINCT FROM true`) | 4.241 ms | **0.569 ms** | 0.900 ms | **Postgres (7.5×)** |
| `createChatMessage` (single `INSERT`) | **1.469 ms** | 8.711 ms | 35.864 ms | **MongoDB (5.9×)** |

#### D3. Phase 2 — Fly.io (`sin`) vs. Railway (`sin1`), 100 VUs, MongoDB (5–7 Dec 2026)

| Metric | Fly.io (`gossip-xjzmrg`, 3m) | Railway (`4b2f8a5d`, 2m) | Root Cause Found |
| :--- | :---: | :---: | :--- |
| **HTTP Requests / Fail%** | **3,305 (`0.00%`)** | 810 (`0.24%`, 30 `499`s) | Railway `railway logs -s MongoDB` revealed **all 4 collections had only `_id_` index**. |
| **Client HTTP $p95$ / $p99$** | **`716.17 ms / 968.01 ms`** | **`47.90 s / 55.05 s`** | `getOlderChatsBetweenUsers`: `COLLSCAN`, `1,474,814` docs, **`24.1 s`**. |
| **WS Connects / ACKs** | **576/576 (`100%`) / 2,360/2,360** | 136/136 / 96/96 | `markDeliveredMessages`: `COLLSCAN`, **`16.4 s`**. |
| **Iterations (Complete / Interrupted)** | **576 / 0** | 94 / **71** | Mongoose `autoIndex` ran before data import; Railway volume hit disk floor (`151 MB < 524 MB` min). |

*At 100 VUs, Fly.io (`sin`) cut client HTTP $p95$ **~9.4×** (`6.72 s → 716.17 ms`) and WS connect $p95$ **~9.8×** (`7.10 s → 727.63 ms`) vs. Render (`nuqc`).*

#### D4. Phase 3 — Localhost PostgreSQL 18 Load Tests (`1,511` users, `1,519,746` chats)

| VUs (2m) | HTTP Reqs (Err%) | Client HTTP Med / $p95$ / $p99$ | WS Connects | WS ACK Med / $p95$ | Server `getFriends` $p50$ / $p99$ | Server `getChats` $p50$ / $p99$ | Handshake $p50$ / $p99$ | RSS / CPU |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **100 VUs** | 2,275 (`0.00%`) | `26.7ms / 547.22ms / 626.62ms` | `403/403` (`100%`) | `63ms / 233.69ms` | — | — | — | `232.8 MB / 1.61%` |
| **150 VUs** | 3,476 (`0.00%`) | `19.4ms / 551.15ms / 609.47ms` | `605/605` (`100%`) | `21ms / 108.50ms` | `15.21ms / 56.79ms` | `39.06ms / 952.73ms` | `15.70ms / 86.50ms` | `238.6 MB / 22.46%` |
| **200 VUs** | **4,621 (`0.04%`)** | **`26.81ms / 551.63ms / 613.93ms`** | **`810/810` (`100%`)** | **`32ms / 194.64ms`** | **`17.74ms / 89.80ms`** | **`40.85ms / 927.68ms`** | **`19.01ms / 99.91ms`** | `241.5 MB / 10.25%` |

*(MongoDB Localhost 150 VUs vs. Postgres Localhost 150 VUs: HTTP med `77.16 ms` → **`19.4 ms`** (~4×), `getFriends` $p99$ `242.07 ms` → **`56.79 ms`** (~4.3×), handshake $p99$ `245.14 ms` → **`86.50 ms`** (~2.8×), `getOlderMessages` $p99$ `266.25 ms` → **`80.88 ms`** (~3.3×).)*

#### D5. Phase 3 — Storage & Index Comparison: MongoDB (WiredTiger) vs. PostgreSQL

| Metric | Local MongoDB (`Gossip`) | Local PostgreSQL (`gossip`) | Engineering Insight |
| :--- | :---: | :---: | :--- |
| **Chat Row/Doc Count** | `1,138,396` docs | `1,519,746` rows (+33%) | Postgres `chats` averages **~124 B/row** on disk (`~49 B` fixed cols + `~24–28 B` tuple hdr + `text`). |
| **Heap / Data Size** | `222.23 MB` raw / **`50.68 MB`** compressed | **`180 MB`** uncompressed heap | WiredTiger compresses blocks; Postgres keeps pages uncompressed for zero-decompression RAM binary search. |
| **Index Size** | **`99.97 MB`** (compressed) | **`247 MB`** uncompressed B-tree | One composite index is `85 MB` in PG vs `21.09 MB` in MongoDB (**~3×** WiredTiger prefix compression + **1.33×** rows + PG tuple header/`fillfactor=90`). |
| **Total DB Size** | **`150.65 MB`** | **`442 MB`** (`427 MB` on Neon) | At **3M rows**, PG `chats` projects to **~850 MB** (`~360 MB` heap + `~490 MB` indexes) — watch RAM working set. |
| **`seen` Index Win** | `receiverUid_1_seen_1`: `18.16 MB` | `chats_receiver_uid_seen_null_idx`: **`16 kB`** *(was **`14 MB`**)* | Partial index `WHERE "seen" IS NULL` cuts size **~875×** and confirmed used via `EXPLAIN` (`Index Scan`). |

#### D6. Phase 4 — Connection Pool Saturation & `DB_POOL_MAX` Tuning (`gossip-g9zfdq`, Neon `0.25–1 CU`)

| Run | Pool Config | HTTP Reqs (Fail%) | WS Connect | WS ACKs | `search` $p95$ / $p99$ | `getuser` $p95$ / $p99$ | `getChats` $p50$ / $p99$ | `sendmessage` $p99$ |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **100 VU (2m)** | default (`10`) | 2,183 (`0.00%`) | `100.00%` (`381/381`) | `1,587` (`100%`) | `13.70 / 23.87ms` | — | — | — |
| **150 VU (2m)** | default (`10`) | 3,104 (`0.00%`) | `98.91%` (`547/553`) | `2,247` (`100%`) | — | — | — | — |
| **250 VU (2m)** | default (`10`) | 3,940 (`0.10%`) | **`92.76%`** ✗ (`96` int.) | `2,222` (`100%`) | **`5,669 / 9,134ms`** | **`6,250 / 10,000ms`** | `44.03 / 1,561ms` | **`5,000ms`** |
| **250 VU (2m)** | **`DB_POOL_MAX=25`** | **4,655 (`0.00%`)** | **`99.25%`** ✓ (`1` int.) | — | **`23.90 / 45.81ms`** | **`46.77 / 92.35ms`** | `49.29 / 455.99ms` | **`314.88ms`** |
| **400 VU (3m)** | `pool=25` | 5,473 (`2.15%`, `26.06/s`) | `99.16%` (`369` int.) | `2,680` (`100%`) | **`3,521 / 8,846ms`** | `370 / 2,494ms` | `— / 935ms ($p95$)` | — |
| **400 VU (3m)** | **raised pool (`>25`)** | **7,735 (`0.07%`, `36.83/s`)** | `98.53%` (`1,341/1,361`) | **`5,022` (+87%)** | **`71.50 / 228.17ms`** | **`149.86 / 425.83ms`** | `64.15 / 2,284ms` | — |

At 400 VUs, raising the pool also boosted completed iterations **+55%** (`850 → 1,316`) and slashed k6 WS ACK $p99$ from **`40.43 s` → `2.89 s`**.

#### D7. Phase 4 — `gossipCache` & Neon Compute Scaling (`gossip-60tkgg`, `DB_POOL_MAX=50`)

| Run | Config | HTTP Reqs (Fail%) | WS Connect | `getuser` Avg / $p99$ | `getFriends` $p50$ / $p99$ | `getChats` $p50$ / $p99$ | `messages/:uid` $p99$ | `search` $p99$ | Handshake $p50$ / $p99$ | `sendmessage` $p99$ |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **150 VU (1m)** | `gossipCache` + `0.25–1 CU` | 1,707 (`0.00%`) | `100%` (`339/339`) | `17.95 / 1,008ms` | `14.61 / 887ms` | `42.15 / 926ms` | `218.80ms` | `230.52ms` | **`7.71 / 220.21ms`** | — |
| **400 VU (2m)** | `gossipCache` + `0.25–1 CU` | **6,639 (`0.00%`, `44.26/s`)** | `90.57%`\* | **`1.17 / 6.66ms`** | **`10.63 / 1,832ms`** | **`44.36 / 1,961ms`** | `1,537ms` | `2,274ms` | **`17.63ms`** / — | — |
| **350 VU (2m)** | `gossipCache` + `0.25–1 CU` | 6,088 (`1.67%`\*, `41.07/s`) | `98.77%` (`0` int.) | `38.13 / 1,776ms` | `16.96 / 3,735ms` | `56.94 / 2,360ms` | `3,203ms` | `1,995ms` | `12.65 / 1,713ms` | `2,196ms` |
| **400 VU (2m)** | `gossipCache` + **`0.25–2 CU`** | 4,366 (`0.02%`) | `58.97%`\* (Fly reboot) | `37.15 / 2,413ms`\* | `20.91 / 2,192ms`\* | `73.55 /` **`481.95ms`** | **`171.76ms`** | **`71.67ms`** | `21.87 /` **`245.16ms`** | **`387.59ms`** |

*\*External platform caveat: The Fly.io account is on a **Trial plan** that sends `SIGINT` every **301 s** (`Trial machine stopping...`). In the final 400 VU (`0.25–2 CU`) test, the machine started at `14:25:37Z` and auto-stopped at **`14:30:37Z`**, mid-test (`up: 1 → 0` at `14:30:46–56Z`), causing client-side `ws_connect_success: 58.97%` and reboot spikes on `getuser`/`getFriends`/`upload`. Post-reboot (`14:31:16–14:32:36Z`), the server held **54 req/s** at **`15–18 ms` $p50$ / `247–331 ms` $p99$** with **0 app errors**.*

---

### E. Root-Cause Analyses

1. **Why `getFriends` Took 2.1–6.1s on MongoDB (Even with a `12 ms` Index):**  
   `mongosh` `explain("executionStats")` proved MongoDB executed `SORT_MERGE` + `IXSCAN` on `1.13M` docs in **`12 ms`**. Enabling `monitorCommands: true` revealed the true culprits: default `101`-doc batch size caused **3 sequential `getMore` WAN round-trips** (`270 + 706 + 241 ms`), Mongoose hydration consumed **`~307 ms` CPU**, and queries ran sequentially. Adding `.lean()`, `.batchSize(2000)`, and `Promise.all` halved localhost $p95$.
2. **Why Every DB Route Hit `~2.3 s` P99 at 350 VUs (Proved via Control Route):**  
   Every DB-backed route spiked to **`~2,100–2,450 ms`** simultaneously at `14:07:26Z` and `14:08:16Z`, while multi-query routes hit **`~4,650 ms` (2× the stall)**:
   - **Node.js ruled out:** `lag_p99` peaked at only **`125 ms`**, and at `14:08:46–14:09:16Z` (still **70–75 req/s** and **63–70% CPU**) P99 collapsed **12×** (`4,143 → 233–351 ms`).
   - **Control route proof:** `/api/chat/upload` (`MOCK_UPLOAD=true`, zero Postgres queries) had **zero spikes `> 500 ms`**.
   - **Neon metadata proof:** `ep-long-math-biwnebzq` cold-started at **`14:07:14Z`** (12s before traffic) while temporarily capped at **`0.25–1 CU`** *(downgraded from Neon's default `2 CU` to save resources)*, and `DB_POOL_MAX=50` sent a **3× burst (`27.5 → 93.0 req/s`)**. Restoring Neon's default **`0.25–2 CU`** ceiling eliminated the DB-wide stall and cut $p99$ across DB-backed routes **5×–28×** (including uncached `search`, which itself only takes `1.09 ms` in Postgres).
   - **Secondary amplifier:** `LOG_LEVEL=debug` attaches `prisma.$on("query")` in [database.ts](https://github.com/Yashwant937363/Gossip/blob/main/Gossip_Backend/config/database.ts#L16-L23), logging every SQL query as Pino JSON stdout and triggering **36–42 GC pauses/sec (`~79 ms/s` in GC)** at peak.
3. **Neon `pg_stat_statements` Breakdown (400 VU, `0.25–2 CU`):**

| Query | Calls | Mean | Total Time | Shared Blocks (Hit / Read) | Finding |
| :--- | ---: | ---: | ---: | ---: | :--- |
| **`getUserChatHistory` (`WITH ranked ... ROW_NUMBER()`)** | 980 | **67.87 ms** | **66,510 ms** | 773,458 / 34,466 | **>95% of all DB time.** Scans ~824 pages (6.4 MB)/call before keeping top 20/friend. |
| `friendships` (`user1_uid = $1 OR user2_uid = $2`) | 617 | 2.52 ms | 1,556 ms | 6,729 / 138 | Mitigated on warm hits by `gossipCache` (`friends` `Set`). |
| `getOlderChatsBetweenUsers` (`LIMIT 21`) | 629 | 1.42 ms | 890 ms | 10,273 / 963 | Fast composite index scan. |
| `searchUsers` (`ILIKE '%...%'` seq scan) | 547 | **1.09 ms** | 598 ms | 12,746 / **0** | 100% RAM hit at 1.5k users; add `pg_trgm` GIN at 100k+. |
| `INSERT INTO chat_translations` (186-row batch) | 1 | 199.85 ms | 199.85 ms | 3,214 / 289 | Dynamic `VALUES (...)` generates a new query plan per batch size. |

*(Sequential scan audit via `pg_stat_user_tables`: `chat_translations` had `7,931` seq scans only because it holds 271 rows where Postgres intentionally prefers Hash Join; `users` had `2,427` seq scans due to `ILIKE '%...%'` at 1,511 rows.)*

---

### F. Core Engineering Decisions Log

1. **Env-Gated In-Process Mocks (`MOCK_AI`, `MOCK_UPLOAD`):** Keep 100% of Zod, Multer, `sharp`, DB writes, and Socket.IO broadcasts active during load tests without third-party rate limits or extra mock services; disabled by default in prod.
2. **True Handshake Readiness Metric (`socket_handshake_duration_seconds`):** Replaced misleading session lifetime metric so Grafana measures actual auth + `setupUserSession` latency users wait through on connect.
3. **Endpoint Split + Bounded `$topN: 20` / `limit + 1` Pagination:** Decoupled friend-list rendering (`POST /api/chat/getFriends`) from chat history (`GET /api/chat/getChats`), added `GET /api/chat/messages/:friendUid`, and eliminated `countDocuments` via `limit + 1`.
4. **Immutable `uid` in JWT + `resolveUserSettings`:** Eliminated 4–5 redundant `findUserById` queries per VU session; moved settings resolution into a service reading `UsersStore` in RAM before DB fallback.
5. **Relational Redesign with `User.uid` as PK:** Chose natural 5-char `VARCHAR(5)` PK over synthetic UUIDs to eliminate joins/lookups in hot chat paths and enforce FK integrity across `chats`, `friendships`, `friend_requests`, and `user_settings`.
6. **`UUIDv7` for `Chat.id` (2M+ Rows on 1 GB RAM):** Kept 16-byte non-enumerable UUIDs (JS-safe strings, no `BigInt` JSON issues) while switching `uuid()` → `uuid(7)` for **time-ordered sequential B-tree inserts** (eliminating random page splits).
7. **Canonical Ordering with `COLLATE "C"`:** Caught a real bug where PostgreSQL `en_US.UTF-8` sorted `'fORVR' < 'HN70I'` opposite to JavaScript `<`, breaking the `friendships_canonical_order` `CHECK` constraint; fixed via `COLLATE "C"` migration.
8. **Partial Index on Unread Messages (`WHERE seen IS NULL`):** Shrunk `chats_receiver_uid_seen_idx` from **`14 MB` → `16 kB`** (~875× smaller) without losing index scan usage for `markDeliveredMessages`.
9. **Honest Storage & Engine Tradeoff Analysis:** Accepted PostgreSQL's uncompressed B-tree overhead (~3× larger on disk than WiredTiger) in exchange for faster point lookups/joins/selective updates and zero-decompression RAM scans.
10. **Env-Configurable `DB_POOL_MAX`:** Diagnosed pool starvation (`max: 10`) causing 5–10 s tail spikes at 250 VUs; exposed `DB_POOL_MAX` via [env.ts](https://github.com/Yashwant937363/Gossip/blob/main/Gossip_Backend/config/env.ts) and [database.ts](https://github.com/Yashwant937363/Gossip/blob/main/Gossip_Backend/config/database.ts) for tuning against target DB CU limits.
11. **Selective Typed LRU Caching (`gossipCache`):** Cached **only** high-ROI, low-churn data in `Gossip_Backend/store/cache.ts` *(branch working tree)* — `user` **without `password`**, `friends` as `ReadonlySet<string>` for $O(1)$ `isFriend` checks, `max: 5000`, `ttl: 10 min`, explicit invalidation on `acceptFriendRequest`/`removeFriend`/settings updates. **Deliberately skipped caching `messages`** due to high write churn and complex invalidation.
12. **Measure Before Over-Indexing:** Kept `searchUsers` unindexed (`ILIKE '%...%'`) because `pg_stat_statements` proved it costs only **`1.09 ms` (0 disk reads)** at 1.5k users; deferred `pg_trgm` GIN until user count scales to 100k+.
13. **Control-Route Debugging & `pg_stat_statements` Verification:** Used non-DB `/api/chat/upload` as an experimental control to prove tail latency came from Neon autoscaling rather than Node.js, then enabled `pg_stat_statements` to confirm exact per-query cost.

---

### G. Prioritized Next Steps

1. **Rewrite `getUserChatHistory` with `CROSS JOIN LATERAL` (`O(friends × 20)`):** Replaces `ROW_NUMBER()` over full history (**`66.5 s` / >95% of DB time**) with two bounded B-tree `LIMIT 20` probes per friend using existing composite indexes — zero migrations required.
2. **Replace Dynamic `VALUES (...)` with `UNNEST($2::uuid[], $3::text[])`** in [chat.repository.ts](https://github.com/Yashwant937363/Gossip/blob/main/Gossip_Backend/repository/chat.repository.ts#L215-L229) so PostgreSQL reuses one cached query plan.
3. **Set `LOG_LEVEL=info` in Production** (`fly secrets set LOG_LEVEL=info -a gossip-60tkgg`) to eliminate `prisma.$on("query")` JSON serialization and cut peak GC churn (`36–42 pauses/sec`).
4. **Right-Size `DB_POOL_MAX` vs. Neon CU & Upgrade Off Fly Trial** (`min_cu = 1` for latency-sensitive prod workloads; remove the 5-minute auto-stop limit before running uninterrupted 400–500+ VU endurance tests).
5. **Scale-Ready Indexes (Deferred Until Growth):** Add `pg_trgm` GIN indexes for `users` search at 100k+ users and consider loading only the last `1` message per friend for initial sidebar render.
