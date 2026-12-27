import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { act } from "react";
import { Window } from "happy-dom";
import type { PhotographUploadAdapter, UploadRequest } from "@/lib/admin/photograph-upload";

const react = JSON.stringify(import.meta.resolve("react"));
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/image") return { url: `data:text/javascript,${encodeURIComponent(`import{createElement}from ${react};export default function Image({unoptimized,...props}){return createElement("img",props)}`)}`, shortCircuit: true };
    if (specifier === "next/link") return { url: `data:text/javascript,${encodeURIComponent(`import{createElement}from ${react};export default function Link(props){return createElement("a",props)}`)}`, shortCircuit: true };
    if (specifier === "next/navigation") return { url: "data:text/javascript,export function usePathname(){return '/cms/photographs'}", shortCircuit: true };
    if (specifier === "@/lib/admin/photograph-upload-browser" && context.parentURL?.includes("/admin-panel.")) return {
      url: `data:text/javascript,${encodeURIComponent(`export const MIME_BY_EXTENSION={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"};
export const photographUploadBrowser={
sample:(...args)=>globalThis.__queueTestAdapter.sample(...args),
supabase:(...args)=>globalThis.__queueTestAdapter.supabase(...args),
r2:(...args)=>globalThis.__queueTestAdapter.r2(...args),
recovery:{getItem:key=>globalThis.__queueTestAdapter.recovery.getItem(key),setItem:(key,value)=>globalThis.__queueTestAdapter.recovery.setItem(key,value),removeItem:key=>globalThis.__queueTestAdapter.recovery.removeItem(key)}};`)}`,
      shortCircuit: true,
    };
    return nextResolve(specifier, context);
  },
});
const { default: AdminPanel } = await import("@/app/admin/admin-panel");
const { SiteAdminProvider } = await import("@/app/admin/admin-access");
hooks.deregister();

async function setup(t: TestContext, onPublished?: () => void) {
  const window = new Window({ url: "http://localhost/cms/photographs" });
  const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean; __queueTestAdapter?: PhotographUploadAdapter };
  const previous = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, self: globalThis.self, FormData: globalThis.FormData, fetch: globalThis.fetch };
  const oldAct = env.IS_REACT_ACT_ENVIRONMENT, oldAdapter = env.__queueTestAdapter;
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  const revoked: string[] = [];
  let created = 0, network = 0, chooserClicks = 0;
  URL.createObjectURL = () => `blob:synthetic-queue-${++created}`;
  URL.revokeObjectURL = url => { revoked.push(url); };
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, self: window, FormData: window.FormData });
  globalThis.fetch = async () => { network++; throw new Error("Network is forbidden in queue tests."); };
  env.IS_REACT_ACT_ENVIRONMENT = true;
  const storage = new Map<string, string>();
  const sample = { sample: new window.Blob(["synthetic sample"], { type: "image/png" }) as unknown as Blob, width: 1, height: 1 };
  const adapter: PhotographUploadAdapter = {
    sample: async () => sample, supabase: async () => {}, r2: async () => {},
    recovery: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); }, removeItem: key => { storage.delete(key); } },
  };
  env.__queueTestAdapter = adapter;
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div"); window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const requests: { path: string; init: RequestInit }[] = [];
  let respond: UploadRequest = async () => { throw new Error("Unexpected synthetic upload command"); };
  const access = { userId: "32345678-1234-4234-8234-123456789abc", email: "fixture@example.test", request: async (path: string, init: RequestInit = {}) => {
    requests.push({ path, init }); return respond(path, init);
  }, setNavigationWarning: () => {}, confirmNavigation: () => {} };
  let mounted = true;
  const unmount = async () => { if (mounted) { await act(async () => root.unmount()); mounted = false; } };
  t.after(async () => {
    await unmount();
    URL.createObjectURL = create; URL.revokeObjectURL = revoke;
    Object.assign(globalThis, previous); env.IS_REACT_ACT_ENVIRONMENT = oldAct; env.__queueTestAdapter = oldAdapter;
    await window.happyDOM.close();
  });
  await act(async () => { root.render(<SiteAdminProvider value={access}><AdminPanel onPublished={onPublished} /></SiteAdminProvider>); });
  const picker = target.querySelector('input[type="file"]')! as unknown as HTMLInputElement;
  picker.addEventListener("click", () => { chooserClicks++; });
  const add = async (names: string[]) => act(async () => {
    const transfer = new window.DataTransfer();
    for (const name of names) transfer.items.add(new window.File(["synthetic"], name, { type: "image/png" }));
    picker.files = transfer.files as unknown as FileList;
    picker.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event);
  });
  const rows = () => [...target.querySelectorAll(".photo-upload-entry")];
  const remove = (index: number) => rows()[index].querySelector("button")!;
  const type = (node: Element, value: string) => act(async () => {
    const ctor = node.tagName === "TEXTAREA" ? window.HTMLTextAreaElement : window.HTMLInputElement;
    Object.getOwnPropertyDescriptor(ctor.prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  });
  return { window, target, picker, rows, remove, add, type, adapter, sample, requests, revoked, unmount,
    respond: (handler: UploadRequest) => { respond = handler; }, network: () => network, chooserClicks: () => chooserClicks };
}

test("focused last native queue removal returns to Add photos without chooser, network or duplicate preview revocation", async t => {
  const f = await setup(t);
  await f.add(["last.png"]);
  f.remove(0).focus();
  await act(async () => { f.remove(0).click(); });
  assert.equal(f.rows().length, 0);
  assert.equal(f.window.document.activeElement, f.picker);
  assert.equal(f.chooserClicks(), 0); assert.equal(f.network(), 0); assert.equal(f.requests.length, 0);
  assert.deepEqual(f.revoked, ["blob:synthetic-queue-1"]);
  await f.unmount(); assert.equal(f.revoked.length, 1);
});

test("focused middle queue removal selects the nearest surviving Remove, then the preceding row and Add photos", async t => {
  const f = await setup(t);
  await f.add(["first.png", "middle.png", "last.png"]);
  f.remove(1).focus();
  await act(async () => { f.remove(1).click(); });
  assert.equal(f.window.document.activeElement, f.remove(1));
  assert.equal(f.rows()[1].querySelector("h3")?.textContent, "last.png");
  assert.deepEqual(f.revoked, ["blob:synthetic-queue-2"]);
  await act(async () => { f.remove(1).click(); });
  assert.equal(f.window.document.activeElement, f.remove(0));
  await act(async () => { f.remove(0).click(); });
  assert.equal(f.window.document.activeElement, f.picker);
  await f.unmount();
  assert.equal(f.revoked.length, 3); assert.equal(new Set(f.revoked).size, 3);
  assert.equal(f.chooserClicks(), 0); assert.equal(f.network(), 0); assert.equal(f.requests.length, 0);
});

test("native removal and later queue updates do not steal focus from another surviving field", async t => {
  const f = await setup(t);
  await f.add(["first.png", "middle.png", "last.png"]);
  const title = f.rows()[0].querySelector("input")!;
  title.focus();
  await act(async () => { f.remove(1).click(); });
  assert.equal(f.window.document.activeElement, title);
  await f.type(title as unknown as Element, "Retained title");
  assert.equal(f.window.document.activeElement, title);
  assert.equal(title.value, "Retained title");
  assert.equal(f.requests.length, 0); assert.equal(f.network(), 0);
  await f.unmount(); assert.equal(f.revoked.length, 3); assert.equal(new Set(f.revoked).size, 3);
});

test("native queue labels, values and busy/published guards survive a synthetic failed publication and same-ticket retry", async t => {
  let refreshes = 0;
  const f = await setup(t, () => { refreshes++; });
  await f.add(["retry.png"]);
  const row = f.rows()[0];
  const fields = [...row.querySelectorAll(".blog-field")];
  assert.deepEqual(fields.map(label => label.firstChild?.textContent?.trim()), ["Title", "Capture date", "Alt text", "Sort order"]);
  for (const label of fields) {
    assert.equal(label.querySelector(".blog-muted")?.textContent, "optional");
    assert.equal(label.querySelectorAll("input, textarea").length, 1);
  }
  const [title, date, order] = [...row.querySelectorAll("input")], alt = row.querySelector("textarea")!;
  assert.equal(title.maxLength, 200); assert.equal(title.placeholder, "Defaults to filename");
  assert.equal(date.type, "date"); assert.equal(alt.maxLength, 500); assert.equal(alt.getAttribute("rows"), "2");
  assert.equal(order.type, "number"); assert.equal(order.step, "1");
  assert.equal(f.picker.accept, "image/jpeg,image/png,image/webp"); assert.equal(f.picker.multiple, true); assert.equal(f.picker.value, "");
  for (const [node, value] of [[title, "Queue title"], [date, "2026-12-01"], [alt, "Queue alt"], [order, "7"]] as const) await f.type(node as unknown as Element, value);
  let release!: (value: typeof f.sample) => void, samples = 0, publications = 0;
  const tickets: string[] = [];
  f.adapter.sample = async () => { samples++; return samples === 1 ? new Promise(resolve => { release = resolve; }) : f.sample; };
  f.adapter.r2 = async (_file, ticket) => { tickets.push(ticket); };
  f.respond(async (path, init) => {
    if (path.endsWith("/prepare")) return { provider: "r2", path: "synthetic.png", ticket: "synthetic-ticket" };
    publications++;
    const data = init.body as FormData;
    assert.equal(data.get("title"), "Queue title"); assert.equal(data.get("altText"), "Queue alt");
    assert.equal(data.get("capturedAt"), "2026-12-01"); assert.equal(data.get("sortOrder"), "7");
    if (publications === 1) throw new Error("Synthetic publication response lost");
    return { href: "/photos/synthetic.png" };
  });
  const upload = f.target.querySelector(".blog-button-primary")! as unknown as HTMLButtonElement;
  await act(async () => { upload.click(); upload.click(); });
  assert.equal(samples, 1); assert.equal(upload.disabled, true); assert.equal(f.picker.disabled, true);
  assert.equal(row.querySelector("button"), null, "Remove is absent while uploading");
  for (const node of [title, date, alt, order]) assert.equal(node.disabled, true);
  await act(async () => { release(f.sample); });
  assert.equal(refreshes, 0);
  assert.equal(upload.textContent?.trim(), "Retry remaining uploads"); assert.equal(upload.disabled, false);
  assert.match(row.textContent ?? "", /Synthetic publication response lost/);
  for (const node of [title, date, alt, order]) assert.equal(node.disabled, false);
  await act(async () => { upload.click(); });
  assert.equal(refreshes, 1);
  assert.equal(f.requests.filter(call => call.path.endsWith("/prepare")).length, 1);
  assert.deepEqual(tickets, ["synthetic-ticket", "synthetic-ticket"]);
  assert.equal(row.querySelector("button"), null, "Published rows cannot be removed");
  assert.equal(upload.disabled, true); assert.equal(f.picker.disabled, false);
  for (const node of [title, date, alt, order]) assert.equal(node.disabled, true);
  assert.equal(f.network(), 0); assert.equal(f.chooserClicks(), 0);
  await f.unmount(); assert.equal(f.revoked.length, 1);
});
