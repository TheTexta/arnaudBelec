import { clamp, smooth, mix, surface, type Frame } from "./layout";
import { palette, type Tone } from "./colour";
import type { PublicPhotograph as Photo } from "../supabase-public";

export type LightPalette = { field: string; glow: string; flare: string; light: string; dark: string };
type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function layer(w: number, h: number) {
  return typeof document === "undefined" ? new OffscreenCanvas(w, h) : surface(w, h);
}

function rgb(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function tint(base: string, swatch: string, amount: number) {
  const target = rgb(swatch);
  return "#" + rgb(base).map((channel, i) =>
    Math.round(mix(channel, target[i], amount)).toString(16).padStart(2, "0"),
  ).join("");
}

export function tintLight(theme: LightPalette, photo: Pick<Photo, "palette">): LightPalette {
  const [dominant, second = dominant, third = second] = photo.palette.toSorted(
    (a, b) => b.weight - a.weight || a.hex.localeCompare(b.hex),
  );
  if (!dominant) return theme;
  return {
    ...theme,
    field: tint(theme.field, dominant.hex, 0.26),
    glow: tint(theme.glow, second.hex, 0.46),
    flare: tint(theme.flare, third.hex, 0.56),
  };
}

// Precompute the colour for each brightness level before processing pixels.
export function leakRamp({ dark, glow, flare, light }: LightPalette) {
  const stops = [dark, glow, flare, light].map(rgb);
  const ramp = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i <= 255; i++) {
    const at = Math.min(2, Math.floor(i / 85));
    for (let c = 0; c < 3; c++) ramp[3 * i + c] = mix(stops[at][c], stops[at + 1][c], i / 85 - at);
  }
  return ramp;
}

function seed(k: number) {
  let n = (k * 17894 + 74577) >>> 0;
  return () => {
    n = (1664525 * n + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
const lut = Float32Array.from({ length: 1025 }, (_, i) => Math.exp(-i * 0.009765625));
const bell = (x: number) => lut[Math.min(1024, (x * x * 102.4) | 0)];
export function lightSamples(image: HTMLImageElement) {
  const bc = surface(224, 224).getContext("2d", { willReadFrequently: true })!;
  bc.imageSmoothingQuality = "high";
  return [224, 84, 33, 13, 5].map((n) => {
    bc.drawImage(image, 0, 0, n, n);
    return { data: bc.getImageData(0, 0, n, n).data, n };
  });
}
type Samples = ReturnType<typeof lightSamples>;

// Blur the print edges more as the light spreads away from the photograph.
function stretched(scales: Samples, b: Frame, id: number, theme: LightPalette, pinned: boolean) {
  const { w, h, compact } = b;
  const sw = Math.round((w * 348) / Math.max(w, h)),
    sh = Math.round((h * 348) / Math.max(w, h)),
    out = layer(sw, sh),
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
  const colours = leakRamp(theme);
  const paper = layer(sw, sh);
  const wash = g.createImageData(sw, sh);
  // A nearly uniform edge carries little detail. Let the palette show through it.
  const { n, data } = scales[2];
  const ink = [0, n - 1].map(row => {
    if (pinned) return 0;
    let range = 0;
    for (let c = 0; c < 3; c++) {
      let min = 255, max = 0;
      for (let i = 0; i < n; i++) {
        const value = data[4 * (row * n + i) + c];
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
      range = Math.max(range, max - min);
    }
    return smooth(range / 90);
  });
  const spread = compact ? 0.7 : 1;
  function leakBand(Y: number, dir: number) {
    const primary = dir === side;
    const offset = Y - (primary ? ay : by);
    return {
      strength: primary ? 1 : 0.62,
      inset: (compact ? 0.045 : primary ? 0.083 : 0.041) * spread,
      curve: spread * (0.056 * Math.sin(4.85 * Y + seed0 * 2 + dir) + 0.025 * Math.sin(8 * Y + seed0)),
      shift: 0.02 * Math.sin(7 * Y + dir),
      light: bell(offset / 0.29),
      burn: bell(offset / 0.245),
      halation: 0.2 + 0.8 * bell(offset / 0.26),
      bleach: bell(offset / 0.185),
      beam: bell(offset / 0.21),
      ember: bell(offset / 0.3),
      fringe: 0.26 + bell((offset - 0.012) / 0.2),
      upperStrip: 0.22 * Math.sin(seed0 + dir),
      lowerStrip: 0.24 * Math.sin(seed0 * 2 + dir),
    };
  }
  for (let j = 0; j < sh; j++) {
    const Y = (j + 0.5) / sh,
      yy = (Y * h - b.y) / b.H;
    const bleed = ink[Y < 0.5 ? 0 : 1];
    const dy = Math.max(0, Math.abs(Y - 0.5) - (b.H / h) * 0.5);
    const sy = dy / (b.y / h);
    const rowY = dy > 0
      ? (Y > 0.5 ? 1 : 0) - (Y > 0.5 ? 1 : -1) * (0.014 + dy * 0.38)
      : clamp(yy, 0.006, 0.994);
    const rowShade = 1 - 0.46 * smooth((Math.abs(Y - 0.5) - 0.29) / 0.21);
    const left = leakBand(Y, -1), right = leakBand(Y, 1);
    const shoulderOffset = (0.014 + Math.sin(Y * 7 + seed0) * 0.005) * spread;
    for (let i = 0; i < sw; i++) {
      const X = (i + 0.5) / sw,
        xx = (X * w - b.x) / b.W,
        t = (j * sw + i) * 4;
      const dir = X > 0.5 ? 1 : -1;
      const dx = (Math.max(0, Math.abs(X - 0.5) - (b.W / w) * 0.5) * w) / h;
      const corner = dx > 0 && dy > 0;
      const sx = dx / (b.x / h),
        outside = corner ? Math.hypot(sx, sy) : sx + sy,
        dist = corner ? Math.hypot(dx, dy) : dx + dy;
      const edge = clamp((Math.abs(X - 0.5) * w - b.W / 2) / h, -0.5, 0.8);
      let nx = clamp(xx, 0.006, 0.994), ny = rowY, skew = 0;
      if (dx > 0) {
        skew = dx * (0.116 * Math.sin(6.8 * Y + seed0 + dx * 3.8 + dir * 1.9) +
          0.046 * Math.sin(13 * Y - 4 * dx + dir) + 0.043 * dir);
        nx = (dir < 0 ? 0 : 1) - dir * (0.009 + 0.22 * dx + 0.023 * Math.sin(10 * dx + 8 * Y));
      }
      if (dist > 0) {
        ny += skew + dist * 0.019 * Math.sin(27 * Y + seed0 + dx * 4);
        nx += dist * 0.041 * Math.sin(9 * Y + X * 4 + seed0) + dy * 0.22 * Math.sin(X * 12 + dy * 7);
      }
      const blur = 0.55 + 3.3 * (outside === 0 ? 0 : Math.pow(Math.min(1, outside), 0.72)),
        lo = Math.floor(blur);
      paint[0] = paint[1] = paint[2] = 0;
      level(lo, nx, ny, 1 - blur + lo);
      level(lo + 1, nx, ny, blur - lo);
      const avg = 0.26 * paint[0] + 0.65 * paint[1] + 0.09 * paint[2];
      const fall = 1 - 0.43 * smooth(outside * 0.9);
      const drk = rowShade * (1 - 0.5 * smooth((Math.abs(X - 0.5) - 0.31) / 0.19));
      const band = dir < 0 ? left : right;
      const curve = edge - band.inset + band.curve;
      let light =
        band.light * (0.64 * bell(curve / (0.175 * spread)) + 0.38 * bell(curve / (0.055 * spread)));
      const burn = band.burn * bell((curve - band.shift) / (0.094 * spread));
      const halation = bell((edge - 0.004) / 0.033) * band.halation;
      const bleach = band.bleach * bell(curve / (0.031 * spread));
      const shoulder = curve + shoulderOffset;
      let beam =
        band.light * bell(shoulder / (0.011 * spread)) * 0.44 +
        band.beam * bell(shoulder / (0.0038 * spread)) * 0.39;
      let ember = band.ember * bell((curve + 0.041) / (0.069 * spread));
      const fringe = bell((edge - 0.012) / 0.07) * band.fringe;
      if (compact) {
        beam *= 0.75;
        ember *= 0.67;
        if (dy > 0) {
          const lane = dy - 0.127 - 0.07 * Math.sin(X * 4 + seed0);
          const f = bell((X - (Y > 0.5 ? 0.28 : 0.76)) / 0.34);
          light += 0.5 * f * bell(lane / 0.078);
          beam += f * bell(lane / 0.011) * 0.22;
          ember += f * bell((lane + 0.03) / 0.08);
        }
      }
      const strength = clamp(1.22 - avg * 0.001, 0.76, 1.2) * band.strength;
      const strip =
        bell((ny - 0.27 - band.upperStrip) / 0.055) * 0.19 +
        bell((ny - 0.62 - band.lowerStrip) / 0.124) * 0.2;
      const streak = strip * (0.4 + 0.6 * clamp(outside * 1.4));

      const exposure = strength * (light * .54 + burn * .32 + halation * (.15 + avg / 950) +
        bleach * .67 + beam * 1.3 + ember * .32 + fringe * .23) + streak * .6;
      const leak = 1 - Math.exp(-exposure);
      const intensity = mix(avg / 340 * fall, 1, leak) * drk;
      const index = 3 * Math.round(255 * clamp(intensity));
      // Keep edge detail in shadows and use the palette highlight at peak brightness.
      const reflection = (.48 - .38 * leak) * fall * drk;
      for (let c = 0; c < 3; c++) {
        const channel = mix(colours[index + c], paint[c] * fall * drk, reflection);
        const pigment = Math.max(0, avg + 1.58 * (paint[c] - avg) - 18) * fall * drk;
        p.data[t + c] = channel;
        wash.data[t + c] = mix(channel, pigment, bleed * 0.91);
      }
      p.data[t + 3] = wash.data[t + 3] = 255;
    }
  }
  g.putImageData(p, 0, 0);
  paper.getContext("2d")!.putImageData(wash, 0, 0);
  return { blur: out, paper, ink };
}
function ramp(
  c: Brush,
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
export type Print = { photo: Photo } & (
  | { image: HTMLImageElement; preview?: never }
  | { image?: never; preview?: HTMLCanvasElement }
);

export function printPreview(photo: Photo, image?: HTMLImageElement) {
  const scale = 40 / Math.max(photo.width, photo.height);
  const w = Math.max(1, Math.round(photo.width * scale)), h = Math.max(1, Math.round(photo.height * scale));
  const canvas = surface(w, h), ctx = canvas.getContext("2d")!;
  if (image) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, w, h);
    ctx.filter = "blur(1.2px)";
    ctx.drawImage(image, 0, 0, w, h);
  } else {
    const stops = photo.palette.toSorted((a, b) => b.weight - a.weight).slice(0, 4).map(s => s.hex);
    if (!stops.length) stops.push(photo.backgroundHex ?? "#382c29");
    if (stops.length === 1) stops.push(tint(stops[0], "#000000", 0.25));
    ramp(ctx, 0, 0, w, h, stops, 0.55, 0.9);
  }
  return canvas;
}

// Resize from the original to avoid magnifying a cropped side preview.
export function drawPrint(c: CanvasRenderingContext2D, image: HTMLImageElement | HTMLCanvasElement,
  x: number, y: number, width: number, height: number) {
  const iw = image.width, ih = image.height;
  const scale = Math.max(width / iw, height / ih);
  const sw = width / scale, sh = height / scale;
  c.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, width, height);
}

function inkBands(sheet: CanvasImageSource, b: Frame) {
  const height = Math.floor(b.y - b.line);
  const bands = layer(b.w, height * 2);
  const ctx = bands.getContext("2d")!;
  ctx.drawImage(sheet, 0, 0, b.w, height, 0, 0, b.w, height);
  ctx.drawImage(sheet, 0, b.h - height, b.w, height, 0, height, b.w, height);
  return bands;
}

function flowingInk(bands: CanvasImageSource, b: Frame, shade: boolean[]) {
  const height = Math.floor(b.y - b.line);
  return (target: CanvasRenderingContext2D, elapsed: number) => {
    target.save();
    for (const [j, cells] of b.strips.entries()) {
      const y = j ? b.h - height : 0;
      for (const { x, width, i } of cells) {
        const phase = elapsed / (1700 + 280 * ((i + j * 2) % 4));
        const lift = (1 - Math.cos(phase)) * Math.min(0.086 * height, 17 * b.unit);
        target.drawImage(bands, x, j ? height : lift, width, height - lift, x, y, width, height);
      }
      shadeEdge(target, b, j, shade[j]);
      target.fillStyle = grain(target);
      target.fillRect(0, y, b.w, height);
    }
    target.restore();
  };
}

function shadeEdge(ctx: Brush, b: Frame, j: number, strong: boolean) {
  const height = Math.min(Math.floor(b.y - b.line), b.barPx * 1.2);
  const stops = strong ? ["#000000a6", "#00000091", "#00000000"] : ["#0000008c", "#00000000"];
  ramp(ctx, 0, j ? b.h - height : 0, b.w, height, stops, 0, j ? -1 : 1);
}

export type LightRequest = {
  b: Frame; photo: Photo; mono: boolean; theme: LightPalette; pinned: boolean; previous?: Photo; next?: Photo;
};
export type Light<T extends CanvasImageSource = CanvasImageSource> = {
  sheet: T; bands?: T; shade: boolean[]; bk: string;
};

export function lighting({ b, photo, mono, theme, pinned, previous, next }: LightRequest, image?: HTMLImageElement | Samples) {
  const { x, y, H, w, h, hybrid, compact } = b;
  const id = Array.from(photo.id).reduce((s, v) => (31 * s + v.charCodeAt(0)) >>> 0, 0);
  const wash = hybrid && image && !mono ? stretched(Array.isArray(image) ? image : lightSamples(image), b, id, theme, pinned) : undefined;
  const sheet = layer(w, h),
    c = sheet.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingQuality = "high";
  const {
    inks: [bk, hot, lt, mid, accent, wine, tea, earth],
  } = dyes(photo, mono);
  const left = mono ? [wine, hot, lt] : [theme.dark, theme.glow, theme.flare],
    right = mono ? [lt, mid, bk] : [theme.flare, theme.glow, theme.dark];
  ramp(c, 0, y, x, H, left, 0.24, 0.94);
  ramp(c, w - x, y, x, H, right, -0.45, 0.96);
  ramp(c, 0, y, x, H, [bk, "transparent"], 0.87, 0.27, 0.42);
  ramp(c, w - x, y, x, H, [wine, "transparent"], 0.88, -0.52, 0.49);
  // The neighbouring row is visible as a narrow band of its own colour on the outside.
  if (!compact && !hybrid) {
    const strip = Math.round(Math.min(w * 0.019, x * 0.09)),
      lp = dyes(previous ?? photo, mono).inks,
      rp = dyes(next ?? photo, mono).inks;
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
  if (wash) {
    const { blur, paper } = wash;
    c.save();
    c.beginPath();
    c.rect(0, y, x, H);
    c.rect(w - x, y, x, H);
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
      c.drawImage(paper, 0, 0, w, h);
      c.globalCompositeOperation = "screen";
      c.globalAlpha = 0.26;
      c.drawImage(paper, 0, 0, w, h);
      c.restore();
    }
  }

  for (const j of [0, 1]) {
    const Y = j ? h - y : 0;
    if (mono) {
      ramp(c, 0, Y, w, y, ["#121214", "#454549", "#17171a"], 1, 0);
      continue;
    }
    const { field, glow, flare } = theme;
    const strength = wash?.ink[j] ?? 0;
    ramp(c, 0, Y, w, y, [field + "f7", glow + "d6", flare + "9e"], 0, j ? -1 : 1, 1 - 0.91 * strength);
  }
  // Neutral black can only darken the ink, even on Lemon and Ice.
  const ink = wash?.ink;
  const [red, green, blue] = rgb(theme.field);
  const lightField = !mono && 0.26 * red + 0.64 * green + 0.1 * blue > 128;
  const shade = [0, 1].map(j => lightField || !!ink?.[j]);
  const bands = ink?.some(Boolean) && y - b.line >= 1 ? inkBands(sheet, b) : undefined;
  shadeEdge(c, b, 0, shade[0]);
  shadeEdge(c, b, 1, shade[1]);
  c.fillStyle = grain(c);
  c.fillRect(0, 0, w, h);
  return { sheet, bands, shade, bk };
}

let texture: CanvasPattern | undefined;
function grain(c: Brush) {
  if (texture) return texture;
  const noise = seed(543),
    dust = layer(240, 240),
    og = dust.getContext("2d")!,
    bits = og.createImageData(240, 240);
  for (let j = 0; j < bits.data.length; j += 4) {
    const n = (noise() + noise() + noise() - 1.5) * 6.4,
      v = n < 0 ? 0 : 255;
    bits.data[j] = bits.data[j + 1] = bits.data[j + 2] = v;
    bits.data[j + 3] = Math.round(Math.abs(n) * 1.75);
  }
  og.putImageData(bits, 0, 0);
  return texture = c.createPattern(dust, "repeat")!;
}

export function compose(b: Frame, print: Print, mono: boolean, light: Light, leftPrint?: Print, rightPrint?: Print) {
  let settled: CanvasRenderingContext2D | undefined;
  let pixels: ImageData | undefined;
  let words: Uint32Array | undefined;
  function finish() {
    if (settled) return settled;
    const { sheet, bk } = light;
    const c = surface(b.w, b.h).getContext("2d", { willReadFrequently: true })!;
    c.drawImage(sheet, 0, 0);
    c.imageSmoothingQuality = "high";
    function side(neighbour: Print | undefined, x: number, width: number) {
      if (!neighbour?.image || !width) return;
      drawPrint(c, neighbour.image, x, b.y, width, b.H);
      c.fillStyle = grain(c);
      c.fillRect(x, b.y, width, b.H);
    }
    side(leftPrint, 0, mono ? b.x : b.peek);
    const east = mono ? b.x : b.east;
    side(rightPrint, b.w - east, east);
    const source = print.image ?? print.preview;
    if (source) c.drawImage(source, b.x, b.y, b.W, b.H);
    else {
      c.fillStyle = print.photo.backgroundHex ?? bk;
      c.fillRect(b.x, b.y, b.W, b.H);
    }
    return settled = c;
  }
  return {
    b, print, mono, leftPrint, rightPrint,
    background: light.sheet,
    flow: light.bands && flowingInk(light.bands, b, light.shade),
    get sheet() { return finish().canvas; },
    get sampleSource() { return pixels ?? finish(); },
    get data() { return pixels ??= finish().getImageData(0, 0, b.w, b.h); },
    get buf() { return words ??= new Uint32Array(this.data.data.buffer); },
  };
}
export type Plate = ReturnType<typeof compose>;
