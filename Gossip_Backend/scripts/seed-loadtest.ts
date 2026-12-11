import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MessageFormat, type MessageType, SUMMARIZATION_FORMATS } from "@gossip/shared";
import connectDatabase, {
  disconnectDatabase,
  prisma,
} from "../config/database.js";
import { env } from "../config/env.js";
import { getHash } from "../services/bcrypt.service.js";
import { generateToken } from "../services/jwt.service.js";
import type { JWTPayload } from "../types/auth.types.js";

interface SeedConfig {
  users: number;
  minFriends: number;
  maxFriends: number;
  minMsgs: number;
  maxMsgs: number;
  translatePct: number;
  batchSize: number;
  clear: boolean;
  dryRun: boolean;
  outPath: string;
}

interface SeededUserExport {
  uid: string;
  username: string;
  email: string;
  token: string;
  alwaysTranslate: boolean;
  language: string;
  friends: string[];
}

const SAMPLE_MESSAGES = [
  "Hey, how is your day going?",
  "Did you check the latest project update?",
  "Let's catch up around 6 PM today.",
  "Sounds good, I will send over the details shortly.",
  "Are we still on for the meeting tomorrow morning?",
  "Just finished reviewing the notes, looks solid!",
  "Haha, that makes total sense.",
  "Can you share the link when you get a minute?",
  "On my way now, be there in 10 minutes.",
  "Thanks for the help earlier, really appreciate it!",
];

const TRANSLATE_LANGUAGES = ["spanish", "french", "hindi"] as const;

function parseArgs(argv: string[]): SeedConfig {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const defaultOut = path.resolve(__dirname, "../../load-tests/users.json");

  const getNum = (flag: string, fallback: number): number => {
    const match = argv.find((a) => a.startsWith(`--${flag}=`));
    if (!match) return fallback;
    const val = Number(match.split("=")[1]);
    return Number.isFinite(val) && val >= 0 ? val : fallback;
  };

  const outArg = argv.find((a) => a.startsWith("--out="));

  return {
    users: getNum("users", 5000),
    minFriends: getNum("min-friends", 5),
    maxFriends: getNum("max-friends", 20),
    minMsgs: getNum("min-msgs", 50),
    maxMsgs: getNum("max-msgs", 200),
    translatePct: getNum("translate-pct", 20),
    batchSize: getNum("batch-size", 5000),
    clear: argv.includes("--clear"),
    dryRun: argv.includes("--dry-run"),
    outPath: outArg ? path.resolve(outArg.split("=")[1]) : defaultOut,
  };
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Generates a unique 5-character UID starting with 'L' (e.g. L0000 .. Lzzzz),
 * supporting up to 1,679,616 distinct load-test users.
 */
function makeLoadTestUid(index: number): string {
  return "L" + index.toString(36).padStart(4, "0");
}

function buildFriendshipGraph(
  uids: string[],
  minFriends: number,
  maxFriends: number,
): { edges: Array<{ user1: string; user2: string }>; adj: Map<string, string[]> } {
  const n = uids.length;
  const adjSets = Array.from({ length: n }, () => new Set<number>());
  const targetDegrees = Array.from({ length: n }, () =>
    randInt(minFriends, Math.min(maxFriends, n - 1)),
  );
  const edges: Array<{ user1: string; user2: string }> = [];

  for (let i = 0; i < n; i++) {
    let attempts = 0;
    const maxAttempts = n * 2;
    while (adjSets[i].size < targetDegrees[i] && attempts < maxAttempts) {
      attempts++;
      const j = randInt(0, n - 1);
      if (i === j) continue;
      if (adjSets[i].has(j)) continue;
      if (adjSets[j].size >= maxFriends) continue;

      adjSets[i].add(j);
      adjSets[j].add(i);

      const u1 = uids[i];
      const u2 = uids[j];
      edges.push(u1 < u2 ? { user1: u1, user2: u2 } : { user1: u2, user2: u1 });
    }
  }

  const adj = new Map<string, string[]>();
  for (let i = 0; i < n; i++) {
    adj.set(
      uids[i],
      Array.from(adjSets[i], (idx) => uids[idx]),
    );
  }

  return { edges, adj };
}

async function clearPreviousLoadTestData(): Promise<void> {
  const userRes = await prisma.user.deleteMany({
    where: { email: { endsWith: "@loadtest.gossip.com" } },
  });
  console.log(
    `Cleared previous load-test data: ${userRes.count} users (cascaded settings, friendships, and chats)`,
  );
}

async function seed(): Promise<void> {
  const cfg = parseArgs(process.argv.slice(2));
  console.log("Seed configuration:", cfg);

  if (!cfg.dryRun && (!env.databaseUrl || !env.jwtSecret)) {
    throw new Error(
      "DATABASE_URL and JWT_SECRET must be configured in Gossip_Backend/.env",
    );
  }

  const uids = Array.from({ length: cfg.users }, (_, i) => makeLoadTestUid(i));
  const { edges, adj } = buildFriendshipGraph(
    uids,
    cfg.minFriends,
    cfg.maxFriends,
  );

  const avgMsgs = (cfg.minMsgs + cfg.maxMsgs) / 2;
  const estChats = Math.round(edges.length * avgMsgs);
  console.log(
    `Planned graph: ${cfg.users} users, ${edges.length} friendships, ~${estChats.toLocaleString()} chat messages`,
  );

  if (cfg.dryRun) {
    console.log("Dry run complete. No database writes performed.");
    return;
  }

  await connectDatabase();

  try {
    if (cfg.clear) {
      await clearPreviousLoadTestData();
    }

    const sharedPasswordHash = await getHash("LoadTestPass123!");
    const exportedUsers: SeededUserExport[] = [];

    console.log("Inserting users...");
    for (let start = 0; start < cfg.users; start += cfg.batchSize) {
      const end = Math.min(start + cfg.batchSize, cfg.users);
      const userBatch = [];
      const settingsBatch = [];

      for (let i = start; i < end; i++) {
        const uid = uids[i];
        const alwaysTranslate = i % 100 < cfg.translatePct;
        const language = alwaysTranslate
          ? TRANSLATE_LANGUAGES[i % TRANSLATE_LANGUAGES.length]
          : "original";
        const format =
          SUMMARIZATION_FORMATS[i % SUMMARIZATION_FORMATS.length];
        const username = `lt_user_${i}`;
        const email = `lt_user_${i}@loadtest.gossip.com`;

        userBatch.push({
          uid,
          username,
          firstname: "Load",
          lastname: `User${i}`,
          email,
          profile: "",
          password: sharedPasswordHash,
        });
        settingsBatch.push({
          userUid: uid,
          translationLanguage: language,
          alwaysTranslate,
          summarizationFormat: format,
        });

        const token = generateToken<JWTPayload>({ id: uid, uid });
        exportedUsers.push({
          uid,
          username,
          email,
          token,
          alwaysTranslate,
          language,
          friends: adj.get(uid) || [],
        });
      }

      await prisma.user.createMany({ data: userBatch, skipDuplicates: true });
      await prisma.userSettings.createMany({
        data: settingsBatch,
        skipDuplicates: true,
      });
      console.log(`  Users inserted: ${end}/${cfg.users}`);
    }

    console.log("Inserting friendships...");
    for (let start = 0; start < edges.length; start += cfg.batchSize) {
      const end = Math.min(start + cfg.batchSize, edges.length);
      const friendBatch = edges.slice(start, end).map((e) => ({
        user1Uid: e.user1,
        user2Uid: e.user2,
      }));
      await prisma.friendship.createMany({
        data: friendBatch,
        skipDuplicates: true,
      });
    }
    console.log(`  Friendships inserted: ${edges.length}`);

    console.log("Inserting historical chat messages (streamed batches)...");
    let chatBatch: Array<{
      senderUid: string;
      receiverUid: string;
      text: string;
      seen: boolean;
      type: MessageType;
      createdAt: Date;
      updatedAt: Date;
    }> = [];
    let totalChats = 0;
    const baseTimeMs = Date.now() - 30 * 24 * 60 * 60 * 1000;

    for (let eIdx = 0; eIdx < edges.length; eIdx++) {
      const { user1, user2 } = edges[eIdx];
      const msgCount = randInt(cfg.minMsgs, cfg.maxMsgs);

      for (let m = 0; m < msgCount; m++) {
        const u1Sends = (m + eIdx) % 2 === 0;
        const ts = new Date(baseTimeMs + m * 60_000 + eIdx * 100);
        const isLast = m === msgCount - 1;

        chatBatch.push({
          senderUid: u1Sends ? user1 : user2,
          receiverUid: u1Sends ? user2 : user1,
          text: SAMPLE_MESSAGES[(m + eIdx) % SAMPLE_MESSAGES.length],
          seen: isLast ? false : true,
          type: MessageFormat.Text,
          createdAt: ts,
          updatedAt: ts,
        });

        if (chatBatch.length >= cfg.batchSize) {
          await prisma.chat.createMany({ data: chatBatch });
          totalChats += chatBatch.length;
          chatBatch = [];
          if (totalChats % 100_000 === 0) {
            console.log(`  Chats inserted: ${totalChats.toLocaleString()}...`);
          }
        }
      }
    }

    if (chatBatch.length > 0) {
      await prisma.chat.createMany({ data: chatBatch });
      totalChats += chatBatch.length;
    }
    console.log(`  Total chats inserted: ${totalChats.toLocaleString()}`);

    await fs.mkdir(path.dirname(cfg.outPath), { recursive: true });
    await fs.writeFile(cfg.outPath, JSON.stringify(exportedUsers));
    console.log(`Wrote ${exportedUsers.length} user credentials to ${cfg.outPath}`);
  } finally {
    await disconnectDatabase();
  }
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
