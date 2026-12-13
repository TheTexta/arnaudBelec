import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";

const fixtureURL = `data:text/javascript,${encodeURIComponent(`
  import {createElement as h,useState} from ${JSON.stringify(import.meta.resolve("react"))};
  export const fixture={id:"12345678-1234-4234-8234-123456789abc",modified:false,processing:false,background:false,routes:[]};
  export const useDocumentInfo=()=>fixture;
  export const useFormModified=()=>fixture.modified;
  export const useFormProcessing=()=>fixture.processing;
  export const useFormBackgroundProcessing=()=>fixture.background;
  export const useModal=()=>{const [open,setOpen]=useState("");return {openModal:setOpen,closeModal:()=>setOpen(""),isModalOpen:slug=>open===slug};};
  export const Button=({children,buttonStyle,size,...props})=>h("button",props,children);
  export const Modal=({children,slug,closeOnBlur,focusTrapOptions,...props})=>h("dialog",{...props,open:true,"aria-modal":true},children);
  export const useRouter=()=>({push:path=>fixture.routes.push(path),refresh:()=>fixture.routes.push("refresh")});
  export default function Link({href,children}){return h("a",{href},children);}
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (["@payloadcms/ui", "next/navigation", "next/link"].includes(specifier)) return { url: fixtureURL, shortCircuit: true };
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { MediaDeletionField, MediaLibraryGuidance } = await import("./MediaDeletion");
const { fixture } = await import(fixtureURL);
hooks.deregister();

test("Media inspection is explicit, labels catalogue retention, blocks incomplete evidence and confirms only the named unused original", async () => {
  const window = new Window();
  const previous = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const calls: { path: string; init?: RequestInit }[] = [];
  let eligible = false, failure = false;
  globalThis.fetch = async (input, init) => {
    calls.push({ path: String(input), init });
    if (init?.method === "POST") return failure ? Response.json({ error: "A deletion reservation needs reconciliation. Do not retry blindly." }, { status: 409 }) : Response.json({ deleted: true });
    return Response.json({ eligible, filename: "Synthetic <script>file</script>.png", plan: eligible ? "synthetic-signed-inspection" : null, originalFiles: eligible ? 1 : null, derivativeFiles: eligible ? 0 : null, blockers: eligible ? [] : ["Saved history is incomplete."] });
  };
  const find = (name: string) => [...target.querySelectorAll("button")].find(button => button.textContent === name)!;
  try {
    await act(async () => { root.render(<><MediaLibraryGuidance /><MediaDeletionField /></>); });
    assert.equal(calls.length, 0, "Library/field mount must not scan storage");
    assert.equal(target.querySelector("a")?.getAttribute("href"), "/cms/photographs");
    assert.match(target.textContent ?? "", /Manage catalogue images in Photographs/);
    await act(async () => { find("Check if this file can be deleted").click(); });
    assert.match(target.textContent ?? "", /Deletion blocked/);
    assert.match(target.textContent ?? "", /Saved history is incomplete/);
    assert.equal(find("Delete unused file permanently…"), undefined);
    eligible = true;
    await act(async () => { find("Check if this file can be deleted").click(); });
    assert.match(target.textContent ?? "", /One original; no generated derivatives/);
    fixture.modified = true;
    await act(async () => { root.render(<><MediaLibraryGuidance /><MediaDeletionField /></>); });
    assert.equal(find("Delete unused file permanently…").disabled, true);
    fixture.modified = false;
    await act(async () => { root.render(<><MediaLibraryGuidance /><MediaDeletionField /></>); });
    await act(async () => { find("Delete unused file permanently…").click(); });
    const dialog = target.querySelector("dialog")!;
    assert.equal(window.document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent, "Permanently delete this unused file?");
    assert.match(window.document.getElementById(dialog.getAttribute("aria-describedby")!)?.textContent ?? "", /Synthetic <script>file<\/script>\.png/);
    assert.equal(dialog.querySelector("script"), null);
    await act(async () => { find("Keep file").click(); });
    assert.equal(calls.filter(call => call.init?.method === "POST").length, 0);
    await act(async () => { find("Delete unused file permanently…").click(); });
    failure = true;
    await act(async () => { find("Permanently delete unused file").click(); });
    assert.match(target.querySelector("dialog [role='alert']")?.textContent ?? "", /reconciliation/);
    assert.match(target.querySelector("dialog")?.textContent ?? "", /Synthetic <script>file<\/script>\.png/);
    assert.equal(target.querySelectorAll("[role='alert']").length, 1, "Do not announce the same failure outside the modal");
    assert.equal(find("Permanently delete unused file").disabled, true);
    assert.deepEqual(fixture.routes, []);
    await act(async () => { find("Keep file").click(); });
    failure = false;
    await act(async () => { find("Check if this file can be deleted").click(); });
    await act(async () => { find("Delete unused file permanently…").click(); });
    await act(async () => { find("Permanently delete unused file").click(); });
    const post = calls.find(call => call.init?.method === "POST")!;
    assert.equal(post.path, `/api/cms/media/${fixture.id}/delete-unused`);
    assert.equal(post.init?.credentials, "same-origin");
    assert.equal(post.init?.cache, "no-store");
    assert.deepEqual(JSON.parse(String(post.init?.body)), { confirm: true, filename: "Synthetic <script>file</script>.png", plan: "synthetic-signed-inspection" });
    assert.deepEqual(fixture.routes, ["/cms/collections/media", "refresh"]);
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, previous);
    environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  }
});
