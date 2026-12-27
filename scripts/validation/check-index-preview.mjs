import assert from "node:assert/strict";
import { EventTarget, Window } from "happy-dom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { IndexPreview } from "../../components/site/IndexPreview.tsx";
import { HOME_SECTIONS, contactPortrait } from "../../lib/site/homepage.ts";

const depth = 4;
const links = HOME_SECTIONS.map(section => section.href);
const inputs = [null, ...links, "/contact"];
const images = {
  "/": ["/photo.jpg"],
  "/blog": ["/journal.jpg"],
  "/video": ["/film.jpg"],
  "/fashion": ["/look.jpg"],
  "/contact": [contactPortrait],
};
const sources = Promise.resolve(images);

// A second pane commits the slide. Only its finish can remove the first pane.
function step({ panes, requested, decoded }, event, reduced) {
  if (event === "finish") panes = panes.slice(1);
  else if (event === "decode") decoded = true;
  else requested = event;
  if (panes.length === 1 && panes[0] !== requested && (requested !== "/blog" || decoded)) {
    panes = reduced ? [requested] : [panes[0], requested];
  }
  return { panes, requested, decoded };
}

function* schedules(state, reduced, path = []) {
  if (path.length === depth) {
    yield path;
    return;
  }
  const events = [...inputs];
  if (!state.decoded) events.push("decode");
  if (state.panes.length === 2) events.push("finish");
  for (const event of events) {
    yield* schedules(step(state, event, reduced), reduced, [...path, event]);
  }
}

const window = new Window();
const container = window.document.createElement("div");
window.document.body.append(container);
Object.assign(globalThis, { window, document: window.document, EventTarget, IS_REACT_ACT_ENVIRONMENT: true });
const root = createRoot(container);
const initial = { panes: [null], requested: null, decoded: false };

async function replay(path, reduced, key, opening = null) {
  const journal = Promise.withResolvers();
  globalThis.Image = class {
    decode() {
      return this.src === images["/blog"][0] ? journal.promise : Promise.resolve();
    }
  };
  let state = initial;
  let animation;
  let highlighted;
  const onDestination = href => { highlighted = href; };
  const trace = [];

  async function apply(event) {
    trace.push(event ?? "live");
    state = step(state, event, reduced);
    await act(async () => {
      if (event === "finish") animation.finish();
      else if (event === "decode") journal.resolve();
      else root.render(createElement(IndexPreview, { key, gallery: true, preview: event, onDestination, sources }));
    });

    const track = container.querySelector(".index-preview-track");
    assert.ok(track, "missing preview track");
    const panes = [...track.children];
    const animations = [track, ...panes].flatMap(node => node.getAnimations());
    for (const slide of animations) {
      // Unmount cancels outstanding slides. Keep the original assertion visible.
      if (slide !== animation) void slide.finished.catch(error => {
        if (error.name !== "AbortError") throw error;
      });
    }
    assert.deepEqual(panes.map(pane => pane.getAttribute("data-destination")), state.panes);
    assert.equal(highlighted, state.panes.at(-1), "highlight follows the incoming or resting pane");
    for (const [i, href] of state.panes.entries()) {
      if (href) assert.ok(panes[i].style.backgroundImage.includes(images[href][0]), `missing ${href} image`);
    }
    assert.equal(animations.length, state.panes.length - 1, "one animation per push, none at rest");
    if (animation && event !== "finish") {
      assert.ok(animations[0] === animation, "a new input replaced an unfinished animation");
    } else if (animations.length) {
      assert.equal(animations[0].playState, "running", "new slide must start");
      animations[0].pause(); // Only a scheduled finish advances the animation clock.
    }
    animation = animations[0];
    if (animation) assert.equal(animation.playbackRate, 1, "the current slide changed speed");
  }

  try {
    await apply(opening);
    for (const event of path) await apply(event);
    if (!state.decoded) await apply("decode");
    for (let i = 0; i < 2 && animation; i++) await apply("finish");
    const settled = [...container.querySelectorAll(".index-preview-pane")];
    assert.deepEqual(settled.map(pane => pane.getAttribute("data-destination")), [state.requested],
      "the last request must settle within two finishes");
  } catch (error) {
    console.error(`Index, ${reduced ? "reduced" : "normal"} motion: ${trace.join(" → ")}`);
    throw error;
  }
}

try {
  assert.deepEqual([...links, "/contact"].sort(), Object.keys(images).sort());
  for (const reduced of [false, true]) {
    window.happyDOM.settings.device.prefersReducedMotion = reduced ? "reduce" : "no-preference";
    await replay([], reduced, "journal-at-mount", "/blog");
    let count = 0;
    for (const path of schedules(initial, reduced)) await replay(path, reduced, ++count);
    assert.equal(count, reduced ? 2160 : 2980, "schedule coverage changed");
    console.log(`Index, ${reduced ? "reduced" : "normal"} motion: ${count} schedules through ${depth} events and settlement, plus Journal at mount, passed.`);
  }
} finally {
  await act(async () => root.unmount());
  await window.happyDOM.close();
}
