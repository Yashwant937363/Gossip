-- CreateEnum
CREATE TYPE "SummarizationFormat" AS ENUM ('paragraph', 'bullet', 'structured');

-- CreateTable
CREATE TABLE "users" (
    "uid" VARCHAR(5) NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "firstname" VARCHAR(100) NOT NULL DEFAULT '',
    "lastname" VARCHAR(100) NOT NULL DEFAULT '',
    "email" VARCHAR(255) NOT NULL,
    "profile" TEXT NOT NULL DEFAULT '',
    "password" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("uid")
);

-- CreateTable
CREATE TABLE "user_settings" (
    "id" UUID NOT NULL,
    "user_uid" VARCHAR(5) NOT NULL,
    "translation_language" VARCHAR(32) NOT NULL DEFAULT 'original',
    "always_translate" BOOLEAN NOT NULL DEFAULT false,
    "summarization_format" "SummarizationFormat" NOT NULL DEFAULT 'paragraph',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_settings_user_uid_key" ON "user_settings"("user_uid");

-- AddForeignKey
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_uid_fkey" FOREIGN KEY ("user_uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;
