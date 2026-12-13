import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { act } from "react";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const globals = ["window", "document", "navigator", "Node", "Element", "HTMLElement", "HTMLAnchorElement", "HTMLInputElement", "Text", "Document", "DocumentFragment", "MutationObserver", "DOMParser", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const;
const descriptors = new Map(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const key of globals) {
  const value = window[key];
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: typeof value === "function" && ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(key) ? (value as (...args: unknown[]) => unknown).bind(window) : value });
}
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");

const mediaId = "12345678-1234-4234-8234-123456789abc";
// Only the separately-owned MediaLibrary and CSS loader are substituted.
// Everything in the editor, its toolbar and Lexical plugins runs for real.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "./MediaLibrary" && context.parentURL?.includes("/RichEditor.")) return { url: `data:text/javascript,${encodeURIComponent(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))}; export default function MediaLibrary({onSelect}) { return createElement("button", {type:"button", onClick:()=>onSelect(${JSON.stringify(mediaId)})}, "Choose fixture media"); }`)}`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { default: RichEditor } = await import("./RichEditor");
const { $getRoot, $isElementNode, $isTextNode, getNearestEditorFromDOMNode } = await import("lexical");
hooks.deregister();

after(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
  for (const key of globals) {
    const descriptor = descriptors.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  await window.happyDOM.close();
});

const text = (value: string) => ({ type: "text", version: 1, text: value, format: 0, detail: 0, mode: "normal", style: "" });
const document = (value: string) => ({ root: { type: "root", version: 1, direction: null, format: "", indent: 0, children: [{ type: "paragraph", version: 1, direction: null, format: "", indent: 0, children: [text(value)] }] } });
function button(target: Element, label: string) {
  const value = [...target.querySelectorAll("button")].find(button => button.textContent === label);
  assert.ok(value, `Missing button: ${label}`);
  return value as unknown as HTMLButtonElement;
}

test("mount-only initialization preserves autosave editing/caret, emits Payload JSON, and respects disabled changes", async () => {
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const changes: unknown[] = [];
  const onChange = (value: unknown) => { changes.push(value); };
  try {
    await act(async () => { root.render(<RichEditor value={document("Initial")} onChange={onChange} />); });
    assert.match(target.textContent ?? "", /Initial/);
    const input = target.querySelector('[contenteditable="true"]')!;
    assert.ok(input);
    const editor = getNearestEditorFromDOMNode(input as unknown as Node);
    assert.ok(editor);
    await act(async () => {
      editor.update(() => {
        const node = $getRoot().getFirstDescendant();
        assert.ok($isTextNode(node));
        node.setTextContent("Unsaved local edit");
        node.select(7, 7);
      }, { discrete: true });
    });
    assert.ok(changes.length > 0);
    const count = changes.length;
    await act(async () => { root.render(<RichEditor value={document("Stale autosave response")} onChange={onChange} />); });
    assert.match(target.textContent ?? "", /Unsaved local edit/);
    assert.doesNotMatch(target.textContent ?? "", /Stale autosave response/);
    assert.equal(changes.length, count);
    assert.equal(target.querySelector('[contenteditable="true"]'), input);
    await act(async () => { root.render(<RichEditor value={document("Stale")} onChange={onChange} disabled />); });
    assert.equal(editor.isEditable(), false);
    assert.ok([...target.querySelectorAll(".rich-editor-toolbar button, .rich-editor-toolbar select")].every(control => (control as unknown as HTMLButtonElement).disabled));
    await act(async () => { editor.update(() => { const node = $getRoot().getFirstDescendant(); if ($isTextNode(node)) node.setTextContent("Programmatic change while disabled"); }, { discrete: true }); });
    assert.equal(changes.length, count);
    await act(async () => { root.render(<RichEditor value={document("Stale")} onChange={onChange} />); });
    assert.equal(editor.isEditable(), true);
  } finally { await act(async () => { root.unmount(); }); target.remove(); }
});

test("actual toolbar applies bold, headings, quotes, lists and private media insertion", async () => {
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const changes: unknown[] = [];
  try {
    await act(async () => { root.render(<RichEditor value={document("Format this")} onChange={value => changes.push(value)} />); });
    const editor = getNearestEditorFromDOMNode(target.querySelector('[contenteditable="true"]') as unknown as Node);
    assert.ok(editor);
    await act(async () => { editor.update(() => { const node = $getRoot().getFirstDescendant(); if ($isTextNode(node)) node.select(0, 6); }, { discrete: true }); });
    await act(async () => { button(target as unknown as Element, "Bold").click(); });
    assert.equal(button(target as unknown as Element, "Bold").getAttribute("aria-pressed"), "true");
    const select = target.querySelector(".rich-editor-block select")!;
    for (const block of ["h2", "quote", "bullet", "number", "paragraph"]) {
      await act(async () => {
        (select as unknown as HTMLSelectElement).value = block;
        select.dispatchEvent(new window.Event("change", { bubbles: true }));
      });
      assert.equal((select as unknown as HTMLSelectElement).value, block);
      editor.getEditorState().read(() => {
        const first = $getRoot().getFirstChild()!;
        assert.equal(first.getType(), block === "h2" ? "heading" : block === "bullet" || block === "number" ? "list" : block);
      });
    }
    await act(async () => { button(target as unknown as Element, "Insert media").click(); });
    await act(async () => { button(target as unknown as Element, "Choose fixture media").click(); });
    assert.ok(changes.length > 0);
    const serialized = JSON.stringify(changes.at(-1));
    assert.match(serialized, /"type":"upload"/);
    assert.match(serialized, new RegExp(`"value":"${mediaId}"`));
    assert.doesNotMatch(serialized, /journal-link/);
    assert.equal(target.querySelector(`a[href="/blog/media/${mediaId}"]`)?.textContent, "Open private preview");
  } finally { await act(async () => { root.unmount(); }); target.remove(); }
});

test("actual link controls preserve Payload fields, reject unsafe URLs and remove only the selected link", async () => {
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const changes: unknown[] = [];
  try {
    await act(async () => { root.render(<RichEditor value={document("Link this")} onChange={value => changes.push(value)} />); });
    const editor = getNearestEditorFromDOMNode(target.querySelector('[contenteditable="true"]') as unknown as Node);
    assert.ok(editor);
    await act(async () => { editor.update(() => { const node = $getRoot().getFirstDescendant(); if ($isTextNode(node)) node.select(0, 4); }, { discrete: true }); });
    await act(async () => { button(target as unknown as Element, "Link").click(); });
    async function enter(value: string) {
      const input = target.querySelector('.rich-editor-link input[type="text"]')!;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      await act(async () => { setter.call(input, value); input.dispatchEvent(new window.Event("input", { bubbles: true })); });
    }
    await enter("javascript:alert(1)");
    await act(async () => { button(target as unknown as Element, "Apply link").click(); });
    assert.match(target.querySelector('[role="alert"]')?.textContent ?? "", /Enter an http/);
    await enter("https://example.com/photograph");
    await act(async () => { button(target as unknown as Element, "Apply link").click(); });
    const value = JSON.stringify(changes.at(-1));
    assert.match(value, /"type":"link"/);
    assert.match(value, /"fields":\{"linkType":"custom","newTab":false,"url":"https:\/\/example.com\/photograph"\}/);
    assert.doesNotMatch(value, /journal-link|"original"/);
    assert.equal(target.querySelector('a[href="https://example.com/photograph"]')?.textContent, "Link");
    await act(async () => { button(target as unknown as Element, "Remove link").click(); });
    assert.doesNotMatch(JSON.stringify(changes.at(-1)), /"type":"link"/);
    editor.getEditorState().read(() => { assert.ok($isElementNode($getRoot().getFirstChild())); assert.equal($getRoot().getTextContent(), "Link this"); });
  } finally { await act(async () => { root.unmount(); }); target.remove(); }
});

test("unknown nodes show the intact original instead of mounting an editor or calling autosave", async () => {
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const changes: unknown[] = [];
  const value = document("Retained") as unknown as { root: { children: unknown[] } };
  value.root.children.push({ type: "unrecognized-widget", version: 9, value: "Do not lose this" });
  try {
    await act(async () => { root.render(<RichEditor value={value} onChange={value => changes.push(value)} />); });
    assert.match(target.textContent ?? "", /Unsupported content type/);
    assert.match(target.querySelector("pre")?.textContent ?? "", /Do not lose this/);
    assert.equal(target.querySelector("[contenteditable]"), null);
    assert.deepEqual(changes, []);
  } finally { await act(async () => { root.unmount(); }); target.remove(); }
});
