// Local read-only diagnostics: no .env, providers, subprocesses or writes.
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, root), "utf8"));
const pkg = await json("package.json");
const lock = await json("package-lock.json");
const [major, minor, patch] = process.versions.node.split(".").map(Number);
const supported = (major === 22 && (minor > 23 || minor === 23 && patch >= 4)) ||
  major > 24 || (major === 24 && (minor > 22 || minor === 22 && patch >= 1));
const failures = [];
console.log(`Node ${process.versions.node}: ${supported ? "supported" : `unsupported (requires ${pkg.engines.node})`}`);
if (!supported) failures.push("Select a supported Node version before validation.");
let checked = 0;
for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).sort()) {
  const expected = lock.packages?.[`node_modules/${name}`]?.version;
  try {
    const installed = await json(`node_modules/${name}/package.json`);
    if (!expected || installed.version !== expected) failures.push(`${name}: installed version does not match package-lock.json.`);
    checked++;
  } catch {
    failures.push(`${name}: missing or unreadable installed package.`);
  }
}
console.log(`Dependencies: ${checked} direct packages inspected against the lockfile.`);
console.log("No environment files or services were accessed.");
for (const failure of failures) console.error(failure);
if (failures.length) process.exitCode = 1;
