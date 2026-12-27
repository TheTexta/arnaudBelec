"use client";

import { useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import type { PublicPhotograph as Photo } from "@/lib/supabase-public";
import type { PhotoGroups } from "@/lib/photographs/presentation";
import { edits, galleryLink, gallerySequence, imageURL, printMetadata, select, swipe, title, type Selection } from "@/lib/gallery/model";
import { matcher, palette, type Tone } from "@/lib/gallery/colour";
import { clamp, framing, type Frame } from "@/lib/gallery/layout";
import { fitIndex, stage, type Scene, type Transition } from "@/lib/gallery/stage";
import { songFor, songName } from "@/lib/gallery/song";
import { duration, pushPlan } from "@/lib/gallery/motion";
import { playColourChord } from "@/lib/audio/colour-chords";
import { IndexGallery, useGallerySession, type Position } from "../GallerySession";
import { registerCursorSample } from "../PortfolioCursor";
import { Signature } from "./Signature";
import { Arrow } from "./Arrow";
import { useDevelop } from "../useDevelop";
import { colourCue, showHint } from "./colourCue";

type Props = { photographs: Photo[]; groups: PhotoGroups; opening: Selection; requested?: Selection; variant: string };
type Target = { photo: Photo; tone: Tone; colour: string; direction?: never } | { photo: Photo; direction: 1 | -1 };
type Press = { x: number; y: number; time: number; dragging: boolean; id: number };

// Native history updates keep the canvas mounted and skip Next's server metadata pass.
function syncPrintMetadata(photo: Photo) {
  const { title, description, canonical } = printMetadata(photo);
  const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (link) link.href = new URL(canonical, link.href).href;
  document.title = title;
  const values = {
    title, description,
    image: new URL(photo.src, link?.href ?? location.href).href,
    "image:alt": description,
    "image:width": String(photo.width),
    "image:height": String(photo.height),
  };
  for (const [key, content] of Object.entries(values)) {
    const selector = `meta[property="og:${key}"],meta[name="twitter:${key}"],meta[name="${key}"]`;
    document.querySelectorAll<HTMLMetaElement>(selector).forEach(tag => { tag.content = content; });
  }
}

export function Gallery({ photographs, groups, opening, requested, variant }: Props) {
  const sets = useMemo(() => edits(photographs, groups), [photographs, groups]);
  const catalogue = useMemo(() => gallerySequence(sets), [sets]);
  const { position, save } = useGallerySession();
  const params = useSearchParams();
  const pinned = songName(params?.get("palette"));
  const [state, update] = useState<Position & { current: Selection }>(() => {
    const saved = position.current;
    const valid = saved && sets[saved.mode].some((p) => p.id === saved.id);
    // Back can reuse the server payload from before a client-side step.
    const linked = params?.get("photo");
    const restored = linked && catalogue.some((p) => p.id === linked)
      ? select(sets, linked, params.get("mode") ?? undefined)
      : requested;
    return {
      ...position,
      current: restored ?? (valid ? saved : opening),
      variant: restored && params ? (params.get("variant") === "A" ? "A" : "B") : saved ? position.variant : variant,
    };
  });
  const { current, remembered = {}, trail = [] } = state;
  const beforeColourPick = useRef<{
    previous: Pick<typeof state, "current" | "remembered" | "trail">;
    failed: boolean;
  }>(undefined);
  const pending = useRef<number>(undefined);
  const rows = current.mode === "monochrome" ? sets.monochrome : catalogue;
  const { id, mode } = current,
    index = rows.findIndex((p) => p.id === id);
  const photo = rows[index];
  const fallbackTone = photo.palette.length || photo.backgroundHex ? palette(photo)[0] : undefined;
  const indexGallery = useContext(IndexGallery);
  const footer = useDevelop<HTMLDivElement>(id, ".gallery-stepper span", "type");
  const [intro, replay] = useState(!position.current && !requested);
  const [hint, setHint] = useState(true),
    [failed, setFailed] = useState(false);
  const [canvasFrame, setCanvasFrame] = useState<Frame>();
  const [useOriginal, setUseOriginal] = useState(false);
  const [fallback, setFallback] = useState<{ width: number; height: number; dpr: number }>();
  const canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<ReturnType<typeof stage>>(undefined);
  const gallery = useRef<HTMLElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const press = useRef<Press | undefined>(undefined),
    generation = useRef(0);
  const latestStep = useRef<{ version: number; index: number }>(undefined);
  const cue = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [mountedStrip, setMountedStrip] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const sheetToggle = useRef<HTMLButtonElement>(null);
  const stripPress = useRef<Pick<Press, "id" | "x" | "y">>(undefined);
  const corner = useRef<HTMLButtonElement>(null);
  const mono = mode === "monochrome";
  const frame = fallback
    ? framing(fallback.width, fallback.height, photo.width / photo.height, state.variant === "B" && !mono, fallback.dpr, expanded)
    : canvasFrame;
  useLayoutEffect(function moveControlsIntoIndex() {
    const home = gallery.current, node = controls.current;
    if (!indexGallery || !home || !node) return;
    indexGallery.controls.append(node);
    return () => { home.append(node); };
  }, [indexGallery]);
  useLayoutEffect(() => {
    if (fallback && frame && indexGallery) fitIndex(indexGallery.row.closest("dialog"), frame);
  }, [fallback, frame, indexGallery]);
  const lastSwitch = useRef(mono);
  useLayoutEffect(() => {
    const button = corner.current;
    if (lastSwitch.current === mono || !button) return;
    lastSwitch.current = mono;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [{dx,dy,travel,delay}] = pushPlan(1);
    const shift = (factor: number) => `translate(${100*dx*factor}%,${100*dy*factor}%)`;
    const animations = Array.from(button.children, node => {
      const entering = node.classList.contains("to-colour") === mono;
      return node.animate({transform: entering ? [shift(1),shift(0)] : [shift(0),shift(-1)], visibility: ["visible","visible"]},
        { duration: travel, delay, easing: "cubic-bezier(.3,.33,.64,.76)", fill: "backwards" });
    });
    return () => animations.forEach(animation => animation.cancel());
  }, [mono]);
  const match = useMemo(() => matcher(sets[mode], mono), [sets, mode, mono]);
  function scene(s: typeof state): Scene {
    const mode = s.current.mode,
      rows = mode === "monochrome" ? sets.monochrome : catalogue,
      i = rows.findIndex((p) => p.id === s.current.id);
    return {
      photo: rows[i],
      song: songFor(rows[i]),
      previous: rows.length > 1 ? rows[(i + rows.length - 1) % rows.length] : undefined,
      next: rows.length > 1 ? rows[(i + 1) % rows.length] : undefined,
      mono: mode === "monochrome",
      variant: s.variant ?? "B",
    };
  }
  const active = scene(state);
  const finish = useCallback(() => replay(false), [replay]);
  function related(tone: Tone) {
    return match(
      tone,
      id,
      trail.map((t) => t.id),
    );
  }
  const dest = fallbackTone && related(fallbackTone);
  const hintText = hint && dest ? `${frame?.compact ? "Tap" : "Pick"} a ${mono ? "shade" : "colour"} to follow` : "";
  useLayoutEffect(() => {
    if (cue.current) showHint(cue.current, hintText);
  }, [hintText, indexGallery]);
  function hide() {
    if (cue.current) showHint(cue.current, hintText);
  }
  const pointer = useRef<{ field: Element; clientX: number; clientY: number }>(null);
  const refreshSample = useEffectEvent(() => {
    const last = pointer.current;
    if (last?.field.matches(":hover")) {
      const { x, y } = point(last);
      sampleAt(last.field, x, y);
    }
    document.dispatchEvent(new Event("folio-sample"));
  });
  const resize = useEffectEvent(() => {
    hide();
    if (recover(state, expanded)) return;
    generation.current++;
    if (!engine.current) {
      setFallback({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio });
      finish();
      return;
    }
    setCanvasFrame(framing(innerWidth, innerHeight, photo.width / photo.height, state.variant === "B" && !mono, devicePixelRatio, expanded));
    void engine.current.show(active, undefined, expanded).catch(finish);
  });
  useLayoutEffect(() => {
    engine.current = stage(canvas.current!, (frame, original) => {
      setCanvasFrame(frame);
      setUseOriginal(original);
    }, () => refreshSample());
    const unregister = registerCursorSample(canvas.current!, (x, y) => {
      const tone = engine.current?.sample(x, y);
      return tone && `rgb(${tone.rgb.join(",")})`;
    });
    const initial = requestAnimationFrame(() => resize());
    const invalidate = () => {
      generation.current++;
    };
    window.addEventListener("resize", resize);
    return () => {
      invalidate();
      cancelAnimationFrame(initial);
      window.removeEventListener("resize", resize);
      unregister?.();
      engine.current?.dispose();
      engine.current = undefined;
    };
  }, []);
  useLayoutEffect(() => { engine.current?.pin(pinned); }, [pinned]);
  useEffect(() => {
    save({ ...state, song: active.song, print: { src: imageURL(photo), aspect: photo.width / photo.height } });
    if (new URLSearchParams(location.search).has("photo")) syncPrintMetadata(photo);
  }, [save, state, photo, active.song]);
  useEffect(() => {
    if (intro) return;
    if (frame && !requested) {
      engine.current?.ripple(frame.x / frame.unit - 5, innerHeight * 0.59);
      engine.current?.ripple(innerWidth - frame.x / frame.unit + 8, innerHeight * 0.37);
    }

  }, [intro, frame, requested]);
  function closeSheet() {
    if (strip.current?.contains(document.activeElement)) sheetToggle.current?.focus({ preventScroll: true });
    setExpanded(false);
  }
  function toggleSheet(open: boolean) {
    hide();
    generation.current++;
    if (open) {
      setMountedStrip(true);
      setExpanded(true);
    } else closeSheet();
    if (!recover(state, open)) void engine.current?.show(active, undefined, open).catch(() => setFailed(true));
  }
  useEffect(() => {
    if (expanded || !mountedStrip) return;
    const timer = setTimeout(() => setMountedStrip(false), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration);
    return () => clearTimeout(timer);
  }, [expanded, mountedStrip]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const row = strip.current;
    const button = row?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !button) return;
    // The canvas starts the opening with a zero-height strip and no scrollable overflow.
    const observer = new ResizeObserver(() => {
      if (!row.clientHeight) return;
      row.scrollLeft = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
      observer.disconnect();
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [id, expanded]);
  function beginStripSwipe(e: PointerEvent<HTMLDivElement>) {
    if (e.isPrimary && e.pointerType === "touch")
      stripPress.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }
  function moveStripSwipe(e: PointerEvent<HTMLDivElement>) {
    const start = stripPress.current;
    if (start?.id !== e.pointerId) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    // Retarget a vertical drag away from the button so it cannot activate on release.
    if (Math.abs(dy) > Math.max(10, Math.abs(dx) * 1.3) && !e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.setPointerCapture(e.pointerId);
  }
  function endStripSwipe(e: PointerEvent<HTMLDivElement>) {
    const start = stripPress.current;
    if (start?.id !== e.pointerId) return;
    stripPress.current = undefined;
    if (e.type === "pointerup" && e.clientY - start.y > Math.max(42, Math.abs(e.clientX - start.x) * 1.3))
      toggleSheet(false);
  }
  function commit(next: typeof state) {
    update(next);
    const url = new URL(location.href);
    if (url.searchParams.has("photo")) {
      url.searchParams.set("photo", next.current.id);
      url.searchParams.set("mode", next.current.mode);
      // Keep this print on the current entry. A deferred router update can
      // otherwise write the previous URL back after the next print appears.
      history.replaceState(history.state, "", url);
    }
  }
  function recover(position: typeof state, open: boolean) {
    const pick = beforeColourPick.current;
    if (!pick?.failed) return false;
    const previous = { ...position, ...pick.previous };
    beforeColourPick.current = undefined;
    generation.current++;
    setFailed(true);
    void engine.current?.show(scene(previous), undefined, open);
    commit(previous);
    return true;
  }
  function unavailable() {
    const pick = beforeColourPick.current;
    if (pick) pick.failed = true;
    // A later selection still owns the stage until it succeeds or is cancelled.
    if (pending.current === generation.current) return;
    if (!recover(state, expanded)) setFailed(true);
  }
  function retrace(end: number) {
    for (let i = end - 1; i >= 0; i--) {
      const last = trail[i];
      if (!sets[last.mode].some(p => p.id === last.id)) continue;
      void go(last, undefined, i);
      return true;
    }
    return false;
  }
  async function go(to: Selection, transition?: Transition, trailIndex?: number) {
    indexGallery?.dismiss();
    hide();
    setHint(true);
    const version = ++generation.current;
    pending.current = version;
    if (transition && "step" in transition) {
      latestStep.current = { version, index: rows.findIndex(item => item.id === to.id) };
    }
    const next = { ...state, current: to };
    const renderer = engine.current;
    const ok = !renderer || (await renderer.show(scene(next), transition, false).catch(() => false));
    if (version !== generation.current) return;
    // A preview can enter the trail before its full photograph fails.
    if (!ok && trailIndex !== undefined && retrace(trailIndex)) return;
    pending.current = undefined;
    setFailed(!ok);
    if (ok) {
      closeSheet();
      const tone = transition && "tone" in transition && transition.tone;
      const pick = beforeColourPick.current;
      const from = pick?.failed ? pick.previous : { current, remembered, trail };
      const { current: last, remembered: saved = {}, trail: history = [] } = from;
      beforeColourPick.current = tone ? { previous: pick?.previous ?? from, failed: false } : undefined;
      commit({
        ...next,
        remembered: { ...saved, [last.mode]: last.id, [to.mode]: to.id,
          all: to.mode === "monochrome" ? (last.mode === "monochrome" ? saved.all : last.id) : to.id },
        trail: trailIndex === undefined ? [...history, last].slice(-60) : trail.slice(0, trailIndex),
      });
      if (tone) playColourChord(tone.chord);
    } else {
      latestStep.current = undefined;
      if (!recover(state, expanded)) renderer?.settle();
    }
  }
  function rowSelection(photo: Photo): Selection {
    const next = select(sets, photo.id);
    // The complete strip includes the B&W photographs too. Keep all prints
    // reachable when travelling through it with the arrows.
    return !mono && next.mode === "monochrome" ? { id: photo.id, mode: "all" } : next;
  }
  function step(direction: -1 | 1, drag = 0) {
    if (rows.length < 2) return;
    // A decoded step can finish before React commits its counter.
    const latest = latestStep.current;
    const from = latest?.version === generation.current ? latest.index : index;
    const target = rows[(from + direction + rows.length) % rows.length];
    void go(rowSelection(target), { step: direction, drag });
  }
  function drag(dx: number) {
    const next = dx < 0 ? active.next : active.previous;
    if (!next) return;
    const target = scene({ ...state, current: rowSelection(next) });
    void engine.current?.drag(clamp(dx, -innerWidth, innerWidth), target.song, dx < 0 ? target.next : target.previous);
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
      clearTimeout(timer);
      if (!committed && distance) engine.current?.settle();
      distance = 0;
      committed = false;
    }
    function wheel(e: WheelEvent) {
      if (strip.current?.contains(e.target as Node) || e.ctrlKey || e.metaKey || e.altKey || press.current || document.querySelector("dialog[open]")) return;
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
    node.addEventListener("pointerdown", end);
    return () => {
      clearTimeout(timer);
      node.removeEventListener("wheel", wheel);
      node.removeEventListener("pointerdown", end);
    };
  }, [intro, rows.length]);
  function switchTarget(): Selection | undefined {
    if (!mono) {
      const target = sets.monochrome.find(p => p.id === remembered.monochrome) ?? sets.monochrome[0];
      if (target) return { id: target.id, mode: "monochrome" };
      return;
    }
    const target = catalogue.find(p => p.id === remembered.all) ??
      sets.colour.find(p => p.id === remembered.colour) ?? sets.colour[0] ??
      catalogue[sets.monochrome.length];
    if (target) return select(sets, target.id, sets.colour.includes(target) ? "colour" : "all");
  }
  const opposite = switchTarget();
  const returnLabel = sets.colour.length ? "Colour" : "All";
  const switchLabel = mono ? `Return to ${returnLabel.toLowerCase()} photographs` : "Explore black and white photographs";
  function flip() {
    const button = corner.current?.getBoundingClientRect();
    const x = button ? button.left + button.width / 2 : innerWidth;
    const y = button ? button.top + button.height / 2 : innerHeight;
    if (opposite) void go(opposite, { x, y });
  }
  function choose(target: Target, x: number, y: number) {
    if (target.direction) {
      void go(rowSelection(target.photo), { step: target.direction });
      return;
    }
    void go(select(sets, target.photo.id), { x, y, tone: target.tone });
  }
  function pick(x: number, y: number): Target | undefined {
    if (!frame || rows.length < 2) return;
    const { unit, w } = frame;
    const peek = mono ? frame.x : frame.peek;
    const east = mono ? frame.x : frame.east;
    const inRow = y * unit >= frame.y && y * unit < frame.y + frame.H;
    if (inRow) {
      if (peek && x * unit < peek && active.previous && engine.current?.exposed(-1))
        return { photo: active.previous, direction: -1 };
      if (east && x * unit >= w - east && active.next && engine.current?.exposed(1))
        return { photo: active.next, direction: 1 };
    }
    if (indexGallery && (!inRow || x * unit < frame.x || x * unit >= frame.x + frame.W)) return;
    const tone = engine.current?.sample(x, y) ?? fallbackTone;
    if (!tone) return;
    const dest = related(tone);
    if (dest) return { ...dest, tone };
  }
  function point(e: { clientX: number; clientY: number }) {
    if (!indexGallery) return { x: e.clientX, y: e.clientY };
    if (frame && canvas.current?.style.visibility !== "visible") {
      const print = gallery.current?.querySelector(".gallery-print")?.getBoundingClientRect();
      if (print) return {
        x: e.clientX - print.left + frame.x / frame.unit,
        y: e.clientY - print.top + frame.y / frame.unit,
      };
    }
    // Undo the desktop push or mobile lift before sampling the print.
    const plate = canvas.current?.getBoundingClientRect();
    const row = gallery.current?.querySelector(".index-plate");
    return { x: e.clientX - (row?.getBoundingClientRect().left ?? 0), y: e.clientY - (plate?.top ?? 0) };
  }
  function sampleAt(field: Element, x: number, y: number) {
    const target = expanded || press.current?.dragging ? undefined : pick(x, y);
    field.toggleAttribute("data-neighbour", !!target?.direction);
    const tone = target?.direction ? engine.current?.sample(x, y) : target?.tone;
    if (tone) field.setAttribute("data-sample", `rgb(${tone.rgb.join(",")})`);
    else field.removeAttribute("data-sample");
    if (target && cue.current) colourCue(cue.current, target.direction ? title(target.photo) : target.colour);
    else hide();
  }
  useEffect(() => {
    refreshSample();
  }, [id, frame, expanded, indexGallery]);
  function hover(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    pointer.current = { field: e.currentTarget, clientX: e.clientX, clientY: e.clientY };
    const { x, y } = point(e);
    sampleAt(e.currentTarget, x, y);
  }
  function move(e: PointerEvent) {
    const x = e.clientX,
      y = e.clientY,
      p = press.current;
    if (p && p.id === e.pointerId) {
      const dx = x - p.x;
      if (p.dragging || (Math.abs(dx) > 10 && Math.abs(dx) > 1.22 * Math.abs(y - p.y))) {
        p.dragging = true;
        hover(e);
        drag(dx);
        return;
      }
    }
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      engine.current?.ripple(x, y, e.timeStamp);
    }
    hover(e);
  }
  function cancel() {
    if (press.current?.dragging) engine.current?.settle();
    press.current = undefined;
    engine.current?.lift();
    hide();
  }
  function begin(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    hover(e);
    if (!indexGallery && e.pointerType === "touch") engine.current?.ripple(e.clientX, e.clientY);
    press.current = { x: e.clientX, y: e.clientY, time: e.timeStamp, dragging: false, id: e.pointerId };
  }
  function release(e: PointerEvent) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = undefined;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (swipe(dx, dy, innerWidth, e.timeStamp - p.time)) step(dx < 0 ? 1 : -1, dx);
    else if (indexGallery) {
      if (!frame || !canvas.current || Math.hypot(dx, dy) > 10) return;
      const { x, y } = point(e);
      const target = pick(x, y);
      if (target) choose(target, x, y);
      else indexGallery.dismiss();
    } else if (frame && Math.abs(dy) > Math.max(42, Math.abs(dx) * 1.3) &&
      (expanded || dy < 0)) toggleSheet(dy < 0);
    else if (p.dragging || Math.hypot(dx, dy) > 10) engine.current?.settle();
    else {
      if (expanded) return toggleSheet(false);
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
      document.querySelector(":popover-open") ||
      (e.target instanceof Element && e.target.closest("input,select,textarea,[contenteditable]"))
    )
      return;
    const k = e.key.toLowerCase();
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    if (dialog) {
      if ((k === "arrowleft" || k === "arrowright") && e.target instanceof Element &&
          dialog.matches(".folio-index") && dialog.contains(e.target) && !e.target.closest(".folio-audio")) {
        e.preventDefault();
        if (!indexGallery) dialog.requestClose();
        step(k === "arrowleft" ? -1 : 1);
      }
      return;
    }
    hide();
    if (k === "v") {
      const variant = state.variant === "A" ? "B" : "A",
        url = new URL(location.href);
      if (variant === "A") url.searchParams.set("variant", "A");
      else url.searchParams.delete("variant");
      history.replaceState(history.state, "", url);
      const next = { ...state, variant };
      if (recover(next, expanded)) return;
      generation.current++;
      update(next);
      void engine.current?.show(scene(next), undefined, expanded).catch(() => setFailed(true));
    } else if (!intro) {
      if (k === "r") {
        engine.current?.settle();
        replay(true);
      }
      if (k === "b") flip();
      if (k === "arrowup" || ((k === "escape" || k === "arrowdown") && expanded)) {
        e.preventDefault();
        toggleSheet(k === "arrowup");
      }
      if (k === "arrowleft" || k === "arrowright") {
        e.preventDefault();
        step(k === "arrowleft" ? -1 : 1);
      }
      if (k === "backspace" && trail.length) {
        e.preventDefault();
        retrace(trail.length);
      }
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const sequence = (
    <div className="gallery-foot" ref={footer}>
      <div className="gallery-stepper">
        {active.previous && <noscript>
          <a href={galleryLink(rowSelection(active.previous), state.variant)} aria-label="Previous photograph">←</a>
        </noscript>}
        {rows.length > 1 && <Arrow direction={-1} onClick={() => step(-1)} />}
        <button ref={sheetToggle} className="sheet-toggle" inert={!!indexGallery}
          aria-label={expanded ? "Hide contact sheet" : "Show contact sheet"}
          aria-expanded={expanded} aria-controls="photo-strip" onClick={() => toggleSheet(!expanded)}>
          <svg width="12" height="7" aria-hidden viewBox="0 0 12 7"><path d="M1 6 6 2 11 6" fill="none" stroke="currentColor" /></svg>
          <span>{index + 1} / {rows.length}</span>
        </button>
        {rows.length > 1 && <Arrow direction={1} onClick={() => step(1)} />}
        {active.next && <noscript>
          <a href={galleryLink(rowSelection(active.next), state.variant)} aria-label="Next photograph">→</a>
        </noscript>}
      </div>
      <span className="sr-only" aria-live="polite">
        {title(photo)}, {index + 1} of {rows.length}
      </span>
    </div>
  );
  const galleryControls = (
    <div ref={controls} className="gallery-controls">
      {hintText && (
        <button className="gallery-hint" inert={!!indexGallery} onClick={() => setHint(false)}>
          {hintText}
        </button>
      )}
      <div hidden ref={cue} className="colour-cue" />
      {failed && <p role="alert">Photograph unavailable.</p>}
      {sequence}
      {opposite && (
        <>
          <button ref={corner} className="corner" inert={!!indexGallery} onClick={flip} aria-label={switchLabel}>
            <span className="to-colour" aria-hidden={!mono}>{returnLabel}</span>
            <span aria-hidden={mono}>B&amp;W</span>
          </button>
          <noscript>
            <a className="corner" href={galleryLink(opposite, state.variant)} aria-label={switchLabel}>
              <span className={mono ? "to-colour" : undefined}>{mono ? returnLabel : "B&W"}</span>
            </a>
          </noscript>
        </>
      )}
      {!indexGallery && dest && fallbackTone && (
        <button className="related"
          onClick={() => choose({ ...dest, tone: fallbackTone }, innerWidth / 2, innerHeight / 2)}>
          Follow {dest.colour}
        </button>
      )}
    </div>
  );
  return (
    <main ref={gallery} className="gallery" data-variant={state.variant} data-mono={mono || undefined}
      data-fallback={fallback || useOriginal ? true : undefined} style={{
      background: photo.backgroundHex ?? "var(--folio-field)",
      ...(fallback && frame && {
        "--print-x": frame.x / frame.unit + "px",
        "--print-y": frame.y / frame.unit + "px",
        "--print-height": frame.H / frame.unit + "px",
        "--strip-height": frame.strip / frame.unit + "px",
      }),
    }}>
      <h1 className="sr-only">Photography by Arnaud Belec</h1>
      {/* The same delivery URL feeds the readable print and the canvas decoder. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="gallery-print"
        key={`print:${id}`}
        crossOrigin="anonymous"
        src={imageURL(photo)}
        width={photo.width}
        height={photo.height}
        fetchPriority="high"
        alt={photo.altText || title(photo)}
        onLoad={() => { beforeColourPick.current = undefined; }}
        onError={(e) => {
          const image = e.currentTarget;
          if (image.getAttribute("src") === photo.src) unavailable();
          else {
            image.removeAttribute("crossorigin");
            image.src = photo.src;
          }
        }}
      />
      <canvas ref={canvas} className="plate" aria-hidden />
      <canvas className="index-plate" aria-hidden />
      <div
        className="touch-field"
        aria-hidden
        onPointerDown={begin}
        onPointerOver={hover}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onPointerLeave={() => { engine.current?.lift(); hide(); }}
      />
      {indexGallery && rows.length > 1 && createPortal(
        <div className="index-photo-selection" aria-hidden onPointerDown={begin} onPointerUp={release}
          onPointerOver={hover} onPointerMove={hover} onPointerLeave={hide}
          onPointerCancel={cancel} onLostPointerCapture={cancel} />,
        indexGallery.row,
      )}
      <div ref={strip} className="contact-sheet" id="photo-strip" hidden={!mountedStrip} inert={!expanded} role="group" aria-label="Contact sheet"
        onPointerDown={beginStripSwipe} onPointerMove={moveStripSwipe} onPointerUp={endStripSwipe} onPointerCancel={endStripSwipe}>
        {mountedStrip && rows.map((item, n) => (
          <button key={item.id} aria-current={n === index ? "true" : undefined}
            aria-label={title(item)} onClick={() => {
              if (n === index) toggleSheet(false);
              else void go(rowSelection(item));
            }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img loading="lazy" src={imageURL(item, 384)} alt="" />
          </button>
        ))}
      </div>
      {galleryControls}
      {intro && <Signature frame={frame} plate={canvas} finish={finish} />}
    </main>
  );
}
