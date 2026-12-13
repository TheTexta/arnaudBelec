import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { cmsRequest, startCmsSessionRefresh } from "./request";

test("session renewal deduplicates safe read retries, schedules ahead of expiry and never replays mutations", async () => {
  const window = new Window();
  const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  Object.assign(globalThis, { window, document: window.document });
  const calls: { path: string; init?: RequestInit }[] = [];
  let reads = 0, failRenewal = false;
  let scheduled: { callback: () => void; delay: number } | null = null;
  globalThis.setTimeout = ((callback: () => void, delay: number) => {
    scheduled = { callback, delay }; return 1;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = (() => { scheduled = null; }) as typeof clearTimeout;
  const exp = Math.floor(Date.now() / 1000) + 3600;
  globalThis.fetch = async (input, init) => {
    const path = String(input); calls.push({ path, init });
    if (path.endsWith("refresh-token")) return failRenewal ? Response.json({ error: "Expired" }, { status: 401 }) : Response.json({ user: { id: "private-user" }, exp });
    if (init?.method === "POST") return Response.json({ error: "Expired" }, { status: 401 });
    return ++reads <= 2 ? Response.json({ error: "Expired" }, { status: 401 }) : Response.json({ docs: [] });
  };
  let stop: (() => void) | undefined;
  try {
    await Promise.all([cmsRequest("/api/cms/documents/posts"), cmsRequest("/api/cms/documents/videos")]);
    assert.equal(calls.filter(call => call.path.endsWith("refresh-token")).length, 1);
    assert.equal(calls.filter(call => !call.path.endsWith("refresh-token")).length, 4);
    await assert.rejects(cmsRequest("/api/cms/documents/posts", { method: "POST", body: JSON.stringify({ action: "publish", revision: 3 }) }), /not retried/);
    assert.equal(calls.filter(call => call.init?.method === "POST" && !call.path.endsWith("refresh-token")).length, 1);
    assert.equal(calls.filter(call => call.path.endsWith("refresh-token")).length, 1, "A rejected mutation is never automatically replayed");
    const notices: (string | null)[] = [];
    stop = startCmsSessionRefresh(message => notices.push(message));
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(notices.at(-1), null);
    const next = scheduled as { callback: () => void; delay: number } | null;
    assert.ok(next);
    assert.ok(next.delay > 3_530_000 && next.delay <= 3_540_000, "Refresh runs a minute before expiry");
    failRenewal = true;
    next.callback();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.match(notices.at(-1) ?? "", /edits are still here/);
    assert.equal(scheduled, null, "Failed renewal does not spin or redirect");
    for (const call of calls) {
      assert.equal(call.init?.credentials, "same-origin");
      assert.equal(call.init?.cache, "no-store");
    }
    const aborted = new AbortController(); aborted.abort();
    const count = calls.length;
    await assert.rejects(cmsRequest("/api/cms/documents/posts", { signal: aborted.signal }), { name: "AbortError" });
    assert.equal(calls.length, count);
  } finally {
    stop?.(); Object.assign(globalThis, original); await window.happyDOM.close();
  }
});
