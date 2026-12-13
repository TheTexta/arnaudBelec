import assert from "node:assert/strict";
import { test } from "node:test";
import { act } from "react";
import { Window } from "happy-dom";
import type { Kind } from "@/lib/cms/model";
import { useDocumentEditor } from "./useDocumentEditor";

test("actual editor autosaves with revision tokens, preserves concurrent typing and pauses on conflicts or unknown outcomes", async () => {
  const window = new Window({ url: "http://localhost/cms/collections/posts/post-id" });
  const previous = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, Element: globalThis.Element };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document, Element: window.Element });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div"); window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const originalTimeout = window.setTimeout.bind(window);
  let autosave: (() => void) | undefined;
  window.setTimeout = ((callback: () => void, delay: number) => {
    if (delay === 1500) { autosave = callback; return 12345; }
    return originalTimeout(callback, delay);
  }) as typeof window.setTimeout;
  const requests: { path: string; body?: Record<string, unknown> }[] = [];
  let held: ((value: Response) => void) | undefined;
  let failure = 0, hold = false;
  const saved = { id: "post-id", title: "Before", slug: "before", excerpt: "", body: null, editRevision: 3, isLive: true, _status: "published" };
  globalThis.fetch = async (input, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path: String(input), body });
    if (!body) return Response.json({ docs: [saved] });
    if (hold) return new Promise<Response>(resolve => { held = resolve; });
    if (failure) return Response.json({ error: failure === 409 ? "Changed in another tab" : "Temporarily unavailable" }, { status: failure });
    return Response.json({ doc: { ...saved, ...body.data, editRevision: Number(body.revision) + 1, _status: "draft" } });
  };
  let editor: ReturnType<typeof useDocumentEditor>;
  function Harness({ kind = "posts", history = false }: { kind?: Kind; history?: boolean }) {
    editor = useDocumentEditor(kind, "post-id", history);
    return <span>{editor.doc.title as string}</span>;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    await act(async () => { editor.change({ ...editor.doc, title: "First edit" }); });
    const unload = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    assert.equal(unload.defaultPrevented, true);
    assert.ok(autosave);
    hold = true;
    await act(async () => { autosave?.(); });
    assert.equal(editor!.busy, "autosave");
    await act(async () => { editor.change({ ...editor.doc, title: "Newer typing" }); });
    await act(async () => { held?.(Response.json({ doc: { ...saved, title: "First edit", editRevision: 4, _status: "draft" } })); });
    assert.equal(editor!.doc.title, "Newer typing");
    assert.equal(editor!.doc.editRevision, 4);
    assert.equal(editor!.dirty, true);
    assert.deepEqual(requests[1].body, { action: "autosave", id: "post-id", revision: 3, data: { title: "First edit", slug: "before", excerpt: "", body: null } });
    hold = false; failure = 409;
    await act(async () => { await editor.command("save"); });
    assert.equal(editor!.block, "conflict");
    assert.equal(editor!.doc.title, "Newer typing");
    const count = requests.length;
    await act(async () => { await editor.command("publish"); });
    assert.equal(requests.length, count);
    Object.assign(window, { confirm: () => false });
    await act(async () => { editor.reload(); });
    assert.equal(editor!.doc.title, "Newer typing", "Cancelled reload keeps local work");
    Object.assign(window, { confirm: () => true });
    await act(async () => { editor.reload(); });
    assert.equal(editor!.doc.title, "Before");
    await act(async () => { editor.change({ ...editor.doc, title: "Keep after renewal failure" }); });
    failure = 503;
    await act(async () => { await editor.command("save"); });
    assert.equal(editor!.block, "uncertain");
    assert.equal(editor!.doc.title, "Keep after renewal failure");
    assert.equal(editor!.dirty, true);
    failure = 0;
    await act(async () => { root.render(<Harness key="history" history />); });
    await act(async () => { await editor.command("restore", { versionId: "historical-version" }); });
    assert.deepEqual(requests.at(-1)?.body, { action: "restore", id: "post-id", revision: 3, versionId: "historical-version" });
    assert.equal(editor!.saved.isLive, true, "Restoring a draft does not withdraw the live snapshot");
    assert.match(editor!.message, /Restored as a private draft/);
    const restoredCount = requests.length;
    await act(async () => { await editor.command("publish"); });
    assert.equal(requests.length, restoredCount, "Historical views cannot publish");
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, previous); environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  }
});
