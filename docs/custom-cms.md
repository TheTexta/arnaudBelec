# Arnaud’s custom CMS

`/admin` opens `/cms`. The site runs its own Next.js pages, editor APIs and
Postgres queries. It consumes the pinned Dexter workspace in `lib/shared-cms`.
Lexical is a standalone rich-text editor; saved JSON is not converted through
HTML or plain text. There is no Payload runtime, generated API, editor,
dependency or build plugin.

## Data and access

- `ARNAUD_CMS_ENABLED=true` enables the workspace. Use the existing restricted
  `ARNAUD_CMS_DATABASE_URL` through Arnaud’s TLS gateway, never a database owner
  or migrator login. `ARNAUD_CMS_ORIGIN` is the exact browser origin for writes.
  `ARNAUD_SITE_EXPANSION_ENABLED` controls projects and Site settings.
- Sign-in uses Supabase Auth and HttpOnly cookies. The server verifies the user
  and Arnaud-specific access on each protected request. The default allowlist,
  `CMS_ACCESS_MODE` and the existing photograph authorization stay independent
  of any old editor identity records. The old editor secret is not needed.
- `lib/cms/store.ts` reads and writes the same `arnaud_cms` rows in place. The
  main rows are authoritative for publication. Private edits and historical
  versions live in the version tables, with their own ordered relationships.
  Only the server derives publication dates, revisions and media references.
  A stale edit must be reviewed against the newer saved revision.
- `/api/cms/documents/{posts,videos,fashion-projects,site-settings}` is private,
  including its live and history reads. Publishing and restoring are distinct
  commands. Restore creates a private draft. Unpublish a live post before
  permanent deletion; the confirmed title and revision must still match.
  The post and saved versions are removed together. Media, newsletter delivery
  keys and receipts survive. First publication alone can enqueue a newsletter,
  gated by the existing environment and published settings.
- Media stays in the private staging bucket with the same keys and verification
  metadata, including large originals. Existing `/api/cms/media/file/<filename>`
  links check access on each request. No anonymous draft/history grants or
  persistent caching of redirects. Previously issued signed URLs may still
  work until their short expiry. Deleting uploaded files is disabled.
  `ARNAUD_BLOG_UPLOADS_ENABLED` gates new private uploads. Keep the existing
  staging CORS and R2 credentials scoped to Arnaud.
  `POST /api/cms/media/prepare` returns a ten-minute non-overwriting PUT and
  a six-hour receipt bound to the editor and bucket. `POST /api/cms/media/commit`
  verifies the stored bytes and registers the file idempotently. Receipt keys
  are derived from Arnaud’s server-only R2 secret. Finish outstanding uploads
  before rotating that credential.

## Shared media

`DEXTERY_MEDIA_ENABLED=true` exposes the shared library in the Journal and
project writing toolbar (**Insert media → Show shared media**). Video has a
**Shared film** source; Fashion can choose a shared film in its Film section.
Native uploads, existing selections and URLs stay available. A selected shared
Fashion film takes precedence over its saved native film. Inline shared media
also supports images, GIFs, audio and PDFs.
Video and Fashion still require `ARNAUD_SITE_EXPANSION_ENABLED=true`.

Upload an original or reuse a ready item from the Arnaud project library.
Pause and resume a multipart upload by reselecting the same file. An interrupted
upload stays in the library across reloads; **Resume this upload** checks its
fingerprint and skips confirmed parts. The service verifies originals and
enforces the video limits (10 GiB / 30 minutes). Each document can publish up to
12 distinct shared assets. **Track processing** and private
preview are available independently from publication. Private preview URLs are
short-lived, requested only when opening the media, and never saved.

Drafts, autosaves and restored versions save asset IDs without changing public
access. Explicit Publish checks that the selected assets are ready and records
the document's grants. Each active document/asset pair has its own reference,
retained while the same asset stays in use. Removing the placement or
unpublishing retires that reference; another published document can independently
keep the same asset public. The public site renders confirmed grants only.
Videos use the existing transport with native HLS or lazy-loaded `hls.js`.

Shared media requires the additive `20261221_120000_shared_media` migration and
server-only `DEXTERY_MEDIA_ORIGIN` (canonical HTTPS API origin) and
`DEXTERY_MEDIA_TOKEN` (Arnaud project bearer). Configure multipart storage CORS
for the Studio origin. The authenticated proxy uses the existing Supabase session
and exact Studio origin for writes; browser requests cannot grant or withdraw
individual assets.

Document changes and publication intents commit in the same database transaction.
The media service confirms grants separately. If it is unavailable, the Studio
reports a pending update. Use **Retry shared media update** on the saved
document to reconcile it without changing its revision. A withdrawn document
stops serving its placement immediately; previously known asset URLs can still
work while the last withdrawal is pending, or while another document holds a
grant. Reconcile with the service before disabling shared media or rolling back
the integration. Do not delete the migration or reset the publication journal
as a rollback.

For a loopback browser run with the shared feature enabled, build offline and run
`ARNAUD_TEST_SHARED_MEDIA=true npm run test:cms:workspace` (`openssl`, `ffmpeg`,
and Playwright Chromium required). This exercises a disposable HTTPS media API,
real browser multipart transfer, HLS decoding, authenticated previews and reuse
across all three surfaces; it does not access deployed media.

## Verification and cutover

Use `npm ci`, `npm run doctor`, `npm run verify`, `npm run test:e2e:built`.
For signed-in acceptance run `npx playwright install chromium` if necessary,
then `npm run test:cms:workspace` against the offline build. The latter runs
an isolated Next server with synthetic Auth and a disposable PGlite database.
`npm run cms:db` is the separate persistent loopback fixture. Do not point
fixtures at real storage or use production credentials in them.

The existing database already contains the original ten migrations through
`20261212_130000_media_deletion_intents`. **Do not replay them on production.**
`migrations/static.ts` runs the original fixed SQL in fresh local fixtures.
No schema, permissions, bucket, content rewrite, account provisioning or
publication step is required for the custom CMS cutover. The separate optional
shared-media flag requires its additive migration above. Existing migration receipts,
editor preference and lock tables are retained for compatibility. The dated
Payload setup/reset, CLI and one-time publication instructions are historical.

Before and after promotion, compare row counts and server-side digests of
content, versions, relationships, uploads and newsletter tables. Compare
the three public indexes and each linked page, authorized media redirects,
anonymous denial and sign-in. Keep the prior deployment
`dpl_AycLJEAqzesGRZAKNPZArvpQKd4n` (`27bdad1`) available for rollback.
If necessary, pause editing, reconcile any outstanding uploads and edits,
then reassign the previous deployment and verify the same checks. Do not
restore a stale database over later editorial work. Never operate both
editors concurrently.
