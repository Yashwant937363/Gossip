import { prisma } from "../config/database.js";

export function canonicalPair(uidA: string, uidB: string): [string, string] {
  if (uidA === uidB) {
    throw new Error("Cannot create a friendship with the same user");
  }
  return uidA < uidB ? [uidA, uidB] : [uidB, uidA];
}

export async function addFriend(uidA: string, uidB: string) {
  const [user1Uid, user2Uid] = canonicalPair(uidA, uidB);
  return await prisma.friendship.create({
    data: { user1Uid, user2Uid },
  });
}

export async function isFriend(uidA: string, uidB: string): Promise<boolean> {
  if (uidA === uidB) return false;
  const [user1Uid, user2Uid] = canonicalPair(uidA, uidB);
  const exists = await prisma.friendship.findUnique({
    where: { user1Uid_user2Uid: { user1Uid, user2Uid } },
    select: { id: true },
  });
  return Boolean(exists);
}

export async function getFriendUids(uid: string): Promise<string[]> {
  const friendships = await prisma.friendship.findMany({
    where: {
      OR: [{ user1Uid: uid }, { user2Uid: uid }],
    },
    select: { user1Uid: true, user2Uid: true },
  });
  return friendships.map((f) => (f.user1Uid === uid ? f.user2Uid : f.user1Uid));
}

export async function removeFriend(uidA: string, uidB: string) {
  const [user1Uid, user2Uid] = canonicalPair(uidA, uidB);
  return await prisma.friendship.delete({
    where: { user1Uid_user2Uid: { user1Uid, user2Uid } },
  });
}
