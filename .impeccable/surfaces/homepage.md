---
version: 1
slug: "homepage"
primary_target: "components/site/HomeEntrance.tsx"
related_targets: ["components/site/HomePreview.tsx", "components/site/site.css", "components/site-effects/HomeFluid.tsx", "lib/site/homepage.ts", "lib/visual/fluid-renderer.ts", "lib/cms/homepage.ts"]
---

# November homepage

The [December portfolio](../../readme.md#reviewing-and-editing-the-portfolio)
replaced this layout with the photographic gallery.

## Direction contract

**THESIS:** Arrange four image links of different sizes over a fluid background that follows the pointer.

**OWN-WORLD:** Use Pavel Dobryakov's fluid simulation and the nepobabies reference for image placement. Mix pink and yellow over pastel blue. Keep the original photographs sharp and set P22 Cezanne Pro labels on solid backgrounds. Edit images and all three colours in Payload.

**STORY:** Keep links to Photography, Journal, Video and Fashion even when an image is missing. Visitors see only published settings.

**FIRST VIEWPORT:** Name upper-left, largest photograph left-centre, small Journal near centre, tall Fashion upper-right, wide Video lower-right. Images stay still as the pointer stirs pigment behind them. Desktop is approximately one viewport; mobile scrolls through staggered sizes. Existing contact and opt-in sound remain below.

**FORM:** Arnaud chose the compact collage. `seed: none (user-pinned)`.

**FINISH:** Review the homepage, record the result, update `DESIGN.md` and document the source of each image shipped with the site.

## Boundaries

Homepage only; photograph, Journal, video/fashion interiors and native CMS theme stay independent. Additive CMS migration only; no production migration, deployment or publication authorization. No new shipping rasters: images are existing catalogue or verified native Media references. Reduced motion and WebGL failure retain a static composition. No autoplay, touch-scroll interception or cursor replacement.

## Implementation, 2026-11-05

- Four independent slots preserve Photography `/photos`, Journal `/blog`, Video
  `/video` and Fashion `/fashion` links. Each supports text-only, published
  catalogue thumbnail or verified native image; missing/failed imagery does not
  remove the destination. Originals retain aspect ratios and sharp rendering.
- Desktop is a 24-column/16-row scene, rows `minmax(36px, 3.8svh)`, with the
  hierarchy and placement above. At 700px and below it stacks/staggers widths
  Photography 88%, Journal 57%, Video 78%, Fashion 51%. No equal card shells or
  shadows. Name/labels/intro use solid filler and automatic black/white contrast.
- `DESIGN.md` owns the `home-*` palette and type tokens. Defaults in
  `lib/site/homepage.ts`: fluidA `#ff278f`, fluidB `#ffe52f`, background `#c8e6ff`.
  Desktop heading `clamp(40px, 5.2vw, 72px)`, mobile
  `clamp(40px, 10vw, 64px)`; labels `clamp(22px, 2vw, 30px)`, mobile 26px;
  intro retains 20px/1.7. Current owner-supplied P22 Cezanne Pro is unchanged.
- `HomeFluid` lazily loads the Three GPU solver adapted from MIT Pavel Dobryakov.
  Seeded opening, curl/vorticity/projection and pointer splats move two pigment
  weights over filler, not a CSS imitation. Simulation 112, dye 384, long target
  max 768, pressure 14, ratio <=1.5 and display <=2 million pixels. Fixed canvas
  is home-only, inert/aria-hidden/pointer-transparent, replacing the old home
  atmosphere. Hidden tabs pause, teardown disposes, context loss falls back and
  restoration reinitializes. Reduced motion skips the solver entirely; static
  CSS also covers absent WebGL. No touch interception or custom cursor.
- Native Payload Site settings exposes images and all palette roles, with
  drafts/autosaves/versions and explicit atomic Publish. Native media authorization
  follows published active references only; drafts/version history confer no
  public access. Existing field/grant/identity boundaries remain intact. The
  additive migration is prepared; production has not been changed.

## Local review

The independent reviewer cleared the source and these local screenshots:
`.local/homepage-browser/home-1440.png`, `home-1280.png`, `home-390.png`,
`cursor-1440.png` and `payload-homepage.png` (all under the same directory).
Native Payload autosave, image picking and Publish were exercised in a synthetic
memory fixture, not production. Existing `public/test-image.jpg` is test-only;
the portrait crop existed only in test memory. No shipping raster was added and
no raster-provenance requirement remains outstanding for this implementation.

Implementation owner reports lint, typecheck, `test:site` (35), `test:cms` (42),
`test:blog` (3) and CMS-disabled route checks passed. A fresh final production
build also passed with CMS, expansion and newsletter disabled and provider scope
blank; this is build verification, not a production deployment. After a clean isolated
fixture build resolved transient dev-bundle errors,
`scripts/cms/verify-homepage-browser.mjs` completed its scoped ten-check pass:
`.local/homepage-browser/result.json` records `passed: true`, `errors: []`,
`syntheticOnly: true`, `productionWrites: false`. Coverage includes layout,
focus/navigation at 390/1280/1440px; context loss/restoration; reduced-motion and
no-WebGL fallback; native Payload private autosave, thumbnail selection and Publish
with public palette updates; empty and image-error links. The tests used
synthetic content. The wider browser suite stopped again at
`/blog/synthetic-journal-study`, leaving the full regression check unresolved.

`SiteShell` adds `site-shell--entrance` only on `/`. The last browser check
confirmed that `/photos` and a 404 page kept the original text colour and
showed no fluid. The reviewer cleared this fix. New desktop and mobile
screenshots showed the same homepage layout.

At review time the migration, configuration, deployment, owner-selected images
and P22 web licence still needed approval. See the
[later rollout](../../docs/full-site-rollout-20261107.md).
