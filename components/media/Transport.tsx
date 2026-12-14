"use client";

import { useCallback, useEffect, useState, type CSSProperties, type RefObject } from "react";

function clock(value: number) {
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type Props = {
  label: string;
  frame: RefObject<HTMLDivElement | null>;
  playing: boolean;
  muted: boolean;
  position: number;
  duration: number;
  toggle: () => void;
  sound: () => void;
  seek: (time: number) => void;
  volume: number;
  setVolume: (volume: number) => void;
};

export function Transport({ label, frame, playing, muted, position, duration, toggle, sound, seek, volume, setVolume }: Props) {
  const [full, setFull] = useState(false);
  const [error, setError] = useState("");
  const length = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const time = Math.max(0, Math.min(length, position || 0));
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [frame]);
  async function fullscreen() {
    const node = frame.current;
    if (!node) return;
    setError("");
    try {
      if (document.fullscreenElement === node) await document.exitFullscreen();
      else if (document.fullscreenEnabled) await node.requestFullscreen();
      else {
        const video = node.querySelector("video") as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen();
        else setError("Fullscreen is unavailable in this browser.");
      }
    } catch { setError("Fullscreen is unavailable in this browser."); }
  }
  const playLabel = `${playing ? "Pause" : time > 0 && time < length ? "Resume" : "Play"} video`;
  const soundLabel = `${muted ? "Unmute" : "Mute"} video`;
  const fill = (amount: number) => ({ "--played": `${amount * 100}%` } as CSSProperties);
  return <>
    <div className="film-transport" role="group" aria-label={`Playback: ${label}`}>
      <button type="button" title={playLabel} aria-label={`${playLabel}: ${label}`} onClick={toggle}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path fill="currentColor" stroke="none" d={playing ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M6 3v18l14-9z"} />
        </svg>
      </button>
      <span>{clock(time)}</span>
      <input type="range" min="0" max={length} step="0.1" value={time} disabled={!length}
        style={fill(length ? time / length : 0)} aria-label={`Seek: ${label}`}
        aria-valuetext={`${clock(time)} of ${clock(length)}`}
        onChange={(e) => seek(e.currentTarget.valueAsNumber)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          seek(Math.min(length, Math.max(0, time + (e.key === "ArrowLeft" ? -5 : 5))));
        }} />
      <span>{length ? clock(length) : "–:––"}</span>
      <button type="button" title={soundLabel} aria-label={`${soundLabel}: ${label}`} onClick={sound}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M3 9h4l5-5v16l-5-5H3z" />
          <path d={muted ? "M16 9l6 6m0-6-6 6" : "M16 8q4 4 0 8m3-11q7 7 0 14"} />
        </svg>
      </button>
      <input className="film-volume" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume}
        style={fill(muted ? 0 : volume)} aria-label={`Video volume: ${label}`}
        aria-valuetext={`${muted ? 0 : Math.round(volume * 100)} percent`}
        onChange={(e) => setVolume(e.currentTarget.valueAsNumber)} />
      <button type="button" title={full ? "Exit fullscreen" : "Fullscreen"}
        aria-label={`${full ? "Exit fullscreen" : "Fullscreen"}: ${label}`} onClick={fullscreen}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d={full ? "M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6" : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"} />
        </svg>
      </button>
    </div>
    {error && <p className="film-status" role="status">{error}</p>}
  </>;
}

function read(video: HTMLVideoElement) {
  return {
    playing: !video.paused && !video.ended, position: video.currentTime,
    duration: video.duration, muted: video.muted || !video.volume, volume: video.volume,
  };
}

export function NativeTransport({ video, label, frame, sound, setVolume, seek }:
  Pick<Props, "label" | "frame" | "sound" | "setVolume" | "seek"> & { video: HTMLVideoElement }) {
  const [state, setState] = useState(() => read(video));
  const [blocked, setBlocked] = useState(false);
  const toggle = useCallback(() => {
    if (!video.paused) video.pause();
    else void video.play().catch((error) => { if (error.name !== "AbortError") setBlocked(true); });
  }, [video]);
  useEffect(() => {
    const update = () => {
      setState(read(video));
      if (!video.paused) setBlocked(false);
    };
    const events = ["play", "pause", "timeupdate", "seeking", "durationchange", "volumechange", "ended", "emptied"];
    events.forEach((event) => video.addEventListener(event, update));
    video.addEventListener("click", toggle);
    return () => {
      events.forEach((event) => video.removeEventListener(event, update));
      video.removeEventListener("click", toggle);
    };
  }, [video, toggle]);
  return <>
    <Transport {...state} label={label} frame={frame} toggle={toggle} sound={sound} setVolume={setVolume} seek={seek} />
    {blocked && <p className="film-status" role="status">Playback was interrupted. Press play to try again.</p>}
  </>;
}
