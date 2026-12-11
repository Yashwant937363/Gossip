-- DropIndex
DROP INDEX "chats_receiver_uid_seen_idx";


-- CreatePartialIndex: only index undelivered messages (seen IS NULL)
CREATE INDEX "chats_receiver_uid_seen_null_idx" ON "chats"("receiver_uid") WHERE "seen" IS NULL;
