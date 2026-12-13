import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Payload } from "payload";
import { cmsPoolOptions, observeCmsPool } from "./pool";

test("CMS pool stays within the existing budget and retires clients before the gateway timeout", () => {
  const gateway = readFileSync(new URL("../../deploy/cms/gateway/pgbouncer.ini", import.meta.url), "utf8");
  const seconds = Number(/^client_idle_timeout = (\d+)$/m.exec(gateway)![1]);
  assert.equal(cmsPoolOptions.max, 3);
  assert.equal(cmsPoolOptions.min, 0);
  assert.ok(cmsPoolOptions.idleTimeoutMillis < seconds * 1000);
  assert.ok(cmsPoolOptions.maxLifetimeSeconds < seconds);
  assert.equal(cmsPoolOptions.allowExitOnIdle, true);
});

test("background idle disconnects do not throw or leak diagnostics, unexpected errors remain visible", () => {
  const pool = new EventEmitter();
  const records: unknown[] = [];
  observeCmsPool({
    db: { pool },
    logger: {
      warn: (value: unknown) => records.push({ level: "warn", value }),
      error: (value: unknown) => records.push({ level: "error", value }),
    },
  } as unknown as Payload);
  assert.doesNotThrow(() => pool.emit("error", Object.assign(new Error("client_idle_timeout"), { code: "08P01" })));
  assert.doesNotThrow(() => pool.emit("error", Object.assign(new Error("private-host:password"), { code: "ECONNRESET" })));
  assert.doesNotThrow(() => pool.emit("error", Object.assign(new Error("private-query"), { code: "secret://private" })));
  assert.deepEqual(records, [
    { level: "warn", value: { msg: "CMS idle database client disconnected and was removed from the pool.", code: "08P01" } },
    { level: "error", value: { msg: "CMS idle database client disconnected and was removed from the pool.", code: "ECONNRESET" } },
    { level: "error", value: { msg: "CMS idle database client disconnected and was removed from the pool.", code: "UNKNOWN" } },
  ]);
});
