import { clamp, smooth, mix, surface, type Frame } from "./layout";
import { palette, type Tone } from "./colour";
import type { PublicPhotograph as Photo } from "../supabase-public";
// A pyramid of increasingly diffuse edge samples carries the horizon into the light.
function seed(k: number) {
  let n = (k * 17894 + 74577) >>> 0;
  return () => {
    n = (1664525 * n + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
const lut = Float32Array.from({ length: 1025 }, (_, i) => Math.exp(-i * 0.009765625));
const bell = (x: number) => lut[Math.min(1024, (x * x * 102.4) | 0)];
function stretched(image: HTMLImageElement, b: Frame, id: number, main: Tone, mono: boolean) {
  const { w, h, compact } = b;
  const base = surface(260, 260),
    bc = base.getContext("2d", { willReadFrequently: true })!;
  const scales = [224, 84, 33, 13, 5].map((n) => {
    bc.imageSmoothingQuality = "high";
    bc.drawImage(image, 0, 0, n, n);
    return { data: bc.getImageData(0, 0, n, n).data, n };
  });
  const sw = Math.round((w * 348) / Math.max(w, h)),
    sh = Math.round((h * 348) / Math.max(w, h)),
    out = surface(sw, sh),
    g = out.getContext("2d")!,
    p = g.createImageData(sw, sh);
  const random = seed(id),
    seed0 = random() * 7,
    side = random() > 0.5 ? 1 : -1;
  const ay = 0.31 + random() * 0.52,
    by = random() * 0.72 + 0.11;
  const paint = [0, 0, 0];
  function level(k: number, x: number, y: number, amp: number) {
    const m = scales[k],
      n = m.n;
    const u = clamp(x * n - 0.5, 0, n - 1.01),
      v = clamp(y * n - 0.5, 0, n - 1.01);
    const i = u | 0,
      j = v | 0,
      fx = u - i,
      fy = v - j,
      a = m.data,
      e = 4 * (j * n + i),
      r = e + n * 4;
    for (let c = 0; c < 3; c++)
      paint[c] += amp * mix(mix(a[e + c], a[e + c + 4], fx), mix(a[r + c], a[r + c + 4], fx), fy);
  }
  const [tr, tg, tb] = main.rgb,
    mean = (tr + tg + tb) / 3;
  let hot = [tr, tg, tb];
  hot = hot.map((n) => Math.max(0, mean + 1.7 * (n - mean)));
  const m = Math.max(...hot);
  hot = hot.map((n, i) => mix(n / (m || 1), [1, 0.2, 0.06][i], 0.31));
  for (let j = 0; j < sh; j++) {
    const Y = (j + 0.5) / sh,
      yy = (Y * h - b.y) / b.H;
    for (let i = 0; i < sw; i++) {
      const X = (i + 0.5) / sw,
        xx = (X * w - b.x) / b.W,
        t = (j * sw + i) * 4;
      const dir = X > 0.5 ? 1 : -1;
      const dx = (Math.max(0, Math.abs(X - 0.5) - (b.W / w) * 0.5) * w) / h,
        dy = Math.max(0, Math.abs(Y - 0.5) - (b.H / h) * 0.5);
      const sx = dx / (b.x / h),
        sy = dy / (b.y / h),
        outside = Math.hypot(sx, sy),
        dist = Math.hypot(dx, dy);
      const edge = clamp((Math.abs(X - 0.5) * w - b.W / 2) / h, -0.5, 0.8);
      let nx = clamp(xx, 0.006, 0.994),
        ny = clamp(yy, 0.006, 0.994);
      const skew =
        dx *
        (0.116 * Math.sin(6.8 * Y + seed0 + dx * 3.8 + dir * 1.9) +
          0.046 * Math.sin(13 * Y - 4 * dx + dir) +
          0.043 * dir);
      if (dx > 0) nx = (dir < 0 ? 0 : 1) - dir * (0.009 + 0.22 * dx + 0.023 * Math.sin(10 * dx + 8 * Y));
      if (dy > 0) ny = (Y > 0.5 ? 1 : 0) - (Y > 0.5 ? 1 : -1) * (0.014 + dy * 0.38);
      ny += skew + dist * 0.019 * Math.sin(27 * Y + seed0 + dx * 4);
      nx += dist * 0.041 * Math.sin(9 * Y + X * 4 + seed0) + dy * 0.22 * Math.sin(X * 12 + dy * 7);
      const blur = clamp(0.55 + 3.3 * Math.pow(Math.min(1, outside), 0.72), 0.1, 3.99),
        lo = Math.floor(blur);
      paint.fill(0);
      level(lo, nx, ny, 1 - blur + lo);
      level(lo + 1, nx, ny, blur - lo);
      const avg = 0.26 * paint[0] + 0.65 * paint[1] + 0.09 * paint[2];
      const fall = 1 - 0.43 * smooth(outside * 0.9);
      const drk =
        (1 - 0.46 * smooth((Math.abs(Y - 0.5) - 0.29) / 0.21)) * (1 - 0.5 * smooth((Math.abs(X - 0.5) - 0.31) / 0.19));
      const leakY = dir === side ? ay : by,
        strong = dir === side ? 1 : 0.62;
      const spread = compact ? 0.7 : 1;
      const leakdx = edge - (compact ? 0.045 : dir === side ? 0.083 : 0.041) * spread;
      const curve = leakdx + spread * (0.056 * Math.sin(4.85 * Y + seed0 * 2 + dir) + 0.025 * Math.sin(8 * Y + seed0));
      let light =
        bell((Y - leakY) / 0.29) * (0.64 * bell(curve / (0.175 * spread)) + 0.38 * bell(curve / (0.055 * spread)));
      const burn = bell((Y - leakY) / 0.245) * bell((curve - 0.02 * Math.sin(7 * Y + dir)) / (0.094 * spread));
      const halation = bell((edge - 0.004) / 0.033) * (0.2 + 0.8 * bell((Y - leakY) / 0.26));
      const bleach = bell((Y - leakY) / 0.185) * bell(curve / (0.031 * spread));
      const shoulder = curve + (0.014 + Math.sin(Y * 7 + seed0) * 0.005) * spread;
      let beam =
        bell((Y - leakY) / 0.29) * bell(shoulder / (0.011 * spread)) * 0.44 +
        bell((Y - leakY) / 0.21) * bell(shoulder / (0.0038 * spread)) * 0.39;
      let ember = bell((Y - leakY) / 0.3) * bell((curve + 0.041) / (0.069 * spread));
      const fringe = bell((edge - 0.012) / 0.07) * (0.26 + bell((Y - leakY - 0.012) / 0.2));
      if (compact) {
        beam *= 0.75;
        ember *= 0.67;
        const lane = dy - 0.127 - 0.07 * Math.sin(X * 4 + seed0);
        const f = bell((X - (Y > 0.5 ? 0.28 : 0.76)) / 0.34);
        if (dy > 0) {
          light += 0.5 * f * bell(lane / 0.078);
          beam += f * bell(lane / 0.011) * 0.22;
          ember += f * bell((lane + 0.03) / 0.08);
        }
      }
      const strength = clamp(1.22 - avg * 0.001, 0.76, 1.2) * strong;
      const strip =
        bell((ny - 0.27 - 0.22 * Math.sin(seed0 + dir)) / 0.055) * 0.19 +
        bell((ny - 0.62 - 0.24 * Math.sin(seed0 * 2 + dir)) / 0.124) * 0.2;
      const streak = strip * (0.4 + 0.6 * clamp(outside * 1.4));

      for (let c = 0; c < 3; c++) {
        const value = avg + 1.53 * (paint[c] - avg);
        let n = Math.max(0, ((value - 34) * 1.126 + 9) * fall * (1 - 0.25 * smooth(outside * 2)));
        let source =
          (light * (107 * hot[c] + [115, 18, 10][c]) +
            burn * [175, 41, 11][c] +
            halation * (0.46 + avg / 300) * [124, 55, 19][c] +
            bleach * [200, 136, 65][c]) *
          strength;
        let tint = streak * (hot[c] + 0.15) * 95;
        if (mono) {
          n = Math.max(0, (avg - 26) * 1.09) * fall;
          source = (light * 84 + halation * 63 + burn * 68 + bleach * 63) * strong;
          tint = streak * 65;
        }
        if (!mono) {
          source *= 0.78;
          source += strength * (beam * [288, 151, 45][c] + ember * [143, 14, 1][c] + fringe * [111, 21, 4][c]);
          n *= 1 - strength * ember * [0.02, 0.47, 0.48][c];
        }
        const leak = source + tint;
        n += mono ? 7 : [17, 8, 8][c];
        n = (255 - (255 - Math.min(n, 250)) * Math.exp(-leak / 181) + bleach * strong * 32) * drk;
        p.data[t + c] = n;
      }
      p.data[t + 3] = 255;
    }
  }
  g.putImageData(p, 0, 0);
  return out;
}
function ramp(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  W: number,
  H: number,
  stops: string[],
  dx = 0,
  dy = 1,
  opacity = 1,
) {
  const x0 = x + W * (dx < 0 ? 1 : 0),
    y0 = y + H * (dy < 0 ? 1 : 0);
  const g = c.createLinearGradient(x0, y0, x0 + W * dx, y0 + H * dy);
  stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), v));
  c.globalAlpha = opacity;
  c.fillStyle = g;
  c.fillRect(x, y, W, H);
  c.globalAlpha = 1;
}

function dyes(p: Photo, mono: boolean) {
  const bin = palette(p),
    tone = bin.reduce((a, b) =>
      (b.ch + 0.013) ** 1.75 * Math.sqrt(b.wt) > (a.ch + 0.013) ** 1.75 * Math.sqrt(a.wt) ? b : a,
    );
  const sorted = bin.toSorted((a, b) => a.l - b.l);
  const others = bin.filter((c) => c !== tone).sort((a, b) => b.ch - a.ch);
  const ink = (c: Tone, gain: number, saturation: number, lift = 0) => {
    const mid = 0.26 * c.rgb[0] + 0.64 * c.rgb[1] + 0.1 * c.rgb[2];
    return `rgb(${c.rgb.map((v) => clamp(Math.round((mid + (v - mid) * saturation) * gain + lift), 0, 255)).join(",")})`;
  };
  const second = others[0] ?? tone,
    third = others[1] ?? second;
  return {
    tone,
    inks: mono
      ? ["#0d0e0e", "#aaa9a5", "#efeeeb", "#999b9d", "#d4d3cf", "#333333", "#5d5a5b", "#151515"]
      : [
          ink(sorted[0], 0.78, 1.3, 9),
          ink(tone, 1.24, 1.65),
          ink(sorted[sorted.length - 1], 1, 1.4, 7),
          ink(second, 1.08, 1.54),
          ink(third, 1.1, 1.46),
          ink(tone, 0.47, 1.52, 4),
          ink(second, 0.47, 1.65, 6),
          ink(third, 0.5, 1.75, 8),
        ],
  };
}
export type Print = { photo: Photo; image?: HTMLImageElement };
// Project the original into the window at every size, never enlarge a
// cropped side preview from the flattened sheet.
export function drawPrint(c: CanvasRenderingContext2D, image: HTMLImageElement,
  x: number, y: number, width: number, height: number) {
  const iw = image.naturalWidth, ih = image.naturalHeight;
  const scale = Math.max(width / iw, height / ih);
  const sw = width / scale, sh = height / scale;
  c.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, width, height);
}

export function compose(b: Frame, print: Print, mono: boolean, leftPrint?: Print, rightPrint?: Print) {
  const { x, y, W, H, w, h, hybrid, compact, barPx } = b;
  const sheet = surface(w, h),
    c = sheet.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingQuality = "high";
  const { photo, image } = print;
  const id = Array.from(photo.id).reduce((s, v) => (31 * s + v.charCodeAt(0)) >>> 0, 0);
  const {
    tone,
    inks: [bk, hot, lt, mid, accent, wine, tea, earth],
  } = dyes(photo, mono);
  const left = [wine, hot, lt],
    right = [lt, mid, bk];
  ramp(c, 0, y, x, H, left, 0.24, 0.94);
  ramp(c, w - x, y, x, H, right, -0.45, 0.96);
  ramp(c, 0, y, x, H, [bk, "transparent"], 0.87, 0.27, 0.42);
  ramp(c, w - x, y, x, H, [wine, "transparent"], 0.88, -0.52, 0.49);
  // The neighbouring row is visible as a narrow band of its own colour on the outside.
  if (!compact && !hybrid) {
    const strip = Math.round(Math.min(w * 0.019, x * 0.09)),
      lp = dyes(leftPrint?.photo ?? photo, mono).inks,
      rp = dyes(rightPrint?.photo ?? photo, mono).inks;
    ramp(c, 0, y, strip, H, [lp[3], lp[6], lp[4]], 0.08, 1);
    ramp(c, w - strip, y, strip, H, [rp[6], rp[1], rp[4]], 0.13, 1);
  }
  const rows = [
    [
      [tea, earth],
      [wine, bk],
      [earth, hot],
      [accent, lt],
      [wine, tea],
    ],
    [
      [earth, bk],
      [tea, mid],
      [bk, wine],
      [wine, hot],
      [tea, earth],
    ],
  ];
  for (let j = 0; j < 2; j++) {
    const Y = j ? h - y : 0;
    for (const cell of b.strips[j]) {
      const { start, end, i } = cell,
        colors = rows[j][(i + id) % rows[j].length];
      ramp(c, start, Y, end - start, y, colors, (j ? 1 : -1) * 0.72, (i % 2 ? 1 : -1) * 0.87);
    }
    ramp(c, 0, Y, w, y, ["rgba(5,2,3," + (j ? 0.56 : 0.53) + ")", "rgba(5,2,3,.06)"], 0, j ? -1 : 1);
  }
  if (hybrid && image) {
    const blur = stretched(image, b, id, tone, mono);
    c.save();
    c.beginPath();
    c.rect(0, y, w, H);
    c.clip();
    c.globalAlpha = 0.97;
    c.drawImage(blur, 0, 0, w, h);
    c.restore();
    for (let j = 0; j < 2; j++) {
      const Y = j ? h - y : 0;
      c.save();
      c.beginPath();
      c.rect(0, Y, w, y);
      c.clip();
      c.globalAlpha = compact ? 0.72 : 0.49;
      c.drawImage(blur, 0, 0, w, h);
      c.globalCompositeOperation = "screen";
      c.globalAlpha = 0.26;
      c.drawImage(blur, 0, 0, w, h);
      c.restore();
    }
  }

  for (const [d, side] of [
    [-1, leftPrint],
    [1, rightPrint],
  ] as const) {
    const peek = d < 0 ? b.peek : b.east,
      im = side?.image;
    if (!im || !peek) continue;
    drawPrint(c, im, d < 0 ? 0 : w - peek, y, peek, H);
  }
  // Protect the small controls on high-key images without tinting the photograph.
  for (const j of [0, 1]) {
    const H = Math.max(1, Math.min(y, Math.round(barPx * 1.48)));
    ramp(c, 0, j ? h - H : 0, w, H, ["rgba(7,3,5,.27)", "rgba(7,3,5,.14)", "rgba(8,4,4,0)"], 0, j ? -1 : 1);
  }

  const noise = seed(543),
    dust = surface(240, 240),
    og = dust.getContext("2d")!,
    bits = og.createImageData(240, 240);
  for (let j = 0; j < bits.data.length; j += 4) {
    const n = (noise() + noise() + noise() - 1.5) * 6.4,
      v = n < 0 ? 0 : 255;
    bits.data[j] = bits.data[j + 1] = bits.data[j + 2] = v;
    bits.data[j + 3] = Math.round(Math.abs(n) * 1.75);
  }
  og.putImageData(bits, 0, 0);
  c.fillStyle = c.createPattern(dust, "repeat")!;
  c.fillRect(0, 0, w, h);
  if (image) c.drawImage(image, x, y, W, H);
  else {
    c.fillStyle = photo.backgroundHex ?? bk;
    c.fillRect(x, y, W, H);
  }
  const data = c.getImageData(0, 0, w, h);
  return { b, sheet, data, buf: new Uint32Array(data.data.buffer), print, mono, leftPrint, rightPrint };
}
export type Plate = ReturnType<typeof compose>;
