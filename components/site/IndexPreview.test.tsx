import assert from "node:assert/strict";
import test from "node:test";
import { EventTarget, Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { IndexDestination, IndexPreviews } from "@/lib/site/index-previews";
import { copyPrint, IndexPreview } from "./IndexPreview";
import { sceneMove } from "./scene-motion";

test("Index hover previews preserve their directional map", () => {
  for (const [path, x, y] of [["/video", 0, -1], ["/fashion", 1, 0], ["/blog", 0, 1], ["/contact", -1, 0]] as const) {
    assert.deepEqual(sceneMove("/", path), { x, y, reverse: false });
    assert.deepEqual(sceneMove(`${path}/work`, "/"), { x: -x, y: -y, reverse: true });
    assert.deepEqual(sceneMove(path, "/"), { x: -x, y: -y, reverse: true });
    assert.deepEqual(sceneMove(`${path}/work`, path, true), { x: -x, y: -y, reverse: true });
  }
  assert.deepEqual(sceneMove("/video", "/blog"), { x: 0, y: 1, reverse: false });
  assert.deepEqual(sceneMove("/", "/"), { x: 0, y: 0, reverse: false });
});

test("Index finishes each slide, skips superseded targets and waits for decoding", async () => {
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
    "/": ["/photo.jpg"], "/video": ["/broken.jpg", "/film.jpg"],
    "/fashion": ["/fashion.jpg"], "/blog": ["/journal.jpg"], "/contact": ["/contact.jpg"],
  };
  const highlights: (IndexDestination | null)[] = [];
  const highlight = (target: IndexDestination | null) => { highlights.push(target); };
  const render = (preview: IndexDestination | null) => act(async () => {
    root.render(<IndexPreview gallery preview={preview} onDestination={highlight} sources={catalogue.promise} />);
  });
  const track = () => container.querySelector(".index-preview-track")!;
  const panes = () => [...track().children].map(node => node.getAttribute("data-destination"));
  const finish = () => act(async () => {
    const animations = [track(), ...track().children].flatMap(node => node.getAnimations());
    assert.equal(animations.length, 1);
    const duration = Number(animations[0].effect?.getTiming().duration);
    assert.ok(duration >= 160 && duration <= 580, `Unexpected preview duration ${duration}`);
    animations[0].finish();
  });
  try {
    await render("/contact");
    assert.deepEqual(panes(), [null, "/contact"], "The bundled portrait is independent of the catalogue.");
    assert.ok(Number(track().getAnimations()[0].effect?.getTiming().duration) >= 490);
    await finish();
    await act(async () => catalogue.resolve(sources));
    await render("/");
    await finish();
    assert.deepEqual(panes(), ["/"]);
    await render("/video");
    const firstPush = track();
    const slide = firstPush.getAnimations()[0];
    assert.deepEqual(panes(), ["/", "/video"]);
    assert.match(firstPush.children[1].getAttribute("style")!, /film\.jpg/);
    await render("/contact");
    await render(null);
    await render("/fashion");
    assert.equal(track(), firstPush);
    assert.deepEqual(panes(), ["/", "/video"]);
    assert.equal(firstPush.getAnimations()[0], slide);
    assert.equal(slide.playbackRate, 1);
    assert.deepEqual(highlights, [null, "/contact", "/", "/video"]);
    await finish();
    assert.equal(highlights.at(-1), "/fashion");
    assert.notEqual(track(), firstPush, "A second forward animation must get a fresh track.");
    assert.deepEqual(panes(), ["/video", "/fashion"]);
    assert.equal(track().getAnimations()[0].playbackRate, 1);
    assert.ok(Number(track().getAnimations()[0].effect?.getTiming().duration) < 300, "Rapid input keeps the next slide short.");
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
    await render("/");
    assert.equal(track().children[1].getAnimations().length, 1, "Photography expands in place.");
    await finish();
    await render(null);
    assert.equal(track().children[0].getAnimations().length, 1, "Photography folds back into the centre.");
    await finish();
    await render("/video");
    assert.deepEqual(panes(), [null, "/video"]);
    assert.ok(track().children[0].querySelector("canvas"), "The current photograph moves out with the track.");
    const incoming = track().getAnimations()[0];
    await render(null);
    assert.equal(track().getAnimations()[0], incoming, "Returning to the current page must let the slide finish.");
    assert.deepEqual(panes(), [null, "/video"]);
    await finish();
    assert.deepEqual(panes(), ["/video", null]);
    assert.ok(track().children[1].querySelector("canvas"), "The same photograph slides back into view.");
    assert.equal(highlights.at(-1), null);
    await render("/fashion");
    await render("/contact");
    assert.deepEqual(panes(), ["/video", null], "The return slide also runs to completion.");
    await finish();
    assert.deepEqual(panes(), [null, "/contact"]);
    await render(null);
    await render("/contact");
    await finish();
    assert.deepEqual(panes(), ["/contact"], "Re-entering the incoming link needs no additional slide.");
    await render(null);
    await finish();
    await render(null);
    assert.deepEqual(panes(), [null], "The resting page stays live without an opening image.");
    assert.equal(track().querySelector("canvas"), null);
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, previous);
    await window.happyDOM.close();
  }
});

test("a desktop Index push samples the print inside the moving row, even before the rail settles", async () => {
  const window = new Window();
  const { document } = window;
  const previous = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  document.body.innerHTML = `<div class="entrance"><canvas class="plate"></canvas><canvas class="index-plate"></canvas></div>
    <div class="index-window"><div class="index-preview"><canvas></canvas></div></div>`;
  const row = document.querySelector("canvas.index-plate")!;
  const viewport = document.querySelector(".index-preview")!;
  const target = viewport.querySelector("canvas")!;
  const calls: unknown[][] = [];
  Object.assign(globalThis, { document, getComputedStyle: () => ({ visibility: "visible" }) });
  try {
    Object.assign(row, {
      width: 2400, height: 1280,
      getBoundingClientRect: () => ({ left: 115, top: 120, width: 1200, height: 640 }),
    });
    Object.defineProperty(row, "clientWidth", { value: 1200 });
    Object.assign(viewport.parentElement!, { getBoundingClientRect: () => ({ left: 290 }) });
    Object.defineProperties(viewport, {
      clientWidth: { value: 420 }, clientHeight: { value: 640 },
      getBoundingClientRect: { value: () => ({ left: 680, top: 120 }) },
    });
    Object.assign(target, { getContext: () => ({ drawImage: (...args: unknown[]) => calls.push(args) }) });
    copyPrint(target as unknown as HTMLCanvasElement);
    assert.equal(target.width, 840);
    assert.equal(target.height, 1280);
    assert.equal(calls[0][0], row);
    assert.deepEqual(calls[0].slice(1), [-780, 0]);
  } finally {
    Object.assign(globalThis, previous);
    await window.happyDOM.close();
  }
});

test("capture the exact photo area on touch before leaving the mobile Index", async () => {
  const window = new Window();
  const { document } = window;
  const previous = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  document.body.innerHTML = '<div class="entrance"><canvas class="plate"></canvas></div><div class="index-preview"><canvas></canvas></div>';
  const plate = document.querySelector("canvas.plate")!;
  const viewport = document.querySelector(".index-preview")!;
  const target = viewport.querySelector("canvas")!;
  const calls: unknown[][] = [];
  Object.assign(globalThis, { document, getComputedStyle: () => ({ visibility: "visible" }) });
  try {
    Object.assign(plate, {
      width: 780, height: 1688,
      getBoundingClientRect: () => ({ left: 0, top: -220, width: 390, height: 844 }),
    });
    Object.defineProperties(viewport, {
      clientLeft: { value: 4 }, clientTop: { value: 0 },
      clientWidth: { value: 330 }, clientHeight: { value: 218 },
      getBoundingClientRect: { value: () => ({ left: 26, top: 93 }) },
    });
    Object.assign(target, { getContext: () => ({ drawImage: (...args: unknown[]) => calls.push(args) }) });
    copyPrint(target as unknown as HTMLCanvasElement);
    assert.equal(target.width, 660);
    assert.equal(target.height, 436);
    assert.equal(calls[0][0], plate);
    assert.deepEqual(calls[0].slice(1), [-60, -626]);
  } finally {
    Object.assign(globalThis, previous);
    await window.happyDOM.close();
  }
});
