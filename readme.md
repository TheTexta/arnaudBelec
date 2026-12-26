# Arnaud Belec

Arnaud Belec's portfolio for photography, films, fashion projects and multimedia
journal posts, with private authoring rather than source-file editing.

## Implemented functionality

- A photographic gallery at `/`; the Index links to `/photos`, `/video`,
  `/fashion`, `/blog` and `/contact`. Existing filename and slug routes remain
  independently addressable. `#contact` opens Contact on the public site.
- Photography palettes of 1–7 extracted colours, colour-similarity browsing
  and separately curated colour/monochrome groups.
- [Custom CMS](docs/custom-cms.md) at `/cms` (`/admin` redirects here):
  the shared Dexter workspace, standalone Lexical writing, private drafts,
  autosave, version history, previews, explicit publication, Media, photographs,
  videos, fashion projects and Site settings. Unpublish a live Journal post
  before permanently deleting it and its history with exact-title confirmation. Media and newsletter
  receipts are retained. Media inspection does not enable file deletion.
  See the [editor contract](docs/custom-cms-editor.md) for conflict recovery,
  private restore and the Site settings pickers.
- Uploaded films or YouTube players, page palettes, opt-in music/colour chords,
  an image-sequence garment viewer and independently gated newsletter support.

## Reviewing and editing the portfolio

`/` opens Light Leaks; `/?variant=A` opens Gradients. Click, tap, or press
Escape to skip the opening. **V** compares treatments, **R** replays, **I**
opens Index. Drag, scroll horizontally (including Shift + wheel), or use
left/right arrows to browse. Choose a colour to
follow a related print, Backspace to retrace, **B** to change edits where
available, the title (**F**) to enlarge and the count for All frames.
Sound starts off. The waveform plays or pauses the published ambient track
in one press. Index has the independent colour-chord switch and volume slider.
The circular cursor samples colours over the print. Touch uses direct gestures.
The opening slides the print and light panes vertically or horizontally.
The active print resizes into its side window as the next print grows.
Switching edits sends a feathered circle from the corner control across
the gallery, ending on a photograph from the other curated group.
Index follows the active print’s left edge and expands for its links when
the frame is narrow. Hover or tab to any of its five destinations to preview
it. The incoming image pushes the old one out inside the fixed frame; leaving
the links reverses the push. On touch, a single tap opens the destination.
Incoming letters also push the previous colour cue out.
The same portfolio controls stay mounted across routes. In browsers with view
transitions, only the route content moves; Close, Escape and return links
push it back in the opposite direction. Direct URLs, browser history and
gallery position work independently of the animation.
Water moves the print by less than half a CSS pixel. Its bordering seams
stay fixed, with stronger bends farther out. Reduced motion skips these effects.
The active ID, edit, variant and short trail live in the current page session;
return links can also specify `photo=<published ID>&mode=all|colour|monochrome`.

In Studio, Site settings → Homepage gallery → Featured photograph takes precedence over a
photograph selected for the homepage Photography slot, then the first Colour
work, then the first published work. Colour and Monochrome use their own
ordered IDs. Overlaps and unassigned photos remain available in All frames.
Repeated titles group archive rows. Site settings → Index previews supplies
optional overrides. Opening Index requests published image URLs from
`/api/index-previews` without caching. The bundled Contact portrait is
available while that request runs. Without an override, Photography uses the gallery’s opening
photograph, Films uses a still from the published programme, Fashion uses
published project imagery, and Journal uses a published entry’s artwork.
Missing images fall back to the opening photograph and then the bundled
portrait. Contact always uses the bundled porch portrait and configured
address and links; a deliberately empty address suppresses the email actions.

Site settings → Films programme controls the featured video and screening
order. The public programme offers archive stills from the
selected project's image gallery. Watch gates the embedded player. Uploads
and YouTube share transport controls, including keyboard seeking (left/right
by five seconds), sound and fullscreen where supported. Server-rendered
uploads retain native controls until hydration. Fashion
uses each collection's cover, media, credits and optional turntable frames.
Journal uses published rich content for covers and artwork, with dates grouped
in UTC. Private previews use authenticated media URLs. Newsletter eligibility
and delivery remain governed by the existing server settings and queue.

## Requirements and local development

Use Node **24.22.1** from [`.nvmrc`](.nvmrc) and npm; `package.json` also accepts
`^22.23.4 || >=24.22.1`. Install the locked dependencies from the repository root:

```sh
nvm use # If using nvm; otherwise select Node 24.22.1 with your version manager.
npm ci
npm run dev
```

Open the local URL printed by Next.js (normally `http://localhost:3000`).
Without `.env.local` or inherited service configuration, public pages use empty
states/default settings; there is no demo catalogue, database or sign-in service.

For an authorized development Supabase instance, copy `.env.example` to the
ignored `.env.local` and replace the public URL/anon-key placeholders. Read-only
photography needs only those two values. Photograph administration also needs a
server-only service-role key and an allowlisted Supabase Auth user UUID.
See [photography setup](docs/photography.md#configuration-and-storage).

Keep CMS, expansion, newsletter, shared-media and journal-upload flags off until their separate
schema/provider prerequisites are met. CMS needs a restricted Postgres connection
and an exact local origin. Use the [isolated workspace checks](docs/custom-cms.md);
never mix fixture
databases with production credentials. Never expose privileged keys as `NEXT_PUBLIC_*`.

## Architecture and design

- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4 and Motion.
- Supabase owns identity and photograph metadata/palettes. The custom CMS
  uses `pg` against the existing private `arnaud_cms` schema.
  Admin requests use Arnaud's UUID allowlist by
  default. Optional server-only `CMS_ACCESS_MODE=shadow|shared` evaluates
  `cms_has_access` as the verified user, not the service role; see the
  [workspace contract](docs/custom-cms.md).
- Photography supports Supabase/R2 originals. Native CMS media remains private
  in R2 and is served through access-checked, short-lived redirects. The optional
  [shared media workflow](docs/custom-cms.md#shared-media) supports resumable
  originals and HLS films in Journal, Video and Fashion.
- `lib/gallery/` and `components/site/gallery/` share frame geometry across
  the opening, print, light and pointer interaction. Canvas uses WebGL2 water
  with a software path and an HTML print fallback. Reduced motion bypasses
  the opening and moving effects. Public fonts and licenses are in
  `public/portfolio/fonts/`. See [current design precedence](DESIGN.md).

## Checks and documentation

`npm run check:features` validates the [feature map](verification/features.json),
CMS hashes and browser imports. Update `verification/check.mjs` and
`verification/imports.mjs` together from the infrastructure toolkit.
For the enabled Studio, run `npm run build:offline` followed by
`npm run test:cms:workspace` with synthetic Auth and disposable PGlite.

Run `npm run doctor` for read-only local Node/dependency diagnostics, `npm run check`
for feature checks, lint and type checking, and `npm test` (or `npm run test:unit`) for offline unit and
integration tests. Use `npm run lint:fix` for automatic ESLint fixes and
`npm run test:coverage` for a coverage report on the same tests. `npm run verify`
adds a safe offline production build.

Install the browser with `npm exec -- playwright install --only-shell chromium`
(add `--with-deps` on Linux if browser system libraries are missing). Then
`npm run test:e2e` builds offline and checks loopback HTTP routes and keyboard
navigation from the public Index to Journal in headless Chromium.
Run `npm run test:cms:workspace` after the build
for signed-in Chromium checks with synthetic auth and an isolated database.

[Validate](.github/workflows/ci.yml) runs on pull requests and pushes to `main`
or `fix/ci-*` branches. Its `verify` job runs the offline build and checks HTTP
routes and browser navigation against that build. Pull requests to `main`
require `verify`, `Vercel`, `Repair policy` and `Repair release`.

If an expected push run is missing, GMK Reviews can dispatch `Validate` on
`main` with the full 40-character commit SHA as `revision`. In `Recovery verify`,
match the `Checked out recovery revision` log to the missed commit. GitHub
lists the dispatch under `main` even though the job tests the supplied SHA.

Public CMS reads deduplicate within a render. Only previously published homepage
intro text may survive a database outage for under five minutes in a warm instance;
admin/private reads and media authorization remain uncached. CMS pooling
keeps its three-client budget and now handles background idle disconnects without
replaying queries. See [validation, cache and pooling boundaries](docs/local-validation.md)
for the offline environment and public text fallback boundaries.

`npm run build` then `npm start` serves a normal production build. Review environment
values first: unlike `build:offline`, this can use configured backends. Builds write
`.next` and need sufficient local disk. Imports, setup, migrations and deployment
are not routine validation commands.

- [Photography, imports and rendering](docs/photography.md)
- [Palette extraction/backfill](docs/palette-extraction.md) · [R2 storage/recovery](docs/r2-storage.md)
- [Custom CMS, Media and rollback](docs/custom-cms.md) · [Postgres gateway](deploy/cms/gateway/README.md)
- [Native HLS pilot, default off](docs/adaptive-playback-pilot.md)
  · Check with `npm run test:media-usage`, `npm run test:cms` and `npm run test:adaptive`.
- [Previous workspace rollout](docs/cms-workspace.md) ·
  [App-owned existing-source reader bridge](docs/arnaud-publication-bridge.md).
  Authenticated adaptive review is metadata-only; no master read or processing.
- [Legacy homepage settings](docs/homepage.md) · [Page palettes and Video](docs/page-customization.md)
  (earlier public layouts superseded by the portfolio above)
- [Expansion, newsletter and release gates](docs/site-expansion.md) · [Large originals](docs/large-original-operator.md)
- [Content intake](docs/adobe-portfolio-intake.md) · [Project origins](docs/project-origins.md)

Dated rollout documents retain release evidence, not a guarantee of current live
configuration. Production mutations, sending, deployment and cleanup require
separate approval; an old deployment is not a native-journal data rollback.
