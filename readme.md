# Arnaud Belec

Arnaud Belec's portfolio for photography, films, fashion projects and multimedia
journal posts, with private authoring rather than source-file editing.

## Implemented functionality

- A fluid homepage at `/`; photography at `/photos` and `/photos/<filename>`;
  Journal at `/blog`; separate Video and Fashion indexes and detail pages.
- Photography palettes of 1–7 extracted colours, draggable animated gradients,
  colour-similarity browsing and curated colour/monochrome groups.
- Native Payload `/cms`: Lexical writing, drafts, autosave, versions, private
  previews, explicit publication, Media, projects and Site settings. Admin-only
  shared Red Hat workspace controls retain native Payload editing/history.
  Journal’s editor menu can permanently delete an unpublished post and its saved
  versions after explicit confirmation. The database also removes any versions
  skipped by the adapter; Media and newsletter receipts are retained.
  Live posts must be unpublished separately. See [deletion and retention](docs/native-payload-journal.md#permanent-post-deletion).
  Media includes a default-off, explicitly confirmed unused-file cleanup review;
  saved uses/history and incomplete ownership/derivative evidence block removal.
  [Supported scope and release gates](docs/media-deletion.md) are intentionally narrow.
  The local PostgreSQL rehearsal there covers native editor locks, conflicting
  saves and the restricted import-journal access needed for Media cleanup.
  The Site settings photograph picker uses the shared uncropped contact sheet.
  The compact masthead's **Account** menu contains View site, Appearance and Sign out;
  the footer opens Dexter Young's portfolio in a separate tab.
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
Without `.env.local` or inherited service configuration, public pages use empty
states/default settings; there is no demo catalogue, database or sign-in service.

For an authorized development Supabase instance, copy `.env.example` to the
ignored `.env.local` and replace the public URL/anon-key placeholders. Read-only
photography needs only those two values. Photograph administration also needs a
server-only service-role key and an allowlisted Supabase Auth user UUID.
See [photography setup](docs/photography.md#configuration-and-storage).

Keep CMS, expansion, newsletter and journal-upload flags off until their separate
schema/provider prerequisites are met. CMS needs a restricted Postgres connection,
a random `PAYLOAD_SECRET` of at least 32 characters and an exact local origin.
Use the [isolated CMS setup](docs/payload-cutover.md#isolated-local-setup) and
[native journal contract](docs/native-payload-journal.md); never mix fixture
databases with production credentials. Never expose privileged keys as `NEXT_PUBLIC_*`.

## Architecture and design

- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4 and Motion.
- Supabase owns identity and photograph metadata/palettes; Payload uses the
  separate `arnaud_cms` schema. Admin requests use Arnaud's UUID allowlist by
  default. Optional server-only `CMS_ACCESS_MODE=shadow|shared` evaluates
  `cms_has_access` as the verified user, not the service role; see the
  [workspace/access rollout](docs/cms-workspace.md).
- Photography supports Supabase/R2 originals. Native CMS media remains private
  in R2 and is served through access-checked, short-lived redirects.
- Three.js draws background effects beneath sharp HTML photographs, with CSS
  fallback and reduced-motion handling. [P22 Cezanne Pro](app/fonts/README.md)
  supplies the shared, owner-approved typeface.

## Checks and documentation

Run `npm run doctor` for read-only local Node/dependency diagnostics, `npm run check`
for lint/typecheck, and `npm test` for offline unit/integration tests. `npm run verify`
adds a safe offline production build; `npm run test:e2e` builds offline and checks
actual loopback HTTP routes (no browser or signed-in CMS). CI runs these checks
without secrets. Existing feature-specific `test:*` scripts remain available.

Public CMS reads deduplicate within a render. Only previously published homepage
intro text may survive a database outage for under five minutes in a warm instance;
admin/private reads and media authorization remain uncached. CMS pooling
keeps its three-client budget and now handles background idle disconnects without
replaying queries. See [validation, cache and pooling boundaries](docs/local-validation.md)
for safety details, the upstream Payload startup-probe limitation and remaining gates.

`npm run build` then `npm start` serves a normal production build. Review environment
values first: unlike `build:offline`, this can use configured backends. Builds write
`.next` and need sufficient local disk. Imports, setup, migrations and deployment
are not routine validation commands.

- [Photography, imports and rendering](docs/photography.md)
- [Palette extraction/backfill](docs/palette-extraction.md) · [R2 storage/recovery](docs/r2-storage.md)
- [Native CMS/media](docs/native-payload-journal.md) · [Postgres gateway](deploy/cms/gateway/README.md)
- [Media usage and visibility](docs/media-usage.md) · [Native HLS pilot, default off](docs/adaptive-playback-pilot.md)
  · [Unused Media deletion, default off](docs/media-deletion.md).
  · Check with `npm run test:media-usage`, `npm run test:cms` and `npm run test:adaptive`.
- [Workspace, cover/order workflows and access modes](docs/cms-workspace.md) ·
  [App-owned existing-source reader bridge](docs/arnaud-publication-bridge.md).
  Authenticated adaptive review is metadata-only; no master read or processing.
- [Homepage editing](docs/homepage.md) · [Page palettes and Video](docs/page-customization.md)
- [Expansion, newsletter and release gates](docs/site-expansion.md) · [Large originals](docs/large-original-operator.md)
- [Content intake](docs/adobe-portfolio-intake.md) · [Project origins](docs/project-origins.md)

Dated rollout documents retain release evidence, not a guarantee of current live
configuration. Production mutations, sending, deployment and cleanup require
separate approval; an old deployment is not a native-journal data rollback.
