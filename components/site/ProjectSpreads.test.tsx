import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { Window, type HTMLAnchorElement, type HTMLButtonElement, type HTMLDivElement } from "happy-dom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import type { PublicProject } from "@/lib/site/types";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "next/navigation") return {
      url: "data:text/javascript,export const useSearchParams = () => globalThis.window ? new URLSearchParams(window.location.search) : null;",
      shortCircuit: true,
    };
    if (specifier === "next/link")
      return {
        url: `data:text/javascript,${encodeURIComponent(`
          import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
          export default function Link({ children, prefetch, onNavigate, transitionTypes, ...props }) {
            return createElement("a", {
              ...props,
              onClick: onNavigate && (event => onNavigate({ preventDefault: () => event.preventDefault() })),
            }, children);
          }
        `)}`,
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

const collection: PublicProject = {
  ...project,
  kind: "fashion",
  title: "Synthetic collection",
  videoSource: "none",
  youtubeId: null,
};
const runwayLooks = Array.from({ length: 10 }, (_, index) => ({
  ...media, id: String(index), url: `/look-${index}.jpg`, caption: `Published caption ${index + 1}`,
}));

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

async function withProjectDom(check: (context: {
  window: Window;
  root: Root;
  target: HTMLDivElement;
  before: HTMLButtonElement;
  activate: (button: HTMLButtonElement) => Promise<void>;
}) => Promise<void>) {
  const window = new Window({
    url: "http://127.0.0.1/",
    settings: { device: { prefersReducedMotion: "reduce" } },
  });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = { window: environment.window, document: environment.document, Element: environment.Element, IS_REACT_ACT_ENVIRONMENT: environment.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(environment, { window, document: window.document, Element: window.Element, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const target = window.document.createElement("div");
  const before = window.document.createElement("button");
  window.document.body.append(before, target);
  before.focus();
  const root = createRoot(target as unknown as HTMLElement);
  const activate = async (button: HTMLButtonElement) => {
    button.focus();
    await act(async () => { button.click(); });
  };
  try {
    await check({ window, root, target, before, activate });
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(environment, previous);
    await window.happyDOM.close();
  }
}

test("entering and leaving film archive stills moves focus to the active control", async () => {
  await withProjectDom(async ({ window, root, target, before, activate }) => {
    const archiveToggle = () => target.querySelector<HTMLButtonElement>("button.project-text-link")!;
    const still = (index: number) => target.querySelector<HTMLButtonElement>(`button[aria-label="View archive still ${index}"]`)!;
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
    const next = target.querySelector<HTMLButtonElement>('button[aria-label="Next film"]')!;
    await act(async () => { next.click(); next.click(); });
    assert.equal(still(2).getAttribute("aria-pressed"), "true", "Two steps should wrap around both stills.");
  });
});

test("fashion keeps source frames, derives the true count and retains a direct parent exit", () => {
  const html = renderToStaticMarkup(
    <ProjectDetail
      project={{
        ...collection,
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

test("the first Fashion collection on the index links to its own page in every layout", () => {
  const first = { ...collection, slug: "first-collection" };
  const other = { ...collection, id: "other", slug: "other", title: "Another collection" };
  const layouts = [
    { ...first, cover: null },
    first,
    { ...first, gallery: runwayLooks.slice(0, 4) },
    { ...first, gallery: runwayLooks.slice(0, 9) },
    { ...first, film: { ...media, id: "film", mimeType: "video/mp4" } },
  ];
  for (const layout of layouts) {
    const html = renderToStaticMarkup(<ProjectIndex kind="fashion" projects={[layout, other]} />);
    assert.match(html, /href="\/fashion\/first-collection"/);
    assert.match(html, /href="\/fashion\/other"/);
  }
});

test("Fashion collection notes use the custom palette on the index, detail and private preview", () => {
  const custom = {
    ...collection,
    palette: { background: "#e7ded9", colourA: "#19232f", colourB: "#dcb2bd", accent: "#dfd79c" },
  };
  for (const html of [
    renderToStaticMarkup(<ProjectIndex kind="fashion" projects={[custom]} />),
    renderToStaticMarkup(<ProjectDetail project={custom} />),
    renderToStaticMarkup(<ProjectDetail project={custom} preview />),
  ]) {
    const notes = html.match(/<section class="project-looks"[^>]+>/)?.[0];
    assert.match(notes ?? "", /background-color:#e7ded9;/);
    assert.match(notes ?? "", /;color:#000000;/);
  }
});

test("selecting another Fashion look returns from garment views to the photograph", async () => {
  await withProjectDom(async ({ root, target, activate }) => {
    const project = { ...collection, gallery: [runwayLooks[0]], turntableFrames: [runwayLooks[1]] };
    await act(async () => { root.render(<ProjectDetail project={project} preview />); });
    const look = target.querySelector<HTMLDivElement>(".project-look")!;
    const second = target.querySelector<HTMLButtonElement>('button[aria-label="View look 2"]')!;
    look.scrollTop = 120;
    await activate(second);
    assert.equal(second.getAttribute("aria-pressed"), "true");
    assert.equal(look.scrollTop, 0);
  });
});

test("Hide details retains the requested slug when the programme is unavailable", () => {
  const detail = renderToStaticMarkup(<ProjectDetail project={project} programme={[project]} />);
  assert.match(detail, /href="\/video\?film=synthetic"[^>]*>Hide details/);
});

test("public film details and the programme share the same selection without leaking into private previews", () => {
  const other = { ...project, id: "other", slug: "second", title: "Second film", cover: null };
  const programme = [project, other];
  const detail = renderToStaticMarkup(<ProjectDetail project={other} programme={programme} />);
  assert.match(detail, /href="\/video\?film=second"/);
  assert.match(detail, /aria-label="Watch Second film"/);
  assert.match(detail, /href="\/video\/synthetic"/);
  assert.match(detail, /2 \/ 2/);
  const list = renderToStaticMarkup(<ProjectIndex kind="video" projects={programme} initialSlug="second" />);
  assert.match(list, /aria-label="Watch Second film"/);
  assert.match(list, /2 \/ 2/);
  const preview = renderToStaticMarkup(<ProjectDetail project={other} programme={programme} preview />);
  assert.doesNotMatch(preview, /Synthetic film/);
  assert.match(preview, /href="\/video"[^>]*>Hide details/);
  assert.match(preview, /1 \/ 1/);
});

test("rapid film steps and programme clicks each use the latest history entry", async () => {
  await withProjectDom(async ({ window, root, target }) => {
    const programme = ["first", "second", "third", "fourth"].map(slug => ({
      ...project, id: slug, slug, title: slug,
    }));
    window.history.replaceState(null, "", "/video?source=test#programme");
    const initialLength = window.history.length;
    await act(async () => { root.render(<ProjectIndex kind="video" projects={programme} />); });

    const key = (direction: "Left" | "Right") => {
      window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: `Arrow${direction}`, cancelable: true }));
    };
    const chooseFirst = () => target.querySelector<HTMLAnchorElement>('.project-programme-item[href="/video/first"]')?.click();
    const shown = () => target.querySelector(".project-film-title h2")?.textContent;
    const actions = [
      { run: () => key("Right"), search: "&film=second", added: 1 },
      { run: () => key("Right"), search: "&film=third", added: 2 },
      { run: () => key("Right"), search: "&film=fourth", added: 3 },
      { run: () => key("Right"), search: "", added: 4 },
      { run: () => key("Left"), search: "&film=fourth", added: 5 },
      { run: chooseFirst, search: "", added: 6 },
      { run: chooseFirst, search: "", added: 6 },
      { run: () => key("Right"), search: "&film=second", added: 7 },
    ];
    await act(async () => {
      for (const { run, search, added } of actions) {
        run();
        assert.equal(window.location.search, `?source=test${search}`);
        assert.equal(window.location.hash, "#programme");
        assert.equal(window.history.length, initialLength + added);
      }
      assert.equal(shown(), "first", "The inputs must arrive before the screening updates.");
    });
    assert.equal(shown(), "second");
    await act(async () => { root.render(null); });
    await act(async () => { root.render(<ProjectIndex kind="video" projects={programme} />); });
    assert.equal(shown(), "second", "Returning to Films should honour the current URL");
    await act(async () => { window.history.back(); });
    assert.equal(shown(), "first");
    await act(async () => { window.history.back(); });
    assert.equal(shown(), "fourth");
    await act(async () => { window.history.forward(); });
    assert.equal(shown(), "first");
    await act(async () => { key("Right"); });
    assert.equal(shown(), "second");
    window.history.pushState(null, "", "/video");
    await act(async () => { root.render(<ProjectIndex kind="video" projects={programme} />); });
    assert.equal(shown(), "first", "Index navigation to Films should clear the previous selection");
  });
});

test("a pending film gets its gradient without a dead playback control", () => {
  const html = renderToStaticMarkup(<ProjectIndex kind="video" projects={[{
    ...project, videoSource: "upload", youtubeId: null, film: null,
  }]} />);
  assert.match(html, /data-tile="film-screen"/);
  assert.doesNotMatch(html, /Watch film|Watch on YouTube|<iframe|<video/);
});

test("all ten runway photographs open from a grid and wrap in both directions", async () => {
  await withProjectDom(async ({ window, target, root, activate }) => {
    const button = (label: string) => target.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const selected = () => target.querySelector('.runway-slide[aria-hidden="false"]');
    const visible = () => selected()?.querySelector("img")?.getAttribute("src");
    await act(async () => {
      root.render(<ProjectIndex kind="fashion" projects={[{ ...collection, cover: runwayLooks[0], gallery: runwayLooks }]} />);
    });
    assert.equal(target.querySelectorAll(".runway-tile").length, 10);
    await activate(button("View look 10"));
    assert.equal(visible(), runwayLooks[9].url);
    assert.equal(selected()?.querySelector("figcaption")?.textContent, runwayLooks[9].caption);
    for (const look of runwayLooks) {
      await activate(button("Next look"));
      assert.equal(visible(), look.url);
      assert.equal(selected()?.querySelector("figcaption")?.textContent, look.caption);
    }
    await activate(button("View next look"));
    assert.equal(visible(), runwayLooks[0].url);
    await act(async () => { window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft" })); });
    assert.equal(visible(), runwayLooks[9].url);
    await act(async () => {
      for (const img of target.querySelectorAll(".runway-slide img")) img.dispatchEvent(new window.Event("error"));
    });
    const originals = () => [...target.querySelectorAll(".runway-slide:not([inert]) .site-media-error a")].map(a => a.getAttribute("href"));
    assert.deepEqual(originals(), [runwayLooks[9].url]);
    await activate(button("View next look"));
    assert.deepEqual(originals(), [runwayLooks[0].url]);
    await activate(button("Return to all looks"));
    assert.equal(target.querySelectorAll(".runway-tile").length, 10);
  });
});
