import { MessageFormat } from "@gossip/shared";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { env } from "../config/env.js";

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

// --- Native MongoDB Driver Queries ---

async function findUserById(db: Db, id: string) {
  return db.collection("users").findOne({ _id: new ObjectId(id) });
}

async function findUserByUid(db: Db, uid: string) {
  return db.collection("users").findOne({ uid });
}

async function findUserByEmail(db: Db, email: string) {
  return db.collection("users").findOne({ email });
}

async function findUsersByUids(db: Db, uids: string[]) {
  if (uids.length === 0) return [];
  return db
    .collection("users")
    .find(
      { uid: { $in: uids } },
      { projection: { uid: 1, profile: 1, username: 1, _id: 0 } },
    )
    .toArray();
}

async function searchUsers(db: Db, query: string, excludeUserId: string) {
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(escaped, "i");
  return db
    .collection("users")
    .find(
      {
        _id: { $ne: new ObjectId(excludeUserId) },
        $or: [
          { uid: regex },
          { username: regex },
          { firstname: regex },
          { lastname: regex },
        ],
      },
      { projection: { uid: 1, username: 1, profile: 1, _id: 0 } },
    )
    .limit(5)
    .toArray();
}

async function getFriendUids(db: Db, uid: string): Promise<string[]> {
  const friendships = await db
    .collection("friends")
    .find({ $or: [{ user1: uid }, { user2: uid }] })
    .toArray();
  return friendships.map((f) =>
    f.user1 === uid ? (f.user2 as string) : (f.user1 as string),
  );
}

async function isFriend(db: Db, uidA: string, uidB: string): Promise<boolean> {
  const [user1, user2] = uidA < uidB ? [uidA, uidB] : [uidB, uidA];
  const doc = await db
    .collection("friends")
    .findOne({ user1, user2 }, { projection: { _id: 1 } });
  return Boolean(doc);
}

async function getPendingRequestsForUser(db: Db, receiverUid: string) {
  return db
    .collection("friendrequests")
    .find({ receiverUid, status: "Pending" })
    .toArray();
}

async function getUserChatHistory(db: Db, uid: string, perFriendLimit = 20) {
  const results = await db
    .collection("chats")
    .aggregate([
      {
        $match: {
          $or: [{ senderUid: uid }, { receiverUid: uid }],
        },
      },
      {
        $group: {
          _id: {
            $cond: [{ $eq: ["$senderUid", uid] }, "$receiverUid", "$senderUid"],
          },
          messages: {
            $topN: {
              n: perFriendLimit,
              sortBy: { createdAt: -1 },
              output: "$$ROOT",
            },
          },
        },
      },
      {
        $set: {
          messages: {
            $sortArray: {
              input: "$messages",
              sortBy: { createdAt: 1 },
            },
          },
        },
      },
      {
        $group: {
          _id: null,
          friends: {
            $push: {
              k: "$_id",
              v: { messages: "$messages" },
            },
          },
        },
      },
      { $project: { _id: 0, friends: 1 } },
      {
        $replaceRoot: {
          newRoot: { $arrayToObject: "$friends" },
        },
      },
    ])
    .toArray();

  return results[0] ?? {};
}

async function getOlderChatsBetweenUsers(
  db: Db,
  uid: string,
  friendUid: string,
  before: Date,
  limit = 20,
) {
  const docs = await db
    .collection("chats")
    .find(
      {
        $or: [
          { senderUid: uid, receiverUid: friendUid },
          { senderUid: friendUid, receiverUid: uid },
        ],
        createdAt: { $lt: before },
      },
      { projection: { __v: 0 } },
    )
    .sort({ createdAt: -1 })
    .limit(limit + 1)
    .toArray();

  const hasMore = docs.length > limit;
  const messages = (hasMore ? docs.slice(0, limit) : docs).reverse();
  return { messages, hasMore };
}

async function markDeliveredMessages(db: Db, receiverUid: string) {
  return db
    .collection("chats")
    .updateMany({ receiverUid, seen: null }, { $set: { seen: false } });
}

async function markMessagesAsSeen(
  db: Db,
  senderUid: string,
  receiverUid: string,
) {
  return db
    .collection("chats")
    .updateMany({ senderUid, receiverUid }, { $set: { seen: true } });
}

async function createChatMessage(
  db: Db,
  senderUid: string,
  receiverUid: string,
  text: string,
) {
  const now = new Date();
  const res = await db.collection("chats").insertOne({
    senderUid,
    receiverUid,
    text,
    seen: null,
    type: MessageFormat.Text,
    translatedText: [],
    createdAt: now,
    updatedAt: now,
  });
  return res.insertedId;
}

async function pickSampleContext(db: Db) {
  const targetUid = process.env.BENCH_UID;
  let user = targetUid
    ? await db.collection("users").findOne({ uid: targetUid })
    : null;

  if (!user) {
    const sampleFriend = await db
      .collection("friends")
      .findOne({}, { sort: { user1: 1 } });
    if (sampleFriend) {
      user = await db.collection("users").findOne({ uid: sampleFriend.user1 });
    }
  }

  if (!user) {
    user = await db.collection("users").findOne({});
  }

  if (!user) {
    throw new Error("No users found in MongoDB. Seed or populate data first.");
  }

  const uid = user.uid as string;
  const friendUids = await getFriendUids(db, uid);
  const friendUid = friendUids[0] ?? uid;

  return {
    userId: user._id.toString(),
    uid,
    email: user.email as string,
    friendUids: friendUids.length > 0 ? friendUids : [uid],
    friendUid,
    searchQuery: (user.username as string).slice(0, 4),
    beforeDate: new Date(),
  };
}

async function main() {
  if (!env.dbUrl) {
    throw new Error("DATABASE env variable is not set in Gossip_Backend/.env");
  }

  const client = new MongoClient(env.dbUrl, { maxPoolSize: 20 });
  await client.connect();

  try {
    const db = client.db();
    const ctx = await pickSampleContext(db);
    console.log(
      `\n[MongoDB Native Driver Benchmark] Sample user uid=${ctx.uid}, friends=${ctx.friendUids.length}, warmup=${WARMUP}, iterations=${ITERATIONS}\n`,
    );

    let createdChatId: ObjectId | null = null;
    const totalStart = performance.now();

    const results: BenchStats[] = [];

    results.push(await bench("findUserById", () => findUserById(db, ctx.userId)));
    results.push(await bench("findUserByUid", () => findUserByUid(db, ctx.uid)));
    results.push(
      await bench("findUserByEmail", () => findUserByEmail(db, ctx.email)),
    );
    results.push(
      await bench("findUsersByUids", () => findUsersByUids(db, ctx.friendUids)),
    );
    results.push(
      await bench("searchUsers", () =>
        searchUsers(db, ctx.searchQuery, ctx.userId),
      ),
    );
    results.push(
      await bench("getFriendUids", () => getFriendUids(db, ctx.uid)),
    );
    results.push(
      await bench("isFriend", () => isFriend(db, ctx.uid, ctx.friendUid)),
    );
    results.push(
      await bench("getPendingRequestsForUser", () =>
        getPendingRequestsForUser(db, ctx.uid),
      ),
    );
    results.push(
      await bench("getUserChatHistory (20/friend)", () =>
        getUserChatHistory(db, ctx.uid, 20),
      ),
    );
    results.push(
      await bench("getOlderChatsBetweenUsers (20)", () =>
        getOlderChatsBetweenUsers(
          db,
          ctx.uid,
          ctx.friendUid,
          ctx.beforeDate,
          20,
        ),
      ),
    );
    results.push(
      await bench("markDeliveredMessages", () =>
        markDeliveredMessages(db, ctx.uid),
      ),
    );
    results.push(
      await bench("markMessagesAsSeen", () =>
        markMessagesAsSeen(db, ctx.friendUid, ctx.uid),
      ),
    );
    results.push(
      await bench(
        "createChatMessage",
        async () => {
          createdChatId = await createChatMessage(
            db,
            ctx.uid,
            ctx.friendUid,
            "benchmark test message",
          );
        },
        async () => {
          if (createdChatId) {
            await db.collection("chats").deleteOne({ _id: createdChatId });
            createdChatId = null;
          }
        },
      ),
    );

    const totalMs = performance.now() - totalStart;
    console.table(results);
    console.log(`Total benchmark wall time: ${round(totalMs)} ms`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error("MongoDB native driver benchmark failed:", err);
  process.exit(1);
});
