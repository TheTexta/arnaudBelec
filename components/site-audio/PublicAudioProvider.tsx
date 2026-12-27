"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { PublicMedia } from "@/lib/site/types";
import { canPlayChord, COLOUR_CHORD_EVENT, safeVolume } from "@/lib/audio/colour-chords";
import { ColourInstrument } from "@/lib/audio/instrument";
import { hasActiveExternalMedia, subscribeExternalMedia } from "@/lib/audio/external-media";

type Status = "off" | "loading" | "playing" | "paused" | "ended" | "error" | "blocked";
type AudioControls = {
  available: boolean; status: Status; message: string; muted: boolean;
  volume: number; colourSound: boolean;
  togglePlayback: () => void; toggleMute: () => void;
  setVolume: (value: number) => void; toggleColourSound: () => void;
};
const AudioState = createContext<AudioControls | null>(null);

function isPlayingMedia(media: HTMLMediaElement) {
  return media.isConnected && !media.paused && !media.ended;
}

export function usePublicAudio() {
  const audio = useContext(AudioState);
  if (!audio) throw new Error("usePublicAudio requires PublicAudioProvider in the public shell.");
  return audio;
}

export function PublicAudioProvider({ track, children }: { track: PublicMedia | null; children: ReactNode }) {
  const player = useRef<HTMLAudioElement>(null);
  const instrument = useRef<ColourInstrument | null>(null);
  const otherMedia = useRef(new Set<HTMLMediaElement>());
  const mounted = useRef(false);
  const playRequest = useRef(0);
  const requested = useRef(false);
  const interrupted = useRef<HTMLAudioElement | null>(null);
  const enablingColour = useRef(false);
  const [status, setStatus] = useState<Status>("off");
  const [message, setMessage] = useState("");
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.35);
  const [colourSound, setColourSound] = useState(false);
  const [trackUrl, setTrackUrl] = useState(track?.url);
  if (trackUrl !== track?.url) {
    setTrackUrl(track?.url);
    setStatus("off");
    setMessage("");
  }
  const available = Boolean(track?.url && track.mimeType.startsWith("audio/"));
  const current = useRef({ muted, volume, colourSound });
  const attachPlayer = useCallback((node: HTMLAudioElement | null) => {
    if (player.current && player.current !== node) player.current.pause();
    if (node !== player.current) {
      requested.current = false;
      interrupted.current = null;
    }
    player.current = node;
    if (node) { node.volume = current.current.volume; node.muted = current.current.muted; }
  }, []);
  useEffect(() => { current.current = { muted, volume, colourSound }; }, [muted, volume, colourSound]);

  useEffect(() => {
    mounted.current = true;
    const ambient = player.current;
    const mediaSet = otherMedia.current;
    const pauseForMedia = () => {
      const music = player.current;
      if (music && requested.current && interrupted.current !== music) {
        // External media can pause the element before notifying us.
        interrupted.current = music;
        playRequest.current++;
        music.pause();
        setStatus("paused");
        setMessage("Music paused for other media.");
      }
      instrument.current?.setVolume(0);
    };
    const resumeWhenClear = () => {
      const state = current.current;
      instrument.current?.setVolume(state.muted || !state.colourSound ? 0 : state.volume);
      const music = interrupted.current;
      interrupted.current = null;
      if (music && music === player.current && requested.current) void startMusic(music);
    };
    const syncOtherMedia = () => {
      if (hasOtherMedia()) pauseForMedia();
      else resumeWhenClear();
    };
    const unsubscribeExternal = subscribeExternalMedia(syncOtherMedia);
    // An unmounted player can disappear without sending a final pause event.
    const removed = new MutationObserver(() => {
      let detached = false;
      for (const media of mediaSet) {
        if (!media.isConnected) {
          mediaSet.delete(media);
          detached = true;
        }
      }
      if (!mediaSet.size) removed.disconnect();
      if (detached) syncOtherMedia();
    });
    const nativeMediaChanged = (event: Event) => {
      const media = event.target;
      if (!(media instanceof HTMLMediaElement) || media === player.current) return;
      if (isPlayingMedia(media)) {
        if (!mediaSet.size) removed.observe(document.body, { childList: true, subtree: true });
        mediaSet.add(media);
      } else {
        mediaSet.delete(media);
        if (!mediaSet.size) removed.disconnect();
      }
      syncOtherMedia();
    };
    const chord = (event: Event) => {
      const state = current.current;
      if (canPlayChord(state.colourSound, state.muted, state.volume, hasOtherMedia())) {
        instrument.current?.setVolume(state.volume);
        instrument.current?.play((event as CustomEvent<number>).detail);
      }
    };
    const nativeMediaEvents = ["play", "pause", "ended", "emptied", "volumechange"];
    for (const event of nativeMediaEvents) document.addEventListener(event, nativeMediaChanged, true);
    for (const media of document.querySelectorAll("audio, video")) {
      if (media instanceof HTMLMediaElement && media !== ambient && isPlayingMedia(media)) mediaSet.add(media);
    }
    if (mediaSet.size) removed.observe(document.body, { childList: true, subtree: true });
    syncOtherMedia();
    window.addEventListener(COLOUR_CHORD_EVENT, chord);
    return () => {
      mounted.current = false;
      unsubscribeExternal();
      removed.disconnect();
      for (const event of nativeMediaEvents) document.removeEventListener(event, nativeMediaChanged, true);
      window.removeEventListener(COLOUR_CHORD_EVENT, chord);
      ambient?.pause();
      instrument.current?.dispose();
      instrument.current = null;
      mediaSet.clear();
    };
  }, []);

  function hasOtherMedia() {
    if (hasActiveExternalMedia()) return true;
    const isAudible = (media: HTMLMediaElement) =>
      media !== player.current && isPlayingMedia(media) && !media.muted && media.volume > 0;
    for (const media of otherMedia.current) {
      if (isAudible(media)) return true;
    }
    // A native play event can still be queued when the music control is used.
    return Array.from(document.querySelectorAll("audio, video"))
      .some((media) => media instanceof HTMLMediaElement && isAudible(media));
  }

  useEffect(() => {
    if (player.current) { player.current.volume = volume; player.current.muted = muted; }
    instrument.current?.setVolume(muted || !colourSound || hasOtherMedia() ? 0 : volume);
  }, [volume, muted, colourSound]);

  function togglePlayback() {
    const audio = player.current;
    if (!audio || !available) return;
    if (!audio.paused || status === "loading") {
      interrupted.current = null;
      requested.current = false;
      playRequest.current++;
      audio.pause();
      setStatus("paused");
      return;
    }
    if (hasOtherMedia()) { setStatus("blocked"); setMessage("Pause the other audio or video before playing music."); return; }
    interrupted.current = null;
    void startMusic(audio);
  }

  async function startMusic(audio: HTMLAudioElement) {
    requested.current = true;
    setMessage("");
    setStatus("loading");
    const request = ++playRequest.current;
    try {
      // Retry through the canonical CMS endpoint, not a remembered signed URL.
      if (audio.error) audio.load();
      await audio.play();
    } catch {
      if (mounted.current && request === playRequest.current && audio === player.current) {
        requested.current = false;
        audio.pause(); setStatus("error"); setMessage("Music could not play. Select Play music to retry.");
      }
    }
  }

  async function toggleColourSound() {
    if (colourSound) { setColourSound(false); return; }
    if (enablingColour.current) return;
    enablingColour.current = true;
    try {
      if (!instrument.current) instrument.current = new ColourInstrument(new AudioContext());
      await instrument.current.resume();
      if (mounted.current) { setColourSound(true); setMessage("Colour sound enabled. Select a photo colour to hear a chord."); }
    } catch {
      if (mounted.current) setMessage("This browser can't play chords. You can still control music separately.");
    } finally { enablingColour.current = false; }
  }

  return <AudioState.Provider value={{ available, status, message, muted, volume, colourSound,
    togglePlayback, toggleMute: () => setMuted((value) => !value),
    setVolume: (value) => setVolume(safeVolume(value)), toggleColourSound: () => { void toggleColourSound(); } }}>
    {children}
    {available ? <audio key={track!.url} ref={attachPlayer} src={track!.url} preload="none" loop
      onPlaying={() => { setStatus("playing"); setMessage(""); }}
      onPause={event => {
        if (!event.currentTarget.paused) return;
        if (!hasOtherMedia() && !interrupted.current) requested.current = false;
        setStatus("paused");
      }} onEnded={() => { requested.current = false; setStatus("ended"); }}
      onWaiting={() => { if (!player.current?.paused) setStatus("loading"); }}
      onError={() => { requested.current = false; setStatus("error"); setMessage("Music is unavailable. Select Play music to retry."); }} /> : null}
  </AudioState.Provider>;
}
