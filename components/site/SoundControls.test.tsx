import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { registerExternalMedia } from "@/lib/audio/external-media";
import { PublicAudioProvider, usePublicAudio } from "../site-audio/PublicAudioProvider";

const hooks = registerHooks({
  resolve(specifier, context, resolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    return resolve(specifier, context);
  },
});
const { MusicToggle } = await import("../site-audio/SoundControls");
hooks.deregister();

function AudioFixture() {
  const audio = usePublicAudio();
  return <>
    <MusicToggle />
    <button id="chords" onClick={audio.toggleColourSound}>Chords</button>
    <button id="louder" onClick={() => audio.setVolume(0.75)}>Louder</button>
  </>;
}

test("the waveform toggles music directly and only resumes music interrupted by another player", async () => {
  const window = new Window();
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = {
    window: globals.window, document: globals.document, Node: globals.Node,
    HTMLMediaElement: globals.HTMLMediaElement, MutationObserver: globals.MutationObserver,
    AudioContext: globals.AudioContext,
    IS_REACT_ACT_ENVIRONMENT: globals.IS_REACT_ACT_ENVIRONMENT,
  };
  let chordVolume = -1;
  class ChordContext {
    createGain() {
      return {
        connect() {}, disconnect() {},
        gain: { cancelScheduledValues() {}, setTargetAtTime(value: number) { chordVolume = value; } },
      };
    }
    async resume() {}
    async close() {}
  }
  Object.assign(globals, {
    window, document: window.document, Node: window.Node,
    HTMLMediaElement: window.HTMLMediaElement, MutationObserver: window.MutationObserver,
    AudioContext: ChordContext,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const external = registerExternalMedia(() => {});
  const track = { id: "demo", filename: "loop.wav", url: "/loop.wav", mimeType: "audio/wav",
    width: null, height: null, caption: "", alt: "" };
  try {
    await act(async () => root.render(
      <PublicAudioProvider track={track}><AudioFixture /></PublicAudioProvider>,
    ));
    const audio = node.querySelector("audio")!;
    const video = document.createElement("video");
    const secondVideo = document.createElement("video");
    document.body.append(video, secondVideo);
    for (const el of [audio, video, secondVideo]) {
      let paused = true;
      Object.defineProperty(el, "paused", { get: () => paused });
      el.play = async () => {
        paused = false;
        el.dispatchEvent(new window.Event("play") as unknown as Event);
        el.dispatchEvent(new window.Event("playing") as unknown as Event);
      };
      el.pause = () => {
        if (paused) return;
        paused = true;
        el.dispatchEvent(new window.Event("pause") as unknown as Event);
      };
    }
    const click = (selector: string) => act(async () => node.querySelector<HTMLButtonElement>(selector)!.click());
    const changeVideoVolume = (change: () => void) => act(async () => {
      change();
      video.dispatchEvent(new window.Event("volumechange") as unknown as Event);
    });
    const button = node.querySelector<HTMLButtonElement>(".waveform")!;
    assert.equal(audio.paused, true);
    await click(".waveform");
    assert.equal(audio.paused, false);
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.equal(button.hasAttribute("aria-expanded"), false);
    assert.equal(node.querySelector(".folio-audio-panel"), null);
    await click(".waveform");
    assert.equal(audio.paused, true);
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(chordVolume, -1);
    await click("#chords");
    assert.equal(chordVolume, 0.35);
    assert.equal(audio.paused, true);
    await act(async () => { external.activate(); external.release(); });
    assert.equal(audio.paused, true);
    await click("#louder");
    await click(".waveform");
    assert.equal(audio.volume, 0.75);
    assert.equal(chordVolume, 0.75);
    assert.equal(audio.paused, false);
    await act(async () => external.activate());
    assert.equal(audio.paused, true);
    assert.equal(chordVolume, 0);
    await act(async () => external.release());
    assert.equal(audio.paused, false);
    assert.equal(chordVolume, 0.75);
    await act(async () => { video.muted = true; await video.play(); });
    assert.equal(audio.paused, false, "muted playback should leave music playing");
    assert.equal(chordVolume, 0.75);
    await changeVideoVolume(() => { video.muted = false; });
    assert.equal(audio.paused, true);
    assert.equal(chordVolume, 0);
    await changeVideoVolume(() => { video.muted = true; });
    assert.equal(audio.paused, false);
    await changeVideoVolume(() => { video.muted = false; });
    assert.equal(audio.paused, true);
    await changeVideoVolume(() => { video.volume = 0; });
    assert.equal(audio.paused, false);
    assert.equal(chordVolume, 0.75);
    await changeVideoVolume(() => { video.volume = 0.5; });
    await act(async () => secondVideo.play());
    assert.equal(audio.paused, true);
    await act(async () => video.pause());
    assert.equal(audio.paused, true, "music stays paused while another player remains audible");
    await act(async () => { secondVideo.remove(); await window.happyDOM.waitUntilComplete(); });
    assert.equal(audio.paused, false, "removing the last audible player resumes music");
    assert.equal(button.getAttribute("aria-pressed"), "true");
    await click("#chords");
    assert.equal(chordVolume, 0);
    await click(".waveform");
    await act(async () => { external.activate(); external.release(); });
    assert.equal(audio.paused, true);
    await click(".waveform");
    await act(async () => video.play());
    assert.equal(audio.paused, true);
    assert.equal(button.title, "Play music");
    await click(".waveform");
    assert.equal(audio.paused, true, "the other player is still audible");
    await changeVideoVolume(() => { video.volume = 0; });
    assert.equal(audio.paused, false, "Play must preserve the interrupted track when the other player goes quiet");
    await click(".waveform");
    await changeVideoVolume(() => { video.volume = 0.5; });
    await click(".waveform");
    await act(async () => video.pause());
    assert.equal(audio.paused, true, "a blocked play request alone cannot start music later");
    await act(async () => root.render(<PublicAudioProvider track={null}><MusicToggle /></PublicAudioProvider>));
    assert.equal(node.querySelector<HTMLButtonElement>(".waveform")?.disabled, true);
    assert.equal(node.querySelector("audio"), null);
  } finally {
    external.dispose();
    await act(async () => root.unmount());
    await window.happyDOM.close();
    Object.assign(globals, before);
  }
});
