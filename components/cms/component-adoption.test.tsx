import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { act } from "react";
import { Window } from "happy-dom";
import type { Doc, Kind } from "@/lib/cms/model";

// Lexical has its own real-DOM suite. Only exclude it from these field/session
// tests; all adopted components and their native bindings run unchanged.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "./RichEditor" && context.parentURL?.includes("/DocumentFields.")) return { url: "data:text/javascript,export default function RichEditor(){return null}", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { DocumentFields } = await import("./DocumentFields");
const { Login } = await import("./SessionViews");
const { ReviewDialog } = await import("./ReviewDialog");
hooks.deregister();

async function setup(t: TestContext) {
  const window = new Window({ url: "http://localhost/cms" });
  const previous = { window: globalThis.window, document: globalThis.document, self: globalThis.self, HTMLElement: globalThis.HTMLElement, FormData: globalThis.FormData, fetch: globalThis.fetch };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document, self: window, HTMLElement: window.HTMLElement, FormData: window.FormData });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div"); window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  t.after(async () => {
    await act(async () => root.unmount()); Object.assign(globalThis, previous);
    environment.IS_REACT_ACT_ENVIRONMENT = oldAct; await window.happyDOM.close();
  });
  const namedSelect = (label: string) => {
    const node = [...target.querySelectorAll("label")].find(node => node.textContent === label);
    assert.ok(node, `Missing label ${label}`);
    const select = window.document.getElementById(node.htmlFor)!;
    assert.equal(select.tagName, "SELECT");
    assert.equal(select.parentElement?.className, "cms-select");
    assert.equal(select.parentElement?.querySelectorAll("svg").length, 1);
    return select as unknown as HTMLSelectElement;
  };
  const changeSelect = (select: HTMLSelectElement, value: string) => act(async () => {
    select.value = value; select.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event);
  });
  return { window, target, root, namedSelect, changeSelect };
}

test("palette and video source Select bindings preserve inherited, disabled and null source semantics", async t => {
  const f = await setup(t);
  let doc: Doc = { palette: { mode: "inherit", accent: "#123456" }, film: "retained-film", videoSource: "upload" };
  const render = (kind: Kind, disabled = false) => act(async () => {
    f.root.render(<DocumentFields kind={kind} doc={doc} disabled={disabled} expansion recordKey={kind} onChange={next => { doc = next; }} />);
  });
  for (const kind of ["posts", "fashion-projects"] as const) {
    await render(kind);
    const palette = f.namedSelect("Palette");
    await f.changeSelect(palette, "custom");
    assert.deepEqual(doc.palette, { mode: "custom", accent: "#123456" });
    await render(kind, true);
    assert.equal(f.namedSelect("Palette").disabled, true);
  }
  await render("videos");
  await f.changeSelect(f.namedSelect("Video source"), "");
  assert.equal(doc.videoSource, null);
  assert.equal(doc.film, "retained-film");
  await render("videos", true);
  assert.equal(f.namedSelect("Video source").disabled, true);
});

test("settings source Selects preserve unused selections and newsletter is a strictly boolean named Checkbox", async t => {
  const f = await setup(t);
  let doc: Doc = { homepage: Object.fromEntries(["photography", "journal", "video", "fashion"].map(key => [key, { source: "media", image: "retained-image" }])), newsletterEnabled: "true" };
  const render = (disabled = false) => act(async () => {
    f.root.render(<DocumentFields kind="site-settings" doc={doc} disabled={disabled} expansion recordKey="settings" onChange={next => { doc = next; }} />);
  });
  await render();
  const ids: string[] = [];
  for (const [key, label] of [["photography", "Photography"], ["journal", "Journal"], ["video", "Video"], ["fashion", "Fashion"]]) {
    const select = f.namedSelect(`${label} image source`); ids.push(select.id);
    await f.changeSelect(select, "none"); await render();
    assert.deepEqual((doc.homepage as Record<string, unknown>)[key], { source: "none", image: "retained-image" });
  }
  assert.equal(new Set(ids).size, 4);
  const checkbox = f.target.querySelector('input[type="checkbox"]')! as unknown as HTMLInputElement;
  assert.equal(checkbox.checked, false);
  assert.equal(checkbox.parentElement?.className, "cms-checkbox");
  assert.match(checkbox.parentElement?.textContent ?? "", /Enable the newsletter on the site/);
  assert.match(f.window.document.getElementById(checkbox.getAttribute("aria-describedby")!)?.textContent ?? "", /does not enable sending/);
  await act(async () => { checkbox.click(); });
  assert.equal(doc.newsletterEnabled, true);
  await render(true); assert.equal((f.target.querySelector('input[type="checkbox"]')! as unknown as HTMLInputElement).disabled, true);
});

test("published video choices ignore the placeholder and accept only a nonempty live video", async t => {
  const f = await setup(t);
  const id = "62345678-1234-4234-8234-123456789abc";
  globalThis.fetch = async () => Response.json({ docs: [{ id, title: "Synthetic live film", isLive: true }, { id: "private", title: "Private film", isLive: false }] });
  let doc: Doc = {};
  await act(async () => { f.root.render(<DocumentFields kind="site-settings" doc={doc} disabled={false} expansion recordKey="settings" onChange={next => { doc = next; }} />); });
  const details = [...f.target.querySelectorAll("details")].find(node => node.querySelector("summary")?.textContent === "Choose a published video")!;
  await act(async () => { details.open = true; details.dispatchEvent(new f.window.Event("toggle")); });
  const select = f.namedSelect("Published video");
  assert.deepEqual([...select.options].map(option => option.value), ["", id]);
  await f.changeSelect(select, ""); assert.equal(doc.videoPage, undefined);
  await f.changeSelect(select, id); assert.equal((Reflect.get(doc, "videoPage") as Doc).featuredVideo, id);
});

test("sign-in loading reserves both labels and its synchronous guard releases after a rejection", async t => {
  const f = await setup(t);
  let settle: ((response: Response) => void) | undefined;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Promise<Response>(resolve => { settle = resolve; }); };
  await act(async () => { f.root.render(<Login />); });
  const form = f.target.querySelector("form")!;
  const button = form.querySelector("button")!;
  assert.equal(button.querySelectorAll(".cms-action-label").length, 2);
  await act(async () => {
    form.dispatchEvent(new f.window.Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new f.window.Event("submit", { bubbles: true, cancelable: true }));
  });
  assert.equal(calls, 1); assert.equal(button.getAttribute("aria-busy"), "true");
  assert.equal(button.getAttribute("aria-label"), "Signing in…");
  await act(async () => { settle!(Response.json({ error: "Synthetic sign-in rejection" }, { status: 422 })); });
  assert.equal(button.disabled, false); assert.match(f.target.querySelector('[role="alert"]')?.textContent ?? "", /Synthetic sign-in rejection/);
  await act(async () => { form.dispatchEvent(new f.window.Event("submit", { bubbles: true, cancelable: true })); });
  assert.equal(calls, 2);
  await act(async () => { settle!(Response.json({ error: "Synthetic rejection" }, { status: 422 })); });
});

test("host review keeps independent confirm disabling, explicit Cancel focus and busy label semantics", async t => {
  const f = await setup(t);
  let confirmed = 0;
  const render = (busy: boolean) => act(async () => {
    f.root.render(<ReviewDialog title="Synthetic review" confirm="Confirm synthetic action" disabled busy={busy} onCancel={() => {}} onConfirm={() => { confirmed++; }}><input aria-label="Synthetic confirmation" /></ReviewDialog>);
  });
  await render(false);
  const cancel = f.target.querySelector("button")!;
  const confirm = f.target.querySelectorAll("button")[1];
  assert.equal(f.window.document.activeElement, cancel);
  assert.equal(cancel.disabled, false); assert.equal(confirm.disabled, true);
  await render(true);
  assert.equal(confirm.getAttribute("aria-label"), "Working…");
  assert.equal(confirm.getAttribute("aria-busy"), "true");
  assert.equal(cancel.disabled, true);
  await act(async () => { confirm.click(); }); assert.equal(confirmed, 0);
});
