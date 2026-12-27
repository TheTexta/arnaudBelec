import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const preload = fileURLToPath(new URL("./preload.mjs", import.meta.url));

export function offlineEnvironment(mode, inherited = process.env) {
  const env = {};
  for (const key of ["PATH", "HOME", "TMPDIR", "SYSTEMROOT", "WINDIR"]) {
    if (inherited[key]) env[key] = inherited[key];
  }
  if (mode === "e2e" && inherited.DEX_EVIDENCE_DIR) env.DEX_EVIDENCE_DIR = inherited.DEX_EVIDENCE_DIR;
  return {
    ...env,
    NODE_ENV: mode === "test" || mode === "coverage" ? "test" : "production",
    NODE_OPTIONS: `--import=${JSON.stringify(preload)}`,
    NEXT_TELEMETRY_DISABLED: "1",
    ARNAUD_CMS_ENABLED: "false",
    ARNAUD_SITE_EXPANSION_ENABLED: "false",
    ARNAUD_NEWSLETTER_ENABLED: "false",
    ARNAUD_ADAPTIVE_PLAYBACK_ENABLED: "false",
    ARNAUD_BLOG_UPLOADS_ENABLED: "false",
    ARNAUD_CMS_DATABASE_URL: "postgresql://127.0.0.1:1/must-not-connect",
  };
}

async function testFiles(directory) {
  const entries = await readdir(new URL(`../../${directory}/`, import.meta.url), { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return testFiles(path);
    return /\.test\.(?:mjs|ts|tsx)$/.test(entry.name) ? [path] : [];
  }));
  return files.flat().sort();
}

async function run(mode) {
  let args;
  if (mode === "test" || mode === "coverage") {
    const files = (await Promise.all(["lib", "components", "scripts"].map(testFiles))).flat();
    files.push("scripts/validation/check-index-preview.mjs");
    // PGlite/native-media fixtures can be memory-heavy; keep them serial.
    const coverage = mode === "coverage" ? [
      "--experimental-test-coverage",
      "--test-coverage-include=app/**",
      "--test-coverage-include=components/**",
      "--test-coverage-include=lib/**",
      "--test-coverage-include=scripts/**",
      "--test-coverage-exclude=**/*.test.*",
    ] : [];
    args = ["--import", "tsx", "--test", "--test-concurrency=1", ...coverage, ...files];
  } else if (mode === "build") {
    args = ["node_modules/next/dist/bin/next", "build", "--webpack"];
  } else if (mode === "e2e") {
    args = ["scripts/cms/verify-disabled-build.mjs", "--browser"];
  } else {
    throw new Error("Usage: node scripts/validation/run.mjs test|coverage|build|e2e");
  }
  const child = spawn(process.execPath, args, { cwd: root, env: offlineEnvironment(mode), stdio: "inherit" });
  child.once("error", () => { console.error("Offline validation could not start."); process.exitCode = 1; });
  child.once("exit", (code, signal) => {
    if (signal) console.error(`Offline validation stopped by ${signal}.`);
    process.exitCode = code ?? 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv[2]);
}
