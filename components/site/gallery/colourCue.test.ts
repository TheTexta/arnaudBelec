import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { colourCue, showHint } from "./colourCue";

test("each moving character finishes before taking just its most recent target", async () => {
  const window = new Window();
  const label = window.document.createElement("div");
  window.document.body.append(label);
  const pending: FrameRequestCallback[] = [];
  let reduced = false;
  const previous = {
    document: globalThis.document, matchMedia: globalThis.matchMedia,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  Object.assign(globalThis, {
    document: window.document,
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: (callback: FrameRequestCallback) => pending.push(callback),
  });
  const show = (title: string, colour?: string) => colourCue(label as unknown as HTMLElement, title, colour);
  const frame = () => pending.splice(0).forEach(callback => callback(0));
  try {
    show("AB");
    const line = label.querySelector(".cue-line")!;
    const [first, second] = line.querySelectorAll("i");
    show("CD");
    frame();
    const left = first.getAnimations()[0];
    const right = second.getAnimations()[0];
    assert.ok(left && right);
    show("EF");
    frame();
    show("GH");
    frame();
    assert.equal(line.textContent, "CD");
    assert.deepEqual(first.getAnimations(), [left]);
    assert.deepEqual(second.getAnimations(), [right]);

    left.finish();
    frame();
    assert.equal(line.textContent, "GD");
    assert.equal(first.dataset.letter, "C");
    assert.equal(second.dataset.letter, "B");
    show("Gé");
    right.finish();
    frame();
    assert.equal(line.textContent, "Gé");
    assert.equal(second.dataset.letter, "D");
    assert.equal(label.querySelector(".cue-line"), line);

    // A hidden or replaced cue must never replay a stale completion.
    show("longer");
    label.hidden = true;
    show("e\u0301");
    frame();
    assert.equal(label.querySelectorAll("i").length, 1);
    assert.equal(label.querySelector("i")?.textContent, "e\u0301");
    label.hidden = true;
    show("Portrait", "Blue");
    const title = label.querySelector(".cue-line")!.lastElementChild!;
    show("Portrait", "Silver");
    frame();
    assert.equal(title.textContent, "Portrait");
    assert.equal(title.querySelectorAll("[data-letter]").length, 0);
    assert.equal(label.querySelector(".sr-only")?.textContent, "Silver → Portrait");
    const visual = label.querySelector(".cue-line");
    const hint = (text: string) => showHint(label as unknown as HTMLElement, text);
    hint("Pick a shade to follow");
    frame();
    assert.equal(label.querySelector(".cue-line"), visual);
    assert.equal(label.getAttribute("aria-hidden"), "true");
    const entering = title.querySelectorAll("i")[1];
    assert.equal(entering.dataset.letter, "o");
    assert.equal(entering.textContent, "i");
    show("Black", "Ink");
    frame();
    assert.equal(entering.textContent, "i", "Crossing the print again lets the hint finish.");
    entering.getAnimations()[0].finish();
    frame();
    assert.equal(entering.textContent, "l");
    assert.equal(label.hasAttribute("aria-hidden"), false);
    hint("");
    assert.equal(label.hidden, true);
    hint("Tap a shade to follow");
    frame();
    const restored = label.querySelector("i")!;
    assert.equal(restored.dataset.letter, "");
    assert.equal(restored.textContent, "T");
    assert.equal(restored.getAnimations().length, 1);
    reduced = true;
    show("Blue");
    frame();
    assert.equal(label.textContent, "Blue");
    assert.equal(label.children.length, 0);
  } finally {
    Object.assign(globalThis, previous);
    await window.happyDOM.close();
  }
});
