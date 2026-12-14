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
  const chord =
    bw || ch < 0.024
      ? Math.min(6, Math.floor(l * 7))
      : h < 11 || h > 342
        ? 5
        : h < 35
          ? 3
          : h < 67
            ? l < 0.49
              ? 0
              : 4
            : h < 102
              ? 1
              : h < 180
                ? 2
                : h < 294
                  ? 6
                  : 5;
  return { rgb, l, a, c, ch, h, name, chord };
}

export type Tone = ReturnType<typeof describe>;
export function palette(photo: Photo) {
  const swatches = photo.palette.length ? photo.palette : [{ hex: photo.backgroundHex || "#382c29", weight: 1 }];
  return swatches.map(({ hex, weight }) => ({
    ...describe([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))),
    wt: clamp(weight, 0.001, 1),
  }));
}
export function matcher(photos: Photo[], mono: boolean) {
  const choices = photos.map((photo) => ({ photo, bin: palette(photo) }));
  const series = new Map(photos.map((photo) => [photo.id, photo.title?.trim()]));
  return (f: Tone, id: string, trail: string[]) => {
    let best: Photo | undefined,
      score = -Infinity;
    for (const { photo, bin } of choices) {
      if (photo.id === id || (!photo.palette.length && !photo.backgroundHex)) continue;
      let mass = 0,
        near = 0;
      for (const b of bin) {
        const dl = (f.l - b.l) * (mono ? 1 : f.ch < 0.039 ? 0.95 : 0.59);
        const d2 = dl * dl + ((f.a - b.a) * 1.53) ** 2 + ((f.c - b.c) * 1.53) ** 2;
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
        best = photo;
      }
    }
    return best;
  };
}
export function sample(data: ImageData, x: number, y: number, unit: number, mono: boolean) {
  const { width: w, height: h, data: buf } = data;
  const u = Math.round(x * unit),
    v = Math.round(y * unit),
    r = Math.max(1, Math.round(3 * unit));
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
