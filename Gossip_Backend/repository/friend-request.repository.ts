import { FriendRequestStatus } from "@gossip/shared";
import { prisma } from "../config/database.js";
import { gossipCache } from "../store/cache.js";
import { canonicalPair } from "./friend.repository.js";

export async function findFriendRequestBetween(uidA: string, uidB: string) {
  return await prisma.friendRequest.findFirst({
    where: {
      OR: [
        { senderUid: uidA, receiverUid: uidB },
        { senderUid: uidB, receiverUid: uidA },
      ],
    },
  });
}

export async function createFriendRequest(
  senderUid: string,
  receiverUid: string,
) {
  return await prisma.friendRequest.create({
    data: {
      senderUid,
      receiverUid,
      status: FriendRequestStatus.PENDING,
    },
  });
}

export async function updateFriendRequestStatus(
  requestId: string,
  status: FriendRequestStatus,
) {
  return await prisma.friendRequest.update({
    where: { id: requestId },
    data: { status },
  });
}

export async function acceptFriendRequest(
  requestId: string,
  senderUid: string,
  receiverUid: string,
) {
  const [user1Uid, user2Uid] = canonicalPair(senderUid, receiverUid);
  const result = await prisma.$transaction(async (tx) => {
    const updatedRequest = await tx.friendRequest.update({
      where: { id: requestId },
      data: { status: FriendRequestStatus.ACCEPTED },
    });
    const friendship = await tx.friendship.create({
      data: { user1Uid, user2Uid },
    });
    return { updatedRequest, friendship };
  });
  gossipCache.delete("friends", senderUid);
  gossipCache.delete("friends", receiverUid);
  return result;
}

export async function deleteFriendRequestById(requestId: string) {
  return await prisma.friendRequest.delete({
    where: { id: requestId },
  });
}

export async function getPendingRequestsForUser(receiverUid: string) {
  return await prisma.friendRequest.findMany({
    where: {
      receiverUid,
      status: FriendRequestStatus.PENDING,
    },
  });
}
