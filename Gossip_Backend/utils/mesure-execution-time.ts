import { performance } from "node:perf_hooks";
import type { Request } from "express";
import { logger } from "../config/logger.js";

export async function measureExecutionTime<T>(
  operation: string,
  callback: () => Promise<T>,
  req?: Request,
): Promise<T> {
  const start = performance.now();
  const log = req?.log ?? logger;

  try {
    const result = await callback();

    log.info(
      {
        operation,
        durationMs: Number((performance.now() - start).toFixed(2)),
      },
      "Operation completed",
    );

    return result;
  } catch (error) {
    log.error(
      {
        err: error,
        operation,
        durationMs: Number((performance.now() - start).toFixed(2)),
      },
      "Operation failed",
    );

    throw error;
  }
}
