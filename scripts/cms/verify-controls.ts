import assert from "node:assert/strict";
import type { Locator, Page } from "playwright";

/** Real browser integration checks; caller owns isolated Auth/DB and server. */
export async function verifyLoginControls(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("fixture");
  const button = page.getByRole("button", { name: "Sign in", exact: true });
  const idle = await button.boundingBox();
  const appearance = await button.evaluate(node => {
    const css = getComputedStyle(node);
    return { font: css.font, transform: css.textTransform };
  });
  assert.equal(appearance.transform, "none", "Login keeps its own sentence-case appearance");
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const path = "**/api/cms/cms-users/login";
  await page.route(path, async route => { count++; await gate; await route.continue(); });
  try {
    await page.locator(".cms-session form").evaluate(form => {
      (form as HTMLFormElement).requestSubmit(); (form as HTMLFormElement).requestSubmit();
    });
    const pending = page.getByRole("button", { name: "Signing in…", exact: true });
    await pending.waitFor();
    assert.equal(await pending.getAttribute("aria-busy"), "true");
    const busy = await pending.boundingBox();
    assert.ok(idle && busy);
    for (const key of ["x", "y", "width", "height"] as const) assert.ok(Math.abs(idle[key] - busy[key]) <= 1, `Login ${key} shifted`);
    assert.equal(await pending.locator('.cms-action-label[aria-hidden="true"]').evaluate(node => getComputedStyle(node).visibility), "hidden");
    release();
    await page.waitForURL(url => url.pathname === "/cms");
    assert.equal(count, 1, "Same-turn login submits must not duplicate auth");
  } finally { release(); await page.unroute(path); }
}

export async function verifyLibraries(page: Page, { photoId, otherPhotoId, mediaId, otherMediaId }: {
  photoId: string; otherPhotoId: string; mediaId: string; otherMediaId: string;
}) {
  const { default: sharp } = await import("sharp");
  const portrait = await sharp({ create: { width: 480, height: 720, channels: 3, background: "#936b57" } }).jpeg().toBuffer();
  const landscape = await sharp({ create: { width: 1440, height: 810, channels: 3, background: "#476270" } }).jpeg().toBuffer();
  const original = (id: string) => `https://media.dextery.dev/arnaudbelec/uploads/${id}.jpg`;
  const publicImage = (url: URL) => url.pathname === "/_next/image" &&
    [photoId, otherPhotoId].some(id => url.searchParams.get("url") === original(id));
  const privateImage = (url: URL) => [mediaId, otherMediaId].some(id => url.pathname === `/blog/media/${id}`);
  const viewport = page.viewportSize();
  await page.route(publicImage, route => route.fulfill({ contentType: "image/jpeg", body: portrait }));
  await page.route(privateImage, async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    if (response.status() !== 307) return route.fulfill({ response });
    const destination = new URL(response.headers().location);
    assert.equal(destination.hostname, `${"a".repeat(32)}.r2.cloudflarestorage.com`);
    const file = route.request().url().endsWith(`/${mediaId}`) ? `${mediaId}/fixture.jpg` : `${otherMediaId}/second.jpg`;
    assert.equal(destination.pathname, `/arnaudbelec-staging/journal-native/${file}`);
    return route.fulfill({ contentType: "image/jpeg", body: landscape });
  });
  const preview = async (container: Locator, source: string, width: number) => {
    const image = container.locator("img");
    await image.scrollIntoViewIfNeeded();
    const result = await image.evaluate(async (node: HTMLImageElement) => {
      await node.decode();
      const url = new URL(node.currentSrc);
      return {
        source: url.searchParams.get("url") ?? url.pathname, width: node.naturalWidth,
        visible: node.width > 0 && node.height > 0, fits: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    assert.deepEqual(result, { source, width, visible: true, fits: true });
  };
  try {
    const failed = page.waitForResponse(response => response.url().endsWith("/api/cms/photographs"));
    await page.goto("/cms/photographs");
    assert.equal((await failed).status(), 503);
    await page.getByRole("button", { name: "Retry photographs" }).click();
    await page.getByRole("link", { name: /West window/ }).waitFor();
    await verifyPhotographQueueControls(page);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto("/cms/photographs");
      const link = page.getByRole("link", { name: /West window/ });
      await link.waitFor();
      const target = await link.getAttribute("href");
      assert.ok(target);
      assert.equal(new URL(target, page.url()).searchParams.get("photo"), photoId);
      const otherLink = page.getByRole("link", { name: /East door/ });
      await preview(link, original(photoId), 480);
      await preview(otherLink, original(otherPhotoId), 480);
      const search = page.getByRole("searchbox", { name: "Find a photograph" });
      await search.fill("missing");
      await link.waitFor({ state: "hidden" });
      await search.fill("window");
      await link.waitFor();
      assert.equal(await otherLink.count(), 0);
      await page.goto("/cms/collections/media");
      const inspect = page.getByRole("button", { name: /Inspect file fixture\.jpg.*Demo photo/ });
      await inspect.waitFor();
      assert.equal(await page.getByRole("button", { name: /Inspect file/ }).count(), 12);
      await preview(inspect, `/blog/media/${mediaId}`, 1440);
      await preview(page.getByRole("button", { name: /Inspect file second\.jpg/ }), `/blog/media/${otherMediaId}`, 1440);
      const captions = page.getByText(/^final-interview-.*\.mp3$/);
      assert.equal(await captions.count(), 10);
      assert.ok(await captions.evaluateAll(nodes => nodes.every(node => node.scrollHeight <= node.clientHeight && node.scrollWidth <= node.clientWidth)));
      const pages = page.getByRole("navigation", { name: "Media pages" });
      await pages.getByRole("button", { name: "Next" }).click();
      await pages.getByText("Page 2").waitFor();
      assert.equal(await captions.count(), 1);
      await pages.getByRole("button", { name: "Previous" }).click();
      await inspect.press("Enter");
      const detail = page.getByRole("region", { name: "Media item" });
      await detail.getByRole("heading", { name: "fixture.jpg", exact: true }).waitFor();
      await preview(detail, `/blog/media/${mediaId}`, 1440);
    }
  } finally {
    await page.unroute(publicImage);
    await page.unroute(privateImage);
    if (viewport) await page.setViewportSize(viewport);
  }
}

export async function verifyMediaControls(page: Page, id: string) {
  await page.goto("/cms/collections/media");
  const search = page.getByRole("searchbox", { name: "Find a file", exact: true });
  await search.waitFor();
  const searchId = await search.getAttribute("id");
  assert.ok(searchId);
  await page.locator(`label[for="${searchId}"]`).click();
  assert.equal(await search.evaluate(node => document.activeElement === node), true);
  assert.equal(await search.getAttribute("maxlength"), "200");
  assert.ok(await search.evaluate(node => node.getBoundingClientRect().height >= 44));
  const filter = page.getByRole("combobox", { name: "File type", exact: true });
  assert.equal(await filter.locator("..").getAttribute("class"), "cms-select");
  assert.equal(await filter.locator("..").locator("svg").count(), 1);
  await page.getByRole("button", { name: /Inspect file fixture\.jpg/ }).click();
  const caption = page.getByRole("textbox", { name: "Caption", exact: true });
  await caption.fill("Synthetic guarded caption");
  const button = page.getByRole("button", { name: "Save description and caption", exact: true });
  const idle = await button.boundingBox();
  let count = 0, reject = false;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const path = `**/api/cms/media/${id}`;
  const payloads: unknown[] = [];
  await page.route(path, async route => {
    if (route.request().method() !== "PATCH") return route.continue();
    count++; payloads.push(route.request().postDataJSON());
    await gate;
    if (reject) return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "Synthetic metadata rejection" }) });
    return route.continue();
  });
  try {
    await page.locator(".cms-media-library__descriptions").evaluate(form => {
      (form as HTMLFormElement).requestSubmit(); (form as HTMLFormElement).requestSubmit();
    });
    const pending = page.getByRole("button", { name: "Saving…", exact: true });
    await pending.waitFor();
    assert.equal(await pending.getAttribute("aria-busy"), "true");
    assert.equal(await pending.isDisabled(), true);
    const busy = await pending.boundingBox();
    assert.ok(idle && busy);
    for (const key of ["x", "y", "width", "height"] as const) assert.ok(Math.abs(idle[key] - busy[key]) <= 1, `Metadata ${key} shifted`);
    release(); await page.getByText("Description and caption saved.", { exact: true }).waitFor();
    assert.equal(count, 1);
    assert.deepEqual(Object.keys(payloads[0] as object).sort(), ["alt", "caption", "updatedAt"]);
    reject = true;
    await caption.fill("Synthetic retained rejected caption");
    await page.getByRole("button", { name: "Save description and caption", exact: true }).click();
    await page.getByText("Synthetic metadata rejection", { exact: true }).waitFor();
    assert.equal(await caption.inputValue(), "Synthetic retained rejected caption");
    assert.equal(count, 2, "A definite rejection can be retried deliberately");
    await caption.fill("Synthetic guarded caption");
    assert.equal(await button.isDisabled(), true, "Restoring the saved caption leaves a clean form before navigation");
    assert.equal(count, 2, "Restoring local state must not issue another write");
  } finally { release(); await page.unroute(path); }
}

export async function verifySettingsControls(page: Page) {
  for (const section of ["Photography", "Journal", "Video", "Fashion"]) {
    const select = page.getByRole("combobox", { name: `${section} image source`, exact: true });
    const id = await select.getAttribute("id");
    assert.ok(id);
    await page.locator(`label[for="${id}"]`).click();
    assert.equal(await select.evaluate(node => document.activeElement === node), true);
    assert.equal(await select.locator("..").locator("svg").count(), 1);
    assert.equal(await select.inputValue(), "none");
  }
  const newsletter = page.getByRole("checkbox", { name: "Enable the newsletter on the site", exact: true });
  assert.equal(await newsletter.isChecked(), false);
  const description = await newsletter.getAttribute("aria-describedby");
  assert.ok(description);
  assert.match(await page.locator(`[id="${description}"]`).innerText(), /does not enable sending/);
}

export async function verifyReviewControls(page: Page) {
  const confirm = page.getByRole("dialog").getByRole("button", { name: "Publish now", exact: true });
  const idle = await confirm.boundingBox();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const path = "**/api/cms/documents/posts";
  let count = 0;
  await page.route(path, async route => {
    if (route.request().method() !== "POST" || route.request().postDataJSON().action !== "publish") return route.continue();
    count++; await gate; return route.continue();
  });
  try {
    await confirm.click();
    const pending = page.getByRole("button", { name: "Working…", exact: true });
    await pending.waitFor();
    assert.equal(await pending.getAttribute("aria-busy"), "true");
    assert.equal(await pending.isDisabled(), true);
    assert.equal(await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).isDisabled(), true);
    const busy = await pending.boundingBox();
    assert.ok(idle && busy);
    for (const key of ["x", "y", "width", "height"] as const) assert.ok(Math.abs(idle[key] - busy[key]) <= 1, `Review ${key} shifted`);
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 1, "Busy review cannot cancel an in-flight command");
    release();
    await page.getByText("Published. The saved version is now public.", { exact: true }).waitFor();
    assert.equal(count, 1);
  } finally { release(); await page.unroute(path); }
}

export async function verifyFilmArchive(page: Page, touch: boolean) {
  const screening = page.getByRole("region", { name: "Screening area", exact: true });
  const theatre = page.getByRole("region", { name: "Archive still", exact: true });
  const open = page.getByRole("button", { name: "Archive stills", exact: true });
  const close = page.getByRole("button", { name: "Back to film", exact: true });
  const still = (index: number) => page.getByRole("button", { name: `View archive still ${index}`, exact: true });
  const focused = async (button: Locator) => {
    assert.ok(await button.evaluate(node => node === document.activeElement), `${button} has focus on ${page.url()}`);
    if (touch) return;
    assert.ok(await button.evaluate(node => {
      const { outlineStyle, outlineWidth } = getComputedStyle(node);
      const { x, y, width, height } = node.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return node.matches(":focus-visible") && outlineStyle === "solid" && parseFloat(outlineWidth) >= 2 && node.contains(hit);
    }), `${button} has a visible keyboard focus ring on ${page.url()}`);
  };
  const activate = async (button: Locator, key: "Enter" | "Space") => {
    if (touch) {
      await button.tap();
    } else {
      await focused(button);
      await page.keyboard.press(key);
    }
  };
  const showStill = async (index: number) => {
    await theatre.getByRole("img", { name: `Fixture archive still ${index}`, exact: true }).waitFor();
    assert.equal(await screening.isVisible(), false);
    assert.equal(await still(index).getAttribute("aria-pressed"), "true");
  };
  const tab = async () => { if (!touch) await page.keyboard.press("Tab"); };

  await screening.waitFor();
  if (!touch) {
    const programme = page.getByRole("complementary", { name: "Film programme", exact: true });
    await programme.locator('a[aria-current="true"]').focus();
  }
  await tab();
  await activate(open, "Enter");
  await showStill(1);
  await focused(still(1));
  await tab();
  await activate(still(2), "Space");
  await showStill(2);
  if (!touch) await focused(still(2));
  await tab();
  await activate(close, "Space");
  await screening.waitFor();
  assert.equal(await theatre.isVisible(), false);
  await focused(open);
  await activate(open, "Space");
  await showStill(2);
  await focused(still(2));
}

async function verifyPhotographQueueControls(page: Page) {
  const viewport = page.viewportSize();
  const { default: sharp } = await import("sharp");
  const buffer = await sharp({ create: { width: 12, height: 9, channels: 3, background: "#999999" } }).png().toBuffer();
  let fileChoosers = 0, requests = 0, removing = false;
  const chooser = () => { fileChoosers++; };
  const request = (value: import("playwright").Request) => { if (removing && ["fetch", "xhr"].includes(value.resourceType())) requests++; };
  page.on("filechooser", chooser); page.on("request", request);
  try {
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto("/cms/photographs");
      const picker = page.getByLabel("Add photos", { exact: true });
      await picker.waitFor();
      await page.getByRole("link", { name: /West window/ }).waitFor();
      await page.evaluate(`(() => {
        window.__queueRevocations = [];
        URL.revokeObjectURL = new Proxy(URL.revokeObjectURL, {
          apply(fn, self, args) { window.__queueRevocations.push(args[0]); return Reflect.apply(fn, self, args); }
        });
      })()`);
      const files = ["first.png", "middle.png", "last.png"].map(name => ({ name, mimeType: "image/png", buffer }));
      const rows = page.locator(".photo-upload-entry");
      const focusIs = (locator: import("playwright").Locator) => locator.evaluate(node => document.activeElement === node);
      const settle = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const revoked = () => page.evaluate(() => (window as unknown as { __queueRevocations: string[] }).__queueRevocations);
      await picker.setInputFiles(files[0]);
      await rows.first().waitFor();
      const last = rows.first().getByRole("button", { name: "Remove", exact: true });
      await last.focus(); removing = true; await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelectorAll(".photo-upload-entry").length === 0);
      await settle(); removing = false;
      assert.equal(await focusIs(picker), true, "Last keyboard removal must focus surviving Add photos");
      assert.equal((await revoked()).length, 1);
      await picker.setInputFiles(files);
      await page.waitForFunction(() => document.querySelectorAll(".photo-upload-entry").length === 3);
      const title = rows.first().getByLabel("Title optional", { exact: true });
      assert.equal(await title.getAttribute("maxlength"), "200");
      assert.equal(await rows.first().getByLabel("Capture date optional", { exact: true }).getAttribute("type"), "date");
      assert.equal(await rows.first().getByLabel("Alt text optional", { exact: true }).getAttribute("maxlength"), "500");
      assert.equal(await rows.first().getByLabel("Sort order optional", { exact: true }).getAttribute("step"), "1");
      await title.fill("Synthetic retained queue title");
      await rows.nth(1).getByRole("button", { name: "Remove", exact: true }).focus();
      removing = true; await page.keyboard.press("Space");
      await page.waitForFunction(() => document.querySelectorAll(".photo-upload-entry").length === 2);
      await settle(); removing = false;
      const next = rows.nth(1).getByRole("button", { name: "Remove", exact: true });
      assert.equal(await focusIs(next), true, "Middle keyboard removal must focus nearest following Remove");
      assert.equal(await rows.nth(1).getByRole("heading", { level: 3 }).innerText(), "last.png");
      assert.equal(await title.inputValue(), "Synthetic retained queue title");
      await title.focus(); removing = true; await next.evaluate(button => (button as HTMLButtonElement).click());
      await page.waitForFunction(() => document.querySelectorAll(".photo-upload-entry").length === 1);
      await settle(); removing = false;
      assert.equal(await focusIs(title), true, "Programmatic removal elsewhere must not steal focus");
      await rows.first().getByRole("button", { name: "Remove", exact: true }).focus();
      removing = true; await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelectorAll(".photo-upload-entry").length === 0);
      await settle(); removing = false;
      assert.equal(await focusIs(picker), true);
      const urls = await revoked();
      assert.equal(urls.length, 4); assert.equal(new Set(urls).size, 4, "Each removed preview is revoked once");
      assert.equal(requests, 0); assert.equal(fileChoosers, 0);
    }
  } finally {
    removing = false; page.off("filechooser", chooser); page.off("request", request);
    if (viewport) await page.setViewportSize(viewport);
  }
}
