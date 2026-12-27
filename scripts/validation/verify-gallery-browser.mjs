import assert from "node:assert/strict";
import { build } from "esbuild";

async function checkOpening(page) {
  const result = await page.evaluate(() => {
    const { framing, signature, surface } = window.gallery;
    // The canvas resolution cap puts the edges of the 4px dividers between pixels.
    const frame = framing(1239, 879, 1.507, true, 2);
    const { w, h, y, peek, line } = frame;
    const draw = signature(frame);
    const ctx = surface(w, h).getContext("2d", { willReadFrequently: true });
    const plate = surface(w, h);
    const source = plate.getContext("2d");
    source.fillStyle = "lime";
    source.fillRect(0, 0, w, h);
    const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    draw(ctx, 2440);
    const loading = pixel(200, y - 2);
    draw(ctx, 2440, plate);
    const side = pixel(peek + Math.floor(line), y + 10);
    draw(ctx, 2680, plate);
    // The upper left image has reached row 84. The next row is still empty.
    return { loading, side, empty: pixel(200, 85), exposed: pixel(200, 84) };
  });
  const black = [0, 0, 0, 255];
  assert.deepEqual(result.loading, black, "Raw photograph visible before the plate decoded");
  assert.deepEqual(result.side, black, "Photograph leaked around an empty side pane");
  assert.deepEqual(result.empty, black, "Fringe ahead of the sliding image");
  assert.ok(result.exposed[1] > 150, "The sliding image never appeared");
}

async function checkInk(page, reducedMotion) {
  const contrast = await page.evaluate(async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
      <rect width="100" height="100" fill="red"/>
      <path fill="blue" d="M50 0H100V50H0V100H50Z"/>
    </svg>`;
    const canvas = document.querySelector("canvas");
    document.body.style.setProperty("--folio-field", "#faf8d9");
    const dialog = document.createElement("dialog");
    dialog.className = "folio-index";
    document.body.append(dialog);
    const renderer = window.gallery.stage(canvas, () => {});
    const photo = { id: "edge", width: 100, height: 100, palette: [], src: `data:image/svg+xml,${encodeURIComponent(svg)}` };
    const next = { ...photo, id: "late", src: photo.src.replace("blue", "green") };
    const gate = Promise.withResolvers();
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      const ready = decode.call(this);
      return this.src === next.src ? ready.then(() => gate.promise) : ready;
    };
    await renderer.show({ photo, next, variant: "B", mono: false, song: "midnight" });
    HTMLImageElement.prototype.decode = decode;
    const ctx = canvas.getContext("2d");
    function warmth(x, y) {
      const [red, , blue] = ctx.getImageData(x, y, 1, 1).data;
      return red - blue;
    }
    const pixels = () => ctx.getImageData(0, 0, 800, 500).data;
    const still = pixels();
    window.ink = {
      openIndex() {
        dialog.showModal();
        still.set(pixels());
      },
      shaded() {
        const brightness = y => {
          const row = ctx.getImageData(0, y, canvas.width, 1).data;
          let sum = 0;
          for (let i = 0; i < row.length; i += 4) sum += row[i] + row[i + 1] + row[i + 2];
          return sum / (canvas.width * 3);
        };
        return [brightness(0) < brightness(58), brightness(499) < brightness(441)];
      },
      nudge() {
        renderer.ripple(340, 45, 0);
        renderer.ripple(341, 45, 150);
      },
      release: gate.resolve,
      exposed: () => renderer.exposed(1),
      dispose() {
        renderer.dispose();
        still.set(pixels());
      },
      changes() {
        const now = pixels();
        const changed = [0, 0, 0];
        for (let i = 0; i < now.length; i++) {
          const y = Math.floor(i / (800 * 4));
          if (now[i] !== still[i]) changed[y < 65 ? 0 : y < 435 ? 1 : 2]++;
        }
        return changed;
      },
    };
    return [warmth(360, 58) - warmth(440, 58), warmth(440, 441) - warmth(360, 441)];
  });
  assert.ok(contrast.every(delta => delta > 80), `Lost the opposing red and blue edges in the bands: ${contrast}`);
  const checkShade = async () => assert.deepEqual(await page.evaluate(() => window.ink.shaded()), [true, true],
    "A light palette brightened the outer edge of the ink");
  await checkShade();
  const changes = () => page.evaluate(() => window.ink.changes());
  await page.clock.runFor(32);
  await page.evaluate(() => window.ink.nudge());
  await page.clock.runFor(32);
  assert.deepEqual(await changes(), [0, 0, 0], "A tiny cursor move started a ripple");
  await page.clock.runFor(4600);
  await checkShade();
  const [top, middle, bottom] = await changes();
  assert.equal(middle, 0, "Idle ink moved the print row or dividers");
  if (reducedMotion === "reduce") assert.deepEqual([top, bottom], [0, 0]);
  else assert.ok(top > 0 && bottom > 0, `Expected ink flow in both bands: ${top}, ${bottom}`);
  if (reducedMotion !== "reduce") {
    await page.evaluate(() => window.ink.nudge());
    await page.clock.runFor(32);
    const [above, , below] = await changes();
    assert.ok(above > 0 && below > 0, "A tiny cursor move reset the flowing bands");
  }
  assert.equal(await page.evaluate(() => window.ink.exposed()), false);
  await page.evaluate(() => window.ink.release());
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.ink.exposed()), true);
  const [upper, , lower] = await changes();
  if (reducedMotion === "reduce") assert.deepEqual([upper, lower], [0, 0]);
  else assert.ok(upper > 0 && lower > 0, "A late neighbour reset the ink");
  await page.evaluate(() => window.ink.openIndex());
  await page.clock.runFor(600);
  const [aboveIndex, row, belowIndex] = await changes();
  assert.equal(row, 0, "The desktop Index changed the print row");
  if (reducedMotion === "reduce") assert.deepEqual([aboveIndex, belowIndex], [0, 0]);
  else assert.ok(aboveIndex && belowIndex, "The desktop Index froze the ink");
  await page.evaluate(() => window.ink.dispose());
  await page.clock.runFor(1500);
  assert.deepEqual(await changes(), [0, 0, 0], "Ink continued after disposal");
}

async function checkSheetRecovery(page) {
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector("canvas");
    let strip;
    const renderer = window.gallery.stage(canvas, frame => { strip = frame.strip; });
    const photo = { id: "good", width: 10, height: 10, palette: [], src: canvas.toDataURL() };
    const scene = { photo, variant: "B", mono: false, song: "midnight" };
    const broken = { ...photo, id: "broken", src: "data:image/png,invalid" };
    await renderer.show(scene, undefined, true);
    const accepted = await renderer.show({ ...scene, photo: broken }, undefined, false);
    canvas.style.width = "780px";
    await renderer.show(scene);
    renderer.dispose();
    canvas.style.removeProperty("width");
    return { accepted, strip };
  });
  assert.equal(result.accepted, false);
  assert.ok(result.strip > 0, `Failed selection collapsed the sheet on resize: ${result.strip}px`);
}

async function checkInterruptedFade(page, action) {
  const pendingDrag = action === "held" || action === "settling";
  await page.evaluate(async ({ action, pendingDrag }) => {
    const canvas = document.querySelector("canvas");
    const stage = window.gallery.stage(canvas, () => {});
    const pick = { x: 400, y: 250, tone: {} };
    const scene = { variant: action === "skip" ? "B" : "A", mono: false, song: "midnight" };
    const photo = (id, colour) => ({
      id, width: 10, height: 10, palette: [{hex: "#0000ff", weight: .6}, {hex: "#0000ff", weight: .4}],
      src: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${colour}"/></svg>`),
    });
    const second = photo("second", "lime"), third = photo("third", "red");
    const fourth = photo("fourth", "red");
    await stage.show({ ...scene, photo: photo("first", "red") });
    const release = Promise.withResolvers();
    const decode = HTMLImageElement.prototype.decode;
    const ready = [];
    HTMLImageElement.prototype.decode = function () {
      const loaded = decode.call(this);
      ready.push(loaded);
      if (pendingDrag && this.src !== second.src) return loaded;
      return Promise.all([loaded, release.promise]);
    };
    const selected = { ...scene, photo: second, next: action === "pick" ? undefined : third };
    try {
      await stage.show(selected, pick);
      await Promise.all(ready);
    } finally {
      HTMLImageElement.prototype.decode = decode;
    }
    const next = transition => stage.show({ ...scene, photo: third, previous: second }, transition);
    window.interrupt = {
      release: release.resolve, dispose: stage.dispose,
      // Start in the corner so the centre pixel stays put for the exact comparison.
      pick: () => next({ ...pick, x: 25, y: 25 }), step: () => next({ step: 1 }),
      skip: () => stage.show({ ...scene, photo: fourth, previous: third }, { step: 1 }),
      variant: () => stage.show({ ...selected, variant: "B" }),
      sheet: () => stage.show(selected, undefined, true),
      drag: dx => stage.drag(dx, "midnight"), commit: () => next({ step: 1, drag: -240 }), cancel: stage.settle,
      pixel: (x = 400) => Array.from(canvas.getContext("2d").getImageData(x, 250, 1, 1).data),
    };
  }, { action, pendingDrag });
  await page.clock.runFor(1400);
  const pixel = x => page.evaluate(x => window.interrupt.pixel(x), x);
  const run = key => page.evaluate(key => window.interrupt[key](), key);
  const lateDecode = pendingDrag || action === "lateVariant";
  if (pendingDrag) {
    const edge = await pixel(575);
    await page.evaluate(() => window.interrupt.drag(-30));
    assert.notDeepEqual(await pixel(575), edge, "The drag never moved the preview");
    await run(action === "held" ? "release" : "cancel");
    await page.clock.runFor(32);
    await run(action === "held" ? "cancel" : "release");
  } else if (action === "lateVariant") {
    await run("variant");
    await page.clock.runFor(480);
    await run("release");
  } else {
    await run("release");
    await page.clock.runFor(112);
  }
  const during = await pixel();
  if (lateDecode) assert.deepEqual(during, [0, 0, 255, 255]);
  else assert.ok(during[1] > 0 && during[2] > 120, `Expected a blue to green fade, got ${during}`);
  if (lateDecode || action === "sheet" || action === "variant") {
    if (!lateDecode) await run(action);
    let before = during;
    for (let elapsed = 0; elapsed < 1000; elapsed += 16) {
      await page.clock.runFor(16);
      const after = await pixel();
      // A 400ms dissolve gains about 10 green levels per frame. Allow one frame of skew.
      assert.ok(after[1] >= before[1] - 1 && after[1] - before[1] < 24 && after[2] <= before[2] + 1,
        `${action} jumped from ${before} to ${after} in 16ms`);
      before = after;
    }
    assert.deepEqual(before, [0, 255, 0, 255], `${action} did not finish developing`);
    await run("dispose");
    return;
  }
  const dragging = action === "commit" || action === "cancel";
  if (dragging) await page.evaluate(() => window.interrupt.drag(-30));
  else await run(action);
  await page.clock.runFor(32);
  const outgoing = await pixel();
  // WebKit can round a channel by one when resampling the moving print.
  const checkBlend = pixel => assert.ok(pixel.every((value, i) => Math.abs(value - during[i]) <= 1),
    `${action} changed the outgoing blend from ${during} to ${pixel}`);
  if (action === "skip") {
    assert.ok(outgoing[0] > 0 && outgoing[1] <= during[1] && outgoing[2] > 120,
      `Skipping a neighbour lost the outgoing blend: ${during} to ${outgoing}`);
  } else if (action === "pick") assert.deepEqual(outgoing, during, "A new pick flashed the incoming print at full opacity");
  else checkBlend(outgoing);
  if (dragging) {
    await page.evaluate(() => window.interrupt.drag(-240));
    checkBlend(await pixel(180));
    await run(action);
    await page.clock.runFor(32);
    checkBlend(await pixel(270));
    if (action === "cancel") {
      await page.clock.runFor(240);
      const settling = await pixel();
      assert.ok(settling[1] > during[1] && settling[2] > 0, `Cancelled drag did not resume the fade: ${settling}`);
    }
  }
  await page.clock.runFor(1400);
  const final = await pixel();
  assert.deepEqual(final, action === "cancel" ? [0, 255, 0, 255] : [255, 0, 0, 255], `${action} left the wrong print`);
  await run("dispose");
}

async function checkStalledWorker(page) {
  const committed = await page.evaluate(async () => {
    const sent = Promise.withResolvers();
    const Native = window.Worker;
    window.Worker = class {
      postMessage() { sent.resolve(); }
      terminate() {}
    };
    const canvas = document.querySelector("canvas");
    const stage = window.gallery.stage(canvas, () => {});
    const photo = id => ({
      id, width: 10, height: 10, palette: [],
      src: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${id}"/></svg>`),
    });
    const scene = { photo: photo("red"), next: photo("lime"), variant: "B", mono: false, song: "midnight" };
    try {
      await stage.show(scene);
      await Promise.race([sent.promise, new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Neighbour never reached the worker")), 3000))]);
      return await Promise.race([
        stage.show({ ...scene, photo: scene.next, next: undefined }, { step: 1 }),
        new Promise(resolve => requestAnimationFrame(() => resolve(false))),
      ]);
    } finally {
      stage.dispose();
      window.Worker = Native;
    }
  });
  assert.ok(committed, "A silent worker held back the decoded neighbour past the next frame");
}

async function checkWorker(page) {
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const pixels = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const scene = colour => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
        <rect width="100" height="100" fill="${colour}"/><rect width="40" height="100" fill="blue"/></svg>`;
      const photo = { id: colour, width: 100, height: 100, palette: [], src: `data:image/svg+xml,${encodeURIComponent(svg)}` };
      return { photo, variant: "B", mono: false, song: "midnight" };
    };
    const opening = { ...scene("gold"), previous: scene("red").photo, next: scene("lime").photo };
    async function drag(renderer) {
      const proto = CanvasRenderingContext2D.prototype;
      const read = proto.getImageData;
      let reads = 0;
      proto.getImageData = function (...args) {
        reads++;
        return read.apply(this, args);
      };
      try {
        await renderer.drag(600, opening.song);
      } finally {
        proto.getImageData = read;
      }
      return { reads, frame: pixels(), centre: renderer.sample(400, 250).rgb };
    }
    const Native = window.Worker;
    const prepared = Promise.withResolvers();
    let responses = 0;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("error", () => prepared.reject(new Error("Worker failed to load")));
        this.addEventListener("message", () => {
          if (++responses === 2) prepared.resolve();
        });
      }
    };
    const stage = window.gallery.stage(canvas, () => {});
    try {
      await stage.show(opening);
      await Promise.race([prepared.promise, new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Missing neighbour lighting")), 3000))]);
      await new Promise(requestAnimationFrame);
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const preview = reduced ? undefined : await drag(stage);
      const old = stage.show(scene("red"), { step: 1 });
      const latest = stage.show(scene("lime"), { step: 1 });
      const accepted = await Promise.all([old, latest]);
      // Let the real slide settle before comparing it with the local renderer.
      await new Promise(resolve => {
        const start = performance.now();
        function settled(now) {
          if (now - start > 810) resolve();
          else requestAnimationFrame(settled);
        }
        requestAnimationFrame(settled);
      });
      const actual = pixels();
      const centre = stage.sample(400, 250).rgb;
      stage.dispose();
      window.Worker = undefined;
      const fallback = window.gallery.stage(canvas, () => {});
      await fallback.show(scene("lime"), { step: 1 });
      const expected = pixels();
      let dragResult;
      if (preview) {
        await fallback.show(opening);
        const local = await drag(fallback);
        dragResult = {
          equal: preview.frame.every((v, i) => v === local.frame[i]),
          centre: preview.centre, reads: preview.reads, localReads: local.reads,
        };
      }
      fallback.dispose();
      return { accepted, centre, responses, equal: actual.every((v, i) => v === expected[i]), drag: dragResult };
    } finally {
      window.Worker = Native;
    }
  });
  assert.deepEqual(result.accepted, [false, true], "A superseded step replaced the latest selection");
  assert.deepEqual(result.centre, [0, 255, 0]);
  assert.equal(result.responses, 2, "The lighting worker did not return both frames");
  assert.ok(result.equal, "Worker and fallback painted different pixels");
  if (result.drag) {
    assert.deepEqual(result.drag.centre, [255, 0, 0], "Drag did not bring the red print into view");
    assert.ok(result.drag.equal, "Worker and fallback painted different drag previews");
    assert.ok(result.drag.localReads > 0, "Drag did not sample the neighbour without a worker");
    assert.equal(result.drag.reads, 0, "Drag resampled a neighbour already prepared by the worker");
  }
}

export async function verifyGallery(browser) {
  const worker = await build({ entryPoints: ["lib/gallery/light.worker.ts"], bundle: true, write: false });
  const { outputFiles } = await build({
    stdin: {
      contents: `export { stage } from "./lib/gallery/stage";
        export { signature } from "./lib/gallery/ink";
        export { framing, surface } from "./lib/gallery/layout";`,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, globalName: "gallery",
    define: { "import.meta.url": '"https://gallery.invalid/stage.js"' },
  });
  for (const reducedMotion of ["reduce", "no-preference"]) {
    const page = await browser.newPage({ reducedMotion, serviceWorkers: "block" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.route("**/*", route => route.abort());
      await page.route("https://gallery.invalid/light.worker.ts", route =>
        route.fulfill({ contentType: "text/javascript", body: worker.outputFiles[0].text }));
      await page.route("https://gallery.invalid/", route => route.fulfill({ contentType: "text/html", body: `<style>
        body { --folio-dark:#111111; --folio-light:#eeeeee; --folio-glow:#777777; --folio-flare:#eeeeee; --folio-field:#111111 }
        canvas { width: 800px; height: 500px }
      </style><canvas></canvas>` }));
      await page.goto("https://gallery.invalid/");
      await page.addScriptTag({ content: outputFiles[0].text });
      await checkStalledWorker(page);
      await checkWorker(page);
      await page.evaluate(() => { window.Worker = undefined; });
      await checkSheetRecovery(page);
      await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
      await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
      if (reducedMotion === "no-preference") {
        await checkOpening(page);
        for (const action of ["pick", "step", "skip", "commit", "cancel", "lateVariant", "sheet", "held", "settling", "variant"]) {
          await checkInterruptedFade(page, action);
        }
      }
      await page.evaluate(() => {
        const canvas = document.querySelector("canvas");
        const stage = window.gallery.stage(canvas, () => {});
        const photo = id => ({
          id, width: 10, height: 10, palette: [],
          src: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${id}"/></svg>`),
        });
        const [red, green, blue, yellow] = ["red", "lime", "blue", "yellow"].map(photo);
        const row = [red, green, blue, yellow];
        const left = Promise.withResolvers(), right = Promise.withResolvers();
        const native = HTMLImageElement.prototype.decode;
        const decodes = [];
        HTMLImageElement.prototype.decode = function () {
          const ready = native.call(this);
          decodes.push(ready);
          if (this.src === blue.src) return ready.then(() => left.promise);
          if (this.src === yellow.src) return ready.then(() => right.promise);
          return ready;
        };
        const options = { variant: "B", mono: false, song: "midnight" };
        const committed = [];
        const readPixels = CanvasRenderingContext2D.prototype.getImageData;
        let fullReads = 0;
        CanvasRenderingContext2D.prototype.getImageData = function (...args) {
          if (args[2] === 800 && args[3] === 500) fullReads++;
          return readPixels.apply(this, args);
        };
        window.prints = {
          fullReads: () => fullReads,
          async show(step) {
            const scene = step ? { previous: red, photo: green, next: yellow } : { previous: blue, photo: red, next: green };
            void stage.show({ ...options, ...scene }, step ? { step: 1 } : undefined).then(ok => committed.push(ok));
            await Promise.all(decodes);
          },
          read() {
            const pixel = x => [...canvas.getContext("2d").getImageData(x, 250, 1, 1).data].slice(0, 3);
            return { committed, centre: pixel(400), left: pixel(20), right: pixel(780), exposed: [stage.exposed(-1), stage.exposed(1)] };
          },
          drag: () => stage.drag(170, "midnight"), settle: stage.settle,
          async pinDuringDrag() {
            const drag = stage.drag(-250, "midnight");
            stage.pin("lemon");
            const pinned = canvas.toDataURL();
            await drag;
            const unchanged = canvas.toDataURL() === pinned;
            stage.pin();
            return unchanged;
          },
          sample: () => stage.sample(400, 250).rgb,
          step(index, step) {
            return stage.show({ ...options, photo: row[index], previous: row[index - 1], next: row[index + 1] }, { step });
          },
          pair(index) {
            return stage.show({ ...options, photo: row[index], previous: row[1 - index], next: row[1 - index] }, { step: 1 });
          },
          greenCentre() {
            const line = canvas.getContext("2d").getImageData(0, 250, 800, 1).data;
            const green = [];
            for (let x = 0; x < 800; x++) {
              if (line[x * 4] === 0 && line[x * 4 + 1] === 255 && line[x * 4 + 2] === 0) green.push(x);
            }
            return (green[0] + green.at(-1)) / 2;
          },
          async stepWhileSettling() {
            const scene = { ...options, previous: green, photo: blue };
            const pending = stage.show(scene, { step: 1 });
            stage.settle();
            return pending;
          },
          releaseOld: left.resolve, releaseNew: right.resolve,
          dispose() {
            CanvasRenderingContext2D.prototype.getImageData = readPixels;
            HTMLImageElement.prototype.decode = native;
            stage.dispose();
          },
        };
      });
      const read = () => page.evaluate(() => window.prints.read());
      await page.evaluate(() => window.prints.show(false));
      await page.clock.runFor(32);
      const opening = await read();
      assert.deepEqual(opening.committed, [true], `${reducedMotion}: opening waited for an undecoded neighbour`);
      assert.deepEqual(opening.centre, [255, 0, 0]);
      assert.deepEqual(opening.exposed, [false, true]);
      await page.evaluate(() => window.prints.show(true));
      await page.clock.runFor(32);
      assert.deepEqual((await read()).committed, [true, true], `${reducedMotion}: step waited for an undecoded neighbour`);
      await page.clock.runFor(900);
      const stepped = await read();
      assert.deepEqual(stepped.centre, [0, 255, 0]);
      assert.deepEqual(stepped.exposed, [true, false]);
      await page.evaluate(() => window.prints.releaseOld());
      await page.clock.runFor(32);
      assert.deepEqual(await read(), stepped, "A late image from the old scene changed the new print");
      if (reducedMotion === "no-preference") {
        await page.evaluate(() => window.prints.drag());
      }
      const held = await read();
      if (reducedMotion === "no-preference") assert.notDeepEqual(held, stepped, "Drag did not move the row");
      await page.evaluate(() => window.prints.releaseNew());
      await page.clock.runFor(32);
      if (reducedMotion === "no-preference") {
        assert.deepEqual(await read(), held, "A late image interrupted the drag");
        await page.evaluate(() => window.prints.settle());
        await page.clock.runFor(400);
      }
      const final = await read();
      assert.deepEqual(final.exposed, [true, true]);
      assert.deepEqual(final.centre, stepped.centre);
      assert.ok(final.right[0] > 245 && final.right[1] > 245 && final.right[2] < 10, "Missing yellow neighbour");
      assert.equal(await page.evaluate(() => window.prints.stepWhileSettling()), true, "An old gesture cancelled a new selection");
      await page.clock.runFor(16);
      assert.deepEqual(await page.evaluate(() => window.prints.sample()), (await read()).centre, "Cursor jumped ahead of the slide");
      await page.clock.runFor(900);
      assert.deepEqual((await read()).centre, [0, 0, 255]);
      assert.deepEqual(await page.evaluate(() => window.prints.sample()), [0, 0, 255]);
      for (const target of [2, 0]) {
        await page.evaluate(() => window.prints.step(1, -1));
        await page.clock.runFor(144);
        const before = await page.evaluate(() => window.prints.greenCentre());
        await page.evaluate(index => window.prints.step(index, index === 2 ? 1 : -1), target);
        await page.clock.runFor(16);
        const after = await page.evaluate(() => window.prints.greenCentre());
        if (reducedMotion === "no-preference") {
          assert.ok(before > 0 && before < 400, "The green print should still be entering from the left");
          assert.ok(Math.abs(after - before) < 60, `Interrupted step jumped from ${before} to ${after}`);
          await page.clock.runFor(900);
        }
        assert.deepEqual((await read()).centre, target === 2 ? [0, 0, 255] : [255, 0, 0]);
      }
      for (const index of [1, 2, 3]) {
        await page.evaluate(i => window.prints.step(i, 1), index);
        await page.clock.runFor(48);
      }
      await page.clock.runFor(736);
      const arriving = await read();
      assert.deepEqual(arriving.centre, [255, 255, 0]);
      const blue = ([r, g, b]) => r < 10 && g < 10 && b > 245;
      assert.ok(blue(arriving.left), `Expected blue beside yellow before settling, got ${arriving.left}`);
      await page.clock.runFor(64);
      assert.ok(blue((await read()).left), "The print beside yellow changed as the row settled");
      await page.evaluate(() => {
        void window.prints.step(2, -1);
        return window.prints.step(1, -1);
      });
      await page.clock.runFor(784);
      assert.ok(blue((await read()).right), "A superseded step left the wrong neighbour beside green");
      await page.clock.runFor(64);
      assert.ok(blue((await read()).right));
      if (reducedMotion === "no-preference") {
        assert.ok(await page.evaluate(() => window.prints.pinDuringDrag()), "A pending drag redrew the old palette");
        await page.evaluate(() => window.prints.step(0, -1));
        await page.clock.runFor(900);
        const committed = await page.evaluate(() => Promise.all([
          window.prints.step(1, 1), window.prints.step(2, 1), window.prints.step(1, -1),
        ]));
        assert.deepEqual(committed, [false, false, true]);
        await page.clock.runFor(144);
        const x = await page.evaluate(() => window.prints.greenCentre());
        assert.ok(x > 400 && x < 800, `The right neighbour entered from the wrong side at ${x}`);
        await page.clock.runFor(900);
        assert.deepEqual((await read()).centre, [0, 255, 0]);
        await page.evaluate(() => window.prints.pair(0));
        await page.clock.runFor(900);
        await page.evaluate(() => window.prints.pair(1));
        await page.clock.runFor(96);
        await page.evaluate(() => window.prints.pair(0));
        await page.clock.runFor(96);
        assert.deepEqual((await read()).centre, [0, 255, 0], "Two Right presses should carry the second print through the centre");
        await page.clock.runFor(900);
        assert.deepEqual((await read()).centre, [255, 0, 0]);
      }
      assert.equal(await page.evaluate(() => window.prints.fullReads()), 0, "Navigation read the entire canvas without any ripples");
      await page.evaluate(() => window.prints.dispose());
      await checkInk(page, reducedMotion);
      assert.deepEqual(errors, []);
      console.log(`Gallery: ${reducedMotion} opening, step, late neighbours and ink bands passed.`);
    } finally {
      await page.close();
    }
  }
}
