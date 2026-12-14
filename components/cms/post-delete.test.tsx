import assert from "node:assert/strict";
import { test } from "node:test";
import { act } from "react";
import { Window } from "happy-dom";
import { PostDelete } from "./PostDelete";

test("custom post deletion names the saved post, protects local/live work and requires a fresh confirmation after failure", async () => {
  const window = new Window();
  const previous = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div"); window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const calls: string[] = [];
  let success = false;
  const props = { title: "Private <script>title</script>", revision: 3, isLive: false, dirty: false, busy: false, blocked: false,
    onDelete: async (title: string) => { calls.push(title); return success; } };
  const render = () => act(async () => { root.render(<PostDelete {...props} />); });
  const find = (name: string) => [...target.querySelectorAll("button")].find(button =>
    (button.getAttribute("aria-label") || button.querySelector('.cms-action-label[aria-hidden="false"]')?.textContent || button.textContent) === name)!;
  const typeTitle = async (value: string) => act(async () => {
    const input = target.querySelector("input")!;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  try {
    await render();
    for (const key of ["isLive", "dirty", "busy", "blocked"] as const) {
      props[key] = true; await render();
      assert.equal(find("Delete post permanently…").disabled, true, key);
      props[key] = false;
    }
    await render();
    await act(async () => { find("Delete post permanently…").click(); });
    const dialog = target.querySelector("dialog")!;
    assert.equal(window.document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent, "Permanently delete this Journal post?");
    assert.match(dialog.textContent ?? "", /Private <script>title<\/script>/);
    assert.match(dialog.textContent ?? "", /all its saved drafts and versions/);
    assert.match(dialog.textContent ?? "", /Media originals and newsletter delivery records are kept/);
    assert.equal(dialog.querySelector("script"), null);
    assert.equal(find("Permanently delete post").disabled, true);
    await act(async () => { find("Cancel").click(); });
    assert.equal(calls.length, 0);
    await act(async () => { find("Delete post permanently…").click(); });
    await typeTitle(props.title);
    await act(async () => { find("Permanently delete post").click(); });
    assert.deepEqual(calls, [props.title]);
    assert.equal(find("Permanently delete post").disabled, true, "A failed command cannot replay with the same confirmation");
    assert.match(target.querySelector('[role="alert"]')?.textContent ?? "", /no longer valid/);
    await act(async () => { find("Cancel").click(); find("Delete post permanently…").click(); });
    await typeTitle(props.title);
    props.revision = 4; await render();
    assert.equal(find("Permanently delete post").disabled, true, "An in-tab revision change invalidates review");
    await act(async () => { find("Cancel").click(); });
    success = true;
    await act(async () => { find("Delete post permanently…").click(); });
    await typeTitle(props.title);
    await act(async () => { find("Permanently delete post").click(); });
    assert.equal(calls.length, 2);
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, previous); environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  }
});
