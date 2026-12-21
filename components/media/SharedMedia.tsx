"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createMediaClient } from "@/lib/dextery-media/dextery-media";
import { sharedMediaBase, type SharedPlayback } from "@/lib/dextery-media/placements";
import { NativeTransport } from "./Transport";

const client = createMediaClient(sharedMediaBase);

function safePreviewUrl(value: string | undefined, id: string, video = false) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.hash ||
        !url.pathname.startsWith(`/preview/arnaud/${id}/`) ||
        (video && !url.pathname.endsWith(".m3u8"))) return undefined;
    return url.href;
  } catch { return undefined; }
}

function SharedVideo({ url, poster, label, onError }: { url: string; poster?: string; label: string; onError: () => void }) {
  const [element, setElement] = useState<HTMLVideoElement | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const attach = useCallback((node: HTMLVideoElement | null) => { video.current = node; setElement(node); }, []);
  const frame = useRef<HTMLDivElement>(null);
  const notify = useRef(onError);
  useEffect(() => { notify.current = onError; }, [onError]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (element.canPlayType("application/vnd.apple.mpegurl")) {
      element.src = url;
      return () => { element.removeAttribute("src"); element.load(); };
    }
    let active = true;
    let player: import("hls.js").default | undefined;
    void import("hls.js").then(({ default: Hls }) => {
      if (!active) return;
      if (!Hls.isSupported()) { notify.current(); return; }
      player = new Hls();
      player.on(Hls.Events.ERROR, (_, data) => { if (data.fatal && active) notify.current(); });
      player.loadSource(url);
      player.attachMedia(element);
    }).catch(() => { if (active) notify.current(); });
    return () => { active = false; player?.destroy(); };
  }, [url]);
  return <div className="film-player" ref={frame}>
    <video ref={attach} poster={poster} controls={!element} playsInline preload="metadata" aria-label={label} onError={onError} />
    {element ? <NativeTransport video={element} label={label} frame={frame}
      sound={() => {
        const element = video.current;
        if (!element) return;
        element.muted = !element.muted && element.volume > 0;
        if (!element.volume) element.volume = 1;
      }}
      setVolume={value => {
        const element = video.current;
        if (element) { element.muted = value === 0; element.volume = value; }
      }}
      seek={time => { if (video.current) video.current.currentTime = time; }} /> : null}
  </div>;
}

export function SharedMedia({ media, poster: cover }: { media: SharedPlayback; poster?: string }) {
  const [loadPreview, setLoadPreview] = useState(false);
  const [source, setSource] = useState<{ url: string; poster?: string } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!media.private || !loadPreview) return;
    let active = true;
    void client.preview(media.id).then(result => {
      if (!active) return;
      const url = result.id === media.id ? safePreviewUrl(result.playbackUrl, media.id, media.kind === "video") : undefined;
      if (!url) throw new Error("The preview response is unavailable.");
      setSource({ url, poster: safePreviewUrl(result.posterUrl, media.id) });
    }).catch(() => { if (active) setError("Private preview is unavailable. Check processing or sign in again."); });
    return () => { active = false; };
  }, [loadPreview, media.private, media.id, media.kind, attempt]);

  const url = media.private ? source?.url : media.url;
  const poster = cover || (media.private ? source?.poster : media.poster);
  if (error) return <div className="film-status" role="status"><p>{error}</p><button type="button" onClick={() => {
    setError(""); setSource(null); setAttempt(value => value + 1);
  }}>Retry media</button></div>;
  if (!url) return media.private && !loadPreview
    ? <button type="button" onClick={() => setLoadPreview(true)}>Load private preview</button>
    : <p role="status">{media.private ? "Loading private preview…" : "Media unavailable."}</p>;
  const onError = () => setError(media.private ? "Preview stopped. Retry for a fresh private link." : "Media could not be played.");
  if (media.kind === "video") return <SharedVideo key={attempt} url={url} poster={poster} label={media.label} onError={onError} />;
  if (media.kind === "audio") return <audio src={url} controls preload="metadata" aria-label={media.label} onError={onError} />;
  if (media.kind === "document") return <a href={url} target="_blank" rel="noreferrer">Open {media.label}</a>;
  // eslint-disable-next-line @next/next/no-img-element -- Preserve direct, access-checked media delivery.
  return <img src={url} alt={media.label} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={onError} />;
}
