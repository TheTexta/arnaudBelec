import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HomeEntrance } from "../../components/site/HomeEntrance";
import { defaultSiteSettings } from "../site/types";
import { gradientDiameterVw, orbPulseScale } from "../../app/gradient-orb";
import { chordNotes, COLOUR_CHORDS } from "../audio/colour-chords";
import type { PublicPhotograph } from "../supabase-public";

test("one-colour gradient/orb sizing remains finite in CSS and WebGL", () => {
  assert.equal(gradientDiameterVw(1, 1), 100);
  assert.ok(Number.isFinite(orbPulseScale("0", 1, 1, 1000, false)));
  assert.equal(gradientDiameterVw(1 / 7, 7), 100);
  assert.equal(gradientDiameterVw(0, 7), 75);
  assert.equal(gradientDiameterVw(1, 7), 125);
});

test("gallery deep links show the requested print without separate archive or enlargement controls", () => {
  for (const count of [0, 1, 2, 7]) {
    const photograph: PublicPhotograph = {
      id: "photo", src: "/test-image.jpg", filename: "photo.jpg", width: 100, height: 80,
      title: null, altText: null, backgroundHex: "#888888", hasPaletteAnalysis: count > 0,
      palette: Array.from({ length: count }, (_, i) => ({ hex: "#888888", labL: 50 + i, labA: 0, labB: 0, weight: 1 / count })),
    };
    const html = renderToStaticMarkup(createElement(HomeEntrance, {
      photographs: [{ ...photograph, id: "opening", filename: "opening.jpg", src: "/opening.jpg" }, photograph],
      settings: { ...defaultSiteSettings, colourPhotoIds: ["opening"] },
      query: { photo: photograph.id, mode: "all" },
    }));
    assert.match(html, /alt="photo.jpg"/);
    assert.match(html, /src="\/test-image.jpg"/);
    assert.match(html, /photo.jpg, 2 of 2/);
    assert.match(html, /Next photograph/);
    assert.doesNotMatch(html, /data-colour-orb=|href="\/photos|Enlarge|All frames|NaN/);
    assert.deepEqual(Array.from({ length: count }, (_, index) => chordNotes(index)), COLOUR_CHORDS.slice(0, count));
  }
});

test("a single curated opening print keeps the controls for the full sequence", () => {
  const photographs = ["other", "opening", "mono"].map(id => ({
    id, src: `/${id}.jpg`, filename: `${id}.jpg`, width: 100, height: 80,
    title: null, altText: null, backgroundHex: null, hasPaletteAnalysis: false, palette: [],
  }));
  const html = renderToStaticMarkup(createElement(HomeEntrance, {
    photographs,
    settings: { ...defaultSiteSettings, colourPhotoIds: ["opening"], monochromePhotoIds: ["mono"] },
  }));
  assert.match(html, /opening.jpg, 1 of 3/);
  assert.match(html, /Previous photograph/);
  assert.match(html, /Next photograph/);
  assert.match(html, /Explore black and white photographs/);
  const monochrome = renderToStaticMarkup(createElement(HomeEntrance, {
    photographs,
    settings: { ...defaultSiteSettings, monochromePhotoIds: ["mono"], featuredPhotoId: "mono" },
  }));
  assert.match(monochrome, /mono.jpg, 1 of 1/);
  assert.match(monochrome, /Return to all photographs/);
  assert.match(monochrome, /href="\/\?photo=other&amp;mode=all"/);
});
