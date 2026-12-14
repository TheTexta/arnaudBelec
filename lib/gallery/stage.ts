import type { PublicPhotograph as Photo } from "../supabase-public";
import { animate, cubicBezier } from "motion";
import { compose, drawPrint, type Plate, type Print } from "./light";
import { clamp, framing, mix, rowBounds, seamStrength, smooth, type Frame } from "./layout";
import { water, type Blend } from "./water";
import { sample, type Tone } from "./colour";
import { imageURL } from "./model";

export type Transition = { step: 1 | -1; drag?: number } | { flip: boolean; x: number; y: number; tone: Tone };
export type Scene = { photo: Photo; previous?: Photo; next?: Photo; opposite?: Photo; mono: boolean; variant: string };
type Motion =
  | { start: number; duration: number; from: Plate; step: number; drag: number; returning?: Plate }
  | { start: number; duration: number; from: Plate; blend?: Blend };
const glide = cubicBezier(0.22, 0.73, 0.18, 1);
const develop = cubicBezier(0.36, 0.04, 0.18, 1);

function seams(ctx: CanvasRenderingContext2D, b: Frame, from = b, v = 1) {
  const { line, w, h } = b;
  const y = Math.round(mix(from.y, b.y, v));
  ctx.fillStyle = "#040404";
  ctx.fillRect(0, y - line, w, line);
  ctx.fillRect(0, h - y, w, line);
  b.split.forEach((x, i) => ctx.fillRect(Math.round(mix(from.split[i] ?? x, x, v)), y, line, h - y * 2));
}

// The inner frame is anchored. Allow progressively more travel toward
// the outer windows, and keep each junction connected.
function wetSeams(ctx: CanvasRenderingContext2D, b: Frame, bend: ReturnType<typeof water>["bend"]) {
  const { line, w, h, y, split, unit } = b;
  const top = y - line / 2, bottom = h - top;
  const joints = split.map((at) => at + line / 2);
  ctx.beginPath();
  for (const edge of [top, bottom]) {
    ctx.moveTo(0, edge);
    for (let u = 0; u <= w; u += 2) {
      let distance = Infinity;
      for (const joint of joints) distance = Math.min(distance, Math.abs(joint - u));
      const shift = bend(u, edge, false) * smooth(distance / (18 * unit));
      ctx.lineTo(u, edge + shift * seamStrength(b, u));
    }
    ctx.lineTo(w, edge);
  }
  for (const edge of joints) {
    const strength = seamStrength(b, edge);
    ctx.moveTo(edge, top);
    for (let v = top; v < bottom; v += 2) {
      const shift = bend(edge, v, true) * smooth(Math.min(v - top, bottom - v) / (18 * unit));
      ctx.lineTo(edge + strength * shift, v);
    }
    ctx.lineTo(edge, bottom);
  }
  ctx.strokeStyle = "#040404";
  ctx.lineWidth = line;
  ctx.lineJoin = "round";
  ctx.stroke();
}

function drawRow(ctx: CanvasRenderingContext2D, from: Plate, to: Plate, offset: number, direction: number) {
  const [left, right] = direction > 0 ? [from, to] : [to, from];
  const { w, h, line } = left.b;
  const t = clamp(direction > 0 ? -offset / w : 1 - offset / w);
  const windows = rowBounds(left.b, right.b, t);
  const { y } = windows[0];
  const centre = Math.floor(left.b.mid.length / 2);
  ctx.fillStyle = "#040404";
  ctx.fillRect(0, 0, w, h);
  for (const plate of [left, right]) {
    const { b, sheet } = plate;
    ctx.globalAlpha = plate === left ? 1 : t;
    ctx.drawImage(sheet, 0, 0, w, b.y - line, 0, 0, w, y - line);
    ctx.drawImage(sheet, 0, h - b.y + line, w, b.y - line, 0, h - y + line, w, y - line);
  }
  ctx.globalAlpha = 1;
  windows.forEach(({ x, y, width, height }, i) => {
    if (!width) return;
    const image = i === centre ? left.print.image : i === centre + 2 ? right.print.image
      : left.b.peek && i === 0 ? left.leftPrint?.image
      : right.b.east && i === windows.length - 1 ? right.rightPrint?.image : undefined;
    if (image) {
      drawPrint(ctx, image, x, y, width, height);
      return;
    }
    const a = left.b.mid[i], b = right.b.mid[i - 2];
    if (a) ctx.drawImage(left.sheet, a.x, a.y, a.width, a.height, x, y, width, height);
    if (b) {
      ctx.globalAlpha = a ? t : 1;
      ctx.drawImage(right.sheet, b.x, b.y, b.width, b.height, x, y, width, height);
      ctx.globalAlpha = 1;
    }
  });
}

// All drawing, decode ownership and pointer sampling are local to this mount.
export function stage(canvas: HTMLCanvasElement, layout: (b: Frame) => void) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const cache = new Map<string, Promise<Print>>();
  let scene: Scene | undefined, current: Plate | undefined, back: Plate | undefined;
  let leftVisible = false,
    rightVisible = false;
  let motion: Motion | undefined, field: ReturnType<typeof water> | undefined;
  let serial = 0,
    raf = 0,
    last = 0, remainder = 0,
    held = false;
  const bounds = (photo: Photo, variant: string) =>
    framing(canvas.clientWidth, canvas.clientHeight, photo.width / photo.height, variant === "B", devicePixelRatio);
  function load(photo: Photo) {
    const known = cache.get(photo.id);
    if (known) return known;
    const task = (async () => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = imageURL(photo);
      try {
        await image.decode();
        return { photo, image };
      } catch {
        return { photo };
      }
    })();
    if (cache.size >= 7) cache.delete(cache.keys().next().value!);
    cache.set(photo.id, task);
    return task;
  }
  function tick(now: number) {
    raf = 0;
    // The Index owns the canvas until the print has slid back to centre.
    if (!current || !field || document.hidden || held || shift) return;
    remainder += Math.max(0, Math.min(48, now - last)) * 0.15;
    const steps = Math.floor(remainder);
    remainder -= steps;
    last = now;
    const t = motion ? Math.max(0, Math.min(1, (now - motion.start) / motion.duration)) : 1;
    const v = motion && !reduced.matches ? ("step" in motion ? glide(t) : motion.blend?.flip ? smooth(t) : develop(t)) : 1;
    if (v === 1) motion = undefined;
    if (motion && "step" in motion) {
      const end = motion.returning ? 0 : -motion.step * current.b.w;
      drawRow(ctx!, motion.from, motion.returning ?? current, mix(motion.drag, end, v), motion.step);
    } else if (motion && !motion.blend) {
      // Comparing variants keeps the print in register. Each set of seams
      // dissolves with its own sheet, even when A and B have different counts.
      ctx!.drawImage(motion.from.sheet, 0, 0);
      seams(ctx!, motion.from.b);
      ctx!.globalAlpha = v;
      ctx!.drawImage(current.sheet, 0, 0);
      seams(ctx!, current.b);
      ctx!.globalAlpha = 1;
    } else {
      field.paint(current, back, steps, v, motion?.from, motion?.blend);
      if (field.active && !motion) wetSeams(ctx!, current.b, field.bend);
      else seams(ctx!, current.b, motion?.from.b, v);
    }
    if (field.active || motion) wake();
  }
  function wake() {
    if (!raf && !document.hidden && !held) {
      if (performance.now() - last > 100) last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }
  let indexSlide: ReturnType<typeof animate> | undefined;
  let shift = 0;
  function cancelIndexSlide() {
    indexSlide?.stop();
    shift = 0;
  }
  function positionIndex(dialog: HTMLDialogElement | null) {
    if (!current) return;
    const { b, sheet } = current;
    const { x, y, w, H, unit, line, east } = b;
    indexSlide?.stop();
    let target = 0;
    if (dialog) {
      dialog.style.setProperty("--frame-x", `${x / unit}px`);
      dialog.style.setProperty("--frame-y", `${y / unit}px`);
      dialog.style.setProperty("--frame-line", `${line / unit}px`);
      const width = dialog.querySelector("nav")!.getBoundingClientRect().width;
      target = Math.round(Math.min(w * 0.044, Math.max(0, width * unit - x) * 0.38));
      dialog.style.setProperty("--index-shift", `${target / unit}px`);
      motion = undefined;
      field?.reset();
      field?.paint(current, back, 0);
      seams(ctx!, b);
    }
    function place(value: number) {
      shift = Math.round(value);
      // Widen only the light between the two prints, never a photograph.
      const right = w - x, end = east ? w - east - line : w;
      ctx!.drawImage(sheet, 0, y, right, H, -shift, y, right, H);
      ctx!.drawImage(sheet, right, y, end - right, H, right - shift, y, end - right + shift, H);
      ctx!.fillStyle = "#040404";
      for (const at of b.split) {
        if (at < end) ctx!.fillRect(at - shift, y, line, H);
      }
    }
    if (target === shift || reduced.matches) {
      if (shift || target) place(target);
      if (!dialog) wake();
    } else {
      indexSlide = animate(shift, target, {
        duration: dialog ? 0.5 : 0.32, ease: glide, onUpdate: place,
        onComplete: () => { if (!dialog) wake(); },
      });
    }
  }
  function pause() {
    const dialog = document.querySelector<HTMLDialogElement>(".folio-index[open]");
    held = !!dialog;
    positionIndex(dialog);
  }
  const observer = new MutationObserver(pause);
  observer.observe(document.body, { attributes: true, attributeFilter: ["open"], subtree: true });
  function reset() {
    field?.reset();
    if (held || (shift && reduced.matches)) pause();
    else wake();
  }
  reduced.addEventListener("change", reset);
  document.addEventListener("visibilitychange", reset);
  async function show(next: Scene, transition?: Transition) {
    const version = ++serial;
    const { photo, previous, next: after, opposite, variant, mono } = next;
    if (!canvas.clientWidth || !canvas.clientHeight) return false;
    const b = bounds(photo, variant);
    const primary = await load(photo);
    if (version !== serial) return false;
    if (!primary.image && current && photo.id !== scene?.photo.id) {
      // A blocked canvas read is different from an unavailable original.
      const check = new Image();
      check.src = photo.src;
      try {
        await check.decode();
      } catch {
        return false;
      }
    }
    // A slow peripheral request must not hold the central print hostage.
    const sides: (Print | undefined)[] = [];
    const pending = Promise.all(
      [previous, after, opposite].map(async (p, i) => {
        if (p) sides[i] = await load(p);
      }),
    );
    let timeout: number | undefined;
    await Promise.race([
      pending,
      new Promise<void>((resolve) => {
        timeout = window.setTimeout(resolve, 240);
      }),
    ]);
    clearTimeout(timeout);
    if (version !== serial) return false;
    const [left, right, other] = sides;
    const plate = compose(b, primary, mono, left, right);
    leftVisible = !!left?.image;
    rightVisible = !!right?.image;
    const resized = canvas.width !== b.w || canvas.height !== b.h;
    if (!other?.image) back = undefined;
    else if (resized || scene?.variant !== variant || back?.print.photo.id !== other.photo.id) {
      back = compose(bounds(other.photo, variant), other, !mono);
    }
    if (resized || !field) {
      canvas.width = b.w;
      canvas.height = b.h;
      field?.dispose();
      field = water(ctx!, b);
    }
    motion = undefined;
    field.reset();
    if (current && !resized && !reduced.matches && primary.image) {
      const start = performance.now(),
        from = current;
      if (!transition) {
        if (scene?.variant !== variant || scene.photo.id !== photo.id) motion = { start, from, duration: 520 };
      } else if ("step" in transition) {
        const drag = transition.drag && dragPlate && dragDirection === transition.step ? dragOffset : 0;
        motion = {
          start,
          from,
          drag,
          step: transition.step,
          duration: 810 * (1 - Math.min(0.78, Math.abs(drag) / b.w)),
        };
      } else {
        const { flip, tone } = transition,
          x = transition.x * b.unit,
          y = transition.y * b.unit;
        const D = Math.hypot(Math.max(x, b.w - x), Math.max(y, b.h - y));
        motion = { start, from, duration: flip ? 1570 : 1040, blend: { x, y, D, flip, tone } };
      }
    }
    dragPlate = undefined;
    scene = next;
    current = plate;
    cancelIndexSlide();
    void pending.then(() => {
      if (version !== serial || !primary.image) return;
      if (sides[0]?.image !== left?.image || sides[1]?.image !== right?.image) {
        current = compose(b, primary, mono, sides[0], sides[1]);
        leftVisible = !!sides[0]?.image;
        rightVisible = !!sides[1]?.image;
        wake();
      }
      const late = sides[2];
      if (late?.image && !other) {
        back = compose(bounds(late.photo, variant), late, !mono);
        wake();
      }
    });
    canvas.style.visibility = primary.image ? "visible" : "hidden";
    layout(b);
    if (held) pause();
    else wake();
    return true;
  }
  let dragPlate: Plate | undefined,
    dragDirection = 0, dragOffset = 0;
  async function drag(dx: number, far?: Photo) {
    if (!current || !scene || reduced.matches || held) return;
    const dir = dx < 0 ? 1 : -1,
      p = dir === 1 ? scene.next : scene.previous;
    if (!p) return;
    const version = serial,
      source = current;
    dragOffset = dx * source.b.unit;
    const print = await load(p);
    if (serial !== version || !print.image || held || dragOffset !== dx * source.b.unit) return;
    if (shift) cancelIndexSlide();
    if (!dragPlate || dragDirection !== dir) {
      dragPlate = compose(bounds(p, scene.variant), print, scene.mono);
      dragDirection = dir;
      if (far && dragPlate.b.peek) {
        const pending = dragPlate;
        void load(far).then((side) => {
          if (!side.image || pending !== dragPlate || version !== serial || held) return;
          if (dir < 0) pending.leftPrint = side;
          else pending.rightPrint = side;
          drawRow(ctx!, source, dragPlate, dragOffset, dir);
        });
      }
    }
    motion = undefined;
    cancelAnimationFrame(raf);
    raf = 0;
    drawRow(ctx!, source, dragPlate, dragOffset, dir);
  }
  function settle() {
    ++serial;
    motion = dragPlate && current && !reduced.matches
      ? { start: performance.now(), from: current, returning: dragPlate, step: dragDirection, drag: dragOffset, duration: 360 }
      : undefined;
    dragPlate = undefined;
    wake();
  }
  return {
    show,
    exposed(direction: -1 | 1) {
      return canvas.style.visibility === "visible" && (direction === -1 ? leftVisible : rightVisible);
    },
    drag,
    settle,
    sample(x: number, y: number) {
      return current && scene && canvas.style.visibility === "visible"
        ? sample(current.data, x, y, current.b.unit, scene.mono)
        : undefined;
    },
    lift() { field?.lift(); },
    ripple(x: number, y: number, time?: number) {
      if (!reduced.matches && field && !motion && !held && !dragPlate) {
        if (time === undefined) field.ripple(x, y);
        else field.trace(x, y, time);
        wake();
      }
    },
    dispose() {
      ++serial;
      indexSlide?.stop();
      cancelAnimationFrame(raf);
      field?.dispose();
      observer.disconnect();
      cache.clear();
      document.removeEventListener("visibilitychange", reset);
      reduced.removeEventListener("change", reset);
    },
  };
}
