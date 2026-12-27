"use client";

import { usePublicAudio } from "./PublicAudioProvider";
import "./audio-controls.css";

export function MusicToggle() {
  const { available, status, message, togglePlayback } = usePublicAudio();
  const playing = available && (status === "playing" || status === "loading");

  return (
    <div className="folio-audio">
      <button className="waveform" type="button" aria-label="Music" aria-pressed={playing}
        title={!available ? "Music unavailable" : playing ? "Pause music" : "Play music"}
        disabled={!available} onClick={togglePlayback}>
        {[6, 15, 10, 19, 8].map((height, index) => (
          <i key={height} aria-hidden style={{ height: playing ? height : 0, animationDelay: `${index * -0.31}s` }} />
        ))}
      </button>
      <span className="sr-only" role="status">{message}</span>
    </div>
  );
}
