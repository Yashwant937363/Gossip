-- CreateEnum
CREATE TYPE "MessageFormat" AS ENUM ('text', 'image');

-- CreateTable
CREATE TABLE "chats" (
    "id" UUID NOT NULL,
    "sender_uid" VARCHAR(5) NOT NULL,
    "receiver_uid" VARCHAR(5) NOT NULL,
    "text" TEXT NOT NULL,
    "seen" BOOLEAN,
    "type" "MessageFormat" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_translations" (
    "id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "language" VARCHAR(32) NOT NULL,
    "translated_text" TEXT NOT NULL,

    CONSTRAINT "chat_translations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chats_sender_uid_receiver_uid_created_at_idx" ON "chats"("sender_uid", "receiver_uid", "created_at" DESC);

-- CreateIndex
CREATE INDEX "chats_receiver_uid_sender_uid_created_at_idx" ON "chats"("receiver_uid", "sender_uid", "created_at" DESC);

-- CreateIndex
CREATE INDEX "chats_receiver_uid_seen_idx" ON "chats"("receiver_uid", "seen");

-- CreateIndex
CREATE UNIQUE INDEX "chat_translations_chat_id_language_key" ON "chat_translations"("chat_id", "language");

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_sender_uid_fkey" FOREIGN KEY ("sender_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_receiver_uid_fkey" FOREIGN KEY ("receiver_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_translations" ADD CONSTRAINT "chat_translations_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;
