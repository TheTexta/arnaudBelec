// Isolated synthetic verification. Never loads .env, uses a real catalogue, logs
// in, initializes CMS/Postgres, or allows outbound provider/browser requests.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as portProbe } from "node:net";
import { createWriteStream } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import sharp from "sharp";
import { rgbToHex, rgbToLab } from "../lib/palette/oklab-k-medoids.mjs";

const build = process.argv[2] === "--build";
if (process.argv.length > (build ? 3 : 2)) throw new Error("Usage: node scripts/verify-palette-browser.mjs [--build]");
const root = fileURLToPath(new URL("../", import.meta.url));
const output = ".local/palette-validation";
const evidence = join(root, output);
const distDir = `${output}/build`;
await mkdir(evidence, { recursive: true, mode: 0o700 });
if (!build) {
  await access(join(root, distDir, "BUILD_ID")).catch(() => {
    throw new Error("Run node scripts/verify-palette-browser.mjs --build first.");
  });
}

const red = [220, 20, 35], gold = [235, 190, 20], violet = [160, 35, 190];
const blue = [30, 80, 220], green = [20, 180, 70], grey = [82, 82, 82];
const fixtures = [
  { swatches: [], halves: [blue, green] },
  { swatches: [red], halves: [red, red], chord: 5 },
  { swatches: [gold, blue], halves: [gold, gold], chord: 0 },
  {
    swatches: [violet, [206, 71, 120], [245, 110, 30], [225, 201, 177], [125, 13, 0], grey, green],
    halves: [violet, violet], chord: 6,
  },
  { swatches: [red, gold, violet], halves: [grey, grey] },
];
const catalogue = fixtures.map(({ swatches }, index) => {
  const id = `42345678-1234-4234-8234-123456789ab${index}`;
  const title = index === 4 ? "Synthetic keyboard match" : `Synthetic ${swatches.length}-colour print`;
  return {
    id, storage_path: `uploads/${id}.png`, storage_provider: "supabase",
    filename: `synthetic-palette-${index}.png`, image_width: 320, image_height: 240,
    title, alt_text: title, background_hex: null,
    // Return the rows out of order so the keyboard match also checks rank ordering.
    palette: swatches.map((channels, i) => {
      const [lab_l, lab_a, lab_b] = rgbToLab(channels);
      return { rank: i + 1, hex: rgbToHex(channels), lab_l, lab_a, lab_b, weight: 1 / swatches.length };
    }).reverse(),
  };
});
const storagePath = photo => `/storage/v1/object/public/arnaudbelec/${photo.storage_path}`;
const images = new Map(await Promise.all(fixtures.map(async ({ halves }, index) => {
  const blocks = halves.map((channels, i) =>
    `<rect x="${i * 160}" width="160" height="240" fill="${rgbToHex(channels)}"/>`).join("");
  const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">${blocks}</svg>`)).png().toBuffer();
  return [storagePath(catalogue[index]), png];
})));
const backend = createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/rest/v1/arnaud_photographs") {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(catalogue.slice(Number(url.searchParams.get("offset") || 0))));
    return;
  }
  const image = images.get(url.pathname);
  if (image) {
    response.writeHead(200, { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" });
    response.end(image);
    return;
  }
  response.writeHead(404).end();
});
await new Promise((resolve, reject) => { backend.once("error", reject); backend.listen(0, "127.0.0.1", resolve); });
const backendOrigin = `http://127.0.0.1:${backend.address().port}`;
const probe = portProbe();
await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const offline = fileURLToPath(new URL("./validation/preload.mjs", import.meta.url));
const bootstrap = `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(import.meta.url)});
 const config=require('next/dist/server/config');const load=config.default;require.cache[require.resolve('next/dist/server/config')].exports={...config,__esModule:true,default:async(...args)=>({...await load(...args),distDir:${JSON.stringify(distDir)}})};
const setup=require('next/dist/lib/verify-typescript-setup');require.cache[require.resolve('next/dist/lib/verify-typescript-setup')].exports={...setup,__esModule:true,verifyTypeScriptSetup:async()=>({version:require('typescript').version})};
const fs=require('node:fs');const path=require('node:path');const protectedFiles=new Set(${JSON.stringify(["tsconfig.json", "next-env.d.ts", "payload-types.ts", "app/(payload)/cms/importMap.ts"].map(file => join(root, file)))});const protectedFile=file=>protectedFiles.has(path.resolve(String(file)));const syncWrite=fs.writeFileSync;fs.writeFileSync=(file,...args)=>protectedFile(file)?undefined:syncWrite(file,...args);const promiseWrite=fs.promises.writeFile;fs.promises.writeFile=(file,...args)=>protectedFile(file)?Promise.resolve():promiseWrite(file,...args);const callbackWrite=fs.writeFile;fs.writeFile=(file,...args)=>protectedFile(file)?queueMicrotask(()=>args.at(-1)(null)):callbackWrite(file,...args);`;
const log = createWriteStream(join(evidence, build ? "build.log" : "browser-server.log"), { flags: "w", mode: 0o600 });
const command = build ? ["build", "--webpack"] : ["start", "--hostname", "127.0.0.1", "--port", String(port)];
const child = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), ...command], {
  cwd: root, env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
    NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", ARNAUD_CMS_ENABLED: "false", ARNAUD_SITE_EXPANSION_ENABLED: "false",
    ARNAUD_NEWSLETTER_ENABLED: "false", ARNAUD_UPLOAD_STORAGE: "supabase",
    // Next inlines build-time public variables. Supply the ephemeral port only to next start.
    ...(!build && { NEXT_PUBLIC_SUPABASE_URL: backendOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-fixture-only" }),
    NODE_OPTIONS: `--import=${JSON.stringify(offline)} --import=data:text/javascript,${encodeURIComponent(bootstrap)}` },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
const exited = new Promise(resolve => child.once("close", resolve));
const checks = [];
const galleryPath = photo => `/?photo=${photo.id}&mode=all`;
const legacyPath = photo => `/photos/${encodeURIComponent(photo.filename)}`;

async function checkRedirect(page, from, to) {
  const response = await page.goto(origin + from);
  const redirect = await response.request().redirectedFrom()?.response();
  assert.equal(redirect?.status(), 307, `Expected a redirect from ${from}`);
  assert.equal(redirect.headers().location, to, from);
  assert.equal(response.status(), 200, to);
  assert.equal(page.url(), origin + to);
  return { from, to, status: redirect.status() };
}

async function waitForPrint(page, photo, fallback) {
  await page.waitForFunction(({ title, src, fallback }) => {
    const gallery = document.querySelector("main.gallery");
    const print = gallery?.querySelector("img.gallery-print");
    const canvas = gallery?.querySelector("canvas.plate");
    if (print?.alt !== title || print.src !== src || !print.complete || !print.naturalWidth) return false;
    const { width, height } = print.getBoundingClientRect();
    return width > 0 && height > 0 && gallery.hasAttribute("data-fallback") === fallback
      && getComputedStyle(canvas).visibility === (fallback ? "hidden" : "visible")
      && getComputedStyle(print).visibility === "visible";
  }, { title: photo.title, src: backendOrigin + storagePath(photo), fallback });
}

async function watchReducedMotionJump(page, title) {
  await page.evaluate(({ title, grey }) => {
    const gallery = document.querySelector("main.gallery");
    const canvas = gallery.querySelector("canvas.plate");
    const centre = () => [...canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data].slice(0, 3);
    window.printFrames = [];
    const observer = new MutationObserver(() => {
      if (gallery.querySelector(".gallery-print")?.alt !== title) return;
      observer.disconnect();
      const record = () => {
        const pixel = centre();
        if (String(pixel) !== String(window.printFrames.at(-1))) window.printFrames.push(pixel);
        if (String(pixel) !== String(grey)) requestAnimationFrame(record);
      };
      record();
    });
    observer.observe(gallery, { subtree: true, childList: true });
  }, { title, grey });
}

function localRequests(route) {
  const url = new URL(route.request().url());
  if (url.origin === origin || (url.origin === backendOrigin && images.has(url.pathname))) return route.continue();
  return route.abort("blockedbyclient");
}

async function checkWithoutScript(browser, width) {
  const touch = width === 390;
  const page = await browser.newPage({
    viewport: { width, height: touch ? 844 : 900 }, hasTouch: touch, javaScriptEnabled: false,
  });
  try {
    await page.route("**/*", localRequests);
    await page.goto(origin + "/");
    for (const [direction, photo] of [["Next", catalogue[1]], ["Previous", catalogue[0]]]) {
      const arrow = page.getByRole("link", { name: `${direction} photograph` });
      const box = await arrow.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize().height, `${direction} arrow outside viewport`);
      await Promise.all([page.waitForURL(origin + galleryPath(photo)), touch ? arrow.tap() : arrow.click()]);
      assert.equal(await page.locator(".gallery-print").getAttribute("alt"), photo.title);
    }
  } finally { await page.close(); }
}

async function checkIndexPrint(page, touch, photo, match) {
  await page.goto(origin + galleryPath(photo));
  await waitForPrint(page, photo, true);
  await page.getByRole("button", { name: "Index", exact: true }).click();
  await page.locator(".gallery-print").evaluate(async image => {
    await Promise.all(image.getAnimations().map(animation => animation.finished));
  });
  const row = await page.locator(".index-photo-selection").boundingBox();
  const print = await page.locator(".gallery-print").boundingBox();
  assert.ok(Math.abs(row.height - print.height) < 1, "The Index selection and fallback print have different heights");
  const x = Math.ceil(Math.max(row.x, print.x)) + 40;
  const y = Math.ceil(Math.max(row.y, print.y)) + 40;
  const pixel = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  assert.deepEqual([...await sharp(pixel).removeAlpha().raw().toBuffer()], red, "Index covered the HTML photograph");
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.getByRole("dialog", { name: "Index" }).waitFor({ state: "hidden" });
  await waitForPrint(page, match, true);
  assert.equal(page.url(), origin + galleryPath(match), "Selecting the visible fallback print only dismissed the Index");
}

let browser;
try {
  if (build) {
    assert.equal(await exited, 0, `Synthetic Webpack build failed; see ${join(evidence, "build.log")}`);
    console.log("Isolated synthetic production Webpack build passed. TypeScript is verified separately by npm run typecheck.");
  } else {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Synthetic Next server did not become ready.")), 30000);
      const collect = chunk => { if (chunk.toString().includes("Ready in")) { clearTimeout(timeout); resolve(); } };
      child.stdout.on("data", collect); child.stderr.on("data", collect);
      child.once("error", error => { clearTimeout(timeout); reject(error); });
      child.once("exit", () => { clearTimeout(timeout); reject(new Error("Synthetic Next server exited before readiness.")); });
    });
    const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const [probePhoto, one, two, seven, keyboardMatch] = catalogue;
    const redirects = [], swatchMatches = [];
    for (const width of [390, 1440]) await checkWithoutScript(browser, width);
    for (const width of [390, 1440]) for (const mode of ["canvas", "html-fallback", "reduced-motion"]) {
      const fallback = mode === "html-fallback", reduced = mode === "reduced-motion", touch = width === 390;
      const context = await browser.newContext({
        viewport: { width, height: 1000 }, reducedMotion: reduced ? "reduce" : "no-preference",
        hasTouch: touch, serviceWorkers: "block",
      });
      await context.addInitScript(({ fallback }) => {
        window.__paletteChords = [];
        window.addEventListener("arnaud:colour-chord", event => window.__paletteChords.push(event.detail));
        if (fallback) {
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            return kind === "2d" && this.matches("canvas.plate") ? null : getContext.call(this, kind, ...args);
          };
        }
      }, { fallback });
      await context.route("**/*", localRequests);
      try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        const chords = () => page.evaluate(() => window.__paletteChords);
        const related = page.getByRole("button", { name: /^Follow / });
        redirects.push({ ...await checkRedirect(page, "/photos", "/"), width, mode });
        await waitForPrint(page, probePhoto, fallback);

        for (const [index, photo] of [probePhoto, one, two, seven].entries()) {
          redirects.push({ ...await checkRedirect(page, legacyPath(photo), galleryPath(photo)), width, mode });
          await waitForPrint(page, photo, fallback);
          const count = fixtures[index].swatches.length;
          await page.evaluate(() => document.fonts.ready);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            `${photo.title} overflows at ${width}px`);
          if (count === 0) {
            assert.equal(await related.count(), 0, "A print with no palette or background must not invent a keyboard colour match.");
            await page.keyboard.press("ArrowRight");
            await page.waitForURL(origin + galleryPath(one));
            await waitForPrint(page, one, fallback);
            assert.deepEqual(await chords(), [], "Row navigation must not emit a colour chord.");
          } else {
            if (reduced) await watchReducedMotionJump(page, keyboardMatch.title);
            const colour = ["Crimson", "Amber", "Violet"][index - 1];
            const follow = page.getByRole("button", { name: `Follow ${colour}`, exact: true });
            await follow.press("Enter");
            await page.waitForURL(origin + galleryPath(keyboardMatch));
            await waitForPrint(page, keyboardMatch, fallback);
            assert.deepEqual(await chords(), [fixtures[index].chord], `Expected one chord for ${photo.title}'s first swatch.`);
            if (reduced) {
              await page.waitForFunction(grey => String(window.printFrames.at(-1)) === String(grey), grey);
              const frames = await page.evaluate(() => window.printFrames);
              // Only the adjacent print can already have the destination decoded.
              if (photo !== seven || frames.length > 1) {
                const [r, g, b] = frames[0];
                assert.ok(r > g && g > b && b > gold[2] && r < gold[0], `Expected the gold-to-violet gradient: ${frames[0]}`);
                assert.deepEqual(frames.slice(1), [grey], "Reduced motion must swap the gradient for the print without fading");
              }
              await page.keyboard.press("Backspace");
              await waitForPrint(page, photo, false);
              await watchReducedMotionJump(page, keyboardMatch.title);
              await follow.press("Enter");
              await waitForPrint(page, keyboardMatch, false);
              assert.deepEqual(await page.evaluate(() => window.printFrames), [grey],
                "The reduced-motion canvas must show a cached print immediately.");
            }
          }
          assert.equal(await page.getByText("Photograph unavailable.", { exact: true }).count(), 0);
          checks.push({ photo: photo.title, count, width, mode, noOverflow: true, chords: await chords() });
        }

        if (fallback) {
          await checkIndexPrint(page, touch, one, keyboardMatch);
        } else {
          // The unanalysed print's blue and green halves match only later ranked swatches.
          for (const [x, rank, photo, chord] of [[0.4, 2, two, 6], [0.6, 7, seven, 2]]) {
            await page.goto(origin + galleryPath(probePhoto));
            await waitForPrint(page, probePhoto, false);
            const { height } = page.viewportSize();
            if (touch) await page.touchscreen.tap(width * x, height / 2);
            else await page.mouse.click(width * x, height / 2);
            await page.waitForURL(url => url.searchParams.get("photo") !== probePhoto.id);
            assert.equal(page.url(), origin + galleryPath(photo), `Expected colour sampling to match swatch rank ${rank}.`);
            await waitForPrint(page, photo, false);
            assert.deepEqual(await chords(), [chord], `The sampled colour must match swatch rank ${rank}.`);
            swatchMatches.push({ rank, photo: photo.title, width, mode, chord });
          }
          if (reduced && !touch) {
            await page.setViewportSize({ width: 480, height: 500 });
            await page.goto(origin + galleryPath(one));
            await waitForPrint(page, one, false);
            await page.locator(".open-index").click();
            const rail = await page.locator(".index-row nav").boundingBox();
            const pixel = await page.screenshot({ clip: { x: Math.round(rail.width + 240), y: 250, width: 1, height: 1 } });
            assert.deepEqual([...await sharp(pixel).removeAlpha().raw().toBuffer()], red, "Short Index did not push the print with the rail");
            await page.setViewportSize({ width, height: 1000 });
            await page.addInitScript(() => {
              const decode = Image.prototype.decode;
              Image.prototype.decode = function () {
                return this.crossOrigin === "anonymous" ? Promise.reject(new Error("No canvas decode")) : decode.call(this);
              };
            });
            await checkIndexPrint(page, touch, one, keyboardMatch);
          }
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
    await writeFile(join(evidence, "browser-checks.json"), `${JSON.stringify({ checks, redirects, swatchMatches }, null, 2)}\n`, { mode: 0o600 });
    console.log(`Passed ${checks.length} synthetic gallery cases, ${redirects.length} legacy redirects and ${swatchMatches.length} later-swatch colour matches.`);
    console.log("Mobile and desktop: no-script arrows and HTML fallback selection in the Index passed.");
  }
} finally {
  await browser?.close();
  if (child.exitCode === null && child.signalCode === null) { child.kill("SIGTERM"); await exited; }
  await new Promise(resolve => backend.close(resolve));
  log.end();
}
