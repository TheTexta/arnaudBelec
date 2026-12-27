import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { access } from "node:fs/promises";

// Run after a CMS-disabled production build. Exercise real Next rendering,
// including metadata and nested routes: a layout-level 404 alone is insufficient.
const withBrowser = process.argv.includes("--browser");
await access(".next/BUILD_ID");
const reservation = createServer();
await new Promise(resolve => reservation.listen(0, "127.0.0.1", resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const require = createRequire(import.meta.url);
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  env: {
    ...process.env, ARNAUD_CMS_ENABLED: "false", ARNAUD_SITE_EXPANSION_ENABLED: "false", ARNAUD_NEWSLETTER_ENABLED: "false",
    ARNAUD_CMS_DATABASE_URL: "postgresql://127.0.0.1:1/must-not-connect",
    SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "", SUPABASE_ADMIN_USER_IDS: "",
    R2_ACCOUNT_ID: "", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
const exited = new Promise(resolve => child.once("close", resolve));
const ready = new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error("Disabled-CMS test server did not start.")), 15000);
  function collect(chunk) {
    output += chunk.toString();
    if (output.includes("Ready in")) { clearTimeout(timeout); resolve(); }
  }
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.once("error", error => { clearTimeout(timeout); reject(error); });
  child.once("exit", () => { clearTimeout(timeout); reject(new Error("Disabled-CMS test server exited before readiness.")); });
});
const checks = [];
try {
  await ready;
  const origin = `http://127.0.0.1:${port}`;
  const contact = await fetch(`${origin}/contact`, { signal: AbortSignal.timeout(15000) });
  assert.equal(contact.status, 200);
  const page = await contact.text();
  assert.match(page, /contact-flowers\.jpg/);
  assert.match(page, /mailto:arnaudnaudbel@protonmail\.com/);
  assert.doesNotMatch(page, /Subscribe to/);
  checks.push({ path: "/contact", status: contact.status });
  for (const path of ["/api/cms/documents/posts", "/api/cms/documents/site-settings", "/api/cms/media", "/api/cms/media/file/example.jpg", "/api/cms/photographs"]) {
    for (const method of ["GET", "POST"]) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(15000), redirect: "manual" });
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      checks.push({ path, method, status: response.status });
    }
  }
  const adaptivePath = "/api/video/12345678-1234-4234-8234-123456789abc/adaptive/32345678-1234-4234-8234-123456789abc/master.m3u8";
  for (const method of ["GET", "HEAD"]) {
    const response = await fetch(`http://127.0.0.1:${port}${adaptivePath}`, { method, signal: AbortSignal.timeout(15000), redirect: "manual" });
    assert.equal(response.status, 404, method);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    assert.equal(await response.text(), "");
    checks.push({ path: adaptivePath, method, status: response.status });
  }
  for (const path of ["/admin", "/admin/posts", "/cms", "/cms/login", "/cms/photographs", "/cms/collections/posts/42345678-1234-4234-8234-123456789abc", "/cms/collections/posts/42345678-1234-4234-8234-123456789abc/versions/52345678-1234-4234-8234-123456789abc", "/api/cms/posts", "/api/cms/cms-users/me", "/api/admin/posts", "/blog", "/blog/media/42345678-1234-4234-8234-123456789abc"]) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(15000), redirect: "manual" });
    const body = await response.text();
    // With Supabase unconfigured the shared client auth shell renders before
    // its protected children, including the retired journal's redirect.
    const expected = path === "/admin" || path === "/admin/posts" || path === "/blog" ? 200 : path === "/api/admin/posts" ? 410 : 404;
    assert.equal(response.status, expected, path);
    if (path === "/admin" || path === "/admin/posts") {
      assert.match(body, /Admin setup required/, path);
      assert.doesNotMatch(body, /data-lexical-editor|bn-editor/, "The disabled admin shell must not render a journal editor.");
    }
    checks.push({ path, status: response.status });
  }
  const legacy = await fetch(`${origin}/photos`, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert.equal(legacy.status, 307);
  assert.equal(legacy.headers.get("location"), "/");
  checks.push({ path: "/photos", status: legacy.status });
  for (const path of ["/", "/photos/unpublished.jpg", "/video", "/fashion", "/video/not-a-published-project", "/fashion/not-a-published-project", "/cms/project-preview", "/api/cms/videos", "/api/cms/videos/12345678-1234-4234-8234-123456789abc/adaptive-review", "/api/cms/fashion-projects", "/api/cms/globals/site-settings", "/api/cms/newsletter-subscribers"]) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(15000), redirect: "manual" });
    await response.text();
    assert.equal(response.status, ["/", "/video", "/fashion"].includes(path) ? 200 : 404, path);
    checks.push({ path, status: response.status });
  }
  for (const path of ["/api/newsletter/subscribe", "/api/newsletter/dispatch"]) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 503, path);
    checks.push({ path, status: response.status });
  }
  if (withBrowser) {
    const { verifyIndex } = await import("../validation/verify-index-browser.mjs");
    await verifyIndex(origin);
  }
} finally {
  child.kill("SIGTERM");
  await exited;
}
assert.doesNotMatch(output, /connect to Postgres|unhandledRejection|ECONNREFUSED/i, "Disabled CMS rendering must never initialize a database connection.");
console.log(JSON.stringify({ cmsEnabled: false, databaseInitialization: "none", checks }, null, 2));
if (withBrowser && process.env.DEX_EVIDENCE_DIR) console.log("DEX_COMPLETE " + JSON.stringify({ id: "arnaud.disabled" }));
