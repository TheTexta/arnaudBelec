import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";

// Exercise the actual action and HTTP wiring. Native Payload Modal supplies
// focus trapping/return and Escape in the browser; this DOM fixture substitutes
// its providers/primitives only, and does not claim a real-browser a11y audit.
const fixtureURL = `data:text/javascript,${encodeURIComponent(`
  import {createElement as h,useState} from ${JSON.stringify(import.meta.resolve("react"))};
  export const fixture={id:"12345678-1234-4234-8234-123456789abc",collectionSlug:"posts",data:{title:"Private <script>title</script>",editRevision:3},hasPublishedDoc:false,documentIsLocked:false,modified:false,processing:false,background:false,route:[],errors:[],success:[]};
  export const useDocumentInfo=()=>fixture;
  export const useFormModified=()=>fixture.modified;
  export const useFormProcessing=()=>fixture.processing;
  export const useFormBackgroundProcessing=()=>fixture.background;
  export const useForm=()=>({setModified:value=>{fixture.modified=value;}});
  export const useModal=()=>{const [open,setOpen]=useState("");return {openModal:setOpen,closeModal:()=>setOpen(""),isModalOpen:slug=>open===slug};};
  export const Button=({children,buttonStyle,size,...props})=>h("button",props,children);
  export const PopupList={Button};
  export const Modal=({children,slug,closeOnBlur,focusTrapOptions,...props})=>h("dialog",{...props,open:true,"aria-modal":true},children);
  export const toast={error:value=>fixture.errors.push(value),success:value=>fixture.success.push(value)};
  export const useRouter=()=>({push:path=>fixture.route.push(path),refresh:()=>fixture.route.push("refresh")});
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@payloadcms/ui" || specifier === "next/navigation") return { url: fixtureURL, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { PostDelete } = await import("./PostDelete");
const { fixture } = await import(fixtureURL);
hooks.deregister();

test("Journal action names the post, protects unsaved/live work, cancels without I/O and reports failures accessibly", async () => {
  const window = new Window();
  const previous = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch, HTMLElement: globalThis.HTMLElement };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const calls: { url: string; init?: RequestInit }[] = [];
  let failure = true;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return failure ? Response.json({ error: "This post changed in another tab. Reload and confirm its deletion again." }, { status: 409 }) : Response.json({ id: fixture.id });
  };
  const render = () => act(async () => { root.render(<PostDelete />); });
  const menu = () => target.querySelector("button")!;
  const buttons = () => [...target.querySelector("dialog")!.querySelectorAll("button")];
  try {
    await render();
    assert.equal(calls.length, 0);
    for (const key of ["hasPublishedDoc", "modified", "processing", "background", "documentIsLocked"]) {
      fixture[key] = true;
      await render();
      assert.equal(menu().disabled, true, key);
      fixture[key] = false;
    }
    fixture.collectionSlug = "videos";
    await render(); assert.equal(target.textContent, "");
    fixture.collectionSlug = "posts";
    await render();
    await act(async () => { menu().click(); });
    const dialog = target.querySelector("dialog")!;
    assert.equal(window.document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent, "Permanently delete this Journal post?");
    assert.match(window.document.getElementById(dialog.getAttribute("aria-describedby")!)?.textContent ?? "", /Private <script>title<\/script>/);
    assert.match(dialog.textContent ?? "", /all its saved drafts and versions/);
    assert.match(dialog.textContent ?? "", /cannot be undone/);
    assert.match(dialog.textContent ?? "", /Media originals and newsletter delivery records are kept/);
    assert.equal(dialog.querySelector("script"), null);
    await act(async () => { buttons()[0].click(); });
    assert.equal(target.querySelector("dialog"), null);
    assert.equal(calls.length, 0, "Keep post must never delete");
    await act(async () => { menu().click(); });
    await act(async () => { buttons()[1].click(); });
    assert.match(target.querySelector('[role="alert"]')?.textContent ?? "", /changed in another tab/);
    assert.equal(buttons()[1].disabled, true, "A failed command requires a new explicit confirmation");
    assert.deepEqual(fixture.route, []);
    assert.equal(calls[0].url, `/api/cms/posts/${fixture.id}/delete-post`);
    assert.equal(calls[0].init?.method, "POST");
    assert.equal(calls[0].init?.credentials, "same-origin");
    assert.equal(calls[0].init?.cache, "no-store");
    assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { title: fixture.data.title, editRevision: 3, confirm: true });
    await act(async () => { buttons()[0].click(); });
    await act(async () => { menu().click(); });
    fixture.data = { ...fixture.data, editRevision: 4 };
    await render();
    await act(async () => { buttons()[1].click(); });
    assert.equal(calls.length, 1, "An in-tab saved revision change invalidates the open confirmation");
    await act(async () => { buttons()[0].click(); });
    failure = false;
    await act(async () => { menu().click(); });
    await act(async () => { buttons()[1].click(); });
    assert.equal(calls.length, 2);
    assert.deepEqual(fixture.route, ["/cms/collections/posts", "refresh"]);
    assert.match(fixture.success[0], /permanently deleted/);
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, previous);
    environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  }
});
