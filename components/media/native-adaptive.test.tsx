import assert from "node:assert/strict";
import { test } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { Window } from "happy-dom";
import { OriginalVideo } from "./OriginalVideo";

const original = "/api/cms/media/file/synthetic.mp4";
const adaptive = "/api/video/12345678-1234-4234-8234-123456789abc/adaptive/32345678-1234-4234-8234-123456789abc/master.m3u8";

test("SSR retains original controls and canonical fallback, without autoplay or a private HLS URL", () => {
  const html = renderToStaticMarkup(<OriginalVideo src={original} adaptiveSrc={adaptive} label="Synthetic film" />);
  assert.match(html, /controls=""/);
  assert.match(html, /playsInline=""/);
  assert.match(html, /preload="metadata"/);
  assert.match(html, /href="\/api\/cms\/media\/file\/synthetic.mp4"/);
  assert.doesNotMatch(html, /autoplay|master\.m3u8|receipt\.json|adaptive\//i);
});

test("actual native adapter: unsupported original, native-only attachment, one-way failure fallback, intent/position and independent renewal budget", async () => {
  const window = new Window();
  const previous = { window: globalThis.window, document: globalThis.document };
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const oldAct = environment.IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { window, document: window.document });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  type MediaState = { time: number; paused: boolean; error: { code: number } | null };
  const states = new WeakMap<object, MediaState>();
  const state = (element: object) => {
    let value = states.get(element);
    if (!value) { value = { time: 0, paused: true, error: null }; states.set(element, value); }
    return value;
  };
  let native = false;
  const loads: string[] = [], plays: string[] = [];
  Object.defineProperties(window.HTMLMediaElement.prototype, {
    canPlayType: { configurable: true, value: () => native ? "probably" : "" },
    currentTime: { configurable: true, get() { return state(this).time; }, set(value: number) { state(this).time = value; } },
    duration: { configurable: true, get: () => 600 },
    readyState: { configurable: true, get: () => 1 },
    paused: { configurable: true, get() { return state(this).paused; } },
    error: { configurable: true, get() { return state(this).error; } },
    load: { configurable: true, value() {
      loads.push(this.getAttribute("src"));
      if (!state(this).paused) { state(this).paused = true; this.dispatchEvent(new window.Event("pause")); }
      state(this).error = null;
    } },
    play: { configurable: true, value() { plays.push(this.getAttribute("src")); state(this).paused = false; this.dispatchEvent(new window.Event("play")); return Promise.resolve(); } },
  });
  const target = window.document.createElement("div");
  window.document.body.append(target);
  const root = createRoot(target as unknown as HTMLElement);
  const element = () => target.querySelector("video")!;
  const emit = async (event: string, values: Partial<MediaState> = {}) => {
    await act(async () => { Object.assign(state(element()), values); element().dispatchEvent(new window.Event(event)); });
  };
  try {
    await act(async () => { root.render(<OriginalVideo src={original} adaptiveSrc={adaptive} label="Unsupported synthetic" />); });
    assert.equal(element().getAttribute("src"), original);
    assert.equal(loads.length, 0);
    native = true;
    await act(async () => { root.render(<OriginalVideo src={original} adaptiveSrc={adaptive.replace("32345678", "42345678")} label="Native synthetic" />); });
    assert.match(element().getAttribute("src")!, /master\.m3u8$/);
    assert.equal(loads.length, 1);
    assert.equal(plays.length, 0, "Native metadata attachment must not autoplay.");
    await emit("loadedmetadata");
    await emit("timeupdate", { time: 123 });
    await emit("play", { paused: false });
    await emit("error", { error: { code: 2 }, paused: true });
    assert.equal(element().getAttribute("src"), original);
    await emit("loadedmetadata");
    assert.equal(element().currentTime, 123);
    assert.equal(plays.at(-1), original);
    assert.match(target.textContent ?? "", /Using the original video/);
    await emit("error", { error: { code: 2 } });
    assert.equal(element().getAttribute("src"), `${original}?video-retry=1`, "Original recovery still has its own automatic attempt.");
    await emit("error", { error: { code: 2 } });
    assert.match(target.textContent ?? "", /Retry video/);
    assert.equal(loads.filter(source => source.endsWith("master.m3u8")).length, 1, "HLS failures never loop.");

    await act(async () => { root.render(<OriginalVideo src={original} adaptiveSrc={adaptive} label="Paused native" />); });
    await emit("loadedmetadata");
    await emit("timeupdate", { time: 250 });
    const playsBefore = plays.length;
    await emit("error", { error: { code: 3 }, paused: true });
    await emit("loadedmetadata");
    assert.equal(element().currentTime, 250);
    assert.equal(plays.length, playsBefore, "Paused native failure must stay paused even for a decode error.");
    assert.equal(element().getAttribute("src"), original);

    const loadsBefore = loads.length;
    await act(async () => { root.render(<OriginalVideo src={original} adaptiveSrc="https://untrusted.invalid/master.m3u8" label="Invalid HLS" />); });
    assert.equal(element().getAttribute("src"), original);
    assert.equal(loads.length, loadsBefore);
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, previous);
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
    environment.IS_REACT_ACT_ENVIRONMENT = oldAct;
    await window.happyDOM.close();
  }
});
