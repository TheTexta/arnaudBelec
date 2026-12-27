import { apertures, exposure, surface, type Frame } from "./layout";
export function signature(b: Frame) {
  const { compact, w, h } = b;
  function makeSignature() {
    const test = surface(4, 4).getContext("2d")!,
      name = "Arnaud Belec",
      two = compact;
    const font = (n: number) => "400 " + n + 'px "La Belle Aurore"';
    test.font = font(120);
    const phrases = two ? ["Arnaud", "Belec"] : [name];
    const n = Math.min(
      ((two ? 0.903 : 0.88) * w * 120) / Math.max(...phrases.map((s) => test.measureText(s).width)),
      h * (two ? 0.177 : 0.367),
    );
    const S = 1.55,
      N = n * S;
    test.font = font(N);
    const m = phrases.map((s) => test.measureText(s));
    const bw = Math.ceil(Math.max(...m.map((k) => k.width)) + N * 0.56),
      bh = Math.ceil(N * (two ? 2.68 : 1.62));
    const paper = surface(bw, bh),
      p = paper.getContext("2d")!;
    p.font = font(N);
    p.textBaseline = "alphabetic";
    p.textAlign = "center";
    p.shadowColor = "#ffc7898c";
    p.shadowBlur = 0.071 * N;
    p.fillStyle = "#fff6dc";
    phrases.forEach((s, i) => {
      let y = bh / 2 + (m[i].actualBoundingBoxAscent - m[i].actualBoundingBoxDescent) * 0.5;
      let x = bw / 2;
      if (two) {
        y += (i ? 1 : -1) * N * 0.494;
        x += (i ? 1 : -1) * N * 0.11;
      }
      p.fillText(s, x, y);
    });
    return { paper, W: bw / S, H: bh / S, n };
  }

  const ink = makeSignature(),
    layer = surface(w, h),
    c = layer.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.translate(w * 0.5, h * (compact ? 0.493 : 0.506));
  c.rotate(compact ? -0.072 : -0.066);
  c.drawImage(ink.paper, -ink.W / 2, -ink.H / 2, ink.W, ink.H);
  const panes = apertures(b, ink.n);
  return (ctx: CanvasRenderingContext2D, time: number, plate?: HTMLCanvasElement) => {
    ctx.fillStyle = "#000";
    const revealing = time > 2300 && plate;
    // Composite the dividers and covers together before the browser scales the canvas.
    if (revealing) ctx.drawImage(plate, 0, 0);
    else ctx.fillRect(0, 0, w, h);
    for (const pane of panes) {
      const { dx, dy, slideX, slideY } = pane;
      const { offset, dark, ink, remaining } = exposure(time, pane);
      if (!remaining && !ink) continue;
      const x = Math.round(pane.x), y = Math.round(pane.y);
      const width = Math.round(pane.x + pane.width) - x;
      const height = Math.round(pane.y + pane.height) - y;
      if (revealing) {
        // Cover even the partial pixels where a photograph meets a divider.
        const left = Math.floor(pane.x), top = Math.floor(pane.y);
        ctx.fillRect(left, top, Math.ceil(pane.x + pane.width) - left, Math.ceil(pane.y + pane.height) - top);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width, height);
      ctx.clip();
      if (revealing) {
        ctx.globalAlpha = 1 - dark;
        ctx.drawImage(plate, x, y, width, height,
          x + Math.round(slideX * remaining), y + Math.round(slideY * remaining), width, height);
      }
      if (ink) {
        ctx.globalAlpha = ink;
        ctx.drawImage(layer, dx * offset, dy * offset);
      }
      ctx.restore();
    }
  };
}
