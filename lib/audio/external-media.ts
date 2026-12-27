// Browser-only sound coordination. Silent viewport playback does not claim audio.
const players = new Map<symbol, () => void>();
const active = new Set<symbol>();
const listeners = new Set<() => void>();

export function hasActiveExternalMedia() { return active.size > 0; }
export function subscribeExternalMedia(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notify() { for (const listener of listeners) listener(); }
function stopExternalMedia() {
  for (const stop of [...players.values()]) stop();
}
function nativePlay(event: Event) {
  // A queued native play event can arrive after an external player has paused it.
  if (event.target instanceof HTMLMediaElement && !event.target.paused) stopExternalMedia();
}

export function registerExternalMedia(stop: () => void) {
  const token = Symbol();
  if (!players.size) document.addEventListener("play", nativePlay, true);
  players.set(token, stop);
  return {
    activate() {
      if (!players.has(token)) return;
      active.add(token);
      for (const [other, pause] of [...players]) if (other !== token) pause();
      for (const media of document.querySelectorAll("audio, video")) {
        if (media instanceof HTMLMediaElement && !media.paused) media.pause();
      }
      notify();
    },
    release() { if (active.delete(token)) notify(); },
    dispose() {
      players.delete(token);
      if (active.delete(token)) notify();
      if (!players.size) document.removeEventListener("play", nativePlay, true);
    },
  };
}
