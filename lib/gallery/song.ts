import type { PublicPhotograph } from "../supabase-public";
import { rgbToLab } from "../palette/oklab-k-medoids.mjs";

// Figma, Colour studies → Catalogue. Key the approved matches by the
// contributing swatch, so changing a title or publication order is harmless.
const samples = {
  indigo: "01336e 0163a9 183d80",
  magenta: "96506c 78353c 76365b",
  ice: "d6d1cd a3a3a3 c3ccdd bac4cc dcdcdc fdfdfd fee2cc",
  lemon: "fdd10d e9dd8c b78b0c d8b44f 718f09 d59c18 f1bd06 febd1c fea901 f6a82a d2a353 e2af46 feb71d fcc544",
  vermilion: "c65541 834b32 984419 980011 9f3815 760f1a 8d300b 9a4436 812804 b04517 b8603a 873203 813200 8a4536 7c3313 9e3909 c25e34 bc5a33 b44c22 cd6b3b d36d43 b15848 a22a19 731d08 842109 8b2417 d43512 a4240e 882209 741d08",
  violet: "948374 9d89a2 a18b9a",
  midnight: "411b14 131403 956d54 353418 020100 532a13 1c1b1b 0c0b13 2a2522 000000 232323 333333 3c1f08 2c1b04 303554 1b1e32 5c5c63 361c03 424c5a 583c35 13141c 39261d 26192d 433336 0d1d2c 64434b 0a1d2c 05090d 5c2c1e 24221f 1b0b06 4b4b4b",
};
export type Song = keyof typeof samples;
export function songName(value?: string | null) {
  const name = value?.toLowerCase();
  return name && Object.hasOwn(samples, name) ? name as Song : undefined;
}

const anchors = (Object.keys(samples) as Song[]).flatMap(song =>
  samples[song].split(" ").map(hex => ({
    song, hex: "#" + hex,
    lab: rgbToLab([0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]),
  })),
);

export function songFor(photo: Pick<PublicPhotograph, "palette">): Song {
  // Stage shadows and greys recur across prints. Prefer the distinctive
  // swatch over a shared neutral; break neutral ties by coverage.
  let exact: Song | undefined;
  let priority = -1;
  let best = 0;
  let song: Song = "midnight";
  for (const { hex, weight, labL, labA, labB } of photo.palette) {
    const influence = Math.sqrt(weight) * (1 + Math.hypot(labA, labB) / 50);
    for (const anchor of anchors) {
      const [l, a, b] = anchor.lab;
      if (hex.toLowerCase() === anchor.hex) {
        const rank = (Math.hypot(a, b) > 10 ? 1 : 0) + weight;
        if (rank > priority) {
          exact = anchor.song;
          priority = rank;
        }
      }
      if (exact) continue;
      const score = influence / (12 + Math.hypot(l - labL, a - labA, b - labB));
      if (score > best) {
        best = score;
        song = anchor.song;
      }
    }
  }
  return exact ?? song;
}
