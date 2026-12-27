# Arnaud's custom CMS

`/admin` opens `/cms`. The site uses the Dexter workspace in `lib/shared-cms`
with its own Next.js pages, editor APIs and Postgres queries. Lexical reads
and writes JSON directly. The site no longer depends on Payload.

## Data and access

- `ARNAUD_CMS_ENABLED=true` enables the workspace. Use the existing restricted
  `ARNAUD_CMS_DATABASE_URL` through Arnaud's TLS gateway, never a database owner
  or migrator login. `ARNAUD_CMS_ORIGIN` is the exact browser origin for writes.
  `ARNAUD_SITE_EXPANSION_ENABLED` controls projects and Site settings.
- Sign-in uses Supabase Auth and HttpOnly cookies. The server verifies the user
  and Arnaud-specific access on each protected request. The default allowlist,
  `CMS_ACCESS_MODE` and the existing photograph authorization stay independent
  of any old editor identity records. The old editor secret is not needed.
- `lib/cms/store.ts` reads and writes `arnaud_cms` in place. Main rows determine
  what visitors see. Version tables store private edits and older versions,
  each with its own ordered relationships.
  Only the server derives publication dates, revisions and media references.
  If someone saved a newer revision, compare it with your changes before saving.
- `/api/cms/documents/{posts,videos,fashion-projects,site-settings}` is private,
  including its live and history reads. Publishing and restoring are distinct
  commands. Restore creates a private draft. To delete a live post, unpublish
  it and confirm the title. The server checks the title and revision, then
  deletes the post and saved versions together. It keeps media, newsletter
  delivery keys and receipts. Only first publication can queue a newsletter,
  and both server configuration and published settings must allow it.

## Uploads

- Media stays in the private staging bucket with the same keys and verification
  metadata, including large originals. Existing `/api/cms/media/file/<filename>`
  links check access on each request. Drafts and history never grant public
  access. The server does not cache redirects, but signed URLs can work until
  they expire. File deletion is disabled.
- `ARNAUD_BLOG_UPLOADS_ENABLED` controls new private uploads. Keep the existing
  staging CORS and R2 credentials scoped to Arnaud.
- `POST /api/cms/media/prepare` returns a ten-minute PUT that cannot overwrite a file and
  a six-hour receipt bound to the editor and bucket. `POST /api/cms/media/commit`
  verifies the stored bytes and registers the file idempotently. Receipt keys
  come from Arnaud's server-only R2 secret. Finish outstanding uploads
  before rotating that credential.

## Verification and cutover

Keep test fixtures away from real storage and production credentials.

1. Run `npm ci`, then `npm run doctor`.
2. Run `npm run verify` to test the app and build it offline.
3. Install Chromium with `npx playwright install chromium` if needed.
4. Run `npm run test:e2e:built`, then `npm run test:cms:workspace`.

The workspace test starts a separate Next server with synthetic sign-in and
a disposable PGlite database. `npm run cms:db` starts a persistent local fixture.

The existing database already contains the ten migrations through
`20261212_130000_media_deletion_intents`. **Do not replay them on production.**
`migrations/static.ts` runs the original fixed SQL in fresh local fixtures.
No schema, permissions, bucket, content rewrite, account provisioning or
publication step is required for this cutover. Existing migration receipts,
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
