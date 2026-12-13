import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { offlineEnvironment } from "./run.mjs";

test("validation environment excludes credentials, integration overrides and inherited preloads", () => {
  const env = offlineEnvironment("test", {
    PATH: "/local/bin", HOME: "/local/home", TMPDIR: "/local/tmp",
    SUPABASE_SERVICE_ROLE_KEY: "must-not-inherit", NEXT_PUBLIC_SUPABASE_URL: "https://private.invalid",
    ARNAUD_CMS_ENABLED: "true", R2_SECRET_ACCESS_KEY: "must-not-inherit",
    NODE_OPTIONS: "--require=private-hook", ARNAUD_MEDIA_PATCH_PG_PORT: "5432",
    ARNAUD_INFRA_ADAPTER: "/private/adapter", PAYLOAD_DROP_DATABASE: "true",
  });
  assert.equal(env.PATH, "/local/bin");
  assert.equal(env.ARNAUD_CMS_ENABLED, "false");
  assert.equal(env.NODE_ENV, "test");
  assert.equal(env.ARNAUD_CMS_DATABASE_URL, "postgresql://127.0.0.1:1/must-not-connect");
  for (const key of ["SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_URL", "R2_SECRET_ACCESS_KEY", "ARNAUD_MEDIA_PATCH_PG_PORT", "ARNAUD_INFRA_ADAPTER", "PAYLOAD_DROP_DATABASE"]) assert.equal(env[key], undefined);
  assert.doesNotMatch(env.NODE_OPTIONS, /private-hook/);
});

test("validation preload suppresses Next .env loading and blocks non-loopback Node I/O", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", `
    import assert from "node:assert/strict";
    import { createRequire } from "node:module";
    import net from "node:net";
    const require = createRequire(import.meta.url);
    assert.deepEqual(require("@next/env").loadEnvConfig(process.cwd()).loadedEnvFiles, []);
    assert.throws(() => net.connect({ host: "private.invalid", port: 443 }), /Offline validation blocked/);
    assert.throws(() => fetch("https://private.invalid"), /Offline validation blocked/);
  `], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    env: offlineEnvironment("test"), encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
});
