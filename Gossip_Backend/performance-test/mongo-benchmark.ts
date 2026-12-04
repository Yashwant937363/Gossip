import { MessageFormat } from "@gossip/shared";
import connectDatabase, { disconnectDatabase } from "../config/database.js";
import { env } from "../config/env.js";
import Chat from "../models/chat.model.js";
import { Friend } from "../models/friend.model.js";
import User from "../models/user.model.js";
import {
  createChatMessage,
  getOlderChatsBetweenUsers,
  getUserChatHistory,
  markDeliveredMessages,
  markMessagesAsSeen,
} from "../repository/chat.repository.js";
import { getFriendUids, isFriend } from "../repository/friend.repository.js";
import { getPendingRequestsForUser } from "../repository/friend-request.repository.js";
import {
  findUserByEmail,
  findUserById,
  findUserByUid,
  findUsersByUids,
  searchUsers,
} from "../repository/user.repository.js";

const WARMUP = Number(process.env.BENCH_WARMUP) || 5;
const ITERATIONS = Number(process.env.BENCH_ITERATIONS) || 50;

interface BenchStats {
  Query: string;
  Iterations: number;
  "Min (ms)": number;
  "Avg (ms)": number;
  "P50 (ms)": number;
  "P95 (ms)": number;
  "P99 (ms)": number;
  "Max (ms)": number;
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function round(n: number): number {
  return Number(n.toFixed(3));
}

async function bench(
  name: string,
  fn: () => Promise<unknown>,
  cleanup?: () => Promise<void>,
): Promise<BenchStats> {
  for (let i = 0; i < WARMUP; i++) {
    await fn();
    if (cleanup) await cleanup();
  }

  const samples: number[] = [];
  for (let i = 0; i < ITERATIONS; i++) {
    const t0 = performance.now();
    await fn();
    const t1 = performance.now();
    samples.push(t1 - t0);
    if (cleanup) await cleanup();
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const sum = samples.reduce((acc, v) => acc + v, 0);

  return {
    Query: name,
    Iterations: ITERATIONS,
    "Min (ms)": round(sorted[0]),
    "Avg (ms)": round(sum / samples.length),
    "P50 (ms)": round(percentile(sorted, 50)),
    "P95 (ms)": round(percentile(sorted, 95)),
    "P99 (ms)": round(percentile(sorted, 99)),
    "Max (ms)": round(sorted[sorted.length - 1]),
  };
}

async function pickSampleContext() {
  const targetUid = process.env.BENCH_UID;
  let user = targetUid
    ? await User.findOne({ uid: targetUid }).lean()
    : null;

  if (!user) {
    const sampleFriend = await Friend.findOne({}).sort({ user1: 1 }).lean();
    if (sampleFriend) {
      user = await User.findOne({ uid: sampleFriend.user1 }).lean();
    }
  }

  if (!user) {
    user = await User.findOne({}).lean();
  }

  if (!user) {
    throw new Error("No users found in MongoDB. Seed or populate data first.");
  }

  const friendUids = await getFriendUids(user.uid);
  const friendUid = friendUids[0] ?? user.uid;
  const searchQuery = user.username.slice(0, 4);
  const beforeDate = new Date();

  return {
    userId: user._id.toString(),
    uid: user.uid,
    email: user.email,
    friendUids: friendUids.length > 0 ? friendUids : [user.uid],
    friendUid,
    searchQuery,
    beforeDate,
  };
}

async function main() {
  if (!env.dbUrl) {
    throw new Error("DATABASE env variable is not set in Gossip_Backend/.env");
  }

  await connectDatabase(env.dbUrl);

  try {
    const ctx = await pickSampleContext();
    console.log(
      `\n[MongoDB Benchmark] Sample user uid=${ctx.uid}, friends=${ctx.friendUids.length}, warmup=${WARMUP}, iterations=${ITERATIONS}\n`,
    );

    let createdChatId: string | null = null;
    const totalStart = performance.now();

    const results: BenchStats[] = [];

    results.push(await bench("findUserById", () => findUserById(ctx.userId)));
    results.push(await bench("findUserByUid", () => findUserByUid(ctx.uid)));
    results.push(
      await bench("findUserByEmail", () => findUserByEmail(ctx.email)),
    );
    results.push(
      await bench("findUsersByUids", () => findUsersByUids(ctx.friendUids)),
    );
    results.push(
      await bench("searchUsers", () =>
        searchUsers(ctx.searchQuery, ctx.userId),
      ),
    );
    results.push(await bench("getFriendUids", () => getFriendUids(ctx.uid)));
    results.push(
      await bench("isFriend", () => isFriend(ctx.uid, ctx.friendUid)),
    );
    results.push(
      await bench("getPendingRequestsForUser", () =>
        getPendingRequestsForUser(ctx.uid),
      ),
    );
    results.push(
      await bench("getUserChatHistory (20/friend)", () =>
        getUserChatHistory(ctx.uid, 20),
      ),
    );
    results.push(
      await bench("getOlderChatsBetweenUsers (20)", () =>
        getOlderChatsBetweenUsers(ctx.uid, ctx.friendUid, ctx.beforeDate, 20),
      ),
    );
    results.push(
      await bench("markDeliveredMessages", () =>
        markDeliveredMessages(ctx.uid),
      ),
    );
    results.push(
      await bench("markMessagesAsSeen", () =>
        markMessagesAsSeen(ctx.friendUid, ctx.uid),
      ),
    );
    results.push(
      await bench(
        "createChatMessage",
        async () => {
          const doc = await createChatMessage({
            senderUid: ctx.uid,
            receiverUid: ctx.friendUid,
            text: "benchmark test message",
            seen: null,
            type: MessageFormat.Text,
            translatedText: [],
          });
          createdChatId = doc._id.toString();
        },
        async () => {
          if (createdChatId) {
            await Chat.deleteOne({ _id: createdChatId });
            createdChatId = null;
          }
        },
      ),
    );

    const totalMs = performance.now() - totalStart;
    console.table(results);
    console.log(`Total benchmark wall time: ${round(totalMs)} ms`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error("MongoDB benchmark failed:", err);
  process.exit(1);
});
