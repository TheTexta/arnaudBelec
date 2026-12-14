import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PublicProject } from "@/lib/site/types";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "next/link")
      return {
        url: `data:text/javascript,${encodeURIComponent(`import {createElement} from ${JSON.stringify(import.meta.resolve("react"))};export default function Link({children,...props}){return createElement("a",props,children)}`)}`,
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
