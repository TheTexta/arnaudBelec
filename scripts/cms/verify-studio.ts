// Run against a built Next app, an empty in-memory Postgres and local-only
// Supabase Auth responses. No deployed API, storage or real accounts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium } from "playwright";
import { offlineEnvironment } from "../validation/run.mjs";
import { initializeFixture } from "./fixture-database";
import { verifyFilmArchive, verifyLibraries, verifyLoginControls, verifyMediaControls, verifyReviewControls, verifySettingsControls } from "./verify-controls";
import { createSharedMediaFixture, verifySharedMedia } from "./shared-media-fixture";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return address.port;
}

const pg = await PGlite.create();
await initializeFixture(pg);
// The socket bridge shares PGlite's session, regardless of the URI username.
await pg.exec("set role arnaud_cms_runtime");
const database = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: 0, maxConnections: 5 });
await database.start();
const user = { id: "32345678-1234-4234-8234-123456789abc", email: "fixture@example.test", role: "authenticated" };
const photoId = "42345678-1234-4234-8234-123456789abc";
const otherPhotoId = randomUUID();
let failNextCatalogueRead = false;
const token = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.local`;
const auth = createServer((request, response) => {
  response.setHeader("Content-Type", "application/json");
  if (request.url?.startsWith("/auth/v1/token")) {
    response.end(JSON.stringify({ access_token: token, refresh_token: "fixture", expires_in: 3600, token_type: "bearer", user }));
  } else if (request.url === "/auth/v1/user" && request.headers.authorization === `Bearer ${token}`) {
    response.end(JSON.stringify(user));
  } else if (request.url?.startsWith("/rest/v1/arnaud_photographs?") && request.headers.authorization === "Bearer fixture") {
    if (failNextCatalogueRead) {
      failNextCatalogueRead = false;
      response.writeHead(503).end("{}");
      return;
    }
    response.end(JSON.stringify([photoId, otherPhotoId].map(id => ({
      id, filename: `${id}.jpg`, title: id === photoId ? "West window" : "East door", storage_provider: "r2",
      storage_path: `uploads/${id}.jpg`, image_width: 480, image_height: 720,
    }))));
  } else if (request.url?.startsWith("/auth/v1/logout")) response.writeHead(204).end();
  else response.writeHead(401).end("{}");
});
const provider = `http://127.0.0.1:${await listen(auth)}`;
const reservation = createServer();
const port = await listen(reservation);
reservation.close();
const origin = `http://127.0.0.1:${port}`;
const shared = process.env.ARNAUD_TEST_SHARED_MEDIA === "true" ? await createSharedMediaFixture() : null;
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  env: {
    ...offlineEnvironment("build"), NODE_ENV: "production",
    ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_CMS_ORIGIN: origin,
    ARNAUD_CMS_DATABASE_URL: `postgresql://arnaud_cms_runtime:fixture@${database.getServerConn()}/postgres`,
    SUPABASE_ADMIN_USER_IDS: user.id, SUPABASE_URL: provider, NEXT_PUBLIC_SUPABASE_URL: provider, NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "test-only",
    R2_ACCOUNT_ID: "a".repeat(32), R2_ACCESS_KEY_ID: "fixture", R2_SECRET_ACCESS_KEY: "x".repeat(40),
    ...shared?.env,
  }, stdio: ["ignore", "pipe", "inherit"],
});
const browser = await chromium.launch();
try {
  const ready = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Next startup timed out")), 25000);
    child.stdout.on("data", data => { if (String(data).includes("Ready in")) { clearTimeout(timeout); resolve(); } });
    child.once("exit", () => { clearTimeout(timeout); reject(new Error("Next exited")); });
  });
  await ready;
  const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: Boolean(shared) });
  await context.route("**/*", route => [origin, shared?.origin].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const api = "/api/cms/documents/posts";
  const request = context.request;
  assert.equal((await request.get(api)).status(), 401);
  assert.equal((await request.get("/api/cms/photographs")).status(), 401);
  assert.equal((await request.get("/api/cms/cms-users/init")).status(), 404);
  await page.goto("/cms");
  await verifyLoginControls(page, user.email);
  await page.waitForURL(origin + "/cms");
  const cookies = await context.cookies();
  assert.ok(cookies.some(cookie => cookie.name === "__Host-arnaud-cms-access" && cookie.httpOnly && cookie.secure));
  if (!shared) assert.equal((await request.get("/api/cms/dextery-media/assets")).status(), 404);
  assert.equal((await request.post("/api/cms/cms-users/refresh-token", { headers: { Origin: origin } })).status(), 200);
  assert.equal((await request.post(api, { headers: { Origin: "https://other.invalid" }, data: {} })).status(), 403);
  await page.goto("/cms/globals/site-settings");
  await page.getByRole("textbox", { name: "Introduction", exact: true }).waitFor();
  assert.equal((await pg.query("select id from arnaud_cms.site_settings")).rows.length, 0);
  const command = async (data: object, status = 200, url = api) => {
    const response = await request.post(url, { headers: { Origin: origin }, data });
    const result = await response.json();
    assert.equal(response.status(), status, JSON.stringify(result).slice(0, 250));
    return result.doc;
  };
  const body = { root: { type: "root", version: 1, direction: null, format: "", indent: 0, children: [
    { type: "paragraph", version: 1, direction: null, format: "", indent: 0,
      children: [{ type: "text", text: "Journal body", version: 1, mode: "normal", style: "", format: 1, detail: 0 }] },
  ] } };
  const data = { title: "Fixture story", body, slug: "fixture-story" };
  const mediaId = "62345678-1234-4234-8234-123456789abc";
  await pg.exec(`insert into arnaud_cms.media (id, filename, verified, mime_type, filesize, created_at)
    select gen_random_uuid(), 'final-interview-festival-film-soundtrack-master-' || n || '.mp3', true, 'audio/mpeg', 512, now() - interval '1 day'
    from generate_series(1, 11) as n`);
  const otherMediaId = randomUUID();
  await pg.query(`insert into arnaud_cms.media (id, filename, verified, alt, sha256, mime_type, filesize, prefix, _objectkey, upload_identity)
    values ($1::uuid, 'fixture.jpg', true, 'Demo photo', $2, 'image/jpeg', 128, 'journal-native', $1::text, $1::text),
           ($3::uuid, 'second.jpg', true, 'Other photo', $2, 'image/jpeg', 128, 'journal-native', $3::text, $3::text)`,
    [mediaId, "a".repeat(64), otherMediaId]);
  const mediaBefore = await pg.query("select id from arnaud_cms.media order by id");
  failNextCatalogueRead = true;
  await verifyLibraries(page, { photoId, otherPhotoId, mediaId, otherMediaId });
  await verifyMediaControls(page, mediaId);
  await page.goto("/cms/collections/media");
  await page.getByRole("button", { name: /Inspect file fixture\.jpg/ }).click();
  await page.getByRole("button", { name: "Check visibility and usage" }).click();
  await page.getByText("New public access denied").waitFor();
  assert.equal(await page.getByText("Coverage is incomplete:").count(), 0);
  // Exercise the actual editor, including the first autosave that assigns its ID.
  await page.goto("/cms/collections/posts/create");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Browser story");
  const writing = page.locator('[contenteditable="true"]').first();
  await writing.click();
  await page.keyboard.type("Writing in the custom CMS");
  await page.getByText("Autosaved privately.", { exact: true }).waitFor();
  await page.getByText("All changes saved", { exact: true }).waitFor();
  const storyPath = new URL(page.url()).pathname;
  assert.match(storyPath, /^\/cms\/collections\/posts\/[0-9a-f-]{36}$/);
  await page.reload();
  await writing.waitFor();
  assert.match(await writing.innerText(), /Writing in the custom CMS/);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Publish…");
  await verifyReviewControls(page);
  await page.getByText("Published. The saved version is now public.").waitFor();
  await click("Unpublish…");
  await click("Unpublish");
  await page.getByText("Unpublished. New public access is denied.").waitFor();
  await click("Delete post permanently…");
  assert.equal(await page.getByRole("button", { name: "Cancel", exact: true }).evaluate(node => document.activeElement === node), true);
  const confirm = page.getByRole("dialog").getByRole("textbox");
  await confirm.fill("Wrong title");
  assert.equal(await page.getByRole("button", { name: "Permanently delete post", exact: true }).isEnabled(), false);
  await confirm.fill("Browser story");
  await click("Permanently delete post");
  await page.getByRole("heading", { name: "Post deleted" }).waitFor();
  const story = { ...data, body: { root: { ...body.root, children: [
    ...body.root.children, { type: "upload", version: 3, relationTo: "media", value: mediaId, fields: null },
  ] } } };
  const filePath = "/api/cms/media/file/fixture.jpg";
  const fileStatus = async (path = filePath) => (await fetch(origin + path, { redirect: "manual" })).status;
  const draft = await command({ action: "save", revision: 0, data: story });
  assert.equal(await fileStatus(), 404);
  assert.equal((await request.get(`/blog/media/${mediaId}`, { maxRedirects: 0 })).status(), 307);
  const id = draft.id;
  const preview = `/cms/preview?id=${id}`;
  assert.match(await (await request.get(preview)).text(), /Journal body/);
  assert.equal((await fetch(origin + preview, { redirect: "manual" })).status, 307);
  const live = () => fetch(origin + "/blog/fixture-story");
  assert.equal((await live()).status, 404);
  const published = await command({ action: "publish", id, revision: draft.editRevision, data: story });
  const rendered = await (await live()).text();
  assert.match(rendered, /Journal body/);
  assert.ok(rendered.includes(filePath));
  assert.equal(await fileStatus(), 307);
  assert.equal(await fileStatus(`/blog/media/${mediaId}`), 404);
  await command({ action: "save", id, revision: draft.editRevision, data }, 409);
  const privateEdit = await command({ action: "autosave", id, revision: published.editRevision, data: { ...data, title: "Private revision" } });
  assert.doesNotMatch(await (await live()).text(), /Private revision/);
  assert.equal(await fileStatus(), 307);
  const history = (await (await request.get(`${api}?id=${id}&history=1`)).json()).docs;
  assert.ok(history.length >= 3);
  const restored = await command({ action: "restore", id, revision: privateEdit.editRevision, versionId: history.at(-1).versionId });
  assert.equal(restored.title, data.title);
  assert.equal(restored.isLive, true);
  assert.equal(restored._status, "draft");
  const deletion = { action: "delete", id, revision: restored.editRevision, confirmationTitle: data.title };
  await command(deletion, 409);
  const hidden = await command({ action: "unpublish", id, revision: restored.editRevision });
  assert.equal((await live()).status, 404);
  assert.equal(await fileStatus(), 404);
  await command(deletion, 409);
  await command({ ...deletion, revision: hidden.editRevision });
  assert.equal((await pg.query("select id from arnaud_cms._posts_v")).rows.length, 0);
  assert.equal((await pg.query("select id from arnaud_cms.posts")).rows.length, 0);
  assert.deepEqual((await pg.query("select id from arnaud_cms.media order by id")).rows, mediaBefore.rows);
  const { default: sharp } = await import("sharp");
  const stillImage = await sharp({ create: { width: 128, height: 72, channels: 3, background: "#999999" } }).png().toBuffer();
  const stillHash = createHash("sha256").update(stillImage).digest("hex");
  const archiveStills: string[] = [];
  for (const index of [1, 2]) {
    const id = randomUUID();
    await pg.query(`insert into arnaud_cms.media (id, filename, verified, alt, sha256, mime_type, filesize, width, height, prefix, _objectkey, upload_identity)
      values ($1::uuid, $2, true, $3, $4, 'image/png', $5, 128, 72, 'journal-native', $1::text, $1::text)`,
      [id, `fixture-archive-still-${index}.png`, `Fixture archive still ${index}`, stillHash, stillImage.length]);
    archiveStills.push(id);
  }
  for (const kind of ["videos", "fashion-projects", "site-settings"]) {
    const url = `/api/cms/documents/${kind}`;
    const fields = kind === "site-settings" ? { intro: "Fixture intro" }
      : kind === "videos" ? { ...data, gallery: archiveStills } : data;
    const saved = await command({ action: "save", revision: 0, data: fields }, 200, url);
    const released = await command({ action: "publish", id: saved.id, revision: saved.editRevision, data: fields }, 200, url);
    assert.equal(released.isLive, true);
    assert.equal((await request.get(`${url}?id=${saved.id}&history=1`)).status(), 200);
  }
  for (const touch of [false, true]) {
    const films = await browser.newContext({
      baseURL: origin, viewport: { width: 390, height: 650 }, reducedMotion: "reduce", hasTouch: touch, isMobile: touch,
    });
    try {
      await films.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (/^\/api\/cms\/media\/file\/fixture-archive-still-[12]\.png$/.test(url.pathname)) {
          return route.fulfill({ contentType: "image/png", body: stillImage });
        }
        return route.continue();
      });
      const filmPage = await films.newPage();
      filmPage.setDefaultTimeout(8000);
      filmPage.on("pageerror", error => errors.push(error.message));
      for (const path of ["/video", `/video/${data.slug}`]) {
        assert.equal((await filmPage.goto(path))?.status(), 200, path);
        await verifyFilmArchive(filmPage, touch);
      }
    } finally { await films.close(); }
  }
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    for (const path of ["/cms", "/cms/collections/posts/create", "/cms/collections/media", "/cms/globals/site-settings"]) {
      await page.goto(path);
      await page.locator("main").first().waitFor();
      if (path.endsWith("create")) await page.locator('[contenteditable="true"]').first().waitFor();
      if (path.endsWith("site-settings")) {
        await page.getByRole("textbox", { name: "Introduction", exact: true }).waitFor();
        await verifySettingsControls(page);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} overflows at ${width}`);
    }
  }
  if (shared) {
    await page.setViewportSize({ width: 1280, height: 820 });
    await verifySharedMedia(page, shared, origin);
    console.log("Shared media browser upload, preview, HLS, reuse, publication and withdrawal checks passed.");
  }
  assert.equal((await request.post("/api/cms/cms-users/logout", { headers: { Origin: origin } })).status(), 200);
  assert.equal((await request.get(api)).status(), 401);
  assert.deepEqual(errors, []);
  console.log("Studio browser, access, publication, revisions, restore, deletion and Films archive checks passed.");
} finally {
  await browser.close();
  child.kill("SIGTERM");
  if (child.exitCode === null && !child.signalCode) await once(child, "exit");
  auth.close();
  await database.stop();
  await pg.close();
  await shared?.close();
}
if (process.env.DEX_EVIDENCE_DIR) console.log("DEX_COMPLETE " + JSON.stringify({ id: "arnaud.studio" }));
