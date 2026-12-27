import type { Plate } from "./light";
import { mix, surface, type Frame } from "./layout";
import { photoPlan, progress } from "./motion";

function tiles(b: Frame) {
  const height = b.y - b.line;
  return [
    { x: 0, y: 0, width: b.w, height },
    ...b.mid,
    { x: 0, y: b.h - height, width: b.w, height },
  ];
}

// Fit the destination to the old windows. Colour's two extra windows grow
// from the edges; on the way back each pair shares one neighbouring print.
function startingTiles(from: Frame, to: Frame) {
  if (from.mid.length === to.mid.length) return tiles(from);
  const start = tiles(from);
  if (to.mid.length === 3) {
    const side = { ...from.mid[0], width: from.x - from.line };
    return [start[0], side, from.mid[2], { ...side, x: from.w - side.width }, start.at(-1)!];
  }
  const edge = { ...from.mid[0], width: 0 };
  return [start[0], edge, ...from.mid, { ...edge, x: from.w }, start.at(-1)!];
}

type Sheet = Pick<Plate, "b" | "sheet">;
export type Fade = { from: HTMLCanvasElement; start: number; duration: number; opacity: number };

export function resizeSheet(ctx: CanvasRenderingContext2D, from: Frame, to: Sheet, shift: number, dark: string, fade?: Fade) {
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, to.b.w, to.b.h);
  const before = startingTiles(from, to.b);
  tiles(to.b).forEach((pane, i) => {
    const start = before[i];
    const width = mix(start.width, pane.width, shift), height = mix(start.height, pane.height, shift);
    if (width <= 0 || height <= 0) return;
    const zoom = Math.max(width / pane.width, height / pane.height);
    const sw = width / zoom, sh = height / zoom;
    const sx = pane.x + (pane.width - sw) / 2, sy = pane.y + (pane.height - sh) / 2;
    const x = mix(start.x, pane.x, shift), y = mix(start.y, pane.y, shift);
    ctx.drawImage(to.sheet, sx, sy, sw, sh, x, y, width, height);
    if (fade) {
      ctx.globalAlpha = fade.opacity;
      ctx.drawImage(fade.from, sx, sy, sw, sh, x, y, width, height);
      ctx.globalAlpha = 1;
    }
  });
}

export function photoSlide(from: Sheet, to: Plate, dark: string, origin?: { x: number; y: number }) {
  const { b } = from;
  const plan = photoPlan(b, origin);
  function fit(target: Sheet) {
    const canvas = surface(b.w, b.h);
    resizeSheet(canvas.getContext("2d")!, b, target, 0, dark);
    return canvas;
  }
  let incoming = fit(to), previous: HTMLCanvasElement | undefined;
  return (ctx: CanvasRenderingContext2D, elapsed: number, current = to, fade?: Fade) => {
    if (current !== to) {
      if (fade && current.print !== to.print) {
        previous = fade.from === to.sheet ? incoming : fit({ b: to.b, sheet: fade.from });
      }
      to = current;
      incoming = fit(to);
    }
    if (!fade) previous = undefined;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, b.w, b.h);
    b.cells.forEach(({ x, y, width, height }, i) => {
      const { dx, dy, delay, travel } = plan[i];
      const t = progress((elapsed - delay) / travel);
      const ox = Math.round(dx * width * t), oy = Math.round(dy * height * t);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width, height);
      ctx.clip();
      if (t < 1) ctx.drawImage(from.sheet, x, y, width, height, x - ox, y - oy, width, height);
      if (t > 0) {
        const tx = x + dx * width - ox, ty = y + dy * height - oy;
        ctx.drawImage(incoming, x, y, width, height, tx, ty, width, height);
        if (fade && previous) {
          ctx.globalAlpha = fade.opacity;
          ctx.drawImage(previous, x, y, width, height, tx, ty, width, height);
        }
      }
      ctx.restore();
    });
  };
}
