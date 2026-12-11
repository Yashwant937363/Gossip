-- CreateEnum
CREATE TYPE "FriendRequestStatus" AS ENUM ('Pending', 'Accepted');

-- CreateTable
CREATE TABLE "friend_requests" (
    "id" UUID NOT NULL,
    "sender_uid" VARCHAR(5) NOT NULL,
    "receiver_uid" VARCHAR(5) NOT NULL,
    "status" "FriendRequestStatus" NOT NULL DEFAULT 'Pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "friend_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "friend_requests_receiver_uid_status_idx" ON "friend_requests"("receiver_uid", "status");

-- CreateIndex
CREATE UNIQUE INDEX "friend_requests_sender_uid_receiver_uid_key" ON "friend_requests"("sender_uid", "receiver_uid");

-- AddForeignKey
ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_sender_uid_fkey" FOREIGN KEY ("sender_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_receiver_uid_fkey" FOREIGN KEY ("receiver_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;


-- Prevent self-friend-requests
ALTER TABLE "friend_requests"
  ADD CONSTRAINT "friend_requests_no_self" CHECK ("sender_uid" <> "receiver_uid");
