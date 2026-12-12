import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { reviewAdaptivePilot } from "../../lib/media/adaptive-pilot";
import { localOriginal } from "../../lib/cms/original-import/source";

export const HELP = `Arnaud adaptive playback: OFFLINE eligibility review only.
Default/help reads no files. No .env loading, DB, R2, HTTP, encode or writes.

  npm run originals:review-adaptive -- --snapshot /private/snapshot.json --file /local/master.mp4

Requires an exact selected published primary uploaded film snapshot, captured
within 15 minutes, and a complete matching local original (streamed SHA-256).
The input schema and remaining gates are in docs/adaptive-playback-pilot.md.
Output is private review evidence, NOT authorization or a playback manifest.
No option enables playback, uploads, publication, copying or credentials.`;

export function parseArguments(args: string[]) {
  if (args.length === 0 || (args.length === 1 && ["--help", "-h"].includes(args[0]))) return null;
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    if (!["--snapshot", "--file"].includes(flag) || !value || value.startsWith("-") ||
        /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//") || values[flag]) throw new Error("Expected each local --snapshot and --file exactly once.");
    values[flag] = value;
  }
  if (!values["--snapshot"] || !values["--file"]) throw new Error("A local --snapshot and --file are both required.");
  return { snapshot: resolve(values["--snapshot"]), file: resolve(values["--file"]) };
}

async function readSnapshot(path: string) {
  const file = await open(path, "r");
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size < 1 || before.size > 32 * 1024) throw new Error("Expected a regular snapshot no larger than 32 KiB.");
    const bytes = Buffer.alloc(32 * 1024 + 1);
    let count = 0;
    while (count < bytes.length) {
      const { bytesRead } = await file.read(bytes, count, bytes.length - count, count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    const after = await file.stat({ bigint: true });
    if (BigInt(count) !== before.size || after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs) throw new Error("Snapshot changed during read.");
    return JSON.parse(bytes.subarray(0, count).toString("utf8")) as unknown;
  } finally { await file.close(); }
}

export async function main(args: string[]) {
  const options = parseArguments(args);
  if (!options) { console.log(HELP); return; }
  const result = await reviewAdaptivePilot(await readSnapshot(options.snapshot), () => localOriginal(options.file).scan());
  console.log(JSON.stringify(result, null, 2));
  if (!result.eligibleForDerivativeReview) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(() => {
    // Do not echo private paths, input JSON, filesystem diagnostics or probe output.
    console.error("Adaptive pilot review refused. Check the local snapshot schema, freshness and matching original. Playback remains disabled; use --help.");
    process.exitCode = 1;
  });
}
