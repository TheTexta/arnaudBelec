"use client";

import { useEffect, useRef, useState } from "react";
import { registerExternalMedia } from "@/lib/audio/external-media";
import { youtubeVideoId } from "@/lib/media/youtube";
import { Transport } from "./Transport";
import styles from "./youtube.module.css";

type Props = { videoId: string; label: string; poster?: string; posterAlt?: string };
type Player = {
  playVideo: () => void; pauseVideo: () => void; mute: () => void; unMute: () => void;
  isMuted: () => boolean; getPlayerState: () => number;
  getCurrentTime: () => number; getDuration: () => number; seekTo: (time: number, allowSeekAhead: boolean) => void;
  getVolume: () => number; setVolume: (volume: number) => void;
  destroy: () => void; getIframe: () => HTMLIFrameElement;
};
type PlayerEvent = { target: Player; data: number };
type YouTubeAPI = { Player: new (element: HTMLElement, options: {
  videoId: string; host: string; playerVars: Record<string, number | string>;
  events: { onReady: (event: PlayerEvent) => void; onStateChange: (event: PlayerEvent) => void; onError: () => void; onAutoplayBlocked: () => void };
}) => Player };
type YouTubeWindow = Window & { YT?: YouTubeAPI };

function isPlaying(state: number) {
  return state === 1 || state === 3;
}

let sdkRequest: Promise<YouTubeAPI> | null = null;
function loadYouTube(): Promise<YouTubeAPI> {
  const host = window as YouTubeWindow;
  if (host.YT?.Player) return Promise.resolve(host.YT);
  if (sdkRequest) return sdkRequest;
  // Do not replace onYouTubeIframeAPIReady: another embed may own that callback.
  sdkRequest = new Promise<YouTubeAPI>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    const finish = (api?: YouTubeAPI) => {
      clearInterval(poll);
      clearTimeout(timeout);
      script.onerror = null;
      if (api) resolve(api);
      else { script.remove(); reject(new Error("YouTube player unavailable")); }
    };
    const poll = setInterval(() => { if (host.YT?.Player) finish(host.YT); }, 50);
    const timeout = setTimeout(() => finish(), 12_000);
    script.onerror = () => finish();
    document.head.append(script);
  }).catch((error: unknown) => { sdkRequest = null; throw error; });
  return sdkRequest;
}

function YouTubeSession({ videoId, label, poster, posterAlt }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const active = useRef<Player | null>(null);
  const [timeline, setTimeline] = useState({ duration: 0, position: 0, volume: 1 });
  const session = useRef<{ start: () => void; sound: (enabled: boolean) => void; togglePlayback: () => void } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "blocked" | "error">("loading");
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    let generation = 0;
    let player: Player | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    let ready = false;
    let inView = false;
    let audible = false;
    let forcedMute = false;
    const visible = () => inView && !document.hidden;
    const release = () => { audible = false; registration.release(); };
    const silence = () => {
      // Commands cross the iframe asynchronously. Ignore stale unmuted state
      // until this mute is acknowledged, rather than reclaiming a new audio owner.
      forcedMute = audible || (ready && Boolean(player && !player.isMuted()));
      if (ready) player?.mute();
      release();
      if (live) setMuted(true);
    };
    const registration = registerExternalMedia(() => {
      if (audible || (ready && player && isPlaying(player.getPlayerState()))) silence();
    });
    const claimSound = () => { audible = true; registration.activate(); };
    const syncSound = () => {
      if (!ready || !player) return;
      const quiet = player.isMuted();
      if (!visible()) { if (!quiet) silence(); else release(); return; }
      const duration = player.getDuration(), position = player.getCurrentTime(), volume = player.getVolume() / 100;
      setTimeline((old) => old.duration === duration && old.position === position && old.volume === volume
        ? old : { duration, position, volume });
      // Reassert pending silence if native controls raced its acknowledgement.
      // The explicit Unmute action always overrides this pending intent.
      if (forcedMute && !quiet) { player.mute(); return; }
      if (quiet) forcedMute = false;
      setMuted(quiet);
      const playing = isPlaying(player.getPlayerState());
      if (!quiet && playing && !audible) claimSound();
      else if (quiet || !playing) release();
    };
    const syncVisibility = () => {
      if (!ready || !player) return;
      // Every viewport/tab re-entry is silent, even after an earlier unmute.
      silence();
      if (visible()) player.playVideo();
      else player.pauseVideo();
    };
    const stop = () => {
      generation++;
      clearTimeout(timer);
      ready = false;
      const previous = player;
      active.current = null;
      player = null;
      previous?.destroy();
      mount.current?.replaceChildren();
      release();
    };
    const start = () => {
      stop();
      const request = ++generation;
      setStatus("loading");
      setMuted(true);
      setPlaying(false);
      const fail = () => { if (live && request === generation) { stop(); setMuted(true); setPlaying(false); setStatus("error"); } };
      // Bound initialization, not playback: an off-screen player should be paused.
      timer = setTimeout(fail, 20_000);
      void loadYouTube().then((api) => {
        if (!live || request !== generation || !mount.current) return;
        const target = document.createElement("div");
        mount.current.replaceChildren(target);
        player = new api.Player(target, {
          videoId, host: "https://www.youtube-nocookie.com",
          playerVars: { autoplay: 0, mute: 1, controls: 0, playsinline: 1, rel: 0, origin: window.location.origin },
          events: {
            onReady: (event) => {
              if (!live || request !== generation) return;
              const iframe = event.target.getIframe();
              iframe.title = label;
              iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
              iframe.allowFullscreen = true;
              ready = true;
              active.current = event.target;
              clearTimeout(timer);
              setStatus("ready");
              syncVisibility();
            },
            onStateChange: (event) => {
              if (!live || request !== generation) return;
              const playing = isPlaying(event.data);
              setPlaying(playing);
              if (playing && !visible()) { silence(); event.target.pauseVideo(); }
              else { if (event.data === 1) setStatus("ready"); syncSound(); }
            },
            onError: fail,
            onAutoplayBlocked: () => { if (live && request === generation) { silence(); setStatus("blocked"); } },
          },
        });
      }).catch(fail);
    };
    session.current = { start, sound: (enabled) => {
      if (!ready || !player || !visible()) return;
      if (enabled) {
        // Claim sound synchronously in the user gesture, never during autoplay.
        forcedMute = false;
        claimSound();
        if (!player.getVolume()) player.setVolume(100);
        player.unMute();
        player.playVideo();
        setMuted(false);
      } else silence();
    }, togglePlayback: () => {
      if (!ready || !player || !visible()) return;
      if (isPlaying(player.getPlayerState())) player.pauseVideo();
      else {
        if (!forcedMute && !player.isMuted()) claimSound();
        player.playVideo();
      }
    } };
    const observer = new IntersectionObserver(([entry]) => {
      const next = entry.isIntersecting && entry.intersectionRatio >= 0.25;
      if (next !== inView) { inView = next; syncVisibility(); }
    }, { threshold: [0, 0.25] });
    if (frame.current) observer.observe(frame.current);
    document.addEventListener("visibilitychange", syncVisibility);
    // The iframe has no volume-change or timeupdate event.
    const soundPoll = setInterval(syncSound, 250);
    start();
    return () => {
      live = false; observer.disconnect(); clearInterval(soundPoll);
      document.removeEventListener("visibilitychange", syncVisibility);
      stop(); registration.dispose(); session.current = null;
    };
  }, [videoId, label]);

  return <div className={styles.video}>
    <div className="film-player" ref={container}>
    <div ref={frame} className={styles.frame}>
      {status === "error" ? <div className={styles.cover}>
        {/* Preserve the CMS-served original without image transformation. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {poster && !posterFailed ? <img src={poster} alt={posterAlt || ""} className={styles.poster}
          loading="lazy" onError={() => setPosterFailed(true)} /> : null}
        <button type="button" className={styles.retry} aria-label={`Retry video: ${label}`} onClick={() => session.current?.start()}>
          Retry video<span className={styles.srOnly}>: {label}</span>
        </button>
      </div> : null}
      <div ref={mount} className={styles.mount} hidden={status === "error"} />
    </div>
    {status === "ready" || status === "blocked" ? <Transport {...timeline} frame={container} label={label}
      playing={playing} muted={muted} toggle={() => session.current?.togglePlayback()}
      sound={() => session.current?.sound(muted)}
      seek={(position) => { active.current?.seekTo(position, true); setTimeline(old => ({ ...old, position })); }}
      setVolume={(volume) => {
        active.current?.setVolume(Math.round(volume * 100));
        if (muted && volume) session.current?.sound(true);
        else if (!volume) session.current?.sound(false);
        setTimeline(old => ({ ...old, volume }));
      }} /> : null}
    </div>
    <div className={styles.actions}>
      <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer"
        title={`Watch ${label} on YouTube`}>Watch on YouTube ↗<span className={styles.srOnly}>: {label} (opens in a new tab)</span></a>
    </div>
    <div role="status" className={styles.status}>
      {status === "loading" ? "Loading YouTube player…" : status === "error"
        ? "This video won't play here. Try again or watch on YouTube."
        : status === "blocked" ? "Autoplay was blocked by your browser. Press play or unmute to start." : ""}
    </div>
  </div>;
}

export function YouTubeVideo(props: Props) {
  const videoId = youtubeVideoId(props.videoId);
  if (!videoId) return <p role="status">Video unavailable. The YouTube link is invalid.</p>;
  // Error covers use only the existing same-origin CMS endpoint.
  const poster = props.poster?.startsWith("/") && !props.poster.startsWith("//") && !props.poster.includes("\\") ? props.poster : undefined;
  return <YouTubeSession key={`${videoId}:${props.label}:${poster || ""}`} {...props} poster={poster} videoId={videoId} />;
}
