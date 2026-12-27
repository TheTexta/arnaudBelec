import assert from "node:assert/strict";
import test from "node:test";
import { apertures, exposure, framing, rowBounds, seamStrength } from "./layout";
import { edits, first, gallerySequence, select, swipe } from "./model";
import { describe, matcher } from "./colour";
import { songFor, songName } from "./song";
import { water } from "./water";
import { lock, photoPlan } from "./motion";
import { resizeSheet } from "./sheet";
import { leakRamp, tintLight, type Plate } from "./light";
import { defaultSiteSettings } from "../site/types";
import type { PublicPhotograph } from "../supabase-public";

function photo(id: string, hex: string): PublicPhotograph {
  return {
    id,
    title: null,
    altText: null,
    filename: id,
    src: `/${id}`,
    width: 165,
    height: 248,
    backgroundHex: null,
    hasPaletteAnalysis: true,
    palette: [{ hex, weight: 1, labA: 0, labB: 0, labL: 0 }],
  };
}

test("one set of final seams clips the ink, the exposure and the full print", () => {
  for (const hybrid of [true, false]) {
    const b = framing(1440, 900, 165 / 248, hybrid);
    assert.deepEqual([b.x, b.y, b.W, b.H, b.line], [501, 121, 438, 658, 4]);
    assert.deepEqual(b.split, hybrid ? [215, 497, 939, 1175] : [497, 939]);
    const phone = framing(390, 844, 165 / 248, hybrid);
    assert.deepEqual([phone.x, phone.y, phone.W, phone.H, phone.line], [30, 174, 330, 496, 4]);
    for (const frame of [b, phone]) {
      const panes = apertures(frame, 112);
      for (const pane of panes) {
        assert.notEqual(pane.slideX === 0, pane.slideY === 0);
        assert.equal(exposure(1780, pane).offset, 0);
        assert.equal(exposure(2300, pane).dark, 1);
        assert.equal(exposure(2670, pane).ink, 0);
        assert.equal(exposure(2300, pane).remaining, 1);
        assert.equal(exposure(3580, pane).remaining, 0);
        assert.equal(exposure(3580, pane).dark, 0);
      }
      const firstLight = panes.filter((p) => exposure(2320, p).dark < 1);
      assert.equal(firstLight.length, 1);
      assert.equal(firstLight[0].x, frame.x);
      const positions = panes.map((p) => exposure(2730, p).remaining);
      assert.ok(new Set(positions).size >= 5);
      assert.ok(panes.some((p) => p.slideX < 0) && panes.some((p) => p.slideX > 0));
      assert.ok(panes.some((p) => p.slideY < 0) && panes.some((p) => p.slideY > 0));
    }
  }
  const wide = framing(390, 844, 2.4, true);
  assert.ok(Math.abs(wide.W / wide.H - 2.4) < 0.03);
});

test("adjacent prints travel between the active frame and the correct side of a different aspect", () => {
  const left = framing(1440, 900, 0.66, true), right = framing(1440, 900, 1.95, true);
  const start = rowBounds(left, right, 0), end = rowBounds(left, right, 1);
  assert.equal(start[2].width, left.W);
  assert.equal(start[4].width, left.east);
  assert.equal(end[2].width, right.peek);
  assert.equal(end[4].width, right.W);
  for (const t of [0.1, 0.5, 0.9]) {
    const windows = rowBounds(left, right, t);
    assert.ok(windows[2].width < left.W && windows[2].width > right.peek);
    assert.ok(windows[4].width > left.east && windows[4].width < right.W);
    assert.ok(windows[2].height < left.H && windows[2].height > right.H);
    for (let i = 1; i < windows.length; i++) {
      assert.equal(windows[i].x - windows[i - 1].x - windows[i - 1].width, left.line);
    }
  }
  assert.equal(seamStrength(left, left.x - left.line / 2), 0);
  assert.equal(seamStrength(left, left.peek + left.line / 2), 1);
  const half = seamStrength(left, (left.x + left.peek) / 2);
  assert.ok(half > 0 && half < 1);
});

test("B&W neighbours glide directly into the centre as the contact sheet closes", () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const left = framing(width, height, 1.5, false, 1, true);
    const right = framing(width, height, 0.66, false);
    const start = rowBounds(left, right, 0, true);
    const mid = rowBounds(left, right, 0.5, true);
    const end = rowBounds(left, right, 1, true);
    assert.equal(mid.length, 4);
    assert.equal(start[1].height, left.H);
    assert.equal(end[2].height, right.H);
    assert.equal(start[2].width, left.mid[2].width);
    assert.equal(end[2].width, right.W);
    assert.ok(start[2].width < mid[2].width && mid[2].width < end[2].width);
    assert.equal(mid[1].x + mid[1].width + left.line, mid[2].x);
  }
});

function waterFixture(b = framing(320, 480, 0.75, true)) {
  const pixels = new Uint32Array(b.w * b.h);
  const frame = new Uint8ClampedArray(pixels.byteLength);
  const context = {
    createImageData: () => ({ data: frame }),
    putImageData: () => {},
  } as unknown as CanvasRenderingContext2D;
  const field = water(context, b);
  const plate = { b, buf: pixels, data: { data: new Uint8ClampedArray(pixels.buffer) } } as Plate;
  return { b, pixels, frame, field, plate };
}

test("pointer entry, jitter, re-entry, pauses and jumps leave still water undisturbed", () => {
  const { field } = waterFixture();
  field.trace(20, 30, 0);
  assert.equal(field.active, false);
  for (const [i, dx] of [1, 2, 3, 0, -3, 2].entries()) field.trace(20 + dx, 30, 16 * (i + 1));
  assert.equal(field.active, false);
  field.lift();
  field.trace(80, 30, 112);
  field.trace(20, 30, 262);
  field.trace(300, 30, 278);
  assert.equal(field.active, false);
  field.ripple(300, 30);
  assert.equal(field.active, true);
  field.dispose();
});

test("slow one-pixel steps accumulate into a wake even across several frames", () => {
  const { field } = waterFixture();
  field.trace(120, 30, 0);
  for (let i = 1; i <= 3; i++) field.trace(120, 30 + i, i * 40);
  assert.equal(field.active, false);
  for (let i = 4; i <= 12; i++) field.trace(120, 30 + i, i * 40);
  assert.equal(field.active, true);
  field.dispose();
});

test("a sweep leaves a visible, gentler wake than a tap regardless of pointer sample rate", () => {
  const { field, pixels, plate, frame } = waterFixture();
  pixels.fill(0xff808080);
  function peak() {
    field.paint(plate, 4);
    let change = 0;
    for (let i = 0; i < frame.length; i += 4) change = Math.max(change, Math.abs(frame[i] - 128));
    field.reset();
    return change;
  }
  field.ripple(150, 30);
  const tap = peak();
  const sweeps = [1, 7, 60].map(samples => {
    for (let i = 0; i <= samples; i++) field.trace(120 + 60 * i / samples, 30, 48 * i / samples);
    return peak();
  });
  assert.ok(Math.min(...sweeps) > 10);
  assert.ok(Math.max(...sweeps) < tap);
  assert.ok(Math.max(...sweeps) - Math.min(...sweeps) <= 1);
  field.dispose();
});

test("a wake keeps the print fixed, displaces the light and returns to rest", () => {
  const { b, pixels, frame, field, plate } = waterFixture();
  // Equal-contrast stripes across both areas, with no discontinuous colour jumps.
  for (let n = 0; n < pixels.length; n++) pixels[n] = 0xff000000 | Math.round(128 + 96 * Math.sin(n % b.w * Math.PI / 16));
  field.ripple(b.w / 2, b.h / 2);
  field.ripple(b.w / 2, b.y / 2);
  field.trace(b.x - 20, b.y + 30, 0);
  field.trace(b.x + 30, b.y - 20, 25);
  field.paint(plate, 4);
  assert.ok(Math.abs(field.bend(b.x - b.line / 2, b.y + 20, true)) > 0.1);
  assert.ok(Math.abs(field.bend(b.x + 20, b.y - b.line / 2, false)) > 0.1);
  const rendered = new Uint32Array(frame.buffer);
  assert.notDeepEqual(rendered, pixels);
  let centre = 0, outer = 0;
  for (let n = 0; n < rendered.length; n++) {
    const x = n % b.w, y = Math.floor(n / b.w);
    const delta = Math.abs((rendered[n] & 255) - (pixels[n] & 255));
    if (x >= b.x && x < b.x + b.W && y >= b.y && y < b.y + b.H) centre = Math.max(centre, delta);
    else outer = Math.max(outer, delta);
  }
  assert.equal(centre, 0);
  assert.ok(outer > 0);
  field.paint(plate, 300);
  assert.equal(field.active, false);
  assert.deepEqual(rendered, pixels);
  field.dispose();
});

test("a wake protects both decoded neighbours in colour and B&W while the surrounding light still responds", () => {
  for (const mono of [false, true]) {
    const b = framing(760, 420, 0.75, !mono);
    const { field, pixels, plate, frame } = waterFixture(b);
    for (let n = 0; n < pixels.length; n++) {
      const level = Math.round(128 + 48 * Math.sin(n % b.w * Math.PI / 16));
      pixels[n] = 0xff000000 | (level * 0x010101);
    }
    const leftWidth = mono ? b.x : b.peek;
    const rightWidth = mono ? b.x : b.east;
    const left = { photo: photo("left", "#808080") };
    const right = { photo: photo("right", "#808080") };
    const image = {} as HTMLImageElement;
    const leftX = Math.floor(leftWidth / 2), rightX = b.w - Math.ceil(rightWidth / 2);
    const rendered = new Uint32Array(frame.buffer);
    const cropChanged = (x: number, y: number, width: number, height: number) => {
      for (let row = y; row < y + height; row++) {
        for (let col = x; col < x + width; col++) {
          const index = row * b.w + col;
          if (rendered[index] !== pixels[index]) return true;
        }
      }
      return false;
    };
    for (const x of [leftX, rightX]) {
      field.trace(x, b.y + 12, 0);
      field.trace(x, b.y + 35, 32);
      field.lift();
      field.ripple(x, b.y - 20);
    }
    field.paint({ ...plate, mono, leftPrint: left, rightPrint: right }, 4);
    assert.ok(cropChanged(0, b.y, leftWidth, b.H), "unloaded left is wet");
    assert.ok(cropChanged(b.w - rightWidth, b.y, rightWidth, b.H), "unloaded right is wet");
    const withLeft = { ...plate, mono, leftPrint: { ...left, image }, rightPrint: right };
    field.paint(withLeft, 0);
    assert.ok(!cropChanged(0, b.y, leftWidth, b.H), "decoded left stays fixed");
    assert.ok(cropChanged(b.w - rightWidth, b.y, rightWidth, b.H), "unloaded right remains wet");
    field.paint({ ...withLeft, rightPrint: { ...right, image } }, 0);
    assert.ok(!cropChanged(b.w - rightWidth, b.y, rightWidth, b.H), "decoded right stays fixed");
    assert.ok(cropChanged(0, 0, leftWidth, b.y), "light above the left print still moves");
    assert.ok(cropChanged(b.w - rightWidth, 0, rightWidth, b.y), "light above the right print still moves");
    field.dispose();
  }
});

test("photo tiles start nearest the B&W control or colour pick and finish before the dividers move", () => {
  for (const b of [framing(1440, 900, 1.5, true), framing(1440, 900, 0.7, false), framing(390, 844, 1.5, true, 2)]) {
    for (const origin of [{ x: b.w * .92, y: b.h * .94 }, { x: b.w / 2, y: b.h / 2 }, undefined]) {
      const plan = photoPlan(b, origin);
      assert.equal(plan.length, b.cells.length);
      assert.equal(Math.min(...plan.map(p => p.delay)), 0);
      assert.equal(Math.round(Math.max(...plan.map(p => p.delay + p.travel))), lock);
      for (const p of plan) assert.equal(Math.abs(p.dx) + Math.abs(p.dy), 1);
      if (!origin) continue;
      const distances = b.cells.map(c => Math.hypot(c.x + c.width / 2 - origin.x, c.y + c.height / 2 - origin.y));
      distances.forEach((d, i) => distances.forEach((other, j) => {
        if (d < other) assert.ok(plan[i].delay < plan[j].delay);
      }));
    }
  }
});

test("the incoming print fills the old aperture without stretching as three and five windows exchange", () => {
  const colour = framing(1440, 900, 1.8, true);
  const mono = framing(1440, 900, .7, false);
  for (const [from, b] of [[colour, mono], [mono, colour]]) {
    for (const shift of [0, .5, 1]) {
      const draws: number[][] = [];
      const ctx = { fillRect() {}, drawImage(_: unknown, ...args: number[]) { draws.push(args); } };
      resizeSheet(ctx as unknown as CanvasRenderingContext2D, from, { b } as Plate, shift, "#111");
      const [, , sw, sh, x, y, width, height] = draws[Math.floor(draws.length / 2)];
      assert.ok(Math.abs(sw / sh - width / height) < 1e-6);
      assert.equal(x, from.x + shift * (b.x - from.x));
      assert.equal(y, from.y + shift * (b.y - from.y));
      assert.equal(width, b.w - 2 * x);
      assert.equal(height, b.h - 2 * y);
    }
  }
});

test("only unambiguous IDs enter an edit; configured order wins and All remains complete", () => {
  const photos = ["a", "b", "c", "d", "e"].map((id) => photo(id, "#ff0203"));
  const settings = {
    ...defaultSiteSettings,
    colourPhotoIds: ["d", "b", "c", "b", "gone"],
    monochromePhotoIds: ["c", "a"],
  };
  const sets = edits(photos, settings);
  assert.deepEqual(sets.all, photos);
  assert.deepEqual(
    sets.colour.map((p) => p.id),
    ["d", "b"],
  );
  assert.deepEqual(
    sets.monochrome.map((p) => p.id),
    ["a"],
  );
  assert.deepEqual(first(sets, settings), { id: "d", mode: "colour" });
  assert.deepEqual(gallerySequence(sets).map(({ id }) => select(sets, id)), [
    { id: "d", mode: "colour" },
    { id: "b", mode: "colour" },
    { id: "a", mode: "monochrome" },
    { id: "c", mode: "all" },
    { id: "e", mode: "all" },
  ]);
  assert.deepEqual(first(sets, { ...settings, featuredPhotoId: "c" }), { id: "c", mode: "all" });
  assert.equal(first(edits([], settings), settings), null);
});

test("a missing feature falls back to the published Photography slot, never an inactive choice", () => {
  const settings = { ...defaultSiteSettings, featuredPhotoId: "gone", colourPhotoIds: ["colour"] };
  const sets = edits([photo("colour", "#fe4313"), photo("other", "#303030")], settings);
  const photography = { ...settings.homepage.photography, photographId: "other" };
  assert.deepEqual(first(sets, { ...settings, homepage: { ...settings.homepage, photography } }), {
    id: "colour", mode: "colour",
  });
  assert.deepEqual(first(sets, {
    ...settings, homepage: { ...settings.homepage, photography: { ...photography, source: "photograph" } },
  }), { id: "other", mode: "all" });
});

test("a photograph without colour analysis stays reachable but cannot win a colour match by a made-up swatch", () => {
  const plain = { ...photo("plain", "#000000"), palette: [], hasPaletteAnalysis: false };
  const set = edits([plain, photo("current", "#ffffff")]);
  assert.equal(set.all[0], plain);
  assert.equal(matcher(set.all, false)(describe([56, 44, 41]), "current", []), undefined);
});

test("continuous sampling uses sRGB swatches, skips self, penalises repeats and stays in the edit", () => {
  const p = [photo("one", "#ff0000"), photo("two", "#ff0000"), photo("three", "#ed0803")];
  const crimson = describe([255, 0, 0]);
  assert.equal(crimson.chord, 5);
  assert.equal(describe([255, 255, 255], true).chord, 6);
  const pick = matcher(p, false);
  assert.equal(pick(crimson, "one", [])?.photo.id, "two");
  assert.equal(pick(crimson, "one", ["two"])?.photo.id, "three");
  assert.equal(matcher([p[0]], false)(crimson, "one", []), undefined);
});

test("a colour cue names the nearest destination swatch, including a secondary shade", () => {
  const target = photo("destination", "#ffffff");
  target.palette.push(...photo("secondary", "#ff0000").palette);
  const sample = describe([255, 128, 128]);
  assert.equal(sample.name, "Coral");
  assert.equal(matcher([target], false)(sample, "source", [])?.colour, "Crimson");
  assert.equal(matcher([target], true)(sample, "source", [])?.colour, "Stone");
});

test("the same exposure follows the active palette from shadow to flare and highlight", () => {
  const midnight = { field: "#10111d", dark: "#10111d", glow: "#333445", flare: "#575f81", light: "#f4f5ff" };
  const ice = { field: "#d8f7fc", dark: "#141527", glow: "#87d9fa", flare: "#67c4f5", light: "#feffff" };
  for (const theme of [midnight, ice]) {
    const ramp = leakRamp(theme);
    const colour = (exposure: number) => "#" + Buffer.from(ramp.subarray(exposure * 3, exposure * 3 + 3)).toString("hex");
    assert.deepEqual([0, 85, 170, 255].map(colour), [theme.dark, theme.glow, theme.flare, theme.light]);
    assert.ok(![theme.glow, theme.flare].includes(colour(128)), "Intermediate exposures blend both stops.");
  }
});

test("prints in one family tint the surrounding light by coverage and keep the control colours", () => {
  const base = { field: "#57160e", glow: "#f34828", flare: "#f87e42", light: "#fff4e2", dark: "#371309" };
  const a = photo("a", "#b44c22"), b = photo("b", "#cd6b3b");
  assert.equal(songFor(a), songFor(b));
  const light = tintLight(base, a);
  for (const key of ["field", "glow", "flare"] as const) assert.notEqual(light[key], tintLight(base, b)[key]);
  assert.equal(light.dark, base.dark);
  assert.equal(light.light, base.light);
  assert.deepEqual(tintLight(base, { palette: [] }), base);
  const dominant = { ...a.palette[0], weight: 0.8 }, accent = { ...b.palette[0], weight: 0.2 };
  const combined = tintLight(base, { palette: [accent, dominant] });
  assert.equal(combined.field, light.field);
  assert.deepEqual(combined, tintLight(base, { palette: [dominant, accent] }));
});

test("colour choices follow the listening handoff independently of the page palette", () => {
  const colours = [[177, 128, 22], [191, 255, 0], [0, 180, 145], [255, 126, 0],
    [255, 223, 83], [255, 0, 50], [84, 0, 255]];
  assert.deepEqual(colours.map(rgb => describe(rgb).chord), [0, 1, 2, 3, 4, 5, 6]);
  const anchors = ["#01336e", "#96506c", "#d6d1cd", "#FDD10D", "#c65541", "#948374", "#411b14"];
  assert.deepEqual(anchors.map(hex => songFor(photo("test", hex))),
    ["indigo", "magenta", "ice", "lemon", "vermilion", "violet", "midnight"]);
  assert.equal(songFor({palette: []}), "midnight");
  assert.equal(songName("constructor"), undefined);
});

test("a shared stage shadow cannot override the Theatre costuming 08 swatch", () => {
  const palette = [
    { ...photo("shadow", "#05090d").palette[0], weight: .413888 },
    { ...photo("stage", "#812804").palette[0], weight: .063612 },
  ];
  assert.equal(songFor({ palette }), "vermilion");
  assert.equal(songFor({ palette: palette.reverse() }), "vermilion");
});

test("row commitment requires horizontal intent or a deliberate short flick", () => {
  assert.ok(swipe(-105, 10, 1440, 600));
  assert.ok(swipe(38, 1, 390, 60));
  assert.ok(!swipe(-38, 1, 390, 800));
  assert.ok(!swipe(100, 125, 390, 50));
});

test("the open strip leaves four CSS pixels around prints at each display scale", () => {
  for (const [width, height] of [[390, 844], [1440, 900], [768, 1024], [320, 568], [1920, 1080]]) {
    for (const ratio of [0.65, 1, 1.505, 2.4]) {
      for (const dpr of [1, 1.5, 2, 3]) {
        const b = framing(width, height, ratio, true, dpr, true);
        assert.equal(b.line / b.unit, 4);
        assert.equal(2 * b.y + b.H + b.strip, b.h);
        assert.ok(b.strip > b.line && b.y >= b.barPx);
        assert.ok(Math.abs(b.W - ratio * b.H) < 4);
        for (const [i, pane] of b.mid.entries()) {
          assert.ok(pane.width > 0);
          if (i) assert.ok(Math.abs(pane.x - b.mid[i - 1].x - b.mid[i - 1].width - b.line) < 0.00001);
        }
      }
    }
  }
});

test("ten incoming tiles settle before the first border moves", async () => {
  const { pushPlan, lock, duration, progress } = await import("./motion");
  let seed = 71;
  const plan = pushPlan(10, () => ((seed = (seed * 16807) % 2147483647) / 2147483647));
  assert.equal(plan.length, 10);
  assert.ok(new Set(plan.map(p => p.travel)).size > 1);
  assert.ok(new Set(plan.map(p => p.delay)).size > 1);
  assert.ok(new Set(plan.map(p => p.dx + "," + p.dy)).size > 1);
  for (const pane of plan) {
    assert.equal(Math.abs(pane.dx) + Math.abs(pane.dy), 1);
    assert.ok(pane.delay <= 180 && pane.delay + pane.travel <= lock);
  }
  assert.equal(Math.max(...plan.map(p => p.delay + p.travel)), 910);
  assert.equal(duration - lock, 350);
  for (let i = 1; i <= 100; i++) assert.ok(progress(i / 100) > progress((i - 1) / 100));
});
