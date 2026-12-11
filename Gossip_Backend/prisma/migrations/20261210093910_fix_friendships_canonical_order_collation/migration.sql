-- Use POSIX/byte collation ("C") so Postgres string ordering matches JS (<)
ALTER TABLE "friendships"
  DROP CONSTRAINT "friendships_canonical_order",
  ADD CONSTRAINT "friendships_canonical_order" CHECK ("user1_uid" COLLATE "C" < "user2_uid" COLLATE "C");
