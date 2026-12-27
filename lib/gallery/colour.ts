import type { PublicPhotograph as Photo } from "../supabase-public";
import { clamp } from "./layout";
const lin = Array.from({ length: 256 }, (_, c) => (c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4));
function lab([r, g, b]: number[]) {
  r = lin[Math.round(r)];
  g = lin[Math.round(g)];
  b = lin[Math.round(b)];
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b),
    m = Math.cbrt(0.2119035 * r + 0.68069955 * g + 0.10739696 * b),
    s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.6299787 * b);
  return [
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.97799849 * l - 2.42859221 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s,
  ];
}
export function describe(rgb: number[], bw = false) {
  const [l, a, c] = lab(rgb),
    ch = Math.hypot(a, c),
    h = ((Math.atan2(c, a) * 180) / Math.PI + 360) % 360;
  const name =
    bw || ch < 0.024
      ? l > 0.9
        ? "Pearl"
        : l > 0.68
          ? "Silver"
          : l > 0.48
            ? "Stone"
            : l > 0.27
              ? "Charcoal"
              : "Ink"
      : h < 11 || h > 342
        ? l < 0.52
          ? "Claret"
          : "Rose"
        : h < 35
          ? l > 0.74
            ? "Coral"
            : l < 0.31
              ? "Claret"
              : "Crimson"
          : h < 67
            ? l < 0.49
              ? "Umber"
              : l > 0.82
                ? "Apricot"
                : "Ember"
            : h < 102
              ? l > 0.91
                ? "Honey"
                : "Amber"
              : h < 142
                ? "Olive"
                : h < 173
                  ? "Green"
                  : h < 228
                    ? "Teal"
                    : h < 268
                      ? "Blue"
                      : h < 311
                        ? "Indigo"
                        : "Violet";
  const chord = bw || ch < 0.024 ? Math.min(6, Math.floor(l * 7)) : hueChord(h, l);
  return { rgb, l, a, c, ch, h, name, chord };
}

// OKLCH hue puts sRGB red near 29°, yellow near 110° and blue near 264°.
function hueChord(h: number, lightness: number) {
  if (h < 38 || h >= 326) return 5; // Am7, red and pink
  if (h < 67) return 3; // Fmaj7, orange
  if (h < 107) return lightness < .83 ? 0 : 4; // Cmaj7 or G7, warm or light gold
  if (h < 138) return 1; // Dm7, yellow-green
  if (h < 218) return 2; // Em7, green through teal
  return 6; // Bø7, blue through violet
}

export type Tone = ReturnType<typeof describe>;
export function palette(photo: Photo, mono = false) {
  const swatches = photo.palette.length ? photo.palette : [{ hex: photo.backgroundHex || "#382c29", weight: 1 }];
  return swatches.map(({ hex, weight }) => ({
    ...describe([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), mono),
    wt: clamp(weight, 0.001, 1),
  }));
}
export function matcher(photos: Photo[], mono: boolean) {
  const choices = photos.map((photo) => ({ photo, bin: palette(photo, mono) }));
  const series = new Map(photos.map((photo) => [photo.id, photo.title?.trim()]));
  return (f: Tone, id: string, trail: string[]) => {
    let best: { photo: Photo; colour: string } | undefined,
      score = -Infinity;
    for (const { photo, bin } of choices) {
      if (photo.id === id || (!photo.palette.length && !photo.backgroundHex)) continue;
      let closest = Infinity, colour = "";
      let mass = 0,
        near = 0;
      for (const b of bin) {
        const dl = (f.l - b.l) * (mono ? 1 : f.ch < 0.039 ? 0.95 : 0.59);
        const d2 = dl * dl + ((f.a - b.a) * 1.53) ** 2 + ((f.c - b.c) * 1.53) ** 2;
        if (d2 < closest) {
          closest = d2;
          colour = b.name;
        }
        // Seven swatches represent much broader clusters than a pixel histogram.
        const contribution = 1 / (1 + d2 / (mono ? 0.011 : 0.014));
        mass += b.wt * contribution ** 2;
        near = Math.max(near, contribution * Math.min(1, b.wt * 85));
      }
      let value = Math.sqrt(mass) + near * 0.14;
      // Prefer crossing series on a colour jump; row navigation already stays local.
      if (series.get(id) && series.get(photo.id) === series.get(id)) value *= 0.7;
      if (!mono && f.ch > 0.06 && bin.some((b) => b.ch > 0.075)) value *= 1.13;
      const distance = trail.length - 1 - trail.lastIndexOf(photo.id);
      if (distance < trail.length && distance < 5) value *= [0.025, 0.18, 0.45, 0.65, 0.8][distance];
      if (value > score) {
        score = value;
        best = { photo, colour };
      }
    }
    return best;
  };
}
export function sample(source: ImageData | CanvasRenderingContext2D, x: number, y: number, unit: number, mono: boolean) {
  const r = Math.max(1, Math.round(3 * unit));
  let u = Math.round(x * unit), v = Math.round(y * unit);
  if ("getImageData" in source) {
    u = clamp(u, 0, source.canvas.width - 1);
    v = clamp(v, 0, source.canvas.height - 1);
    const left = Math.max(0, u - r), top = Math.max(0, v - r);
    const right = Math.min(source.canvas.width, u + r + 1), bottom = Math.min(source.canvas.height, v + r + 1);
    source = source.getImageData(left, top, right - left, bottom - top);
    u -= left;
    v -= top;
  }
  const { width: w, height: h, data: buf } = source;
  let red = 0,
    green = 0,
    blue = 0,
    total = 0;
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      const p = (clamp(v + j, 0, h - 1) * w + clamp(u + i, 0, w - 1)) * 4,
        k = 1 / (1 + (i * i + j * j) / (r * r * 0.54));
      red += k * buf[p];
      green += k * buf[p + 1];
      blue += k * buf[p + 2];
      total += k;
    }
  return describe([red / total, green / total, blue / total].map(Math.round), mono);
}
