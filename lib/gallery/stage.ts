import type { PublicPhotograph as Photo } from "../supabase-public";
import { cubicBezier } from "motion";
import { photoSlide, resizeSheet, type Fade } from "./sheet";
import { duration, lock, progress } from "./motion";
import { compose, drawPrint, lighting, printPreview, tintLight, type Light, type LightPalette, type LightRequest, type Plate, type Print } from "./light";
import { lightClient } from "./light-client";
import { clamp, framing, mix, rowBounds, surface, type Frame } from "./layout";
import { water } from "./water";
import { sample, type Tone } from "./colour";
import { imageURL } from "./model";
import { songFor, type Song } from "./song";

export type Transition = { step: 1 | -1; drag?: number } | { x: number; y: number; tone?: Tone };
export type Scene = { photo: Photo; previous?: Photo; next?: Photo; mono: boolean; variant: string; song: Song };
type Decode = {
  image: HTMLImageElement;
  task: Promise<Print>;
  ready: boolean;
  preview?: Promise<HTMLImageElement | undefined>;
};
type RowMotion = {
  start: number; duration: number; path: Plate[]; step: number;
  position: number; velocity: number; at: (t: number) => number;
};
type RowSnapshot = { id: Photo["id"]; image: HTMLCanvasElement; opacity: number };
type Motion =
  | RowMotion
  | { start: number; duration: number; from: Plate; resizeOnly?: boolean; slide?: ReturnType<typeof photoSlide> };
const glide = cubicBezier(0.22, 0.73, 0.18, 1);
const develop = cubicBezier(0.36, 0.04, 0.18, 1);

function visiblePair(row: RowMotion, target: Plate) {
  const index = Math.min(Math.floor(row.position), row.path.length - 1);
  return { index, from: row.path[index], to: row.path[index + 1] ?? target, progress: row.position - index };
}

function moveRow(start: number, path: Plate[], step: number, origin: number, speed?: number): RowMotion {
  const end = path.length;
  const distance = end - origin;
  const duration = 810 * clamp(distance, 0.22, 1);
  const slope = speed === undefined || !distance ? undefined : speed * duration / distance;
  const ease = slope === undefined ? glide : cubicBezier(0.15, clamp(0.15 * slope, -0.12, 0.8), 0.24, 1);
  return {
    start, duration, path, step, position: origin, velocity: speed ?? 0,
    at: t => clamp(mix(origin, end, ease(t)), 0, end),
  };
}

function redirect(row: RowMotion, current: Plate, target: Plate, step: number, start: number) {
  const { index, from, to, progress } = visiblePair(row, current);
  const id = target.print.photo.id;
  const remaining = [...row.path.slice(index), current];
  // After a wrap the outgoing print can also be the next one in this direction.
  const stop = remaining.findIndex((plate, i) => (i > 0 || step !== row.step) && plate.print.photo.id === id);
  if (stop === 0 || (stop < 0 && step !== row.step)) {
    return moveRow(start, stop === 0 ? [to] : [to, from], -row.step, 1 - progress, -row.velocity);
  }
  const path = stop < 0 ? remaining : remaining.slice(0, stop);
  return moveRow(start, path, row.step, progress, row.velocity);
}

function seams(ctx: CanvasRenderingContext2D, b: Frame, dark: string, from = b, v = 1) {
  const { line, w } = b;
  const y = mix(from.y, b.y, v);
  const H = mix(from.H, b.H, v);
  const strip = mix(from.strip, b.strip, v);
  ctx.fillStyle = dark;
  ctx.fillRect(0, y - line, w, line);
  ctx.fillRect(0, y + H, w, line + strip);
  // Keep the central pair aligned when the two outer seams leave for B&W.
  const edges = (frame: Frame) => frame.split.length === 2 && from.split.length !== b.split.length
    ? [-line, ...frame.split, w] : frame.split;
  const start = edges(from);
  edges(b).forEach((x, i) => ctx.fillRect(mix(start[i], x, v), y, line, H));
}

function drawRow(ctx: CanvasRenderingContext2D, from: Plate, to: Plate, offset: number, direction: number, dark: string,
  snapshot?: RowSnapshot) {
  const [left, right] = direction > 0 ? [from, to] : [to, from];
  const { w, h, line } = left.b;
  const t = clamp(direction > 0 ? -offset / w : 1 - offset / w);
  const windows = rowBounds(left.b, right.b, t, left.mono);
  const { y } = windows[0];
  const centre = Math.floor(left.b.mid.length / 2);
  const incoming = centre + (left.mono ? 1 : 2);
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, w, h);
  for (const plate of [left, right]) {
    const { b, background } = plate;
    ctx.globalAlpha = plate === left ? 1 : t;
    ctx.drawImage(background, 0, 0, w, b.y - line, 0, 0, w, y - line);
    ctx.drawImage(background, 0, h - b.y + line, w, b.y - line, 0, h - y + line, w, y - line);
  }
  ctx.globalAlpha = 1;
  windows.forEach(({ x, y, width, height }, i) => {
    if (!width) return;
    const print = i === centre ? left.print : i === incoming ? right.print : undefined;
    const image = print ? print.image ?? print.preview
      : (left.mono || left.b.peek) && i === 0 ? left.leftPrint?.image
      : (right.mono || right.b.east) && i === windows.length - 1 ? right.rightPrint?.image : undefined;
    // If a pending step was superseded, the outgoing print and the new
    // neighbour differ. Blend their panes as the row moves.
    const neighbour = i === centre && (right.mono || right.b.peek) ? right.leftPrint
      : i === incoming && (left.mono || left.b.east) ? left.rightPrint : undefined;
    const held = print?.photo.id === snapshot?.id ? snapshot : undefined;
    if (image && (!neighbour || neighbour.photo.id === print?.photo.id)) {
      if (held) {
        if (held.opacity < 1) drawPrint(ctx, image, x, y, width, height);
        ctx.globalAlpha = held.opacity;
        drawPrint(ctx, held.image, x, y, width, height);
        ctx.globalAlpha = 1;
      } else drawPrint(ctx, image, x, y, width, height);
      return;
    }
    const a = left.b.mid[i], b = right.b.mid[i - (incoming - centre)];
    if (held && i === centre) ctx.drawImage(held.image, x, y, width, height);
    else if (a) ctx.drawImage(neighbour ? left.sheet : left.background, a.x, a.y, a.width, a.height, x, y, width, height);
    if (b) {
      ctx.globalAlpha = a ? t : 1;
      if (held && i === incoming) ctx.drawImage(held.image, x, y, width, height);
      else ctx.drawImage(neighbour ? right.sheet : right.background, b.x, b.y, b.width, b.height, x, y, width, height);
      ctx.globalAlpha = 1;
    }
  });
}

export function fitIndex(dialog: HTMLDialogElement | null, frame: Frame, crop: Pick<Frame, "x" | "y" | "H"> = frame) {
  // The print can change aspect while the rail is still sliding away.
  if (!dialog || (!dialog.open && !dialog.hasAttribute("data-dismissing"))) return;
  const { unit, compact } = frame;
  const { x, y, H } = crop;
  dialog.style.setProperty("--frame-x", x / unit + "px");
  dialog.style.setProperty("--frame-y", y / unit + "px");
  dialog.style.setProperty("--frame-h", H / unit + "px");
  const header = dialog.querySelector<HTMLCanvasElement>(".index-top canvas");
  if (header?.width && !compact) header.width = 0;
}

// All drawing, decode ownership and pointer sampling are local to this mount.
export function stage(canvas: HTMLCanvasElement, layout: (b: Frame, fallback: boolean) => void, refreshSample?: () => void) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const cache = new Map<string, Decode>();
  const painter = lightClient();
  const lights = new Map<Print, { key: string; light?: Light; pending?: Promise<void> }>();
  let scene: Scene | undefined, current: Plate | undefined;
  let requested: Scene | undefined;
  let renderCurrent: (() => Plate) | undefined;
  let refreshPlate = false;
  let fade: Fade | undefined;
  let rowSnapshot: RowSnapshot | undefined;
  let pinned: Song | undefined;
  let motion: Motion | undefined, field: ReturnType<typeof water> | undefined;
  let serial = 0,
    raf = 0,
    flowTimer = 0, flowStart = 0,
    last = 0, remainder = 0, lastSample = 0;
  const dialog = document.querySelector<HTMLDialogElement>(".folio-index");
  const row = canvas.parentElement?.querySelector<HTMLCanvasElement>(".index-plate");
  let crop = { x: 0, y: 0, H: 0 };
  function capturePrint(plate: Plate) {
    const { x, y, H } = crop;
    const image = surface(Math.round(canvas.width - 2 * x), Math.round(H));
    image.getContext("2d")!.drawImage(canvas, -Math.round(x), -Math.round(y));
    return { id: plate.print.photo.id, image, opacity: 1 };
  }
  let dark = "#10111d";
  // Resolve the incoming song without changing the visible page. Drag
  // previews, committed frames and late neighbour decodes use the same ink.
  function palette({ song, photo, mono }: Scene): LightPalette {
    const probe = document.createElement("div");
    probe.className = "portfolio";
    probe.dataset.palette = pinned ?? song;
    probe.hidden = true;
    canvas.after(probe);
    const style = getComputedStyle(probe);
    const value = (key: keyof LightPalette) => style.getPropertyValue(`--folio-${key}`).trim();
    const colours = {
      field: value("field"), glow: value("glow"), flare: value("flare"),
      light: value("light"), dark: value("dark"),
    };
    probe.remove();
    return mono || pinned ? colours : tintLight(colours, photo);
  }
  const bounds = (photo: Photo, variant: string, mono: boolean, expanded = false) =>
    framing(canvas.clientWidth, canvas.clientHeight, photo.width / photo.height, variant === "B" && !mono, devicePixelRatio, expanded);
  function prepare(print: Print, request: LightRequest, background: boolean) {
    const { b, mono, theme, previous, next } = request;
    const key = JSON.stringify([b.w, b.h, b.unit, b.compact, b.strip, b.barPx, b.hybrid, mono, theme,
      !b.hybrid && previous?.id, !b.hybrid && next?.id]);
    const cached = lights.get(print);
    const entry = cached?.key === key ? cached : { key, light: undefined, pending: undefined };
    if (print.image) {
      lights.delete(print);
      lights.set(print, entry);
      const oldest = lights.keys().next().value;
      // Keep four recent centres and room for both neighbouring lights.
      if (lights.size > 6 && oldest) lights.delete(oldest);
      if (background && b.hybrid && !entry.light && !entry.pending) {
        const job = painter.prepare(request, print.image, () => {
          if (!requested || entry.light || lights.get(print) !== entry) return false;
          return [requested.photo, requested.previous, requested.next].some(p => p?.id === print.photo.id);
        });
        entry.pending = job?.then(light => {
          entry.light ??= light;
          entry.pending = undefined;
        });
      }
    }
    return entry;
  }
  function place(b: Frame, from?: Frame, t = 1) {
    const at = (key: "x" | "y" | "H" | "strip") => mix((from ?? b)[key], b[key], t);
    crop = { x: at("x"), y: at("y"), H: at("H") };
    const style = canvas.parentElement!.style;
    style.setProperty("--print-x", crop.x / b.unit + "px");
    style.setProperty("--print-y", crop.y / b.unit + "px");
    style.setProperty("--print-height", crop.H / b.unit + "px");
    style.setProperty("--strip-height", at("strip") / b.unit + "px");
    fitIndex(dialog, b, crop);
  }
  function load(photo: Photo, priority: "high" | "low" = "low"): Decode {
    const known = cache.get(photo.id);
    if (known) {
      if (priority === "high") known.image.fetchPriority = priority;
      return known;
    }
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.fetchPriority = priority;
    image.src = imageURL(photo);
    const task: Promise<Print> = image.decode().then(() => ({ photo, image }), () => ({ photo }));
    if (cache.size >= 7) cache.delete(cache.keys().next().value!);
    const entry: Decode = { image, task, ready: false };
    cache.set(photo.id, entry);
    void task.then(print => {
      if (cache.get(photo.id) !== entry) return;
      entry.preview = undefined;
      if (print.image) entry.ready = true;
      else cache.delete(photo.id);
    });
    return entry;
  }
  function refresh(now: number) {
    refreshPlate = false;
    if (!current || !renderCurrent) return;
    const previous = current;
    current = renderCurrent();
    if (!previous.print.preview || current.print === previous.print) return;
    if (!current.print.image && !current.print.preview) {
      motion = fade = rowSnapshot = undefined;
      place(current.b);
      canvas.style.visibility = "hidden";
      layout(current.b, true);
    } else if (!reduced.matches) {
      let from = previous.sheet;
      if (fade) {
        const blend = surface(from.width, from.height).getContext("2d")!;
        blend.drawImage(from, 0, 0);
        blend.globalAlpha = fade.opacity;
        blend.drawImage(fade.from, 0, 0);
        from = blend.canvas;
      }
      fade = { from, start: now, duration: current.print.image ? 400 : 180, opacity: 1 };
    }
  }
  function tick(now: number) {
    raf = 0;
    if (!current || !field || document.hidden || dragPlate) return;
    const still = !motion && !field.active;
    const keepFlow = refreshPlate && still;
    const repaint = refreshPlate || !!motion || !!fade;
    remainder += Math.max(0, Math.min(48, now - last)) * 0.15;
    const steps = Math.floor(remainder);
    remainder -= steps;
    last = now;
    const t = motion ? Math.max(0, Math.min(1, (now - motion.start) / motion.duration)) : 1;
    if (motion && (t === 1 || reduced.matches)) {
      place(current.b);
      motion = rowSnapshot = undefined;
    }
    // Rows and treatment dissolves need a stable target. Develop a late decode once they land.
    const deferDecode = current.print.preview && motion && ("step" in motion || (!motion.slide && !motion.resizeOnly));
    if (refreshPlate && !deferDecode) refresh(now);
    if (fade) {
      fade.opacity = 1 - clamp((now - fade.start) / fade.duration);
      if (!fade.opacity || reduced.matches) fade = undefined;
    }
    if (motion && "step" in motion) {
      motion.position = motion.at(t);
      motion.velocity = motion.position - motion.at(Math.max(0, t - 1 / motion.duration));
      const { from, to, progress } = visiblePair(motion, current);
      place(to.b, from.b, progress);
      // Keep the held print through release, then finish developing it as the row settles.
      if (rowSnapshot) rowSnapshot.opacity = Math.min(rowSnapshot.opacity, clamp(2 - 2 * t));
      drawRow(ctx!, from, to, -motion.step * progress * to.b.w, motion.step, dark, rowSnapshot);
    } else if (motion?.slide) {
      const elapsed = t * duration;
      const shift = progress((elapsed - lock) / (duration - lock));
      place(current.b, motion.from.b, shift);
      if (elapsed < lock) motion.slide(ctx!, elapsed, current, fade);
      else resizeSheet(ctx!, motion.from.b, current, shift, dark, fade);
      seams(ctx!, current.b, dark, motion.from.b, shift);
    } else if (motion?.resizeOnly) {
      const v = progress(t);
      place(current.b, motion.from.b, v);
      resizeSheet(ctx!, motion.from.b, current, v, dark, fade);
    } else {
      if (motion) {
        const v = develop(t);
        place(current.b, motion.from.b, v);
        // Comparing two treatments of the same photograph still dissolves.
        ctx!.drawImage(motion.from.sheet, 0, 0);
        seams(ctx!, motion.from.b, dark);
        ctx!.globalAlpha = v;
        ctx!.drawImage(current.sheet, 0, 0);
        seams(ctx!, current.b, dark);
        ctx!.globalAlpha = 1;
      } else if (field.active) field.paint(current, steps);
      else ctx!.drawImage(current.sheet, 0, 0);
      if (fade) {
        ctx!.globalAlpha = fade.opacity;
        ctx!.drawImage(fade.from, 0, 0);
        if (motion) seams(ctx!, motion.from.b, dark);
        ctx!.globalAlpha = 1;
      }
      if (!motion) seams(ctx!, current.b, dark);
    }
    paintIndex();
    if (repaint && ((!motion && !fade) || now - lastSample >= 50)) {
      lastSample = now;
      refreshSample?.();
    }
    schedule(keepFlow);
  }
  function schedule(keepFlow = false) {
    if (field?.active || motion || fade) return wake();
    clearTimeout(flowTimer);
    if (!keepFlow) flowStart = performance.now() + 1000;
    flow();
  }
  function flow() {
    if (!current?.flow || raf || dragPlate || current.b.strip || reduced.matches || document.hidden) return;
    if (current.b.compact && dialog?.open) return;
    const elapsed = performance.now() - flowStart;
    if (elapsed > 0) current.flow(ctx!, elapsed);
    flowTimer = window.setTimeout(flow, 50 + Math.max(0, -elapsed));
  }
  function wake() {
    clearTimeout(flowTimer);
    if (!raf && !document.hidden) {
      if (performance.now() - last > 100) last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }
  // Draw only the moving crop into a second layer.
  function paintIndex() {
    if (!current || !dialog) return;
    // A selection starts moving before the rail has finished sliding away.
    if (!dialog.open && !dialog.hasAttribute("data-dismissing")) return;
    const { compact, barPx } = current.b;
    const target = compact ? dialog.querySelector<HTMLCanvasElement>(".index-top canvas") : row;
    if (!target) return;
    const height = Math.round(compact ? barPx : crop.H);
    if (target.width !== canvas.width) target.width = canvas.width;
    if (target.height !== height) target.height = height;
    target.getContext("2d")?.drawImage(canvas, 0, compact ? 0 : -Math.round(crop.y));
  }
  function traceIndex(event: PointerEvent) {
    if (reduced.matches || !field || motion || !current || !dialog?.open) return;
    const { compact, barPx, unit } = current.b;
    const { clientX: x, clientY: y } = event;
    const area = compact ? canvas : row;
    const bounds = area?.getBoundingClientRect();
    const inRow = bounds && y >= bounds.top && y < bounds.bottom;
    if (inRow && x < bounds.left) return field.lift();
    field.trace(inRow ? x - bounds.left : x, compact && bounds && y > barPx / unit ? y - bounds.top : y, event.timeStamp);
    if (field.active) wake();
  }
  const observer = new MutationObserver(() => {
    if (current) fitIndex(dialog, current.b, crop);
    paintIndex();
    if (current?.b.compact) {
      if (dialog?.open) clearTimeout(flowTimer);
      else schedule();
    }
  });
  if (dialog) {
    observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    dialog.addEventListener("pointermove", traceIndex);
  }
  function reset() {
    field?.reset();
    wake();
  }
  reduced.addEventListener("change", reset);
  document.addEventListener("visibilitychange", reset);
  async function show(next: Scene, transition?: Transition, expanded = !!current?.b.strip) {
    requested = next;
    const version = ++serial;
    const { photo, previous, next: after, variant, mono } = next;
    const step = transition && "step" in transition ? transition.step : undefined;
    if (!canvas.clientWidth || !canvas.clientHeight) return false;
    const b = bounds(photo, variant, mono, expanded);
    const centre = load(photo, "high");
    const previousPreview = current?.print.photo.id === photo.id ? current.print.preview : undefined;
    const progressive = !!previousPreview || (!centre.ready && transition && "tone" in transition);
    if (progressive && !centre.ready && !centre.preview && imageURL(photo, 96) !== imageURL(photo)) {
      const preview = new Image();
      preview.crossOrigin = "anonymous";
      preview.src = imageURL(photo, 96);
      centre.preview = preview.decode().then(() => preview, () => undefined);
    }
    const sides: (Print | undefined)[] = [];
    // A late neighbour belongs to this frame, even if a drag was cancelled.
    for (const [i, neighbour] of [previous, after].entries()) {
      if (!neighbour) continue;
      sides[i] = { photo: neighbour };
      void load(neighbour).task.then(print => {
        sides[i] = print;
        if (version === serial && print.image && b.hybrid && (!step || step === (i ? 1 : -1))) {
          const theme = palette({ ...next, photo: neighbour, song: songFor(neighbour) });
          prepare(print, { b: bounds(neighbour, variant, mono, expanded), photo: neighbour, mono, theme, pinned: !!pinned }, true);
        }
        if (!print.image || current?.b !== b || (!current.print.image && !current.print.preview)) return;
        if (!mono && !b.peek && !b.east) return;
        refreshPlate = true;
        if (!dragPlate) wake();
      });
    }
    let primary: Print = await (progressive ? { photo, preview: previousPreview ?? printPreview(photo) } : centre.task);
    if (version !== serial) return false;
    async function originalAvailable() {
      const check = new Image();
      check.src = photo.src;
      try {
        await check.decode();
        return true;
      } catch {
        return false;
      }
    }
    // Sequential browsing must be able to pass a broken print.
    const visible = !!(primary.image || primary.preview);
    if (!visible && current && photo.id !== scene?.photo.id && !step && !await originalAvailable()) return false;
    if (version !== serial) return false;
    const request = () => ({ b, photo, mono, theme: palette(next), pinned: !!pinned, previous, next: after });
    let input = request(), pin = pinned;
    // Only neighbours wait for the worker. A decoded centre uses whatever is ready.
    let entry = prepare(primary, input, false);
    const render = () => {
      if (pin !== pinned) {
        pin = pinned;
        input = request();
        entry = prepare(primary, input, false);
      }
      dark = input.theme.dark;
      entry.light ??= lighting(input, primary.image);
      return compose(b, primary, mono, entry.light, sides[0], sides[1]);
    };
    if (progressive) {
      const replace = (print: Print) => {
        primary = print;
        if (print.image) entry = prepare(primary, input, false);
        refreshPlate = true;
        if (!dragPlate) wake();
      };
      // A failed navigation leaves this frame on screen. Only a committed
      // replacement (including a resize) or disposal retires its decodes.
      void centre.preview?.then(image => {
        if (image && current?.b === b && primary.preview) replace({ photo, preview: printPreview(photo, image) });
      });
      void centre.task.then(async print => {
        if (current?.b !== b || (!print.image && !await originalAvailable())) return;
        if (current?.b === b) replace(print);
      });
    }
    const plate = render();
    const resized = canvas.width !== b.w || canvas.height !== b.h;
    if (resized || !field) {
      canvas.width = b.w;
      canvas.height = b.h;
      field?.dispose();
      field = water(ctx!, b);
    }
    const moving = motion && "step" in motion ? motion : undefined;
    const interrupted = fade || (motion && "slide" in motion && motion.slide);
    motion = undefined;
    field.reset();
    if (current && !resized && !reduced.matches && visible) {
      const start = performance.now(),
        from = current;
      if (transition && "step" in transition) {
        // After superseded steps the last key can point away from the destination.
        const left = scene?.previous?.id === photo.id, right = scene?.next?.id === photo.id;
        const direction = left === right ? transition.step : left ? -1 : 1;
        const drag = transition.drag && dragPlate && dragDirection === direction ? dragOffset : 0;
        if (moving) motion = redirect(moving, from, plate, direction, start);
        else if (scene?.photo.id !== photo.id) {
          if (fade) rowSnapshot = capturePrint(from);
          motion = moveRow(start, [from], direction, Math.abs(drag) / b.w);
        }
      } else if (scene?.photo.id !== photo.id || scene.mono !== mono) {
        const origin = transition && { x: transition.x * b.unit, y: transition.y * b.unit };
        let source = from.sheet;
        if (interrupted) {
          source = surface(b.w, b.h);
          source.getContext("2d")!.drawImage(canvas, 0, 0);
        }
        const slide = photoSlide({ b: from.b, sheet: source }, plate, dark, origin);
        motion = { start: performance.now(), from, duration, slide };
      } else if (scene.variant !== variant) {
        motion = { start, from, duration: 520 };
      } else if (from.b.strip !== b.strip) {
        motion = { start, from, duration: duration - lock, resizeOnly: true };
        if (fade) {
          const fitted = surface(b.w, b.h);
          resizeSheet(fitted.getContext("2d")!, b, { b: from.b, sheet: fade.from }, 0, dark);
          fade.from = fitted;
        }
      }
    }
    if (!motion || "step" in motion || motion.slide) fade = undefined;
    dragPlate = undefined;
    scene = next;
    current = plate;
    renderCurrent = render;
    refreshPlate = false;
    canvas.style.visibility = visible ? "visible" : "hidden";
    if (!motion || !("step" in motion)) {
      rowSnapshot = undefined;
      place(motion?.from.b ?? b);
    }
    layout(b, !visible);
    if (!motion) { ctx!.drawImage(plate.sheet, 0, 0); seams(ctx!, b, dark); }
    paintIndex();
    wake();
    return true;
  }
  let dragPlate: Plate | undefined,
    dragDirection = 0, dragOffset = 0;
  async function drag(dx: number, song: Song, far?: Photo) {
    if (!current || !scene || reduced.matches || dialog?.open || current.b.strip) return;
    if (!dx) return settle();
    const dir = dx < 0 ? 1 : -1,
      p = dir === 1 ? scene.next : scene.previous;
    if (!p) return;
    const version = serial, frame = current.b;
    dragOffset = dx * frame.unit;
    const print = await load(p).task;
    if (serial !== version || current.b !== frame || !print.image || dialog?.open || dragOffset !== dx * frame.unit) return;
    const source = current;
    if (fade) rowSnapshot = capturePrint(source);

    if (!dragPlate || dragDirection !== dir) {
      const theme = palette({ ...scene, photo: p, song });
      const b = bounds(p, scene.variant, scene.mono);
      const request = { b, photo: p, mono: scene.mono, theme, pinned: !!pinned };
      const entry = prepare(print, request, false);
      entry.light ??= lighting(request, print.image);
      dragPlate = compose(b, print, scene.mono, entry.light);
      dragDirection = dir;
      if (far && (scene.mono || dragPlate.b.peek)) {
        const pending = dragPlate;
        void load(far).task.then((side) => {
          if (!side.image || pending !== dragPlate || version !== serial || dialog?.open) return;
          if (dir < 0) pending.leftPrint = side;
          else pending.rightPrint = side;
          drawRow(ctx!, source, dragPlate, dragOffset, dir, dark, rowSnapshot);
        });
      }
    }
    motion = fade = undefined;
    clearTimeout(flowTimer);
    cancelAnimationFrame(raf);
    raf = 0;
    drawRow(ctx!, source, dragPlate, dragOffset, dir, dark, rowSnapshot);
  }
  function settle() {
    const drag = dragOffset;
    dragOffset = 0;
    if (!dragPlate) return;
    motion = current && !reduced.matches
      ? { ...moveRow(performance.now(), [dragPlate], -dragDirection, 1 - Math.abs(drag) / current.b.w), duration: 360 }
      : undefined;
    if (!motion) rowSnapshot = undefined;
    dragPlate = undefined;
    wake();
  }
  return {
    show,
    pin(song?: Song) {
      if (pinned === song) return;
      pinned = song;
      dragOffset = 0;
      lights.clear();
      if (!current) return;
      motion = dragPlate = rowSnapshot = undefined;
      refresh(performance.now());
      fade = undefined;
      place(current.b);
      ctx.drawImage(current.sheet, 0, 0);
      seams(ctx, current.b, dark);
      paintIndex();
      schedule();
    },
    exposed(direction: -1 | 1) {
      const print = direction === -1 ? current?.leftPrint : current?.rightPrint;
      return canvas.style.visibility === "visible" && !!print?.image;
    },
    drag,
    settle,
    sample(x: number, y: number) {
      return current && scene && canvas.style.visibility === "visible"
        ? sample(motion || dragPlate || fade ? ctx : current.sampleSource, x, y, current.b.unit, scene.mono)
        : undefined;
    },
    lift() { field?.lift(); },
    ripple(x: number, y: number, time?: number) {
      if (!reduced.matches && field && !motion && !dragPlate) {
        if (time === undefined) field.ripple(x, y);
        else field.trace(x, y, time);
        if (field.active) wake();
      }
    },
    dispose() {
      ++serial;
      requested = undefined;
      current = undefined;
      renderCurrent = undefined;
      motion = fade = dragPlate = rowSnapshot = undefined;
      clearTimeout(flowTimer);
      cancelAnimationFrame(raf);
      field?.dispose();
      observer.disconnect();
      dialog?.removeEventListener("pointermove", traceIndex);
      cache.clear();
      lights.clear();
      painter.dispose();
      document.removeEventListener("visibilitychange", reset);
      reduced.removeEventListener("change", reset);
    },
  };
}
