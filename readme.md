# Arnaud Belec

Arnaud Belec's portfolio for photography, films, fashion projects and multimedia
journal posts, with private authoring rather than source-file editing.

## Implemented functionality

- A fluid homepage at `/`; photography at `/photos` and `/photos/<filename>`;
  Journal at `/blog`; separate Video and Fashion indexes and detail pages.
- Photography palettes of 1–7 extracted colours, draggable animated gradients,
  colour-similarity browsing and curated colour/monochrome groups.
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

## Requirements and local development

Use Node **24.22.1** from [`.nvmrc`](.nvmrc) and npm; `package.json` also accepts
`^22.23.4 || >=24.22.1`. Install the locked dependencies from the repository root:

```sh
nvm use # If using nvm; otherwise select Node 24.22.1 with your version manager.
npm ci
npm run dev
```

Open the local URL printed by Next.js (normally `http://localhost:3000`).
Next.js 16.5.1 uses `experimental.agentUpgrade: "security"` for upgrade
reminders and the default `next upgrade --agent` policy. Updates are not automatic.

Without `.env.local` or inherited service configuration, public pages use empty
states/default settings; there is no demo catalogue, database or sign-in service.

For an authorized development Supabase instance, copy `.env.example` to the
ignored `.env.local` and replace the public URL/anon-key placeholders. Read-only
photography needs only those two values. Photograph administration also needs a
server-only service-role key and an allowlisted Supabase Auth user UUID.
See [photography setup](docs/photography.md#configuration-and-storage).

Keep CMS, expansion, newsletter and journal-upload flags off until their separate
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
- Photography supports Supabase/R2 originals. CMS media remains private
  in R2 and is served through access-checked, short-lived redirects.
- Three.js draws background effects beneath sharp HTML photographs, with CSS
  fallback and reduced-motion handling. [P22 Cezanne Pro](app/fonts/README.md)
  supplies the shared, owner-approved typeface.

## Checks and documentation

Run `npm run doctor` for read-only local Node/dependency diagnostics, `npm run check`
for lint/typecheck, and `npm test` for offline unit/integration tests. `npm run verify`
adds a safe offline production build; `npm run test:e2e` builds offline and checks
actual loopback HTTP routes. Run `npm run test:cms:workspace` after the build
for signed-in Chromium checks with synthetic auth and an isolated database.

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
- [Homepage editing](docs/homepage.md) · [Page palettes and Video](docs/page-customization.md)
- [Expansion, newsletter and release gates](docs/site-expansion.md) · [Large originals](docs/large-original-operator.md)
- [Content intake](docs/adobe-portfolio-intake.md) · [Project origins](docs/project-origins.md)

Dated rollout documents retain release evidence, not a guarantee of current live
configuration. Production mutations, sending, deployment and cleanup require
separate approval; an old deployment is not a native-journal data rollback.
