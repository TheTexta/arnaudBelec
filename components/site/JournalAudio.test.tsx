import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Window } from "happy-dom";
import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { JournalAudio } from "@/app/blog/JournalAudio";

async function recording(t: TestContext) {
  const window = new Window();
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = { window: globals.window, document: globals.document, IS_REACT_ACT_ENVIRONMENT: globals.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(globals, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root: Root | undefined;
  t.after(async () => {
    try {
      await act(async () => root?.unmount());
      await window.happyDOM.close();
    } finally {
      Object.assign(globals, before);
    }
  });
  const element = <JournalAudio url="/recording.wav" title="Recording" />;
  const node = document.createElement("div");
  document.body.append(node);
  node.innerHTML = renderToString(element);
  const audio = node.querySelector("audio");
  assert.ok(audio?.controls);
  Object.defineProperty(audio, "duration", { value: 60 });
  audio.currentTime = 12;
  await act(async () => { root = hydrateRoot(node, element); });
  const button = node.querySelector("button");
  assert.ok(button);
  return { node, audio, button, click: () => act(async () => button.click()) };
}

test("Journal seek reads metadata that arrived before hydration", async t => {
  const { node } = await recording(t);
  const seek = node.querySelector<HTMLInputElement>('input[aria-label="Seek in Recording"]');
  assert.ok(seek);
  assert.equal(seek.disabled, false);
  assert.equal(seek.max, "60");
  assert.equal(seek.getAttribute("aria-valuetext"), "12 seconds of 60");
});

test("cancelling a pending Journal play keeps custom controls while a media failure restores native playback", async t => {
  const { node, audio, button, click } = await recording(t);
  let paused = true;
  const pending = Promise.withResolvers<void>();
  Object.defineProperty(audio, "paused", { get: () => paused });
  audio.play = () => {
    paused = false;
    audio.dispatchEvent(new window.Event("play"));
    return pending.promise;
  };
  audio.pause = () => {
    paused = true;
    audio.dispatchEvent(new window.Event("pause"));
    pending.reject(new DOMException("Playback paused", "AbortError"));
  };
  await click();
  assert.match(button.textContent, /Pause$/);
  await click();
  assert.equal(audio.controls, false);
  assert.equal(node.querySelector("a"), null);
  assert.match(button.textContent, /Play$/);
  audio.play = async () => { throw new DOMException("Playback unavailable", "NotSupportedError"); };
  await click();
  assert.equal(audio.controls, true);
  assert.equal(node.querySelector("a")?.textContent, "Open the original recording");
});
