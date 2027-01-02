import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "./env.js";
import { logger } from "./logger.js";

const adapter = new PrismaPg({
  connectionString: env.databaseUrl,
  max: env.dbPoolMax,
});

export const prisma = new PrismaClient({
  adapter,
  log:
    env.logLevel === "debug"
      ? [{ emit: "event", level: "query" }, "warn", "error"]
      : ["error"],
});

if (env.logLevel === "debug") {
  prisma.$on("query", (event) => {
    logger.debug(
      { durationMs: event.duration, query: event.query },
      "Prisma query completed",
    );
  });
}

export default async function connectDatabase(): Promise<void> {
  await prisma.$connect();
  logger.info(
    { poolMax: env.dbPoolMax },
    "PostgreSQL (Prisma) Connected Successfully",
  );
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
