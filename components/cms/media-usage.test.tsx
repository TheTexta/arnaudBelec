import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { Window } from "happy-dom";
import type { DefaultCellComponentProps } from "payload";
import type { MediaUsageReport } from "@/lib/cms/media-usage";
import { MediaUsageSummary } from "./MediaUsageSummary";

const id = "12345678-1234-4234-8234-123456789abc";
const otherId = "22345678-1234-4234-8234-123456789abc";
function report(): MediaUsageReport {
  return {
    mediaId: id, checkedAt: "2026-12-12T12:00:00.000Z", visibility: "private", verified: true,
    usage: [{ source: "posts", title: "Private <script>title</script>", state: "latest-draft", retainedOnly: false, href: `/cms/collections/posts/${otherId}/versions/${id}`, updatedAt: "2026-12-12T11:00:00.000Z" }],
    coverage: [{ source: "posts", area: "main", state: "complete" }, { source: "posts", area: "versions", state: "complete" }],
  };
}

test("usage summary clearly separates visibility, draft/history, incomplete coverage and retention limits", () => {
  const value = report();
  let html = renderToStaticMarkup(<MediaUsageSummary report={value} />);
  assert.match(html, /New public access denied/);
  assert.match(html, /Latest saved draft/);
  assert.match(html, /&lt;script&gt;title&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>|safe to delete|unused|not used/i);
  assert.match(html, /not a deletion or retention assessment/);
  assert.match(html, /Unsaved edits, external links/);
  assert.match(html, /60 seconds/);
  value.visibility = "unknown";
  value.coverage.push({ source: "videos", area: "main", state: "limited" }, { source: "site-settings", area: "versions", state: "unavailable" });
  html = renderToStaticMarkup(<MediaUsageSummary report={value} />);
  assert.match(html, /Public visibility could not be confirmed/);
  assert.match(html, /Coverage is incomplete/);
  assert.match(html, /first 25 matches only/);
  assert.match(html, /check unavailable/);
  value.visibility = "public";
  value.usage[0] = { ...value.usage[0], state: "published", retainedOnly: true };
  html = renderToStaticMarkup(<MediaUsageSummary report={value} />);
  assert.match(html, /Public access allowed/);
  assert.match(html, /Retained selection only/);
});

test("empty and unverified summaries avoid claiming no use or that history can be removed", () => {
  const value = report(); value.usage = []; value.verified = false;
  const html = renderToStaticMarkup(<MediaUsageSummary report={value} />);
  assert.match(html, /not verified/);
  assert.match(html, /No matching saved relationships found in the completed checks/);
  assert.doesNotMatch(html, /safe to delete|unused|not used/i);
});

// Import the actual client components, substituting only Payload's document-ID
// context and CSS bundler. No Next process, filesystem fixture or HTTP server.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "@payloadcms/ui") return { url: `data:text/javascript,export const useDocumentInfo=()=>({id:${JSON.stringify(id)}});`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { MediaUsageCell, MediaUsageField } = await import("./MediaUsage");
hooks.deregister();

test("actual client UI is on-demand in the library, refreshes authenticated checks, and suppresses aborted old identities", async () => {
  const window = new Window();
  const previous = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const calls: { url: string; init?: RequestInit }[] = [];
  let reject = false;
  const props = (mediaId: string): DefaultCellComponentProps => ({ cellData: undefined, collectionSlug: "media", field: { name: "usage", type: "ui", admin: {} }, rowData: { id: mediaId } });
  const original = report();
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return reject ? Response.json({ error: "Private failure text" }, { status: 403 }) : Response.json(original);
  };
  try {
    await act(async () => { root.render(<MediaUsageCell {...props(id)} />); });
    assert.equal(calls.length, 0, "Library mount must not scan every visible row.");
    assert.match(target.textContent ?? "", /Check visibility and usage/);
    await act(async () => {
      const details = target.querySelector("details")!;
      details.open = true;
      details.dispatchEvent(new window.Event("toggle"));
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `/api/cms/media/${id}/usage`);
    assert.equal(calls[0].init?.credentials, "same-origin");
    assert.equal(calls[0].init?.cache, "no-store");
    assert.match(target.textContent ?? "", /Latest saved draft/);
    reject = true;
    await act(async () => { target.querySelector("button")!.click(); });
    assert.match(target.textContent ?? "", /Usage could not be checked/);
    assert.doesNotMatch(target.textContent ?? "", /Private failure text|Private <script>title/);
    assert.equal(target.querySelector("button")?.textContent, "Retry usage check");
    reject = false;
    await act(async () => { target.querySelector("button")!.click(); });
    assert.match(target.textContent ?? "", /Latest saved draft/);

    let finishOld: ((response: Response) => void) | undefined;
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input).includes(`/${id}/`)) return new Promise<Response>(resolve => { finishOld = resolve; });
      return Response.json({ ...original, mediaId: otherId, usage: [] });
    };
    await act(async () => { root.render(<MediaUsageField />); });
    assert.match(target.textContent ?? "", /Checking saved relationships/);
    const oldRequest = calls.at(-1)!;
    await act(async () => {
      root.render(<MediaUsageCell {...props(otherId)} />);
    });
    assert.equal(oldRequest.init?.signal?.aborted, true);
    await act(async () => { finishOld?.(Response.json(original)); });
    assert.doesNotMatch(target.textContent ?? "", /Private <script>title|Latest saved draft/);
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, previous);
    environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  }
});
