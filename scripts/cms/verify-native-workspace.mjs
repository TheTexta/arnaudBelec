// Run with the default memory-only site-expansion-fixture.ts, never a deployment.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = "http://127.0.0.1:3111";
const state = await (await fetch("http://127.0.0.1:55446/fixture/state", { redirect: "error" })).json();
assert.equal(state.fixture, "arnaud-site-expansion");
assert.equal(state.synthetic, true);
assert.equal(state.newsletterSending, false);
const image = await readFile(new URL("../../public/test-image.jpg", import.meta.url));
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 930 }, colorScheme: "dark" });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/cms/media/file/")) {
      return url.pathname.endsWith(".jpg")
        ? route.fulfill({ contentType: "image/jpeg", body: image })
        : route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${origin}/cms/login`, { timeout: 120000 });
  await page.getByLabel("Email", { exact: true }).fill("fixture@example.test");
  await page.getByLabel("Password", { exact: true }).fill("local-fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("region", { name: "Editing guide" }).waitFor();
  const credit = page.locator(".cms-footer a");
  assert.equal(await credit.count(), 1);
  assert.equal(await credit.getAttribute("href"), "https://dextery.dev/");
  assert.equal(await credit.evaluate(link => link.getBoundingClientRect().top >= document.querySelector(".cms-workspace-guidance").getBoundingClientRect().bottom), true);
  const appearance = page.getByLabel("Appearance", { exact: true });
  const account = page.locator(".cms-toggle");
  // The dashboard can render before Payload has initialized its theme provider.
  await page.locator(".cms-theme:enabled").waitFor({ state: "attached" });
  assert.equal(await account.textContent(), "Account");
  assert.equal(await appearance.isVisible(), false);
  await account.click();
  await appearance.waitFor();
  assert.equal(await account.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator(".cms-account").getByRole("link", { name: "Sign out", exact: true }).getAttribute("href"), "/cms/logout");
  const checkTheme = async (choice, resolved) => {
    await page.waitForFunction(([preference, theme]) =>
      document.documentElement.dataset.cmsTheme === preference &&
      document.documentElement.dataset.theme === theme, [choice, resolved]);
    assert.equal(await appearance.inputValue(), choice);
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1);
  };
  await appearance.selectOption("light");
  await checkTheme("light", "light");
  await page.reload();
  await checkTheme("light", "light");
  await account.click();
  await page.setViewportSize({ width: 390, height: 930 });
  await appearance.selectOption("dark");
  await checkTheme("dark", "dark");
  await page.setViewportSize({ width: 320, height: 930 });
  await appearance.selectOption("system");
  await checkTheme("system", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await checkTheme("system", "light");
  await account.click();
  assert.equal(await appearance.isVisible(), false);
  const nav = page.getByRole("navigation", { name: "Workspace", exact: true });
  await nav.getByRole("link", { name: "Media", exact: true }).click();
  await page.waitForURL("**/cms/collections/media**");
  await page.getByText("synthetic-front.jpg", { exact: false }).first().waitFor();
  await checkTheme("system", "light");
  assert.deepEqual(errors, []);
  console.log("PASS native Payload: login, dashboard, Account tray, theme persistence, OS change, 1280/390/320px and Media navigation.");
} finally {
  await browser.close();
}
