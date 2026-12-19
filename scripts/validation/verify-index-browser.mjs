import assert from "node:assert/strict";
import { chromium } from "playwright";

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
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/index-previews") previewRequests.push(request);
    });

    assert.equal((await page.goto("/contact")).status(), 200);
    const index = page.getByRole("button", { name: "Index", exact: true });
    const dialog = page.getByRole("dialog", { name: "Index" });
    assert.equal(previewRequests.length, 0, "Visiting Contact should not fetch Index previews.");
    const catalogue = page.waitForResponse(`${origin}/api/index-previews`);
    await index.click();
    await dialog.waitFor({ state: "visible" });
    assert.equal((await catalogue).status(), 200);
    assert.equal(previewRequests.length, 1);
    assert.equal(await dialog.getByRole("link", { name: "Contact" }).getAttribute("aria-current"), "page");

    // The offline build has no CMS covers. Each destination must still be
    // reachable by keyboard and show a preview in the same fixed area.
    let bounds;
    await page.keyboard.press("Tab");
    await dialog.getByRole("link", { name: "Photography" }).focus();
    for (const name of ["Photography", "Films", "Fashion", "Journal", "Contact"]) {
      const link = dialog.getByRole("link", { name });
      assert.ok(await link.evaluate(node => node === document.activeElement), `Expected focus on ${name}.`);
      const href = await link.getAttribute("href");
      const preview = dialog.locator(".index-preview");
      const current = preview.locator(`.index-preview-track:not([data-pushing]) [data-destination="${href}"]`);
      await current.waitFor({ state: "visible" });
      assert.match(await current.evaluate(node => getComputedStyle(node).backgroundImage), /contact-flowers\.jpg/);
      const box = await preview.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, `Missing ${name} preview.`);
      bounds ??= box;
      assert.deepEqual(box, bounds, `The Index moved while focusing ${name}.`);
      await page.keyboard.press("Tab");
    }

    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await index.evaluate(button => document.activeElement === button), "Closing Index should return focus to its trigger.");

    await page.keyboard.press("i");
    await dialog.getByRole("link", { name: "Journal" }).press("Enter");
    await page.waitForURL("/blog");
    await page.getByRole("heading", { name: "Journal", exact: true }).waitFor({ state: "visible" });
    await dialog.waitFor({ state: "hidden" });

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
    assert.deepEqual(errors, [], "The Index flow should produce no uncaught browser errors.");
    console.log("Browser: Index keyboard navigation, focus restoration and Films entry from above.");
  } finally {
    await browser.close();
  }
}
