-- CreateTable
CREATE TABLE "friendships" (
    "id" UUID NOT NULL,
    "user1_uid" VARCHAR(5) NOT NULL,
    "user2_uid" VARCHAR(5) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friendships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "friendships_user2_uid_idx" ON "friendships"("user2_uid");

-- CreateIndex
CREATE UNIQUE INDEX "friendships_user1_uid_user2_uid_key" ON "friendships"("user1_uid", "user2_uid");

-- AddForeignKey
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user1_uid_fkey" FOREIGN KEY ("user1_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user2_uid_fkey" FOREIGN KEY ("user2_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;


-- Prevent self-friendships and enforce canonical ordering (user1_uid < user2_uid)
ALTER TABLE "friendships"
  ADD CONSTRAINT "friendships_no_self" CHECK ("user1_uid" <> "user2_uid"),
  ADD CONSTRAINT "friendships_canonical_order" CHECK ("user1_uid" < "user2_uid");
