import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { IndexPreview } from "./IndexPreview";

test("adjacent Index pushes restart, skip superseded targets and hold the current image until decoding", async () => {
  const window = new Window();
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = { window: globalThis.window, document: globalThis.document, Image: globalThis.Image,
    IS_REACT_ACT_ENVIRONMENT: environment.IS_REACT_ACT_ENVIRONMENT };
  const pending = Promise.withResolvers<void>();
  class ImageFixture {
    src = "";
    decode() {
      if (this.src === "/broken.jpg") return Promise.reject(new Error("Unavailable"));
      if (this.src === "/journal.jpg") return pending.promise;
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, { window, document: window.document, Image: ImageFixture, IS_REACT_ACT_ENVIRONMENT: true });
  const container = window.document.createElement("div");
  window.document.body.append(container);
  const root = createRoot(container as unknown as HTMLElement);
  const catalogue = Promise.withResolvers<IndexPreviews>();
  const sources: IndexPreviews = {
    "/photos": ["/photo.jpg"], "/video": ["/broken.jpg", "/film.jpg"],
    "/fashion": ["/fashion.jpg"], "/blog": ["/journal.jpg"], "/contact": ["/contact.jpg"],
  };
  const render = (preview: IndexDestination | null) => act(async () => {
    root.render(<IndexPreview preview={preview} sources={catalogue.promise} />);
  });
  const track = () => container.querySelector(".index-preview-track")!;
  const panes = () => [...track().children].map(node => node.getAttribute("data-destination"));
  const finish = () => act(async () => { track().dispatchEvent(new window.Event("animationend", { bubbles: true })); });
  try {
    await render("/contact");
    assert.deepEqual(panes(), [null, "/contact"], "The bundled portrait is independent of the catalogue.");
    await finish();
    await act(async () => catalogue.resolve(sources));
    await render("/photos");
    await finish();
    assert.deepEqual(panes(), ["/photos"]);
    await render("/video");
    const firstPush = track();
    assert.deepEqual(panes(), ["/photos", "/video"]);
    assert.match(firstPush.children[1].getAttribute("style")!, /film\.jpg/);
    await render("/contact");
    await render("/fashion");
    assert.equal(track(), firstPush);
    assert.deepEqual(panes(), ["/photos", "/video"]);
    await finish();
    assert.notEqual(track(), firstPush, "A second forward animation must get a fresh track.");
    assert.deepEqual(panes(), ["/video", "/fashion"]);
    await finish();
    await render("/blog");
    assert.deepEqual(panes(), ["/fashion"], "An undecoded image must not expose an empty pane.");
    await act(async () => pending.resolve());
    assert.deepEqual(panes(), ["/fashion", "/blog"]);
    await finish();
    await render(null);
    assert.equal(track().getAttribute("data-pushing"), "back");
    assert.deepEqual(panes(), ["/blog", null]);
    await finish();
    assert.deepEqual(panes(), [null]);
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, previous);
    await window.happyDOM.close();
  }
});
