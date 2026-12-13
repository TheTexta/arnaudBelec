import type { EventEmitter } from "node:events";
import type { PoolConfig } from "pg";

// Keep the existing connection budget; retire idle clients well before the
// gateway's 300s client_idle_timeout when the event loop is running.
export const cmsPoolOptions = {
  max: 3,
  min: 0,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 10000,
  maxLifetimeSeconds: 240,
  allowExitOnIdle: true,
} satisfies PoolConfig;

export function observeCmsPool(pool: EventEmitter, logger: Pick<Console, "warn" | "error"> = console) {
  // pg has already removed an idle client before emitting this event. Without
  // a listener EventEmitter throws, even though no request was using it. This
  // also covers timers being suspended while a serverless instance is frozen.
  // Active query/transaction errors still reject their caller; never replay them.
  pool.on("error", error => {
    const code = "code" in error && typeof error.code === "string" && /^[A-Z0-9_]{1,32}$/.test(error.code) ? error.code : "UNKNOWN";
    const expected = code === "08P01" && error.message === "client_idle_timeout";
    logger[expected ? "warn" : "error"]({
      msg: "CMS idle database client disconnected and was removed from the pool.",
      code,
    });
  });
}
