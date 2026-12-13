// Run against a built Next app, an empty in-memory Postgres and local-only
// Supabase Auth responses. No deployed API, storage or real accounts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium } from "playwright";
import { offlineEnvironment } from "../validation/run.mjs";
import { initializeFixture } from "./fixture-database";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return address.port;
}

const pg = await PGlite.create();
await initializeFixture(pg);
const database = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: 0, maxConnections: 5 });
await database.start();
const user = { id: "32345678-1234-4234-8234-123456789abc", email: "fixture@example.test", role: "authenticated" };
const token = `fixture.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.local`;
const auth = createServer((request, response) => {
  response.setHeader("Content-Type", "application/json");
  if (request.url?.startsWith("/auth/v1/token")) {
    response.end(JSON.stringify({ access_token: token, refresh_token: "fixture", expires_in: 3600, token_type: "bearer", user }));
  } else if (request.url === "/auth/v1/user" && request.headers.authorization === `Bearer ${token}`) {
    response.end(JSON.stringify(user));
  } else if (request.url?.startsWith("/auth/v1/logout")) response.writeHead(204).end();
  else response.writeHead(401).end("{}");
});
const provider = `http://127.0.0.1:${await listen(auth)}`;
const reservation = createServer();
const port = await listen(reservation);
reservation.close();
const origin = `http://127.0.0.1:${port}`;
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  env: {
    ...offlineEnvironment("build"), NODE_ENV: "production",
    ARNAUD_CMS_ENABLED: "true", ARNAUD_SITE_EXPANSION_ENABLED: "true", ARNAUD_CMS_ORIGIN: origin,
    ARNAUD_CMS_DATABASE_URL: `postgresql://postgres:fixture@${database.getServerConn()}/postgres`,
    SUPABASE_ADMIN_USER_IDS: user.id, SUPABASE_URL: provider, NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "test-only",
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
  const context = await browser.newContext({ baseURL: origin });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const api = "/api/cms/documents/posts";
  const request = context.request;
  assert.equal((await request.get(api)).status(), 401);
  assert.equal((await request.get("/api/cms/cms-users/init")).status(), 404);
  await page.goto("/cms");
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("fixture");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(origin + "/cms");
  assert.equal((await request.post(api, { headers: { Origin: "https://other.invalid" }, data: {} })).status(), 403);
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
  const draft = await command({ action: "save", revision: 0, data });
  const id = draft.id;
  const live = () => fetch(origin + "/blog/fixture-story");
  assert.equal((await live()).status, 404);
  const published = await command({ action: "publish", id, revision: draft.editRevision, data });
  assert.match(await (await live()).text(), /Journal body/);
  await command({ action: "save", id, revision: draft.editRevision, data }, 409);
  const privateEdit = await command({ action: "autosave", id, revision: published.editRevision, data: { ...data, title: "Private revision" } });
  assert.doesNotMatch(await (await live()).text(), /Private revision/);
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
  await command(deletion, 409);
  await command({ ...deletion, revision: hidden.editRevision });
  assert.equal((await pg.query("select id from arnaud_cms._posts_v")).rows.length, 0);
  assert.equal((await pg.query("select id from arnaud_cms.posts")).rows.length, 0);
  for (const kind of ["videos", "fashion-projects", "site-settings"]) {
    const url = `/api/cms/documents/${kind}`;
    const fields = kind === "site-settings" ? { intro: "Fixture intro" } : data;
    const saved = await command({ action: "save", revision: 0, data: fields }, 200, url);
    const released = await command({ action: "publish", id: saved.id, revision: saved.editRevision, data: fields }, 200, url);
    assert.equal(released.isLive, true);
    assert.equal((await request.get(`${url}?id=${saved.id}&history=1`)).status(), 200);
  }
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    for (const path of ["/cms", "/cms/collections/posts/create", "/cms/collections/media", "/cms/globals/site-settings"]) {
      await page.goto(path);
      await page.locator("main").first().waitFor();
      if (path.endsWith("create")) await page.locator('[contenteditable="true"]').first().waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} overflows at ${width}`);
    }
  }
  assert.deepEqual(errors, []);
  console.log("Studio browser, access, publication, revisions, restore and deletion checks passed.");
} finally {
  await browser.close();
  child.kill("SIGTERM");
  if (child.exitCode === null && !child.signalCode) await once(child, "exit");
  auth.close();
  await database.stop();
  await pg.close();
}
