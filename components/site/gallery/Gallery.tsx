"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent } from "react";
import type { PublicPhotograph as Photo } from "@/lib/supabase-public";
import type { PhotoGroups } from "@/lib/photographs/presentation";
import { detail, edits, imageURL, swipe, title, type Selection } from "@/lib/gallery/model";
import { describe, matcher, palette, type Tone } from "@/lib/gallery/colour";
import { clamp, framing, type Frame } from "@/lib/gallery/layout";
import { stage, type Scene, type Transition } from "@/lib/gallery/stage";
import { playColourChord } from "@/lib/audio/colour-chords";
import { useGallerySession, type Position } from "../GallerySession";
import { Signature } from "./Signature";
import { Arrow } from "./Arrow";
import { useDevelop } from "../useDevelop";
import { colourCue } from "./colourCue";
import { LightPreview, type PreviewHandle } from "./LightPreview";

type Props = { photographs: Photo[]; groups: PhotoGroups; opening: Selection; requested?: Selection; variant: string };
type Target = { photo: Photo; tone: Tone; direction?: never } | { photo: Photo; direction: 1 | -1 };
type Press = { x: number; y: number; time: number; dragging: boolean; id: number };
export function Gallery({ photographs, groups, opening, requested, variant }: Props) {
  const sets = useMemo(() => edits(photographs, groups), [photographs, groups]);
  const { position, save } = useGallerySession();
  const [state, update] = useState<Position & { current: Selection }>(() => {
    const saved = position.current;
    const valid = saved && sets[saved.mode].some((p) => p.id === saved.id);
    return {
      ...position,
      current: requested ?? (valid ? saved : opening),
      variant: requested || !saved ? variant : position.variant,
    };
  });
  const { current, remembered = {}, trail = [] } = state;
  const { id, mode } = current,
    rows = sets[mode],
    index = rows.findIndex((p) => p.id === id);
  const photo = rows[index];
  const caption = useDevelop<HTMLDivElement>(id, ".gallery-caption span, .gallery-stepper a", "type");
  const [intro, replay] = useState(!position.current && !requested);
  const [hint, setHint] = useState(true),
    [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState<Frame>();
  const canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<ReturnType<typeof stage>>(undefined);
  const gallery = useRef<HTMLElement>(null);
  const press = useRef<Press | undefined>(undefined),
    generation = useRef(0);
  const ring = useRef<HTMLDivElement>(null),
    cue = useRef<HTMLDivElement>(null),
    preview = useRef<PreviewHandle>(null);
  const corner = useRef<HTMLButtonElement>(null);
  const mono = mode === "monochrome";
  const match = useMemo(() => matcher(rows, mono), [rows, mono]);
  function scene(s: typeof state): Scene {
    const mode = s.current.mode,
      list = sets[mode],
      i = list.findIndex((p) => p.id === s.current.id);
    const other = mode === "colour" ? "monochrome" : "colour";
    const opposite =
      mode === "all" ? undefined : (sets[other].find((p) => p.id === s.remembered?.[other]) ?? sets[other][0]);
    return {
      photo: list[i],
      previous: list.length > 1 ? list[(i + list.length - 1) % list.length] : undefined,
      next: list.length > 1 ? list[(i + 1) % list.length] : undefined,
      opposite,
      mono: mode === "monochrome",
      variant: s.variant ?? "B",
    };
  }
  const active = scene(state);
  const finish = useCallback(() => replay(false), []);
  function hide() {
    if (ring.current) ring.current.hidden = true;
    if (cue.current) cue.current.hidden = true;
    preview.current?.show();
  }
  const resize = useEffectEvent(() => {
    hide();
    generation.current++;
    const b = framing(innerWidth, innerHeight, photo.width / photo.height, state.variant === "B", devicePixelRatio);
    setFrame(b);
    if (!engine.current) {
      finish();
      return;
    }
    void engine.current.show(active).catch(finish);
  });
  useEffect(() => {
    engine.current = stage(canvas.current!, setFrame);
    const initial = requestAnimationFrame(() => resize());
    const invalidate = () => {
      generation.current++;
    };
    window.addEventListener("resize", resize);
    return () => {
      invalidate();
      cancelAnimationFrame(initial);
      window.removeEventListener("resize", resize);
      engine.current?.dispose();
    };
  }, []);
  useEffect(() => {
    save(state);
    // If this entry was opened from an archive link, Back must not restore
    // its stale query after the visitor steps to a different photograph.
    const url = new URL(location.href);
    if (url.searchParams.has("photo") && url.searchParams.get("photo") !== state.current.id) {
      url.searchParams.set("photo", state.current.id);
      url.searchParams.set("mode", state.current.mode);
      history.replaceState(history.state, "", url);
    }
  }, [save, state]);
  useEffect(() => {
    if (intro) return;
    if (frame && !requested) {
      engine.current?.ripple(frame.x / frame.unit - 5, innerHeight * 0.59);
      engine.current?.ripple(innerWidth - frame.x / frame.unit + 8, innerHeight * 0.37);
    }
    const timeout = setTimeout(() => setHint(false), 3400);
    return () => clearTimeout(timeout);
  }, [intro, frame, requested]);
  async function go(to: Selection, transition?: Transition, retrace = false) {
    hide();
    setHint(false);
    const version = ++generation.current;
    const next = {
      ...state,
      current: to,
      remembered: { ...remembered, [mode]: id, [to.mode]: to.id },
      trail: retrace ? trail.slice(0, -1) : [...trail, current].slice(-60),
    };
    const renderer = engine.current;
    const ok = !renderer || (await renderer.show(scene(next), transition).catch(() => false));
    if (version !== generation.current) return;
    setFailed(!ok);
    if (ok) {
      update(next);
      if (transition && "tone" in transition && !transition.flip) playColourChord(transition.tone.chord);
    } else renderer?.settle();
  }
  function step(direction: -1 | 1, drag = 0) {
    const target = direction === 1 ? active.next : active.previous;
    if (target) void go({ id: target.id, mode }, { step: direction, drag });
  }
  function drag(dx: number) {
    const next = dx < 0 ? active.next : active.previous;
    if (!next) return;
    const target = scene({ ...state, current: { id: next.id, mode } });
    void engine.current?.drag(clamp(dx, -innerWidth, innerWidth), dx < 0 ? target.next : target.previous);
  }
  const wheelStep = useEffectEvent((dx: number, commit: boolean) => {
    hide();
    if (commit) step(dx < 0 ? 1 : -1, dx);
    else drag(dx);
  });
  useEffect(() => {
    const node = gallery.current;
    if (!node || intro || rows.length < 2) return;
    let distance = 0, committed = false, timer: number;
    function end() {
      if (!committed && distance) engine.current?.settle();
      distance = 0;
      committed = false;
    }
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || press.current || document.querySelector("dialog[open]")) return;
      const delta = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      if (!delta || (!e.shiftKey && Math.abs(delta) <= Math.abs(e.deltaY))) return;
      e.preventDefault();
      clearTimeout(timer);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerWidth : 1;
      // One selection per gesture, including the inertial tail on a trackpad.
      if (!committed) {
        distance = clamp(distance - delta * unit, -innerWidth, innerWidth);
        committed = Math.abs(distance) >= Math.min(104, innerWidth * 0.13);
        if (distance) wheelStep(distance, committed);
        else engine.current?.settle();
      }
      timer = window.setTimeout(end, committed ? 300 : 180);
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      clearTimeout(timer);
      node.removeEventListener("wheel", wheel);
    };
  }, [intro, rows.length]);
  function flip() {
    const button = corner.current?.getBoundingClientRect();
    const x = button ? button.left + button.width / 2 : innerWidth;
    const y = button ? button.top + button.height / 2 : innerHeight;
    if (active.opposite)
      void go(
        { id: active.opposite.id, mode: mono ? "colour" : "monochrome" },
        { flip: true, x, y, tone: describe([0, 0, 0]) },
      );
  }
  function related(tone: Tone) {
    return match(
      tone,
      id,
      trail.map((t) => t.id),
    );
  }
  function choose(target: Target, x: number, y: number) {
    if (target.direction) {
      step(target.direction);
      return;
    }
    void go({ id: target.photo.id, mode }, { flip: false, x, y, tone: target.tone });
  }
  function pick(x: number, y: number): Target | undefined {
    if (!frame || rows.length < 2) return;
    const tone = engine.current?.sample(x, y) ?? fallbackTone;
    const { unit, peek, east, w, h } = frame;
    if (y * unit >= frame.y && y * unit < h - frame.y) {
      if (peek && x * unit < peek && active.previous && engine.current?.exposed(-1))
        return { photo: active.previous, direction: -1 };
      if (east && x * unit >= w - east && active.next && engine.current?.exposed(1))
        return { photo: active.next, direction: 1 };
    }
    if (!tone) return;
    const dest = related(tone);
    if (dest) return { photo: dest, tone };
  }
  function hover(x: number, y: number) {
    const target = pick(x, y);
    if (!target || !frame) {
      hide();
      return;
    }
    const marker = ring.current!,
      label = cue.current!,
      leak = preview.current!;
    const { photo: dest, direction } = target;
    marker.hidden = !!direction;
    marker.style.transform = `translate(${x}px,${y}px)`;
    if (!direction) marker.style.backgroundColor = `rgb(${target.tone.rgb.join(",")})`;
    const text = direction ? title(dest) : `${target.tone.name} → ${title(dest)}`;
    colourCue(label, text);
    const { unit, w, h, line, peek, east } = frame,
      west = x * unit < frame.x;
    const pane = frame.mid[west ? 1 : 3];
    if (
      !peek ||
      !pane ||
      direction ||
      y * unit < frame.y ||
      y * unit > h - frame.y ||
      (!west && x * unit < w - frame.x) ||
      (!west && x * unit > w - east - line)
    ) {
      leak.show();
      return;
    }
    leak.show({ src: imageURL(dest, 640), pane, unit });
  }
  function move(e: PointerEvent) {
    const x = e.clientX,
      y = e.clientY,
      p = press.current;
    if (p && p.id === e.pointerId) {
      const dx = x - p.x;
      if (p.dragging || (Math.abs(dx) > 10 && Math.abs(dx) > 1.22 * Math.abs(y - p.y))) {
        p.dragging = true;
        hide();
        drag(dx);
        return;
      }
    }
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      engine.current?.ripple(x, y, e.timeStamp);
    }
    if (e.pointerType === "mouse") hover(x, y);
  }
  function cancel() {
    if (press.current?.dragging) engine.current?.settle();
    press.current = undefined;
    engine.current?.lift();
    hide();
  }
  function release(e: PointerEvent) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = undefined;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (swipe(dx, dy, innerWidth, e.timeStamp - p.time)) step(dx < 0 ? 1 : -1, dx);
    else if (p.dragging || Math.hypot(dx, dy) > 10) engine.current?.settle();
    else {
      const target = pick(e.clientX, e.clientY);
      if (target) choose(target, e.clientX, e.clientY);
    }
  }
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.isComposing ||
      e.repeat ||
      document.querySelector("dialog[open],:popover-open") ||
      (e.target instanceof Element && e.target.closest("input,select,textarea,[contenteditable]"))
    )
      return;
    hide();
    const k = e.key.toLowerCase();
    if (k === "v") {
      const variant = state.variant === "A" ? "B" : "A",
        url = new URL(location.href);
      if (variant === "A") url.searchParams.set("variant", "A");
      else url.searchParams.delete("variant");
      history.replaceState(history.state, "", url);
      const next = { ...state, variant };
      generation.current++;
      update(next);
      void engine.current?.show(scene(next)).catch(() => setFailed(true));
    } else if (!intro) {
      if (k === "r") {
        engine.current?.settle();
        replay(true);
      }
      if (k === "b") flip();
      if (k === "f") document.querySelector<HTMLAnchorElement>(".gallery-caption")?.click();
      if (k === "arrowleft" || k === "arrowright") {
        e.preventDefault();
        step(k === "arrowleft" ? -1 : 1);
      }
      if (
        k === "backspace" &&
        trail.length &&
        (document.activeElement === document.body || document.activeElement?.closest(".gallery"))
      ) {
        e.preventDefault();
        const last = trail.at(-1)!;
        if (sets[last.mode].some((p) => p.id === last.id)) void go(last, undefined, true);
      }
    }
  });
  const start = useEffectEvent(() => {
    void go(opening);
  });
  useEffect(() => {
    window.addEventListener("keydown", key);
    window.addEventListener("gallery:first", start);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("gallery:first", start);
    };
  }, []);
  const fallbackTone = photo.palette.length || photo.backgroundHex ? palette(photo)[0] : undefined;
  const dest = fallbackTone && related(fallbackTone);
  return (
    <main ref={gallery} className="gallery" data-variant={state.variant} style={{ background: photo.backgroundHex ?? "#090707" }}>
      <h1 className="sr-only">Photography by Arnaud Belec</h1>
      {/* The same delivery URL feeds the readable print and the canvas decoder. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="gallery-print"
        key={id}
        src={imageURL(photo)}
        width={photo.width}
        height={photo.height}
        fetchPriority="high"
        alt={photo.altText || title(photo)}
        onError={(e) => {
          if (e.currentTarget.getAttribute("src") !== photo.src) e.currentTarget.src = photo.src;
          else setFailed(true);
        }}
      />
      <canvas ref={canvas} className="plate" aria-hidden />
      <div
        className="touch-field"
        aria-hidden
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = { x: e.clientX, y: e.clientY, time: e.timeStamp, dragging: false, id: e.pointerId };
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onPointerLeave={() => { engine.current?.lift(); hide(); }}
      />
      <LightPreview key={id} ref={preview} />
      <div ref={ring} hidden className="sample-ring" />
      <div className="gallery-controls">
        {hint && dest && (
          <button className="gallery-hint" onClick={() => setHint(false)}>
            {frame?.compact ? "Tap" : "Pick"} a {mono ? "shade" : "colour"} to follow
          </button>
        )}
        <div hidden ref={cue} className="colour-cue" />
        {failed && (
          <p role="alert">
            Photograph unavailable. <Link href="/photos">All frames</Link>
          </p>
        )}
        <div className="gallery-foot" ref={caption}>
          <Link
            className="gallery-caption"
            href={detail(photo)}
            prefetch={false}
            aria-label={`Enlarge ${title(photo)}`}
          >
            <span>{title(photo)}</span> <small aria-hidden>↗</small>
          </Link>
          <div className="gallery-stepper">
            {rows.length > 1 && <Arrow direction={-1} onClick={() => step(-1)} />}
            <Link href="/photos" aria-label={`All frames, ${index + 1} of ${rows.length}`}>
              {index + 1} / {rows.length}
            </Link>
            {rows.length > 1 && <Arrow direction={1} onClick={() => step(1)} />}
          </div>
          {active.opposite ? (
            <button
              ref={corner}
              className="corner"
              onClick={flip}
              aria-label={mono ? "Return to colour photographs" : "Explore black and white photographs"}
            >
              ↖ {mono ? "Colour" : "B&W"}
            </button>
          ) : (
            <Link className="corner" href="/photos">
              {mode === "all" ? "All" : "All frames"}
            </Link>
          )}
        </div>
        <span className="sr-only" aria-live="polite">
          {title(photo)}, {index + 1} of {rows.length}
        </span>
        {dest && fallbackTone && (
          <button
            className="related"
            onClick={() => choose({ photo: dest, tone: fallbackTone }, innerWidth / 2, innerHeight / 2)}
          >
            Next related photograph: {title(dest)}
          </button>
        )}
      </div>
      {intro && <Signature frame={frame} plate={canvas} finish={finish} />}
    </main>
  );
}
