import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";

const id = "62345678-1234-4234-8234-123456789abc";
const generation = "42345678-1234-4234-8234-123456789abc";
const token = "synthetic-arnaud-media";
const browserBase = "/api/cms/dextery-media";
const filename = "Shared fixture.mp4";

export async function createSharedMediaFixture() {
  const dir = await mkdtemp(join(tmpdir(), "arnaud-shared-fixture-"));
  const cert = join(dir, "cert.pem");
  const key = join(dir, "key.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=160x90:d=2:r=24",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "24", "-hls_time", "1", "-hls_playlist_type", "vod",
    join(dir, "master.m3u8")], { stdio: "ignore" });

  let created: { filename: string; size: number; fingerprint: string } | null = null;
  let status = "uploading";
  const parts = new Set<number>();
  const partWrites: number[] = [];
  const grants = new Set<string>();
  const tombstones = new Set<string>();
  let withdrawalUnavailable = false;
  let remainingPartUnavailable = true;
  let origin = "";
  const publicPath = `/public/arnaud/${id}/${generation}/master.m3u8`;
  const previewPath = `/preview/arnaud/${id}/${generation}/master.m3u8`;
  const state = () => ({
    ...created, id, project: "arnaud", kind: "video", contentType: "video/mp4", partSize: 5,
    status: grants.size ? "published" : status, parts: [...parts].map(partNumber => ({ partNumber })),
    references: [...grants], ...(grants.size ? { playbackUrl: origin + publicPath } : {}),
  });
  const server = createServer({ cert: await readFile(cert), key: await readFile(key) }, async (request, response) => {
    const url = new URL(request.url || "/", origin);
    const { pathname } = url;
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, PUT, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "range,content-type");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    if (pathname.startsWith("/part/") && request.method === "PUT") {
      request.resume();
      await once(request, "end");
      const part = Number(pathname.split("/").at(-1));
      partWrites.push(part);
      if (part === 2 && remainingPartUnavailable) return response.writeHead(503).end();
      parts.add(part);
      return response.writeHead(200).end();
    }
    if (pathname.startsWith("/public/") || pathname.startsWith("/preview/")) {
      if (pathname.startsWith("/public/") ? !grants.size : url.searchParams.get("ticket") !== "fixture") return response.writeHead(404).end();
      const file = pathname.split("/").at(-1) || "";
      if (!/^master(?:\.m3u8|\d+\.ts)$/.test(file)) return response.writeHead(404).end();
      const bytes = await readFile(join(dir, file)).catch(() => null);
      if (!bytes) return response.writeHead(404).end();
      response.setHeader("Content-Type", file.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t");
      return response.end(file.endsWith(".m3u8") && pathname.startsWith("/preview/")
        ? bytes.toString().replace(/(master\d+\.ts)/g, "$1?ticket=fixture") : bytes);
    }
    const json = (value: object, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (request.headers.authorization !== `Bearer ${token}`) return json({ error: "Denied." }, 401);
    const body = request.method === "POST" ? JSON.parse(await new Promise<string>(resolve => {
      let text = "";
      request.on("data", chunk => { text += chunk; });
      request.on("end", () => resolve(text));
    })) : {};
    if (pathname === "/assets" && request.method === "GET") return json({ items: created ? [state()] : [], total: created ? 1 : 0 });
    if (pathname === "/assets" && request.method === "POST") { created = body; return json(state(), 201); }
    if (!created) return json({ error: "Missing." }, 404);
    if (pathname === `/assets/${id}`) return json(state());
    if (pathname === `/assets/${id}/parts`) return json({ url: `${origin}/part/${body.partNumber}` });
    if (pathname === `/assets/${id}/complete` && parts.size === 2) { status = "ready"; return json(state()); }
    if (pathname === `/assets/${id}/preview` && status === "ready") return json({ id, status, playbackUrl: `${origin}${previewPath}?ticket=fixture`, expiresAt: new Date(Date.now() + 60000).toISOString() });
    if (pathname === `/assets/${id}/publish`) {
      if (tombstones.has(body.reference)) return json({ error: "Withdrawn." }, 409);
      grants.add(body.reference);
      return json(state());
    }
    if (pathname === `/assets/${id}/unpublish`) {
      if (withdrawalUnavailable) return json({ error: "Temporary withdrawal outage." }, 503);
      grants.delete(body.reference); tombstones.add(body.reference);
      return json(state());
    }
    return json({ error: "Missing." }, 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  origin = `https://127.0.0.1:${address.port}`;
  return {
    origin, grants, tombstones, parts, partWrites, publicUrl: origin + publicPath,
    allowRemainingPart: () => { remainingPartUnavailable = false; },
    withdrawalUnavailable: (unavailable: boolean) => { withdrawalUnavailable = unavailable; },
    env: { DEXTERY_MEDIA_ENABLED: "true", DEXTERY_MEDIA_ORIGIN: origin, DEXTERY_MEDIA_TOKEN: token, NODE_EXTRA_CA_CERTS: cert },
    async close() { server.close(); await rm(dir, { recursive: true, force: true }); },
  };
}

export async function verifySharedMedia(page: Page, fixture: Awaited<ReturnType<typeof createSharedMediaFixture>>, origin: string) {
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const request = page.context().request;
  const api = (kind: string) => `/api/cms/documents/${kind}`;
  const run = async (kind: string, data: object, expected = 200) => {
    const res = await request.post(api(kind), { data, headers: { Origin: origin } });
    assert.equal(res.status(), expected, await res.text());
    return (await res.json()).doc;
  };
  const doc = async (kind: string, id: string) => (await (await request.get(`${api(kind)}?id=${id}`)).json()).docs[0];
  const selectOriginal = (label: string, content: string) => page.getByLabel(label, { exact: true }).evaluate((input, { content, filename }) => {
    if (!(input instanceof HTMLInputElement)) throw new Error("Expected a file input.");
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], filename, { type: "video/mp4", lastModified: 1000 }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, { content, filename });
  assert.equal((await fetch(origin + `${browserBase}/assets`)).status, 401);
  assert.equal((await request.post(`${browserBase}/assets`, { data: {}, headers: { Origin: "https://other.invalid" } })).status(), 403);
  assert.equal((await request.post(`${browserBase}/assets/${id}/publish`, { data: { reference: "forged" }, headers: { Origin: origin } })).status(), 404);

  await page.goto("/cms/collections/posts/create");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Shared fixture journal");
  await click("Insert media");
  await click("Show shared media");
  await selectOriginal("Upload to shared media", "1234567890");
  await click("Start upload");
  await page.getByText("Media part transfer failed. Reselect the same original to resume.").waitFor();
  assert.deepEqual([...fixture.parts], [1]);
  await page.getByText("All changes saved", { exact: true }).waitFor();
  await page.reload();
  await click("Insert media");
  await click("Show shared media");
  await click("Resume this upload");
  await selectOriginal("Reselect the same original to resume", "1234567891");
  await click("Resume upload");
  await page.getByText("Reselect the same original file to resume this upload.").waitFor();
  fixture.allowRemainingPart();
  await selectOriginal("Reselect the same original to resume", "1234567890");
  await click("Resume upload");
  try { await click(`Use ${filename}`); }
  catch (reason) {
    console.error(await page.getByRole("region", { name: "Choose media for this document" }).innerText());
    throw reason;
  }
  assert.deepEqual([...fixture.parts].sort(), [1, 2]);
  assert.equal(fixture.partWrites.filter(part => part === 1).length, 1);
  await page.getByText("All changes saved", { exact: true }).waitFor();
  const postId = new URL(page.url()).pathname.split("/").at(-1)!;
  const post = await doc("posts", postId);
  const postPath = `/blog/${post.slug}`;
  const postPreview = `/cms/preview?id=${postId}`;
  assert.equal((await fetch(origin + postPath)).status, 404);
  assert.equal((await fetch(origin + postPreview, { redirect: "manual" })).status, 307);
  assert.equal(fixture.grants.size, 0);
  assert.equal(JSON.stringify(post).includes("ticket="), false);
  await page.goto(postPreview);
  await click("Load private preview");
  await page.waitForFunction(() => Boolean(document.querySelector("video")?.readyState && document.querySelector("video")?.videoWidth));
  assert.equal(await page.locator("video").evaluate(video => video instanceof HTMLVideoElement && video.paused), true);

  await page.goto(`/cms/collections/posts/${postId}`);
  await click("Publish…");
  await click("Publish now");
  await page.getByText("Published. The saved version is now public.").waitFor();
  await page.goto(postPath);
  await page.waitForFunction(() => Boolean(document.querySelector("video")?.videoWidth));
  await click(`Play video: ${filename}`);
  await page.waitForFunction(() => (document.querySelector("video")?.currentTime ?? 0) > 0.2);
  assert.equal(fixture.grants.size, 1);

  const projects = [];
  await page.setViewportSize({ width: 390, height: 800 });
  for (const [kind, route, title] of [["videos", "video", "Shared fixture film"], ["fashion-projects", "fashion", "Shared fixture fashion"]]) {
    await page.goto(`/cms/collections/${kind}/create`);
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
    if (kind === "videos") await page.getByLabel("Video source").selectOption("shared");
    await page.getByText("Choose a shared film", { exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click(`Use ${filename}`);
    await page.getByText("All changes saved", { exact: true }).waitFor();
    const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
    const saved = await doc(kind, projectId);
    assert.equal(saved.sharedFilm, id);
    assert.equal(await page.getByRole("link", { name: "Private preview", exact: true }).count(), 1);
    await page.goto(`/cms/project-preview?collection=${kind}&id=${projectId}`);
    await click("Load private preview");
    await page.waitForFunction(() => Boolean(document.querySelector("video")?.videoWidth));
    const play = page.getByRole("button", { name: "Play video: Shared video", exact: true });
    assert.ok(await play.evaluate(button => button.checkVisibility({ opacityProperty: true })), `${kind} preview must show Play without a poster`);
    await play.click();
    await page.waitForFunction(() => (document.querySelector("video")?.currentTime ?? 0) > 0.2);
    const published = await run(kind, { action: "publish", id: projectId, revision: saved.editRevision, data: {} });
    await page.goto(`/${route}/${published.slug}`);
    await page.waitForFunction(() => Boolean(document.querySelector("video")?.videoWidth));
    projects.push({ kind, published });
  }
  assert.equal(fixture.grants.size, 3);
  for (const { kind, published } of projects) {
    await run(kind, { action: "unpublish", id: published.id, revision: published.editRevision });
    assert.equal((await request.get(fixture.publicUrl)).status(), 200);
  }
  const live = await doc("posts", postId);
  fixture.withdrawalUnavailable(true);
  const hidden = await run("posts", { action: "unpublish", id: postId, revision: live.editRevision });
  assert.equal(hidden.sharedMediaPending, true);
  assert.equal((await fetch(origin + postPath)).status, 404);
  fixture.withdrawalUnavailable(false);
  await page.goto(`/cms/collections/posts/${postId}`);
  await click("Retry shared media update");
  await page.getByText("Shared media is up to date.").waitFor();
  assert.equal((await request.get(fixture.publicUrl)).status(), 404);
  await run("posts", { action: "publish", id: postId, revision: live.editRevision, data: {} }, 409);
  const republished = await run("posts", { action: "publish", id: postId, revision: hidden.editRevision, data: {} });
  assert.equal(fixture.grants.size, 1);
  assert.ok([...fixture.grants].every(ref => !fixture.tombstones.has(ref)));
  const restored = await run("posts", { action: "restore", id: postId, revision: republished.editRevision, versionId: post.versionId });
  assert.equal(restored._status, "draft");
  assert.equal(fixture.grants.size, 1);
  assert.equal((await fetch(origin + postPath)).status, 200);
  await run("posts", { action: "unpublish", id: postId, revision: restored.editRevision });
  if (process.env.DEX_EVIDENCE_DIR) console.log("DEX_COMPLETE " + JSON.stringify({ id: "arnaud.shared-media" }));
}
