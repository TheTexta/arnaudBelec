"use client";

import { useEffect, useState } from "react";
import { usePublicAudio } from "./PublicAudioProvider";

export function MusicToggle() {
  const audio = usePublicAudio();
  const playing = audio.status === "playing" || audio.status === "loading";
  const label = !audio.available ? "Music unavailable" : playing ? "Pause music" : "Play music";
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (!requested) return;
    const timer = setTimeout(() => setRequested(false), 3600);
    return () => clearTimeout(timer);
  }, [requested]);
  return <>
    <button className="waveform" aria-label={label} title={label} aria-pressed={playing}
      aria-disabled={!audio.available} onClick={() => {
        if (!audio.available) return;
        if (!playing && !audio.volume) audio.setVolume(0.35);
        setRequested(true);
        audio.togglePlayback();
      }}>
      {[6, 15, 9, 19, 8].map((height, index) => (
        <i key={height} aria-hidden style={{ height, animationDelay: `${index * -0.31}s` }} />
      ))}
    </button>
    <p className="music-message" role="status">
      {audio.status === "error" || (requested && audio.status === "blocked") ? audio.message : ""}
    </p>
  </>;
}

export function SoundControls() {
  const audio = usePublicAudio();
  return <section className="index-sound" aria-label="Sound">
    <button type="button" aria-pressed={audio.colourSound} onClick={audio.toggleColourSound}>
      Colour sound {audio.colourSound ? "on" : "off"}
    </button>
    <input type="range" aria-label="Music and colour volume" min="0" max="1" step="0.05" value={audio.volume}
      aria-valuetext={`${Math.round(audio.volume * 100)} percent`} onChange={(event) => audio.setVolume(Number(event.target.value))} />
    <p className="sr-only" role="status">{audio.message}</p>
  </section>;
}
