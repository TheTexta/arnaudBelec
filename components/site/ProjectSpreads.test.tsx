import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { Window, type HTMLButtonElement } from "happy-dom";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PublicProject } from "@/lib/site/types";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "next/link")
      return {
        url: `data:text/javascript,${encodeURIComponent(`import {createElement} from ${JSON.stringify(import.meta.resolve("react"))};export default function Link({children,...props}){delete props.prefetch;delete props.onNavigate;return createElement("a",props,children)}`)}`,
        shortCircuit: true,
      };
    return nextResolve(specifier, context);
  },
});
const { ProjectIndex } = await import("./ProjectIndex");
const { ProjectDetail } = await import("./ProjectDetail");
hooks.deregister();

const media = {
  id: "poster",
  url: "/synthetic-poster.jpg",
  filename: "synthetic-poster.jpg",
  mimeType: "image/jpeg",
  alt: "Synthetic poster",
  caption: "",
  width: 900,
  height: 1200,
};
const project: PublicProject = {
  id: "synthetic",
  kind: "video",
  title: "Synthetic film",
  slug: "synthetic",
  year: "2026",
  excerpt: "",
  credits: "Supplied credit",
  body: { root: { type: "root", direction: null, format: "", indent: 0, version: 1, children: [] } },
  film: null,
  videoSource: "youtube",
  youtubeId: "abcdefghijk",
  cover: media,
  gallery: [],
  turntableFrames: [],
  palette: null,
  firstPublishedAt: null,
};

test("film screening defers YouTube mounting to an explicit watch action", () => {
  const html = renderToStaticMarkup(<ProjectIndex kind="video" projects={[project]} />);
  assert.match(html, /aria-label="Watch Synthetic film"/);
  assert.doesNotMatch(html, /<iframe|<script|autoplay/);
  assert.match(html, /href="\/video\/synthetic"/);
  assert.doesNotMatch(html, /Archive stills/);
  assert.match(html, /Supplied credit/);
});

test("film archives are offered only for actual image stills", () => {
  assert.doesNotMatch(
    renderToStaticMarkup(<ProjectDetail project={{ ...project, gallery: [media] }} />),
    /Archive stills/,
  );
  const html = renderToStaticMarkup(<ProjectDetail project={{ ...project, gallery: [{ ...media, id: "still" }] }} />);
  assert.match(html, /Archive stills/);
  assert.doesNotMatch(html, /runtime|Duration|minutes/);
});

test("entering and leaving film archive stills moves focus to the active control", async () => {
  const window = new Window({
    url: "http://127.0.0.1/",
    settings: { device: { prefersReducedMotion: "reduce" } },
  });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = { window: environment.window, document: environment.document, IS_REACT_ACT_ENVIRONMENT: environment.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(environment, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div");
  const before = window.document.createElement("button");
  window.document.body.append(before, target);
  before.focus();
  const root = createRoot(target as unknown as HTMLElement);
  const archiveToggle = () => target.querySelector<HTMLButtonElement>("button.project-text-link")!;
  const still = (index: number) => target.querySelector<HTMLButtonElement>(`button[aria-label="View archive still ${index}"]`)!;
  const activate = async (button: HTMLButtonElement) => {
    button.focus();
    await act(async () => { button.click(); });
  };
  try {
    const gallery = [{ ...media, id: "first" }, { ...media, id: "second" }];
    await act(async () => { root.render(<ProjectIndex kind="video" projects={[{ ...project, gallery }]} />); });
    assert.equal(window.document.activeElement, before, "Initial render should leave focus alone.");
    await activate(archiveToggle());
    assert.equal(window.document.activeElement?.getAttribute("aria-label"), "View archive still 1");

    await activate(still(2));
    assert.equal(window.document.activeElement, still(2));
    await activate(archiveToggle());
    assert.match(archiveToggle().textContent, /Archive stills/);
    assert.equal(window.document.activeElement, archiveToggle());

    await activate(archiveToggle());
    assert.equal(window.document.activeElement, still(2), "Reopening should focus the selected still.");
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(environment, previous);
    await window.happyDOM.close();
  }
});

test("fashion keeps source frames, derives the true count and retains a direct parent exit", () => {
  const html = renderToStaticMarkup(
    <ProjectDetail
      project={{
        ...project,
        kind: "fashion",
        videoSource: "none",
        youtubeId: null,
        gallery: [{ ...media, id: "second", url: "/synthetic-second.jpg" }],
      }}
      preview
    />,
  );
  assert.match(html, /1 \/ 2/);
  assert.match(html, /aria-label="View next look, 2"/);
  assert.match(html, /href="\/fashion"/);
  assert.match(html, /Unpublished changes are not visible/);
  assert.match(html, /class="project-look-frame" hidden=""/);
});
