import assert from "node:assert/strict";
import { build } from "esbuild";
import sharp from "sharp";

// The disabled-CMS build has no entries or collections. Exercise their actual
// components with local media, including dimensions stored before EXIF rotation.
export async function verifySpreads(browser) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(), loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import "./components/site/portfolio.css";
        import "./components/site/site.css";
        import "./components/media/player.css";
        import { JournalEntry } from "./app/blog/JournalEntry";
        import { SubscribeForm } from "./components/site-newsletter/SubscribeForm";
        import { ProjectFashion } from "./components/site/ProjectFashion";
        const root = createRoot(document.querySelector(".portfolio"));
        const image = { id: "a", url: "/api/cms/media/file/art.jpg", mimeType: "image/jpeg", width: 960, height: 640 };
        const upload = value => ({ type: "upload", relationTo: "media", value });
        window.journal = (width, height, caption) => {
          const children = [upload({ ...image, width, height, caption }),
            upload({ url: "/api/cms/media/file/film.mp4", mimeType: "video/mp4" })];
          root.render(<JournalEntry post={{ title: "An entry", body: { root: { children } } }} newsletter={<SubscribeForm />} />);
        };
        window.fashion = count => {
          const gallery = Array.from({ length: count }, (_, id) => ({ ...image, id, url: "/look-" + id + ".jpg", width: 640, height: 960 }));
          root.render(<ProjectFashion key={count} projects={[{ title: "Looks", excerpt: "Notes ".repeat(150), gallery, turntableFrames: [] }]} />);
        };`,
    },
    bundle: true, write: false, outfile: "spreads.js", jsx: "automatic",
    external: ["/portfolio/*"], define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  });
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  try {
    const jpg = await sharp({ create: { width: 960, height: 640, channels: 3, background: "green" } })
      .jpeg().withMetadata({ orientation: 6 }).toBuffer();
    await page.route("**/*", route => route.abort());
    await page.route("https://spreads.invalid/", route => route.fulfill({ contentType: "text/html", body:
      '<!doctype html><style>*{box-sizing:border-box;margin:0}.sr-only{position:absolute;clip-path:inset(50%)}</style><div class="portfolio"></div>' }));
    await page.route("**/art.jpg", route => route.fulfill({ contentType: "image/jpeg", body: jpg }));
    await page.route("**/look-*.jpg", route => route.fulfill({ contentType: "image/jpeg", body: jpg }));
    await page.route("**/subscribe", route => route.fulfill({ json: { message: "Check your inbox." } }));
    await page.goto("https://spreads.invalid/");
    await page.addStyleTag({ content: outputFiles.find(file => file.path.endsWith(".css")).text });
    await page.addScriptTag({ content: outputFiles.find(file => file.path.endsWith(".js")).text });
    await page.evaluate(() => window.journal(960, 640, ""));
    const image = page.locator(".ab-journal-art img");
    assert.ok(await image.evaluate(async img => {
      await img.decode();
      return img.naturalHeight > img.naturalWidth && (getComputedStyle(img).objectFit === "contain" || img.clientHeight > img.clientWidth);
    }), "Rotated portrait was cropped to its stored landscape dimensions");
    const height = await page.locator(".ab-journal-media video").evaluate(async video => {
      const canvas = document.createElement("canvas");
      canvas.width = 360;
      canvas.height = 640;
      video.muted = true;
      video.srcObject = canvas.captureStream();
      canvas.getContext("2d").fillRect(0, 0, 360, 640);
      await video.play();
      return video.clientHeight;
    });
    assert.ok(height > 0 && height <= 765, `Portrait video is ${height}px tall in a 900px viewport`);
    await page.getByLabel("Email address").fill("reader@example.test");
    await page.getByRole("button", { name: "Subscribe" }).click();
    for (const palette of ["lemon", "ice"]) {
      await page.locator(".portfolio").evaluate((element, value) => { element.dataset.palette = value; }, palette);
      const readable = await page.getByText("Check your inbox.").evaluate(message => {
        let surface = message;
        while (getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
        return getComputedStyle(surface).backgroundColor !== getComputedStyle(message).color;
      });
      assert.ok(readable, `Newsletter status disappears on ${palette}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const caption = "Caption text ".repeat(72).trim();
    await page.evaluate(text => window.journal(1200, 400, text), caption);
    const text = page.getByText(caption, { exact: true });
    await text.scrollIntoViewIfNeeded();
    assert.ok(await text.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return [rect.top + 2, rect.bottom - 2].every(y => node.contains(document.elementFromPoint(rect.left + rect.width / 2, y)));
    }), "The panoramic artwork clipped the caption");

    await page.setViewportSize({ width: 667, height: 375 });
    await page.evaluate(() => window.fashion(5));
    await page.locator('[data-look="2"]').press("Enter");
    await page.waitForFunction(() => document.activeElement.matches('[aria-pressed="true"]'));
    assert.ok(await page.evaluate(() => {
      const button = document.activeElement;
      const box = button.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === button;
    }), "Keyboard focus landed outside the collection");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route("**/look-9.jpg", route => route.abort());
    await page.evaluate(() => window.fashion(10));
    await page.locator('[data-look="8"]').press("Enter");
    await page.waitForFunction(() => document.activeElement.getAttribute("aria-label") === "Return to all looks");
    await page.locator(".runway-slide img").first().dispatchEvent("error");
    await page.keyboard.press("ArrowRight");
    const original = page.getByRole("link", { name: "Open the original file" });
    await original.click({ trial: true });
    await page.locator('.runway-slide[aria-hidden="true"] a').first().focus();
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('[aria-hidden="true"]')), false);
    await page.keyboard.press("Escape");
    await page.locator(".runway-tile .site-media-error a").waitFor();
    await page.waitForFunction(() => document.activeElement.matches('.runway-tile a[href="/look-9.jpg"]'));
    const tile = page.locator('[data-look="2"]');
    await tile.focus();
    await page.locator(".runway-tile img").nth(2).dispatchEvent("error");
    await page.waitForFunction(() => document.activeElement.matches('.runway-tile a[href="/look-2.jpg"]'));
    console.log("Browser: Journal artwork, video, newsletter feedback and Fashion focus and recovery passed.");
  } finally {
    await page.close();
  }
}
