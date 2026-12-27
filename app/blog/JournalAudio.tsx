"use client";

import { useCallback, useRef, useState } from "react";

// A decorative run of ticks mirrors the sound switch. The time and playhead
// below it come directly from the recording, including keyboard seeks.
const ticks = Array.from({ length: 68 }, (_, i) =>
  10 + 88 * Math.abs(.42 * Math.sin(i * .71) + .22 * Math.cos(i * 2.4) + .34 * Math.sin(i * .155))
);

function duration(audio: HTMLAudioElement) {
  return Number.isFinite(audio.duration) ? audio.duration : 0;
}

export function JournalAudio({ url, title }: { url: string; title: string }) {
  const player = useRef<HTMLAudioElement>(null);
  const [enhanced, setEnhanced] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [length, setLength] = useState(0);
  const [position, setPosition] = useState(0);
  const attach = useCallback((audio: HTMLAudioElement | null) => {
    player.current = audio;
    setEnhanced(!!audio);
    if (audio) {
      setLength(duration(audio));
      setPosition(audio.currentTime);
      setPlaying(!audio.paused);
    }
  }, []);
  const controls = enhanced && !failed;
  return (
    <section className="ab-journal-audio" aria-label={title}>
      <audio
        ref={attach}
        src={url}
        preload="metadata"
        controls={!controls}
        aria-label={title}
        onDurationChange={({ currentTarget }) => setLength(duration(currentTarget))}
        onTimeUpdate={({ currentTarget }) => setPosition(currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setFailed(true)}
      />
      {controls && (
        <>
          <button type="button" onClick={() => {
            const audio = player.current;
            if (!audio) return;
            if (audio.paused) void audio.play().catch((error: unknown) => {
              if (!(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
            });
            else audio.pause();
          }}>
            <span>{title}</span> {playing ? "Pause" : "Play"}
          </button>
          <div className="ab-journal-seek">
            {ticks.map((height, i) => (
              <i key={i} aria-hidden="true" style={{ height: `${height}%`, opacity: length && position * ticks.length >= i * length ? 1 : .56 }} />
            ))}
            <input
              aria-label={`Seek in ${title}`}
              aria-valuetext={`${Math.floor(position)} seconds of ${Math.floor(length)}`}
              type="range"
              value={position}
              step={.1}
              min={0}
              max={length || 1}
              disabled={!length}
              onChange={({ currentTarget }) => {
                if (!player.current) return;
                player.current.currentTime = currentTarget.valueAsNumber;
                setPosition(player.current.currentTime);
              }}
            />
          </div>
        </>
      )}
      {failed && <a href={url}>Open the original recording</a>}
    </section>
  );
}
