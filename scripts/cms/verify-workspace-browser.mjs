// Actual workspace components, synthetic Payload contexts and metadata responses.
// Loopback only: no Supabase/Payload database, R2, master or real account.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = fileURLToPath(new URL("../../", import.meta.url));
const id = "12345678-1234-4234-8234-123456789abc";
const film = "22345678-1234-4234-8234-123456789abc";
const evidence = {
  version: 1, site: "arnaudbelec", selectedVideoId: id, selectedFilmMediaId: film,
  snapshot: { readMode: "published-main", capturedAt: new Date().toISOString(), cmsEnabled: true, siteExpansionEnabled: true, bucket: "arnaudbelec-staging",
    video: { id, _status: "published", videoSource: "upload", film, editRevision: 3 },
    media: { id: film, filename: `${film}.mp4`, mimeType: "video/mp4", filesize: 1234, verified: true, sha256: "a".repeat(64), prefix: "journal-native", _objectKey: `large-originals/${film}`, uploadIdentity: film } },
};
const stub = `
import React from 'react';
export const useAuth=()=>({user:{id:'synthetic-user'}});
export const FieldLabel=()=>null,FieldError=()=>null,TextField=()=>null;
export function useField(){const [value,setValue]=React.useState('');return {value,setValue};}
export const useDocumentInfo=()=>({id:${JSON.stringify(film)}});
export const useRowLabel=()=>({rowNumber:1});
export const useFormFields=(select)=>select([{videoSource:{value:window.fixtureSource||'upload'},film:{value:'retained'}}]);
export function useTheme(){
 const [choice,set]=React.useState('auto');
 React.useEffect(()=>{document.documentElement.dataset.theme=choice==='auto'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):choice},[choice]);
 return {theme:choice==='auto'?'light':choice,autoMode:choice==='auto',setTheme:set};
}`;
const output = await build({
  stdin: { contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {WorkspaceHeader,WorkspaceGuidance} from './components/cms/Workspace';
import {VideoWorkflow,VideoOrderLabel} from './components/cms/ProjectWorkflow';
import {AdaptiveReviewPanel} from './components/cms/AdaptiveReview';
import {MediaUsageField} from './components/cms/MediaUsage';
import {PhotographField} from './components/cms/HomepageFields';
import './lib/shared-cms/workspace.css';import './components/cms/cms.css';
const root=createRoot(document.getElementById('root'));
window.renderWorkspace=(source='upload',saved=true)=>{window.fixtureSource=source;root.render(<><WorkspaceHeader/><main className="cms-body"><h1 className="cms-heading">Synthetic workspace fixture</h1><WorkspaceGuidance expansionEnabled/><h2>Project cover and film</h2><VideoWorkflow/><VideoOrderLabel/><AdaptiveReviewPanel key={saved?'saved':'new'} id={saved?${JSON.stringify(id)}:null}/><MediaUsageField/></main></>)};
window.renderPicker=()=>root.render(<PhotographField path="photography.photographId" field={{label:"Published photographs"}}/>);
window.renderWorkspace();`, loader: "tsx", resolveDir: root },
  bundle: true, write: false, outdir: "fixture-output", platform: "browser", jsx: "automatic",
  loader: { ".ttf": "dataurl" }, define: { "process.env.NODE_ENV": '"test"' },
  plugins: [{
    name: "synthetic-contexts", setup(build) {
      build.onResolve({ filter: /^@payloadcms\/ui$|^next\/navigation$|^next\/link$/ }, args => ({ path: args.path, namespace: "fixture" }));
      build.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "@payloadcms/ui" ? stub : args.path === "next/navigation" ? `export const usePathname=()=>'/cms';` : `import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`, loader: "js", resolveDir: root }));
    },
  }],
});
const js = output.outputFiles.find(file => file.path.endsWith(".js")).contents;
const css = output.outputFiles.find(file => file.path.endsWith(".css")).contents;
const server = createServer((req, res) => {
  if (req.url === "/bundle.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end(js);
  if (req.url === "/bundle.css") return res.writeHead(200, { "Content-Type": "text/css" }).end(css);
  res.writeHead(200, { "Content-Type": "text/html" }).end(`<html class="cms cms-admin" data-theme="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/bundle.css"><style>:root{--gutter-h:24px;--theme-elevation-50:#f5f5f5;--theme-elevation-100:#e9e9e9;--theme-elevation-250:#c7c7c7;--theme-elevation-500:#777;--theme-elevation-650:#585858;--theme-elevation-800:#262626}html[data-theme=dark]{--theme-elevation-50:#141414;--theme-elevation-100:#262626;--theme-elevation-250:#585858;--theme-elevation-500:#999;--theme-elevation-650:#bababa;--theme-elevation-800:#e9e9e9}body{margin:0}a{color:inherit}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-networking", "--disable-component-update"] });
const checks = [], external = [], errors = [];
try {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.route("**/*", async route => {
    if (!route.request().url().startsWith(`${origin}/`)) { external.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  for (const width of [320, 390, 1280]) for (const theme of ["light", "dark"]) {
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 1000 });
    let requests = 0, mode = "candidate";
    await page.route("**/api/cms/videos/*/adaptive-review", route => {
      requests++;
      return route.fulfill({ status: mode === "error" ? 403 : 200, contentType: "application/json", body: JSON.stringify(mode === "error" ? { error: "Synthetic denial" } : {
        checkedAt: evidence.snapshot.capturedAt, eligibleForMetadataReview: mode === "candidate", eligibleForDerivativeReview: false,
        runtimeEnabled: false, publicationAuthorized: false, denials: mode === "candidate" ? [] : ["primary-source-not-upload"], evidence: mode === "candidate" ? evidence : null, requiredGates: [],
      }) });
    });
    await page.route("**/api/cms/media/*/usage", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({
      mediaId: film, checkedAt: evidence.snapshot.capturedAt, visibility: "private", verified: true, usage: [],
      coverage: [{ source: "posts", area: "versions", state: "limited" }],
    }) }));
    await page.goto(origin);
    await page.getByRole("heading", { name: "Synthetic workspace fixture" }).waitFor();
    const account = page.locator(".cms-toggle");
    assert.equal(await account.textContent(), "Account");
    const appearance = page.getByLabel("Appearance", { exact: true });
    assert.equal(await appearance.isVisible(), false, "appearance starts in the closed Account tray");
    await account.click();
    assert.equal(await account.getAttribute("aria-expanded"), "true");
    await page.locator(".cms-account").getByRole("link", { name: "View site", exact: true }).waitFor();
    assert.equal(await page.locator(".cms-account").getByRole("link", { name: "Sign out", exact: true }).getAttribute("href"), "/cms/logout");
    await page.getByLabel("Appearance").selectOption(theme);
    await account.click();
    assert.equal(await appearance.isVisible(), false);
    assert.equal(await page.locator(".cms-brand").evaluate(node => node.getBoundingClientRect().left), 16, "host must retain shared masthead inset");
    assert.equal(requests, 0, "review is explicit, not a request on mount");
    assert.equal(await page.getByRole("link", { name: "Overview", exact: true }).getAttribute("aria-current"), "page");
    await page.evaluate(() => window.renderWorkspace("none", false));
    await page.getByText("Save this Video first.", { exact: false }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Review published film metadata" }).isDisabled(), true);
    await page.getByText("No primary player:", { exact: false }).waitFor();
    assert.equal(requests, 0);
    await page.evaluate(() => window.renderWorkspace("upload", true));
    await page.getByRole("button", { name: "Review published film metadata" }).click();
    await page.getByText("Metadata candidate only.", { exact: false }).waitFor();
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save private operator evidence" }).click();
    const download = await downloadEvent;
    const stream = await download.createReadStream(), chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()), evidence);
    await page.getByText("Coverage is incomplete:").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}/${theme}: no horizontal overflow`);
    assert.match(await page.locator("body").evaluate(node => getComputedStyle(node).fontFamily), /CMS Text/);
    if (process.env.CMS_WORKSPACE_SHOTS) {
      await mkdir(process.env.CMS_WORKSPACE_SHOTS, { recursive: true });
      await page.screenshot({ path: `${process.env.CMS_WORKSPACE_SHOTS}/workspace-${width}-${theme}.png`, fullPage: true });
    }
    await page.evaluate(() => window.renderWorkspace("youtube"));
    await page.getByText("YouTube: paste a video URL or ID.", { exact: false }).waitFor();
    mode = "denied";
    await page.getByRole("button", { name: "Review published film metadata" }).click();
    await page.getByText("Not a metadata candidate.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Save private operator evidence" }).count(), 0);
    mode = "error";
    await page.getByRole("button", { name: "Review published film metadata" }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("button", { name: "Save private operator evidence" }).count(), 0);
    await page.getByRole("button", { name: "Review published film metadata" }).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    assert.notEqual(await page.getByRole("button", { name: "Review published film metadata" }).evaluate(node => getComputedStyle(node).outlineStyle), "none");
    await page.route("**/homepage-photographs", route => route.fulfill({ json: { photographs: [
      { id: "first", label: "Portrait", width: 100, height: 200, src: "/portrait.svg", alt: "" },
      { id: "second", label: "Landscape", width: 200, height: 100, src: "/missing.png", alt: "" },
    ] } }));
    await page.route("**/portrait.svg", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="200"/>' }));
    await page.evaluate(() => window.renderPicker());
    const portrait = page.getByRole("button", { name: "Portrait" });
    await page.getByText("Preview unavailable").waitFor();
    await portrait.focus();
    await page.keyboard.press("Space");
    assert.equal(await portrait.getAttribute("aria-pressed"), "true");
    const tile = await portrait.boundingBox();
    assert.ok(Math.abs(tile.width / tile.height - 0.5) < 0.01);
    await page.getByRole("button", { name: "Clear photograph" }).click();
    assert.equal(await portrait.getAttribute("aria-pressed"), "false");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    checks.push(`${width}/${theme}: Account tray, 16px masthead inset, navigation, source guidance, no automatic review, private evidence, denied/error state, focus, photograph picker and overflow`);
    await page.close();
  }
  await context.close();
  assert.deepEqual(external, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, syntheticContextsAndMetadata: true, realPayloadShellAcceptance: false, externalRequests: external.length, checks }, null, 2));
} finally { await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
