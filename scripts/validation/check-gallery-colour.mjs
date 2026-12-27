import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

const families = {
  midnight: "#411b14", lemon: "#fdd10d", ice: "#d6d1cd", indigo: "#01336e",
  violet: "#948374", magenta: "#96506c", vermilion: "#c65541",
};
const css = await readFile("components/site/portfolio.css", "utf8");
const { outputFiles } = await build({
  stdin: {
    contents: `export { stage } from "./lib/gallery/stage";
      export { songFor } from "./lib/gallery/song";
      export { rgbToLab } from "./lib/palette/oklab-k-medoids.mjs";`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, globalName: "gallery",
});

async function check(browser, reducedMotion) {
  const page = await browser.newPage({ reducedMotion: "reduce", serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.route("**/*", route => route.abort());
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
    await page.setContent('<canvas style="width:320px;height:220px"></canvas>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: outputFiles[0].text });
    const references = await page.evaluate(async families => {
      const { stage, songFor, rgbToLab } = window.gallery;
      const canvas = document.querySelector("canvas");
      const renderer = stage(canvas, () => {});
      const ctx = canvas.getContext("2d");
      const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
      const sample = () => ({
        centre: pixel(160, 110), top: pixel(160, 0), bottom: pixel(160, 219),
        glow: pixel(160, 24), flare: pixel(160, 46), leak: pixel(97, 110),
      });
      function swatch(hex, weight) {
        const [labL, labA, labB] = rgbToLab([1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
        return { hex, weight, labL, labA, labB };
      }
      const scenes = Object.entries(families).flatMap(([family, anchor], familyIndex) =>
        ["#ff6020", "#2070ff"].map((tint, index) => {
          const id = `${family}/${index ? "cool" : "warm"}`;
          const fill = index ? `rgb(34,${119 + familyIndex},68)` : `rgb(153,${85 + familyIndex},170)`;
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${fill}"/></svg>`;
          const photo = {
            id, width: 10, height: 10, src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
            palette: [
              swatch(anchor, 0.1), swatch(index ? "#0040f0" : "#ff2800", 0.3),
              swatch(tint, 0.4), swatch(index ? "#0090ff" : "#ff9900", 0.2),
            ],
          };
          return { photo, song: songFor(photo), variant: "B", mono: false };
        }),
      );
      window.step = async (from, to, step) => {
        const drag = -step * canvas.clientWidth;
        await renderer.show({ ...scenes[from], [step === 1 ? "next" : "previous"]: scenes[to].photo });
        await renderer.drag(drag, scenes[to].song);
        const dragged = sample();
        await renderer.show(scenes[to], { step, drag });
        return dragged;
      };
      window.sample = sample;
      window.changePin = async () => {
        const pending = renderer.show(scenes[1], { step: 1 });
        renderer.pin("lemon");
        const committed = await pending;
        const pinned = sample();
        renderer.pin();
        return { committed, pinned, restored: sample() };
      };
      const references = [];
      for (const scene of scenes) {
        const { song, photo } = scene;
        document.body.className = "portfolio";
        document.body.dataset.palette = song;
        const field = getComputedStyle(document.body).getPropertyValue("--folio-field").trim();
        await renderer.show(scene);
        const actual = sample();
        renderer.pin(song);
        references.push({ id: photo.id, song, field, pinned: sample(), actual });
        renderer.pin();
      }
      return references;
    }, families);

    for (const { id, song, field, pinned, actual } of references) {
      const [family, tint] = id.split("/");
      assert.equal(song, family, id);
      const offset = Object.keys(families).indexOf(family);
      assert.deepEqual(actual.centre, tint === "warm" ? [153, 85 + offset, 170] : [34, 119 + offset, 68], id);
      const transmission = family === "lemon" || family === "ice" ? 0.35 : 0.45;
      const base = [...Buffer.from(field.slice(1), "hex")].map(channel => Math.round(channel * transmission));
      for (const band of ["top", "bottom"]) {
        assert.ok(base.every((channel, i) => Math.abs(channel - pinned[band][i]) < 10),
          `${id} pinned ${band}: ${pinned[band]} expected ${base}`);
      }
      for (const band of ["top", "bottom", "glow", "flare", "leak"]) {
        const warmth = rgb => rgb[0] - rgb[2];
        const shift = warmth(actual[band]) - warmth(pinned[band]);
        assert.ok(tint === "warm" ? shift > 12 : shift < -12, `${id} ${band}: red minus blue shifted by ${shift}`);
      }
    }
    const changed = await page.evaluate(() => window.changePin());
    assert.ok(changed.committed, "Changing the pin cancelled the pending step");
    assert.deepEqual(changed.pinned.centre, references[1].actual.centre);
    const lemon = references.find(ref => ref.id === "lemon/cool").pinned;
    for (const band of ["top", "bottom"]) {
      assert.ok(lemon[band].every((channel, i) => Math.abs(channel - changed.pinned[band][i]) < 10),
        `Pending step missed the Lemon pin at the ${band}`);
    }
    assert.deepEqual(changed.restored, references[1].actual, "Removing the pin did not restore the target");
    await page.emulateMedia({ reducedMotion });
    let transitions = 0;
    for (const [from, source] of references.entries()) {
      for (const [to, target] of references.entries()) {
        for (const direction of [-1, 1]) {
          const trace = `${reducedMotion} ${direction}: ${source.id} → ${target.id}`;
          const dragged = await page.evaluate(args => window.step(...args), [from, to, direction]);
          if (reducedMotion === "no-preference") {
            assert.deepEqual(dragged, target.actual, `Drag: ${trace}`);
            await page.clock.runFor(16);
            assert.deepEqual(await page.evaluate(() => window.sample()), target.actual, `Release: ${trace}`);
            await page.clock.fastForward(900);
          }
          assert.deepEqual(await page.evaluate(() => window.sample()), target.actual, trace);
          transitions++;
        }
      }
    }
    assert.deepEqual(errors, []);
    assert.equal(transitions, 196 * 2, `${reducedMotion}: expected 196 ordered pairs in both directions`);
    console.log(`${reducedMotion}: ${references.length} prints, ${references.length ** 2} ordered pairs in both directions passed.`);
  } finally {
    await page.close();
  }
}

export async function verifyGalleryColour(browser) {
  for (const motion of ["reduce", "no-preference"]) await check(browser, motion);
}

if (import.meta.main) {
  const browser = await chromium.launch();
  try {
    await verifyGalleryColour(browser);
  } finally {
    await browser.close();
  }
}
