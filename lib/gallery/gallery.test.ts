import assert from "node:assert/strict";
import test from "node:test";
import { apertures, exposure, framing, rowBounds, seamStrength } from "./layout";
import { edits, first, swipe } from "./model";
import { describe, matcher } from "./colour";
import { water } from "./water";
import type { Plate } from "./light";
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
    assert.deepEqual([b.x, b.y, b.W, b.H, b.line], [487, 100, 466, 700, 4]);
    assert.deepEqual(b.split, hybrid ? [209, 483, 953, 1183] : [483, 953]);
    const phone = framing(390, 844, 165 / 248, hybrid);
    assert.deepEqual([phone.x, phone.y, phone.W, phone.H, phone.line], [28, 171, 334, 502, 2]);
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

test("a wake barely refracts the print, strongly displaces the light and returns to rest", () => {
  const b = framing(320, 480, 0.75, true);
  const pixels = new Uint32Array(b.w * b.h);
  // Equal-contrast stripes across both areas, with no discontinuous colour jumps.
  for (let n = 0; n < pixels.length; n++) pixels[n] = 0xff000000 | Math.round(128 + 96 * Math.sin(n % b.w * Math.PI / 16));
  const frame = new Uint8ClampedArray(pixels.byteLength);
  const context = {
    createImageData: () => ({ data: frame }),
    putImageData: () => {},
  } as unknown as CanvasRenderingContext2D;
  const field = water(context, b);
  const plate = { b, buf: pixels, data: { data: new Uint8ClampedArray(pixels.buffer) } } as Plate;
  field.ripple(b.w / 2, b.h / 2);
  field.ripple(b.w / 2, b.y / 2);
  field.trace(b.x - 20, b.y + 30, 0);
  field.trace(b.x + 30, b.y - 20, 25);
  field.paint(plate, undefined, 4);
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
  assert.ok(centre > 0 && centre < outer / 10, `${centre} vs ${outer}`);
  field.paint(plate, undefined, 300);
  assert.equal(field.active, false);
  assert.deepEqual(rendered, pixels);
  field.dispose();
});

test("the monochrome front removes saturation before revealing the next print, without a global fade", () => {
  const b = framing(320, 480, 0.75, true);
  const frame = new Uint8ClampedArray(b.w * b.h * 4);
  const field = water({
    createImageData: () => ({ data: frame }), putImageData: () => {},
  } as unknown as CanvasRenderingContext2D, b);
  const make = (value: number, mono: boolean) => ({ b, mono, buf: new Uint32Array(b.w * b.h).fill(value) }) as Plate;
  const from = make(0xff0000ff, false), to = make(0xffaaaaaa, true);
  const front = { x: 300, y: 440, D: Math.hypot(300, 440), flip: true, tone: describe([0, 0, 0]) };
  field.paint(to, undefined, 0, 0.5, from, front);
  const pixels = new Uint32Array(frame.buffer);
  assert.equal(pixels[0], from.buf[0]);
  assert.equal(pixels[440 * b.w + 300], to.buf[0]);
  const edge = pixels[175 * b.w + 300];
  assert.ok((edge & 255) - (edge >> 8 & 255) < 100);
  assert.notEqual(edge, to.buf[0]);
  field.paint(to, undefined, 0, 1, from, front);
  assert.deepEqual(pixels, to.buf);
  field.dispose();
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
  assert.equal(crimson.chord, 3);
  assert.equal(describe([255, 255, 255], true).chord, 6);
  const pick = matcher(p, false);
  assert.equal(pick(crimson, "one", [])?.id, "two");
  assert.equal(pick(crimson, "one", ["two"])?.id, "three");
  assert.equal(matcher([p[0]], false)(crimson, "one", []), undefined);
});

test("row commitment requires horizontal intent or a deliberate short flick", () => {
  assert.ok(swipe(-105, 10, 1440, 600));
  assert.ok(swipe(38, 1, 390, 60));
  assert.ok(!swipe(-38, 1, 390, 800));
  assert.ok(!swipe(100, 125, 390, 50));
});
