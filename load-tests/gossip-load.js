import http from "k6/http";
import ws from "k6/ws";
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import { Counter, Rate, Trend } from "k6/metrics";

// ---------------------------------------------------------------------------
// Runtime Configuration (Override via -e KEY=VALUE)
// ---------------------------------------------------------------------------
const BASE_URL = (
  __ENV.BASE_URL || "https://gossip-backend-nuqc.onrender.com"
).replace(/\/+$/, "");
const WS_URL =
  BASE_URL.replace(/^https:/, "wss:").replace(/^http:/, "ws:") +
  "/socket.io/?EIO=4&transport=websocket";

const VUS = Number(__ENV.VUS || 10);
const WARMUP = __ENV.WARMUP || "10s";
const SURGE = __ENV.SURGE || "10s";
const PEAK = __ENV.PEAK || "10s";
const SUSTAIN = __ENV.SUSTAIN || "30s";
const COOLDOWN = __ENV.COOLDOWN || "10s";
const SESSION_MS = Number(__ENV.SESSION_MS || 25000);
const USERS_FILE = __ENV.USERS_FILE || "./users.json";

const users = new SharedArray("gossip_users", function () {
  return JSON.parse(open(USERS_FILE));
});

// Tiny valid 1x1 transparent PNG (67 bytes) for realistic multipart /upload tests
const TINY_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]).buffer;

// ---------------------------------------------------------------------------
// Custom Metrics
// ---------------------------------------------------------------------------
const wsConnectSuccess = new Rate("ws_connect_success");
const wsAckSuccess = new Rate("ws_ack_success");
const wsAckDuration = new Trend("ws_ack_duration_ms", true);
const wsMessagesSent = new Counter("ws_messages_sent");
const wsMessagesReceived = new Counter("ws_messages_received");
const httpSuccessRate = new Rate("http_success_rate");

export const options = {
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
  stages: [
    { duration: WARMUP, target: Math.max(1, Math.round(VUS * 0.4)) },
    { duration: SURGE, target: Math.max(1, Math.round(VUS * 0.75)) },
    { duration: PEAK, target: VUS },
    { duration: SUSTAIN, target: VUS },
    { duration: COOLDOWN, target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.05"],
    ws_connect_success: ["rate>0.95"],
  },
};

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function authHeaders(token, json = true) {
  const headers = { Authorization: `Bearer ${token}` };
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

export default function () {
  const user = users[(__VU - 1) % users.length];
  const headers = authHeaders(user.token);

  // -------------------------------------------------------------------------
  // 1. Boot & Auth Check: POST /api/auth/getuser
  // -------------------------------------------------------------------------
  const authRes = http.post(`${BASE_URL}/api/auth/getuser`, null, {
    headers,
    tags: { name: "POST /api/auth/getuser" },
  });
  const authOk = check(authRes, {
    "getuser 200": (r) => r.status === 200,
  });
  httpSuccessRate.add(authOk);
  if (!authOk) {
    sleep(2);
    return;
  }

  // -------------------------------------------------------------------------
  // 2. Hydration: POST /api/chat/getFriends + GET /api/chat/getChats (parallel)
  // -------------------------------------------------------------------------
  const [friendsRes, chatsRes] = http.batch([
    [
      "POST",
      `${BASE_URL}/api/chat/getFriends`,
      null,
      { headers, tags: { name: "POST /api/chat/getFriends" } },
    ],
    [
      "GET",
      `${BASE_URL}/api/chat/getChats`,
      null,
      { headers, tags: { name: "GET /api/chat/getChats" } },
    ],
  ]);

  const friendsOk = check(friendsRes, {
    "getFriends 200": (r) => r.status === 200,
  });
  const chatsOk = check(chatsRes, {
    "getChats 200": (r) => r.status === 200,
  });
  httpSuccessRate.add(friendsOk);
  httpSuccessRate.add(chatsOk);

  let recentChats = [];
  let chatBuckets = [];
  if (chatsOk) {
    try {
      const body = chatsRes.json();
      if (body?.chats && typeof body.chats === "object") {
        chatBuckets = Object.entries(body.chats).map(([friendUid, bucket]) => ({
          friendUid,
          nextCursor: bucket?.nextCursor || null,
          hasMore: Boolean(bucket?.hasMore),
        }));
        recentChats = Object.values(body.chats)
          .flatMap((bucket) => (Array.isArray(bucket?.messages) ? bucket.messages : []))
          .slice(-20);
      }
    } catch (_) {
      // ignore parse errors
    }
  }

  // 2b. Pagination: 65% of sessions load older messages for a conversation
  if (Math.random() < 0.65 && user.friends.length > 0) {
    const paginatedBuckets = chatBuckets.filter((b) => b.hasMore && b.nextCursor);
    const chosenBucket =
      paginatedBuckets.length > 0 ? pickRandom(paginatedBuckets) : null;
    const friendUid = chosenBucket
      ? chosenBucket.friendUid
      : pickRandom(user.friends);
    const cursorParam = chosenBucket?.nextCursor
      ? `?before=${encodeURIComponent(chosenBucket.nextCursor)}`
      : "";

    const olderRes = http.get(
      `${BASE_URL}/api/chat/messages/${encodeURIComponent(friendUid)}${cursorParam}`,
      {
        headers,
        tags: { name: "GET /api/chat/messages/:friendUid" },
      },
    );
    const olderOk = check(olderRes, {
      "getOlderMessages 200": (r) => r.status === 200,
    });
    httpSuccessRate.add(olderOk);
  }

  // -------------------------------------------------------------------------
  // 3. Persistent Socket.IO Session + Steady-State Workload Loop
  // -------------------------------------------------------------------------
  let connected = false;
  let ackCounter = 1;
  const pendingAcks = new Map();

  const wsRes = ws.connect(WS_URL, {}, function (socket) {
    socket.on("message", function (raw) {
      // Engine.IO OPEN -> send Socket.IO CONNECT with Bearer JWT
      if (raw.startsWith("0")) {
        socket.send(`40${JSON.stringify({ token: `Bearer ${user.token}` })}`);
        return;
      }

      // Engine.IO PING -> respond PONG
      if (raw === "2") {
        socket.send("3");
        return;
      }

      // Socket.IO CONNECT ACK
      if (raw.startsWith("40")) {
        connected = true;
        wsConnectSuccess.add(1);
        return;
      }

      // Socket.IO EVENT (42[event, payload])
      if (raw.startsWith("42")) {
        try {
          const parsed = JSON.parse(raw.slice(2));
          const eventName = parsed[0];
          const payload = parsed[1];
          if (eventName === "chat:receivemessage" && payload?.senderUid) {
            wsMessagesReceived.add(1);
            // 100% read receipt when new message arrives
            socket.send(
              `42${JSON.stringify([
                "chat:seenmessages",
                { fromuid: payload.senderUid },
              ])}`,
            );
          }
        } catch (_) {
          // ignore malformed frames
        }
        return;
      }

      // Socket.IO ACK (43<id>[...])
      if (raw.startsWith("43")) {
        const bracketIdx = raw.indexOf("[");
        if (bracketIdx > 2) {
          const ackId = Number(raw.slice(2, bracketIdx));
          const startedAt = pendingAcks.get(ackId);
          if (startedAt !== undefined) {
            pendingAcks.delete(ackId);
            wsAckDuration.add(Date.now() - startedAt);
            const ok = !raw.slice(bracketIdx).includes('"success":false') &&
              raw.slice(bracketIdx) !== "[false]";
            wsAckSuccess.add(ok);
          }
        }
      }
    });

    socket.on("error", function () {
      if (!connected) {
        wsConnectSuccess.add(0);
      }
    });

    // Steady-state human action loop every 2.5s
    socket.setInterval(function () {
      if (!connected) return;

      const roll = Math.random();

      // 40%: Send 1:1 text message
      if (roll < 0.4 && user.friends.length > 0) {
        const touid = pickRandom(user.friends);
        const ackId = ackCounter++;
        pendingAcks.set(ackId, Date.now());
        socket.send(
          `42${ackId}${JSON.stringify([
            "chat:sendmessage",
            {
              touid,
              message: `Load test msg ${Date.now()}`,
              type: "text",
            },
          ])}`,
        );
        wsMessagesSent.add(1);
        return;
      }

      // 15%: Search users
      if (roll < 0.55) {
        const searchTerm = `lt_user_${Math.floor(Math.random() * 150)}`;
        const res = http.get(
          `${BASE_URL}/api/user/search?q=${encodeURIComponent(searchTerm)}`,
          {
            headers,
            tags: { name: "GET /api/user/search" },
          },
        );
        httpSuccessRate.add(res.status === 200);
        return;
      }

      // 5%: Update translation language setting
      if (roll < 0.6) {
        const lang = pickRandom(["spanish", "french", "hindi", "original"]);
        const ackId = ackCounter++;
        pendingAcks.set(ackId, Date.now());
        socket.send(
          `42${ackId}${JSON.stringify([
            "settings:translate:languageChange",
            { language: lang },
          ])}`,
        );
        return;
      }

      // 3%: On-demand batch translation (POST /api/ai/translate)
      if (roll < 0.63 && recentChats.length > 0) {
        const batch = recentChats
          .filter((c) => c.type === "text" && c._id && c.text)
          .slice(0, 8)
          .map((c) => ({ id: c._id, text: c.text }));

        if (batch.length > 0) {
          const res = http.post(
            `${BASE_URL}/api/ai/translate`,
            JSON.stringify({ messages: batch, to: "spanish" }),
            {
              headers,
              tags: { name: "POST /api/ai/translate" },
            },
          );
          httpSuccessRate.add(res.status === 200);
          return;
        }
      }

      // 2%: AI Chatbot (POST /api/ai/chatbot)
      if (roll < 0.65) {
        const res = http.post(
          `${BASE_URL}/api/ai/chatbot`,
          JSON.stringify({
            message: "Give me a quick productivity tip.",
            tone: "friendly",
          }),
          {
            headers,
            tags: { name: "POST /api/ai/chatbot" },
          },
        );
        httpSuccessRate.add(res.status === 200);
        return;
      }

      // 1%: AI Summarize (POST /api/ai/summarize)
      if (roll < 0.66 && recentChats.length >= 2) {
        const conversation = recentChats.slice(0, 6).map((c, idx) => ({
          username: idx % 2 === 0 ? user.username : "Friend",
          message: c.text || "Hello",
        }));
        const res = http.post(
          `${BASE_URL}/api/ai/summarize`,
          JSON.stringify({ conversation, format: "paragraph" }),
          {
            headers,
            tags: { name: "POST /api/ai/summarize" },
          },
        );
        httpSuccessRate.add(res.status === 200);
        return;
      }

      // 1%: Image upload (POST /api/chat/upload) + send image message
      if (roll < 0.67 && user.friends.length > 0) {
        const uploadRes = http.post(
          `${BASE_URL}/api/chat/upload`,
          {
            image: http.file(TINY_PNG_BYTES, "test.png", "image/png"),
          },
          {
            headers: authHeaders(user.token, false),
            tags: { name: "POST /api/chat/upload" },
          },
        );
        const ok = uploadRes.status === 200;
        httpSuccessRate.add(ok);
        if (ok) {
          try {
            const url = uploadRes.json("url");
            if (url) {
              const ackId = ackCounter++;
              pendingAcks.set(ackId, Date.now());
              socket.send(
                `42${ackId}${JSON.stringify([
                  "chat:sendmessage",
                  { touid: pickRandom(user.friends), message: url, type: "image" },
                ])}`,
              );
              wsMessagesSent.add(1);
            }
          } catch (_) {
            // ignore
          }
        }
      }
      // Remaining ~33%: Idle think time (socket stays open receiving messages & pings)
    }, 2500);

    // Hold session open for SESSION_MS then disconnect cleanly
    socket.setTimeout(function () {
      if (connected) {
        socket.send("41");
      }
      socket.close();
    }, SESSION_MS);
  });

  if (!wsRes || wsRes.status !== 101) {
    wsConnectSuccess.add(0);
  }
  sleep(1);
}
