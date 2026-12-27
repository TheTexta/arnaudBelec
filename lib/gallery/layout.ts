export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const smooth = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
export const mix = (a: number, b: number, v: number) => a + (b - a) * v;
export function surface(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
export function framing(width: number, height: number, aspect: number, hybrid: boolean, dpr = 1, sheet = false) {
  const compact = (width <= 740 && height >= 520) || width / height <= 0.8;
  const unit = Math.min(dpr, 2, Math.sqrt(1590000 / (width * height)));
  const w = Math.round(width * unit),
    h = Math.round(height * unit);
  // The fit is calculated in CSS pixels before the canvas resolution cap.
  const line = 4 * unit;
  const barPx = (compact ? clamp(0.10545 * height, 60, 124) : clamp(0.13 * height, 48, 164)) * unit;
  const strip = sheet ? Math.round(Math.min(height * 0.18, compact ? 80 : width / 15 + 1.6) * unit) : 0;
  const available = Math.max(1, h - 2 * (barPx + line) - strip);
  const fit = Math.min(available * aspect, w * (compact ? 11 / 13 : 0.688));
  const x = Math.round((w - fit) / 2),
    y = Math.round((h - strip - fit / aspect) / 2);
  const W = Math.max(1, w - 2 * x),
    H = Math.max(1, h - 2 * y - strip);
  const peek = compact || !hybrid ? 0 : Math.round(x * 0.43);
  const east = compact || !hybrid ? 0 : Math.round(x * 0.52);
  const wide = compact ? w / 2.62 : Math.max(w / 3.88, Math.min(H * 0.74, w * 0.414));
  const split = peek ? [peek, x - line, w - x, w - east - line] : [x - line, w - x];
  let left = 0;
  const mid = [...split, w].map((right, i) => {
    const cell = { x: left, y, width: right - left, height: H, i, row: 0 };
    left = right + line;
    return cell;
  });
  const strips = [-0.17, -0.886].map((shift, j) => {
    const off = shift * wide,
      cells = [];
    for (let i = 0; off + i * wide < w; i++) {
      const start = Math.round(off + i * wide),
        end = Math.round(off + (i + 1) * wide);
      const x = Math.max(0, start),
        width = Math.min(w, end) - x;
      if (width > 0)
        cells.push({ x, width, y: j ? h - y + line : 0, height: y - line, start, end, i, row: j ? 1 : -1 });
    }
    return cells;
  });
  return {
    w,
    h,
    unit,
    barPx,
    strip,
    compact,
    hybrid,
    x,
    y,
    W,
    H,
    peek,
    east,
    line,
    split,
    mid,
    strips,
    cells: [...strips[0], ...mid, ...strips[1]],
  };
}
export type Frame = ReturnType<typeof framing>;

// Colour has a band of light between prints. In the B&W triptych
// the neighbouring print goes straight into the centre.
export function rowBounds(left: Frame, right: Frame, progress: number, mono = false) {
  const { w, h, line } = left;
  const y = Math.round(mix(left.y, right.y, progress));
  const strip = Math.round(mix(left.strip, right.strip, progress));
  const from = [-line, ...left.split, w, w];
  const to = [-line, -line, ...right.split, w];
  if (!mono) {
    from.push(w);
    to.unshift(-line);
  }
  const edges = from.map((at, i) => Math.round(mix(at, to[i], progress)));
  return edges.slice(1).map((end, i) => {
    const x = edges[i] + line;
    return { x, y, width: Math.max(0, end - x), height: h - 2 * y - strip };
  });
}

export function seamStrength(b: Frame, x: number) {
  const distance = Math.max(0, Math.abs(x - b.w / 2) - b.W / 2 - b.line / 2);
  return smooth(distance / Math.max(1, b.x - Math.max(b.peek, b.east) - b.line));
}
export function apertures({ mid, compact, cells, w, h }: Frame, n: number) {
  const main =
    mid.length === 5
      ? [
          [-0.007, 0.169, 0.062, 1.384],
          [0.003, -0.139, 0.29, 1.33],
          [0, 0.07, 0.115, 1.072],
          [0.004, -0.16, 0.214, 1.22],
          [0.008, 0.109, 0.015, 1.477],
        ]
      : compact
        ? [
            [-0.035, -0.096, 0.065, 1.25],
            [-0.017, 0.124, 0.185, 1.3],
            [0.038, -0.079, 0.24, 1.316],
          ]
        : [
            [-0.01, 0.166, 0.018, 1.29],
            [0.005, -0.132, 0.18, 1.35],
            [-0.002, 0.106, 0.304, 1.306],
          ];
  return cells.map((cell) => {
    const { width, height, row, i } = cell;
    const centre = !row && i === Math.floor(mid.length / 2);
    // Travel in each aperture's own coordinates so even a very narrow
    // edge exposure crosses its frame. The print leads the two outer rows.
    const phase = (i * 5 + (row === 1 ? 3 : 0)) % 7;
    const [slideX, slideY] = row
      ? [[0, 1], [1, 0], [0, 1], [-1, 0], [0, -1], [-1, 0], [1, 0]][phase]
      : centre ? [0, 1] : [[-1, 0], [0, -1], [1, 0], [0, -1], [1, 0]][i];
    let [dx, dy, delay, travel] = main[i] ?? [];
    dx *= w;
    dy *= h;
    if (row) {
      dx = [-0.014, 0.017, -0.003, 0.022, -0.023, 0.008, 0.013][phase] * w;
      dy = row * (h / 2 - height * (compact ? 0.46 : 0.68) + n * (compact ? 0.432 : 0.19) * Math.sin(i * 3.16 + row));
      delay = 0.04 + phase * 0.026;
      travel = 1.26 + phase * 0.052;
    }
    return {
      ...cell,
      dx,
      dy,
      delay,
      travel,
      slideX: slideX * width,
      slideY: slideY * height * (row || 1),
      develop: centre ? 2.3 : row ? 2.41 + phase * 0.038 + row * 0.018 : 2.36 + phase * 0.036,
      duration: centre ? 1.08 : 0.79 + (phase % 3) * 0.05,
    };
  });
}
export function exposure(time: number, pane: ReturnType<typeof apertures>[number]) {
  const t = time / 1000,
    u = clamp((t - pane.delay) / pane.travel);
  const offset = 1 - u * u * u * (10 + u * (-15 + 6 * u));
  const slide = clamp((t - pane.develop) / pane.duration);
  return {
    offset,
    remaining: (1 - slide) ** 3 * (1 + 3 * slide),
    dark: 1 - smooth(slide * 1.85),
    ink: (1 - smooth((t - 2.07) / 0.6)) * (pane.row ? 1 - 0.715 * offset : 1),
  };
}
