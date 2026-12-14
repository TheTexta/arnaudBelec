"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NativeTransport } from "./Transport";
import { canAutomaticallyRenew, renewedVideoSource, restoredVideoPosition } from "@/lib/media/video-recovery";
import { isNativeAdaptiveUrl } from "@/lib/media/adaptive-url";

type Props = { src: string; label: string; poster?: string; adaptiveSrc?: string };

function VideoSession({ src, label, poster, adaptiveSrc }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [element, setElement] = useState<HTMLVideoElement | null>(null);
  const attach = useCallback((node: HTMLVideoElement | null) => {
    video.current = node;
    setElement(node);
  }, []);
  const recovery = useRef({ position: 0, wantsToPlay: false, automaticUsed: false, loading: false, ignoreLoadPause: false, attempt: 0, generation: 0, expectedSource: src });
  const adaptive = useRef(false);
  const nativeAttempted = useRef(false);
  const [failed, setFailed] = useState(false);
  const [originalFallback, setOriginalFallback] = useState(false);
  const nativeSource = isNativeAdaptiveUrl(adaptiveSrc) ? adaptiveSrc : undefined;

  useEffect(() => {
    const element = video.current;
    if (!element || !nativeSource || nativeAttempted.current || !["maybe", "probably"].includes(element.canPlayType("application/vnd.apple.mpegurl"))) return;
    nativeAttempted.current = true;
    const state = recovery.current;
    adaptive.current = true;
    state.generation++;
    state.loading = true;
    state.ignoreLoadPause = !element.paused;
    state.expectedSource = nativeSource;
    element.src = nativeSource;
    element.load();
    // No HLS dependency, autoplay or signed URL. Native unsupported browsers
    // retain the original source and all existing original recovery behavior.
  }, [nativeSource]);

  function rememberPosition() {
    const element = video.current;
    if (element && !element.error && !recovery.current.loading && Number.isFinite(element.currentTime)) recovery.current.position = element.currentTime;
  }

  function renew(automatic: boolean) {
    const element = video.current;
    if (!element) return;
    const state = recovery.current;
    state.generation++;
    if (adaptive.current) {
      // One-way fallback for this source identity. Do not consume the original
      // player's independent automatic renewal budget or retry HLS in a loop.
      adaptive.current = false;
      state.loading = true;
      state.ignoreLoadPause = !element.paused;
      state.expectedSource = src;
      setOriginalFallback(true);
      setFailed(false);
      element.src = src;
      element.load();
      return;
    }
    if (automatic && !canAutomaticallyRenew(element.error?.code, navigator.onLine, state.automaticUsed)) {
      state.loading = false;
      setFailed(true);
      return;
    }
    const next = renewedVideoSource(src, state.attempt + 1);
    if (!next) { setFailed(true); return; }
    state.automaticUsed ||= automatic;
    state.attempt++;
    state.loading = true;
    state.ignoreLoadPause = !element.paused;
    state.expectedSource = next;
    setFailed(false);
    element.src = next;
    element.load();
  }

  function loadedMetadata() {
    const element = video.current;
    const state = recovery.current;
    if (!element || !state.loading || element.getAttribute("src") !== state.expectedSource || element.readyState < 1) return;
    const position = restoredVideoPosition(state.position, element.duration);
    element.currentTime = position;
    state.loading = false;
    if (state.wantsToPlay) {
      const generation = state.generation;
      // User intent survives an interrupted request, but a rejected play() is
      // never another automatic network retry or permission to force autoplay.
      void element.play().catch(() => {
        if (video.current === element && recovery.current.generation === generation && !recovery.current.loading) setFailed(true);
      });
    }
  }

  return <div className="film-player" ref={frame}>
    <video ref={attach} src={src} poster={poster} controls={!element} playsInline preload="metadata" aria-label={label}
      onTimeUpdate={rememberPosition} onSeeking={rememberPosition}
      onPlay={() => { recovery.current.ignoreLoadPause = false; recovery.current.wantsToPlay = true; }}
      onPause={() => {
        if (recovery.current.ignoreLoadPause) { recovery.current.ignoreLoadPause = false; return; }
        if (!video.current?.error) recovery.current.wantsToPlay = false;
      }}
      onLoadedMetadata={loadedMetadata} onError={() => renew(true)}>
      <a href={src}>Open the original video</a>
    </video>
    {element && !failed ? <NativeTransport video={element} label={label} frame={frame}
      sound={() => {
        const media = video.current;
        if (!media) return;
        media.muted = !media.muted && media.volume > 0;
        if (!media.volume) media.volume = 1;
      }}
      setVolume={(value) => {
        const media = video.current;
        if (!media) return;
        media.muted = value === 0;
        media.volume = value;
      }}
      seek={(time) => { if (video.current) video.current.currentTime = time; }} /> : null}
    {originalFallback && !failed ? <p className="film-status" role="status">Adaptive playback was unavailable. Using the original video.</p> : null}
    {failed ? <div className="film-status" role="status">
      <p>Video unavailable. Check your connection or sign in again, then retry.</p>
      <button type="button" className="blog-button" style={{ minHeight: 44 }} onClick={() => renew(false)}>Retry video</button>
      {" "}<a href={src}>Open the original video</a>
    </div> : null}
  </div>;
}

export function OriginalVideo(props: Props) {
  // A new media identity gets a fresh recovery budget and no stale position.
  return <VideoSession key={`${props.src}\0${props.adaptiveSrc ?? ""}`} {...props} />;
}
