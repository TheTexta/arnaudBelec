import assert from "node:assert/strict";
import { build } from "esbuild";

const colourMatch = 2;
const matchURL = `https://photos.invalid/${colourMatch}`;

export async function verifyGalleryControls(browser) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(), loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { Gallery } from "./components/site/gallery/Gallery";
        import { IndexGallery } from "./components/site/GallerySession";
        import "./components/site/portfolio.css";
        const root = createRoot(document.querySelector("#gallery"));
        const dialog = document.querySelector("dialog");
        const photos = ["#111111", "#0000ff", "#ff0000", "#aaff00", "#ffffff"].map((hex, i) => ({
          id: String(i), filename: String(i), src: "https://photos.invalid/" + i,
          width: 600, height: 400, backgroundHex: hex,
          palette: i === ${colourMatch} ? [{hex, weight: .6}, {hex: "#ffff00", weight: .4}] : [{hex, weight: 1}],
        }));
        const gallery = <Gallery photographs={photos} opening={{id:"0",mode:"all"}} variant="B"
          requested={{id:"0",mode:"all"}} groups={{colourPhotoIds:[],monochromePhotoIds:[]}} />;
        const index = { row: dialog.querySelector(".index-row"), controls: dialog.querySelector(".slot"),
          dismiss: () => window.toggleIndex(false) };
        window.toggleIndex = open => {
          if (open) dialog.showModal(); else dialog.close();
          root.render(<IndexGallery value={open ? index : null}>{gallery}</IndexGallery>);
        };
        window.toggleIndex(false);`,
    },
    bundle: true, write: false, outfile: "gallery.js", jsx: "automatic",
    external: ["/portfolio/*"],
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}", "import.meta.url": '"https://gallery.invalid/"' },
  });
  for (const scenario of ["fade", "reduce", "supersede", "failed-pick", "unavailable", "step", "late-failure", "variant"]) {
    const reducedMotion = scenario === "fade" ? "no-preference" : "reduce";
    const page = await browser.newPage({ viewport: { width: 900, height: 650 }, reducedMotion, hasTouch: true });
    page.setDefaultTimeout(6000);
    const preview = Promise.withResolvers(), full = Promise.withResolvers();
    const neighbour = Promise.withResolvers();
    const stepping = scenario === "step" || scenario === "late-failure";
    const secondPick = scenario === "supersede" || scenario === "failed-pick";
    const fails = stepping || scenario === "failed-pick" || scenario === "unavailable" || scenario === "variant";
    const errors = [];
    let fullRequests = 0;
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.route("**/*", route => route.abort());
      await page.route("https://gallery.invalid/", route => route.fulfill({ contentType: "text/html", body: `
        <!doctype html><style>*{box-sizing:border-box;margin:0;padding:0;border:0;font:inherit}
        .sr-only{position:absolute;clip-path:inset(50%)}</style>
        <div class="portfolio entrance" data-palette="midnight">
          <div id="gallery"></div><dialog class="folio-index"><div class="index-row"></div><div class="slot"></div></dialog>
        </div>` }));
      await page.route("**/_next/image?*", async route => {
        const params = new URL(route.request().url()).searchParams;
        const target = params.get("url") === matchURL;
        const small = Number(params.get("w")) < 1920;
        if (target) {
          if (!small) fullRequests++;
          await (small ? preview : full).promise;
          if (!small && fails) return route.fulfill({ status: 404 });
        }
        if (scenario === "step" && params.get("url") === "https://photos.invalid/3") await neighbour.promise;
        const colour = target ? (small ? "blue" : "lime") : "red";
        await route.fulfill({ contentType: "image/svg+xml", body:
          `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${colour}"/></svg>` });
      });
      await page.goto("https://gallery.invalid/");
      await page.addStyleTag({ content: outputFiles.find(file => file.path.endsWith(".css")).text });
      await page.addScriptTag({ content: outputFiles.find(file => file.path.endsWith(".js")).text });
      await page.locator("canvas.plate").waitFor();
      const arrow = page.locator(".row-arrow").first();
      await arrow.hover();
      if (reducedMotion === "no-preference") {
        await page.waitForFunction(() => {
          const width = document.querySelector(".row-arrow path").getBoundingClientRect().width;
          const settled = width > 34 && width === window.lastWidth;
          window.lastWidth = width;
          return settled;
        });
      }
      const bounds = () => arrow.evaluate(button => {
        const path = button.querySelector("path").getBoundingClientRect();
        return [button.getBoundingClientRect().x, path.width];
      });
      const before = await bounds();
      await page.evaluate(() => window.toggleIndex(true));
      await page.locator("dialog .row-arrow").first().waitFor();
      const during = await bounds();
      assert.ok(before.every((v, i) => Math.abs(v - during[i]) < 1), `Index moved the arrow: ${before} to ${during}`);
      assert.ok(await page.locator("dialog .gallery-stepper").evaluate(stepper => {
        const rect = stepper.getBoundingClientRect();
        return stepper.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }), "Clicking the count must not hit the Index backdrop");
      await page.evaluate(() => window.toggleIndex(false));
      await page.locator("main .row-arrow").first().waitFor();
      if (scenario === "reduce") {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(() => window.toggleIndex(true));
        await page.locator("dialog .row-arrow").first().waitFor({ state: "hidden" });
        await page.setViewportSize({ width: 400, height: 844 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        await page.evaluate(() => window.toggleIndex(false));
        await page.waitForFunction(() => {
          const arrows = document.querySelectorAll("main .row-arrow svg");
          return arrows.length === 2 && [...arrows].every(svg =>
            svg.viewBox.baseVal.width > 0 && svg.viewBox.baseVal.width === svg.getBoundingClientRect().width);
        });
        await page.setViewportSize({ width: 900, height: 650 });
        await page.waitForFunction(() => document.querySelector(".plate").width === 900);
      }
      if (secondPick) await page.touchscreen.tap(450, 325);
      else await page.mouse.click(450, 325);
      await page.waitForFunction(() => document.querySelector(".gallery-stepper span").textContent.trim().startsWith("3"));
      await page.waitForFunction(() => {
        const canvas = document.querySelector("canvas.plate");
        const context = canvas.getContext("2d");
        const pixel = f => context.getImageData(canvas.width * f, canvas.height * f, 1, 1).data;
        const a = pixel(.37), b = pixel(.63);
        return a[0] > 200 && b[0] > 200 && Math.abs(a[1] - b[1]) > 20;
      });
      const waitForColour = channel => page.waitForFunction(key => {
        const canvas = document.querySelector("canvas.plate");
        const pixel = canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
        return pixel[key] > 210 && pixel[(key + 1) % 3] < 50 && pixel[(key + 2) % 3] < 50;
      }, channel);
      preview.resolve();
      await waitForColour(2);
      assert.equal(fullRequests, 1, "The canvas and readable print should share the pending download");
      const waitForCue = text => page.waitForFunction(text => {
        const cue = document.querySelector(".colour-cue");
        return !cue.hidden && (cue.querySelector(".cue-line") ?? cue).textContent === text;
      }, text);
      if (!fails && !secondPick) {
        await page.mouse.move(457, 325);
        await waitForCue("Blue");
      }
      if (stepping) await page.keyboard.press("ArrowRight");
      if (scenario === "late-failure") {
        await page.waitForFunction(() => document.querySelector(".sheet-toggle").innerText.startsWith("4"));
      }
      if (scenario === "variant") await page.keyboard.press("v");
      if (secondPick) {
        await page.touchscreen.tap(450, 325);
        await page.waitForFunction(() => document.querySelector(".gallery-stepper span").textContent.trim().startsWith("2"));
        await waitForColour(0);
      }
      const loaded = page.waitForEvent("requestfinished", request => {
        const params = new URL(request.url()).searchParams;
        return params.get("url") === matchURL && params.get("w") === "1920";
      });
      full.resolve();
      await loaded;
      if (scenario === "step") {
        await page.waitForFunction(() => {
          const image = document.querySelector(".gallery-print");
          return image.src === "https://photos.invalid/2" && image.complete && !image.naturalWidth;
        });
        neighbour.resolve();
        await page.waitForFunction(() => document.querySelector(".sheet-toggle").innerText.startsWith("4"));
      }
      if (secondPick) {
        await page.waitForFunction(() => document.querySelector(".gallery-print").complete);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        await waitForColour(0);
      }
      if (stepping || secondPick) {
        assert.equal(await page.getByRole("alert").count(), 0);
        await page.keyboard.press("Backspace");
        const expected = fails ? "1" : "3";
        await page.waitForFunction(number => document.querySelector(".sheet-toggle").innerText.startsWith(number) ||
          document.querySelector("[role=alert]"), expected);
        assert.equal((await page.locator(".sheet-toggle").innerText()).replace(/\s/g, ""), `${expected}/5`,
          `${scenario}: Backspace should return to the last available print`);
        assert.equal(await page.getByRole("alert").count(), 0);
        await waitForColour(fails ? 0 : 1);
      } else if (fails) {
        await page.getByRole("alert").waitFor();
        await page.waitForFunction(() => document.querySelector(".gallery-stepper span").textContent.trim().startsWith("1"));
        await page.locator("canvas.plate").waitFor();
        await waitForColour(0);
        if (scenario === "variant") {
          assert.equal(new URL(page.url()).searchParams.get("variant"), "A");
          assert.equal(await page.locator(".gallery").getAttribute("data-variant"), "A");
        }
      } else {
        await waitForColour(1);
        await page.locator('.touch-field[data-sample="rgb(0,255,0)"]').waitFor();
        await waitForCue("Olive");
        await page.mouse.click(457, 325);
        await page.waitForFunction(() => document.querySelector(".sheet-toggle").innerText.startsWith("4"));
      }
      assert.deepEqual(errors, []);
    } finally {
      full.resolve();
      preview.resolve();
      neighbour.resolve();
      await page.close();
    }
  }
}
