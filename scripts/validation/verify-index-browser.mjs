import assert from "node:assert/strict";
import { chromium } from "playwright";
import { verifyGalleryColour } from "./check-gallery-colour.mjs";
import { verifyGallery } from "./verify-gallery-browser.mjs";
import { verifyGalleryControls } from "./verify-gallery-controls.mjs";
import { verifySpreads } from "./verify-spreads-browser.mjs";

export async function verifyIndex(origin) {
  // Playwright's route handler runs only for the first URL in a redirect chain.
  // Chromium must also reject connections outside this server's address.
  const browser = await chromium.launch({
    args: [
      "--proxy-server=http://127.0.0.1:1",
      `--proxy-bypass-list=<-loopback>;${new URL(origin).host}`,
    ],
  });
  try {
    await verifyGallery(browser);
    await verifyGalleryControls(browser);
    await verifyGalleryColour(browser);
    await verifySpreads(browser);
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await context.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"),
    );
    await context.routeWebSocket("**/*", socket => socket.close());

    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const previewRequests = [];
    const fontRequests = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/index-previews") previewRequests.push(request);
      if (request.resourceType() === "font") fontRequests.push(new URL(request.url()).pathname);
    });

    assert.equal((await page.goto("/contact")).status(), 200);
    const index = page.getByRole("button", { name: "Index", exact: true });
    const dialog = page.getByRole("dialog", { name: "Index" });
    const header = page.locator("header.folio-head");
    assert.equal(await header.locator(".waveform").count(), 1);
    assert.equal(await header.getByRole("link").count(), 0);
    assert.equal(await header.getByRole("button").count(), 2);
    const trigger = await index.boundingBox();
    const sound = await header.locator(".waveform").boundingBox();
    assert.ok(trigger.x < page.viewportSize().width / 2 && sound.x > page.viewportSize().width / 2);
    assert.equal(previewRequests.length, 0, "Visiting Contact should not fetch Index previews.");
    const catalogue = page.waitForResponse(`${origin}/api/index-previews`);
    const cursor = page.locator(".folio-cursor");
    await index.hover();
    assert.equal(await cursor.getAttribute("data-mode"), "link");
    const swatch = () => cursor.evaluate(node => {
      const rim = getComputedStyle(node, "::before");
      const centre = getComputedStyle(node, "::after");
      return [rim.getPropertyValue("--cursor-sweep"), centre.backgroundColor, centre.scale];
    });
    const glow = await index.evaluate(node => getComputedStyle(node).getPropertyValue("--folio-glow").trim());
    const closed = ["120deg", `rgb(${[...Buffer.from(glow.slice(1), "hex")].join(", ")})`, "none"];
    assert.deepEqual(await swatch(), closed, "The first control should show a colour inside a closed ring");
    assert.equal(await cursor.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
    await index.click();
    await dialog.waitFor({ state: "visible" });
    await dialog.locator(".folio-cursor").waitFor({ state: "attached" });
    assert.ok(await dialog.getByRole("button", { name: "Close", exact: true }).isVisible());
    assert.equal((await dialog.locator(".index-close").boundingBox()).x, trigger.x);
    assert.equal((await dialog.locator(".waveform").boundingBox()).x, sound.x);
    assert.equal((await catalogue).status(), 200);
    assert.equal(previewRequests.length, 1);
    assert.equal(await dialog.getByRole("link", { name: "Contact" }).getAttribute("aria-current"), "page");

    // The Index pushes the live spread. Only other destinations get previews.
    const preview = dialog.locator(".index-preview");
    const spread = page.locator(".editorial-spread");
    const rail = await dialog.locator("nav").boundingBox();
    const shifted = await spread.boundingBox();
    assert.ok(rail && shifted && Math.abs(shifted.x - rail.width) < 1, "The rail and spread must share an edge.");
    assert.equal(await preview.locator("[data-destination]").count(), 0);
    await dialog.getByRole("link", { name: "Contact" }).hover();
    assert.deepEqual(await swatch(), closed, "An Index link lost the colour sample");
    assert.equal(await preview.locator("[data-destination]").count(), 0, "Contact should remain visible.");
    let bounds;
    await page.keyboard.press("Tab");
    await dialog.getByRole("link", { name: "Photography" }).focus();
    for (const name of ["Photography", "Films", "Fashion", "Journal", "Contact"]) {
      const link = dialog.getByRole("link", { name });
      assert.ok(await link.evaluate(node => node === document.activeElement), `Expected focus on ${name}.`);
      if (name === "Contact") {
        assert.equal(await preview.locator("[data-destination]").count(), 0);
      } else {
        const href = await link.getAttribute("href");
        const current = preview.locator(`.index-preview-track:not([data-pushing]) [data-destination="${href}"]`);
        await current.waitFor({ state: "visible" });
        assert.match(await current.evaluate(node => getComputedStyle(node).backgroundImage), /contact-flowers\.jpg/);
      }
      const box = await preview.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, `Missing ${name} preview.`);
      bounds ??= box;
      assert.deepEqual(box, bounds, `The Index moved while focusing ${name}.`);
      await page.keyboard.press("Tab");
    }

    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await index.evaluate(button => document.activeElement === button), "Closing Index should return focus to its trigger.");
    // Tabbing beyond the last link can blur the window and restore the
    // native pointer. Exercise dismissal with an active mouse separately.
    await index.click();
    await dialog.locator(".folio-cursor").waitFor({ state: "attached" });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.locator("body > .folio-cursor").waitFor({ state: "attached" });
    await index.click();
    await page.mouse.click(720, 350);
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await spread.boundingBox()).x, 0, "An outside click should restore the live spread.");

    await page.keyboard.press("i");
    await dialog.getByRole("link", { name: "Journal" }).press("Enter");
    await page.waitForURL("/blog");
    await page.getByRole("heading", { name: "Journal", exact: true }).waitFor({ state: "visible" });
    await dialog.waitFor({ state: "hidden" });

    for (const [path, name] of [["/video?film=second", "Films"], ["/blog?page=2", "Journal"]]) {
      await page.goto(path);
      await index.click();
      await dialog.getByRole("link", { name }).press("Enter");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(page.url(), origin + path.split("?")[0], `${name} should open its first page`);
    }

    assert.ok(fontRequests.some(path => path.startsWith("/portfolio/fonts/")), "Missing portfolio fonts");
    assert.ok(!fontRequests.some(path => path.endsWith(".ttf")), "Public pages should not preload the admin font");

    // Exercise the browser's actual snapshot animations as well as the
    // reduced-motion path. Sample in-page to avoid racing a slow CI driver.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await index.click();
    await page.evaluate(() => {
      window.folioEntry = new Promise(resolve => {
        function sample() {
          const incoming = document.getAnimations().find(({ effect }) =>
            effect?.pseudoElement === "::view-transition-new(folio-content)" && effect.getKeyframes()[0].transform,
          );
          if (!incoming) return requestAnimationFrame(sample);
          const effect = incoming.effect;
          resolve([effect.getTiming().duration, effect.getKeyframes()[0].transform]);
        }
        requestAnimationFrame(sample);
      });
    });
    await dialog.getByRole("link", { name: "Films" }).click();
    await page.waitForURL("/video");
    const entry = await page.waitForFunction(() => window.folioEntry);
    assert.deepEqual(await entry.jsonValue(), [750, `translate(0px, -${page.viewportSize().height}px)`]);
    await index.click();
    const photography = dialog.getByRole("link", { name: "Photography", exact: true });
    assert.equal(await photography.getAttribute("href"), "/");
    await photography.click();
    await page.waitForURL("/");
    await dialog.waitFor({ state: "hidden" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await index.click();
    await dialog.getByRole("link", { name: "Contact" }).hover();
    await preview.locator('[data-destination="/contact"]').waitFor({ state: "visible" });
    await photography.hover();
    await preview.locator(".index-preview-pane:not([data-destination])").waitFor({ state: "visible" });
    assert.equal(await preview.locator("[data-destination]").count(), 0, "Photography should reveal the current gallery.");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await dialog.getByRole("link", { name: "Films" }).hover();
    await preview.locator('[data-pushing] [data-destination="/video"]').waitFor({ state: "attached" });
    const entering = await preview.locator("[data-pushing]").evaluateHandle(node => ({
      finished: node.getAnimations()[0].finished.then(() => true, () => false),
    }));
    const currentColour = await photography.evaluate(link => getComputedStyle(link).color);
    await photography.hover();
    assert.ok(await entering.evaluate(state => state.finished), "The active slide must finish before returning.");
    await preview.locator('.index-preview-track:not([data-pushing]) .index-preview-pane:not([data-destination])').waitFor();
    assert.equal(await preview.locator("[data-destination]").count(), 0, "Photography returns to the live print.");
    assert.equal(await photography.evaluate(link => getComputedStyle(link).color), currentColour);
    await photography.press("Enter");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).pathname, "/");
    assert.equal(await page.locator('a[href^="/photos"], .photo-archive, .full-print').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/photos/missing-print.jpg");
    const heading = await page.getByRole("heading", { name: "Page not found" }).boundingBox();
    const button = await index.boundingBox();
    assert.ok(heading.y >= button.y + button.height, "Index overlaps the missing page heading");
    assert.deepEqual(errors, [], "The Index flow should produce no uncaught browser errors.");
    console.log("Browser: Index keyboard navigation, focus restoration and Films entry from above.");
  } finally {
    await browser.close();
  }
  if (process.env.DEX_EVIDENCE_DIR) console.log("DEX_COMPLETE " + JSON.stringify({ id: "arnaud.index" }));
}
