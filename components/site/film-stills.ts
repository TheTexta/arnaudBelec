import type { CSSProperties } from "react";
import type { PublicProject } from "@/lib/site/types";
import { extractMmcqVibrantPalette } from "@/lib/palette/mmcq-vibrant.mjs";

// The four published trailers have no CMS covers. These colours were sampled
// from their own stills in the Figma study and also work before image decode.
const stills = new Map([
  ["TyQC8Ew05ho", ["#5c6443", "#0b4144", "#000206", "#3e6f74"]],
  ["ux9BG4qgobc", ["#594e27", "#456c64", "#1d2d27", "#b7fbfa"]],
  ["34dthdTo4Rc", ["#825f66", "#9e7275", "#683b46", "#fad1f9"]],
  ["R7oFdBKswIo", ["#998284", "#5aa7b7", "#4a5a6c", "#f1f6da"]],
]);

export function filmStill(project: PublicProject) {
  if (project.cover?.mimeType.startsWith("image/")) return project.cover.url;
  const first = project.gallery.find((item) => item.mimeType.startsWith("image/"));
  if (first) return first.url;
  const id = project.youtubeId;
  if (project.videoSource === "youtube" && id && stills.has(id)) return `/portfolio/films/${id}.jpg`;
  return project.sharedPlayback?.poster ?? undefined;
}

export function filmColours(project: PublicProject): CSSProperties {
  const { palette, youtubeId } = project;
  const colours = youtubeId && stills.get(youtubeId);
  const [a, b, c, d] = palette ? [palette.colourA, palette.colourB, palette.background, palette.accent] : colours || [];
  return { "--film-start": a, "--film-middle": b, "--film-end": c, "--film-glow": d } as CSSProperties;
}

export function sampleFilm(element: HTMLImageElement | HTMLVideoElement, target: HTMLElement) {
  // Read a single tiny frame. Cross-origin delivery may allow display only.
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 18;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  let rgba: Uint8ClampedArray;
  try {
    ctx.drawImage(element, 0, 0, 32, 18);
    rgba = ctx.getImageData(0, 0, 32, 18).data;
  } catch {
    return;
  }
  const pixels = [];
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] > 127) pixels.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  }
  if (!pixels.length) return;
  const swatches = extractMmcqVibrantPalette(pixels, 4).sort((a, b) => a.oklab[0] - b.oklab[0]);
  if (!swatches.length) return;
  const colours = swatches.map(({ rgb }) => `rgb(${rgb.join(" ")})`);
  const [shadow, middle = shadow, start = middle, light = start] = colours;
  target.style.setProperty("--film-start", start);
  target.style.setProperty("--film-middle", middle);
  target.style.setProperty("--film-end", shadow);
  target.style.setProperty("--film-glow", light);
}
