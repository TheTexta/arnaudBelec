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

    assert.equal((await page.goto("/contact")).status(), 200);
    const index = page.getByRole("button", { name: "Index", exact: true });
    const dialog = page.getByRole("dialog", { name: "Index" });
    await index.click();
    await dialog.waitFor({ state: "visible" });
    assert.equal(await dialog.getByRole("link", { name: "Contact" }).getAttribute("aria-current"), "page");

    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await index.evaluate(button => document.activeElement === button), "Closing Index should return focus to its trigger.");

    await page.keyboard.press("i");
    await dialog.getByRole("link", { name: "Journal" }).press("Enter");
    await page.waitForURL("/blog");
    await page.getByRole("heading", { name: "Journal", exact: true }).waitFor({ state: "visible" });
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(errors, [], "The Index flow should produce no uncaught browser errors.");
    console.log("Browser: Index opens, dismisses with focus restored, and navigates to Journal by keyboard.");
  } finally {
    await browser.close();
  }
}
