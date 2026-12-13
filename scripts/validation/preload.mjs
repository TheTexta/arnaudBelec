// Process-local validation guard only. Never write into installed packages.
import "../cms/offline-network.mjs";
import { createRequire } from "node:module";

// Next normally loads ignored .env files even with a clean child environment.
// Disable that loader before Next or Payload is imported; inherited credentials
// are separately excluded by run.mjs.
const require = createRequire(import.meta.url);
const envPath = require.resolve("@next/env");
const nextEnv = require(envPath);
require.cache[envPath].exports = {
  ...nextEnv,
  loadEnvConfig: () => ({ combinedEnv: process.env, parsedEnv: {}, loadedEnvFiles: [] }),
};
