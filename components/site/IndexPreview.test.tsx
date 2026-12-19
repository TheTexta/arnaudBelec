import assert from "node:assert/strict";
import test from "node:test";
import { EventTarget, Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { IndexPreview } from "./IndexPreview";
import { sceneMove } from "./scene-motion";

test("section entrances and returns use the same map as Index previews", () => {
  for (const [path, x, y] of [["/video", 0, -1], ["/fashion", 1, 0], ["/blog", 0, 1], ["/contact", -1, 0]] as const) {
    assert.deepEqual(sceneMove("/", path), { x, y, reverse: false });
    assert.deepEqual(sceneMove("/photos", path), { x, y, reverse: false });
    assert.deepEqual(sceneMove(`${path}/work`, "/"), { x: -x, y: -y, reverse: true });
    assert.deepEqual(sceneMove(path, "/photos"), { x: -x, y: -y, reverse: true });
    assert.deepEqual(sceneMove(`${path}/work`, path, true), { x: -x, y: -y, reverse: true });
  }
  assert.deepEqual(sceneMove("/video", "/blog"), { x: 0, y: 1, reverse: false });
  assert.deepEqual(sceneMove("/", "/photos"), { x: 0, y: 0, reverse: false });
});

test("adjacent Index pushes restart, skip superseded targets and hold the current image until decoding", async () => {
  const window = new Window();
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = { window: globalThis.window, document: globalThis.document, Image: globalThis.Image, EventTarget: globalThis.EventTarget,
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
  Object.assign(globalThis, { window, document: window.document, EventTarget, Image: ImageFixture, IS_REACT_ACT_ENVIRONMENT: true });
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
  const finish = () => act(async () => {
    const animations = [track(), ...track().children].flatMap(node => node.getAnimations());
    assert.equal(animations.length, 1);
    assert.equal(animations[0].effect?.getTiming().duration, 750);
    animations[0].finish();
  });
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
    assert.equal(firstPush.getAnimations()[0].playbackRate, 4, "Only the interrupted push speeds up.");
    await finish();
    assert.notEqual(track(), firstPush, "A second forward animation must get a fresh track.");
    assert.deepEqual(panes(), ["/video", "/fashion"]);
    assert.equal(track().getAnimations()[0].playbackRate, 1);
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
    await render("/photos");
    assert.equal(track().children[1].getAnimations().length, 1, "Photography expands in place.");
    await finish();
    await render(null);
    assert.equal(track().children[0].getAnimations().length, 1, "The archive folds back into the centre.");
    await finish();
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, previous);
    await window.happyDOM.close();
  }
});
