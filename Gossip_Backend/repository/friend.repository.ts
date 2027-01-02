import { prisma } from "../config/database.js";
import { gossipCache } from "../store/cache.js";

export function canonicalPair(uidA: string, uidB: string): [string, string] {
  if (uidA === uidB) {
    throw new Error("Cannot create a friendship with the same user");
  }
  return uidA < uidB ? [uidA, uidB] : [uidB, uidA];
}

async function getFriendSet(uid: string): Promise<ReadonlySet<string>> {
  const cached = gossipCache.get("friends", uid);
  if (cached) return cached;

  const friendships = await prisma.friendship.findMany({
    where: {
      OR: [{ user1Uid: uid }, { user2Uid: uid }],
    },
    select: { user1Uid: true, user2Uid: true },
  });
  const friendSet = new Set(
    friendships.map((f) => (f.user1Uid === uid ? f.user2Uid : f.user1Uid)),
  );
  gossipCache.set("friends", uid, friendSet);
  return friendSet;
}

export async function addFriend(uidA: string, uidB: string) {
  const [user1Uid, user2Uid] = canonicalPair(uidA, uidB);
  const created = await prisma.friendship.create({
    data: { user1Uid, user2Uid },
  });
  gossipCache.delete("friends", uidA);
  gossipCache.delete("friends", uidB);
  return created;
}

export async function isFriend(uidA: string, uidB: string): Promise<boolean> {
  if (uidA === uidB) return false;

  const cachedA = gossipCache.get("friends", uidA);
  if (cachedA) return cachedA.has(uidB);

  const cachedB = gossipCache.get("friends", uidB);
  if (cachedB) return cachedB.has(uidA);

  const friendsA = await getFriendSet(uidA);
  return friendsA.has(uidB);
}

export async function getFriendUids(uid: string): Promise<string[]> {
  const friendSet = await getFriendSet(uid);
  return Array.from(friendSet);
}

export async function removeFriend(uidA: string, uidB: string) {
  const [user1Uid, user2Uid] = canonicalPair(uidA, uidB);
  const deleted = await prisma.friendship.delete({
    where: { user1Uid_user2Uid: { user1Uid, user2Uid } },
  });
  gossipCache.delete("friends", uidA);
  gossipCache.delete("friends", uidB);
  return deleted;
}
