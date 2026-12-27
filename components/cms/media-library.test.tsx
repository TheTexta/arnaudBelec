import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { act } from "react";
import { Window } from "happy-dom";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { default: MediaLibrary } = await import("./MediaLibrary");
hooks.deregister();
const id = "12345678-1234-4234-8234-123456789abc";
const otherId = "22345678-1234-4234-8234-123456789abc";
const item = {
  id, filename: "Synthetic image.png", mimeType: "image/png", filesize: 1024, verified: true,
  alt: "Synthetic image description", caption: "Synthetic caption", width: 100, height: 80,
  sha256: "a".repeat(64), uploadIdentity: id, updatedAt: "2026-12-13T12:00:00.000Z",
};
const report = {
  mediaId: id, checkedAt: "2026-12-13T12:00:00.000Z", visibility: "private", verified: true,
  usage: [{ source: "posts", title: "Private <script>title</script>", state: "history", retainedOnly: false,
    href: `/cms/collections/posts/${otherId}/versions/${id}`, updatedAt: "2026-12-12T11:00:00.000Z" }],
  coverage: [{ source: "posts", area: "main", state: "complete" }, { source: "posts", area: "versions", state: "complete" }],
};
async function setup(t: TestContext) {
  const window = new Window({ url: "http://localhost/cms/collections/media" });
  const previous = {
    window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, self: globalThis.self,
    Element: globalThis.Element, HTMLImageElement: globalThis.HTMLImageElement,
    ResizeObserver: globalThis.ResizeObserver, MutationObserver: globalThis.MutationObserver,
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, {
    window, document: window.document, self: window,
    Element: window.Element, HTMLImageElement: window.HTMLImageElement,
    ResizeObserver: window.ResizeObserver, MutationObserver: window.MutationObserver,
  });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const calls: { url: string; init?: RequestInit }[] = [];
  let failUsage = false;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("/usage")) return failUsage ? Response.json({ error: "private diagnostic" }, { status: 503 }) : Response.json(report);
    if (init?.method === "PATCH") return Response.json({ doc: item });
    if (url.includes(`/media/${id}`)) return Response.json({ ...item, uploadsEnabled: false });
    if (url.includes(`/media/${otherId}`)) return Response.json({ ...item, id: otherId, filename: "New identity.png", uploadsEnabled: false });
    return Response.json({ docs: [item], page: 1, hasNextPage: false, uploadsEnabled: false });
  };
  t.after(async () => {
    await act(async () => root.unmount());
    Object.assign(globalThis, previous); environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  });
  const click = async (label: RegExp) => {
    const button = [...target.querySelectorAll("button")].find(element => label.test(element.textContent ?? ""));
    assert.ok(button, `Missing action: ${label}`);
    await act(async () => { button.click(); });
  };
  return { window, root, target, calls, click, failUsage: () => { failUsage = true; } };
}
test("custom Media library uses private previews, on-demand usage and no file removal affordance", async t => {
  const f = await setup(t);
  await act(async () => { f.root.render(<MediaLibrary />); });
  assert.match(f.target.textContent!, /Media/);
  assert.match(f.target.textContent!, /File deletion is disabled/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].init?.credentials, "same-origin");
  assert.equal(f.calls[0].init?.cache, "no-store");
  assert.equal(f.target.querySelector("img")?.getAttribute("src"), `/blog/media/${id}`);
  assert.ok(!f.calls.some(call => call.url.endsWith("/usage")));
  await f.click(/Inspect file/);
  assert.equal(f.target.querySelector("input")?.value, item.alt);
  assert.equal(f.target.querySelector("textarea")?.value, item.caption);
  assert.match(f.target.textContent!, /SHA-256/);
  assert.match(f.target.textContent!, /Upload identity/);
  await f.click(/Check visibility and usage/);
  assert.match(f.target.textContent!, /New public access denied/);
  assert.match(f.target.textContent!, /Saved history/);
  assert.equal(f.target.querySelector("script"), null);
  f.failUsage();
  await f.click(/Refresh usage/);
  assert.match(f.target.textContent!, /Usage could not be checked/);
  assert.doesNotMatch(f.target.textContent!, /private diagnostic|Private <script>/);
  assert.ok(![...f.target.querySelectorAll("button")].some(button => /delete|remove/i.test(button.textContent ?? "")));
});
test("a failed thumbnail and detail preview leave a verified file available for inspection and selection", async t => {
  const f = await setup(t);
  let selected = "";
  await act(async () => { f.root.render(<MediaLibrary kind="image" onSelect={value => { selected = value; }} />); });
  const failPreview = async () => {
    const image = f.target.querySelector("img");
    assert.ok(image);
    assert.equal(image.getAttribute("src"), `/blog/media/${id}`);
    await act(async () => { image.dispatchEvent(new f.window.Event("error")); });
    assert.match(f.target.textContent ?? "", /Preview unavailable/);
    assert.ok(f.target.textContent?.includes(item.filename));
  };
  await failPreview();
  await f.click(/Inspect \/ select/);
  await failPreview();
  assert.equal(f.target.querySelector("textarea")?.value, item.caption);
  await f.click(/Use this file/);
  assert.equal(selected, id);
});
test("compact picker filters on kind, selects only saved verified files and resets on an external identity change", async t => {
  const f = await setup(t);
  let selected = "";
  await act(async () => { f.root.render(<MediaLibrary kind="image" onSelect={value => { selected = value; }} />); });
  assert.match(f.calls[0].url, /kind=image/);
  assert.match(f.calls[0].url, /limit=12/);
  assert.equal(f.target.querySelector("select"), null);
  await f.click(/Inspect \/ select/);
  await f.click(/Use this file/);
  assert.equal(selected, id);
  await act(async () => { f.root.render(<MediaLibrary id={otherId} />); });
  assert.match(f.target.textContent!, /New identity.png/);
  assert.doesNotMatch(f.target.textContent!, /Synthetic image.png/);
});
for (const kind of ["image", undefined] as const) {
  test(`${kind ?? "all"} picker uses the latest selection handler without repeating list or detail reads`, async t => {
    const f = await setup(t);
    const selections: string[] = [];
    const render = (label: string) => act(async () => {
      f.root.render(<MediaLibrary kind={kind} onSelect={value => selections.push(`${label}:${value}`)} />);
    });
    await render("initial");
    await render("updated");
    assert.equal(f.calls.length, 1, "The same list was fetched twice");
    assert.equal(f.calls[0].init?.signal?.aborted, false);
    await f.click(/Inspect \/ select/);
    await render("current");
    assert.equal(f.calls.length, 2, "The same file was fetched twice");
    assert.equal(f.calls[1].url, `/api/cms/media/${id}`);
    await f.click(/Use this file/);
    assert.deepEqual(selections, [`current:${id}`]);
  });
}

test("changing media aborts stale reads before they can expose a previous private item", async t => {
  const f = await setup(t);
  let finish: ((response: Response) => void) | undefined;
  globalThis.fetch = async (input, init) => {
    f.calls.push({ url: String(input), init });
    if (String(input).endsWith(id)) return new Promise<Response>(resolve => { finish = resolve; });
    return Response.json({ ...item, id: otherId, filename: "Current private item.png", uploadsEnabled: false });
  };
  await act(async () => { f.root.render(<MediaLibrary id={id} />); });
  const old = f.calls.at(-1);
  await act(async () => { f.root.render(<MediaLibrary id={otherId} />); });
  assert.equal(old?.init?.signal?.aborted, true);
  await act(async () => { finish?.(Response.json(item)); });
  assert.match(f.target.textContent!, /Current private item/);
  assert.doesNotMatch(f.target.textContent!, /Synthetic image.png/);
});

test("media metadata reserves its pending label, blocks same-turn submissions and retains rejected text", async t => {
  const f = await setup(t);
  let settle: ((response: Response) => void) | undefined;
  globalThis.fetch = async (input, init) => {
    f.calls.push({ url: String(input), init });
    if (init?.method === "PATCH") return new Promise<Response>(resolve => { settle = resolve; });
    return Response.json({ ...item, uploadsEnabled: false });
  };
  await act(async () => { f.root.render(<MediaLibrary id={id} />); });
  const form = f.target.querySelector(".cms-media-library__descriptions")!;
  const caption = form.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(f.window.HTMLTextAreaElement.prototype, "value")!.set!.call(caption, "Retained synthetic edit");
    caption.dispatchEvent(new f.window.Event("input", { bubbles: true }));
  });
  const save = form.querySelector("button")!;
  assert.equal(save.querySelectorAll(".cms-action-label").length, 2, "Reserve both strings from idle");
  await act(async () => {
    form.dispatchEvent(new f.window.Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new f.window.Event("submit", { bubbles: true, cancelable: true }));
  });
  const patches = f.calls.filter(call => call.init?.method === "PATCH");
  assert.equal(patches.length, 1);
  assert.deepEqual(JSON.parse(String(patches[0].init?.body)), { alt: item.alt, caption: "Retained synthetic edit", updatedAt: item.updatedAt });
  assert.equal(save.getAttribute("aria-busy"), "true");
  assert.equal(save.getAttribute("aria-label"), "Saving…");
  assert.equal(save.disabled, true);
  await act(async () => { settle!(Response.json({ error: "Synthetic rejection" }, { status: 422 })); });
  assert.equal(caption.value, "Retained synthetic edit");
  assert.notEqual(save.getAttribute("aria-busy"), "true");
  assert.equal(save.disabled, false);
  assert.match(form.querySelector('[role="alert"]')?.textContent ?? "", /Synthetic rejection/);
  await act(async () => { form.dispatchEvent(new f.window.Event("submit", { bubbles: true, cancelable: true })); });
  assert.equal(f.calls.filter(call => call.init?.method === "PATCH").length, 2, "Latch releases after rejection");
  await act(async () => { settle!(Response.json({ doc: { ...item, caption: "Retained synthetic edit" } })); });
  assert.equal(save.disabled, true, "Saved clean metadata cannot resubmit");
});

test("media search and optional type filter have stable native bindings and reset the page", async t => {
  const f = await setup(t);
  globalThis.fetch = async (input, init) => {
    f.calls.push({ url: String(input), init });
    return Response.json({ docs: [item], hasNextPage: true, uploadsEnabled: false });
  };
  await act(async () => { f.root.render(<MediaLibrary />); });
  const search = f.target.querySelector('input[type="search"]')!;
  const select = f.target.querySelector("select")!;
  assert.equal(search.getAttribute("maxlength"), "200");
  assert.equal(f.target.querySelector(`label[for="${search.id}"]`)?.textContent, "Find a file");
  assert.equal(f.target.querySelector(`label[for="${select.id}"]`)?.textContent, "File type");
  assert.equal(select.parentElement?.className, "cms-select");
  assert.equal(select.parentElement?.querySelectorAll("svg").length, 1);
  await f.click(/^Next$/);
  assert.match(f.calls.at(-1)!.url, /page=2/);
  await act(async () => {
    select.value = "image"; select.dispatchEvent(new f.window.Event("change", { bubbles: true }));
  });
  assert.match(f.calls.at(-1)!.url, /page=1.*kind=image/);
  assert.equal(f.target.querySelector('input[type="search"]')?.id, search.id);
  await act(async () => { f.root.render(<MediaLibrary kind="image" onSelect={() => {}} />); });
  assert.equal(f.target.querySelector("select"), null);
});
