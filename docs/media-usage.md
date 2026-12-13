# Authenticated Media usage and visibility

> Historical implementation. See [Custom CMS](custom-cms.md) for current access and testing.

**Local source, 2026-12-12; not deployed.** Native Payload's Media editor now
contains a read-only **Used in** section. The Media library's **Used in** column
opens **Check visibility and usage** on demand; it does not scan each visible
row when the library loads. Existing saved column preferences may require
selecting the new column.

The panel distinguishes:

- **Published main** relationships, which can permit anonymous file access.
- **Latest saved draft**, including autosaves, separate from the published main.
- **Unpublished main** records.
- **Saved history**, with links to native version views; history is retained
  evidence, not a public grant or a restore operation.
- Inactive retained film/homepage selections, labelled **Retained selection
  only**. A film kept while switching to YouTube/None, or an image retained
  under an inactive homepage choice, does not acquire a new public grant.

Sources are Journal posts, Video/Fashion projects and Site settings. Indexed
references are the existing hook-computed `mediaReferences`: Lexical uploads,
project covers/active films/galleries/turntable frames/body, and settings
audio/active homepage images. Retained film/homepage choices are additionally
inspected without treating them as authorization. Project curation/ordering
does not grant independent Media access.

## Visibility means current file authorization, not storage exposure

**Public access allowed** requires the original's existing `verified` flag and
an observed current published-main `mediaReferences` grant, exactly as the
existing anonymous Media access union does. The original remains in private
storage. No public bucket, URL or access policy is changed.

**New public access denied** means an unverified original or no published grant
after all enabled current-record checks completed. **Public visibility could
not be confirmed** means a current-record check failed or was truncated without
an observed positive grant. Version-only limits/failures do not erase a known
current-publication result, but always show incomplete usage coverage.

Reports are independent, point-in-time reads, not a transaction snapshot or an
access capability. Refresh after saving/publishing, and rely on the actual
file handler to reauthorize playback requests. Existing signed capabilities
still have their unchanged 60-second lifetime; delivered/in-flight bytes cannot
be recalled. Private drafts/history and unsaved browser edits do not publish
media.

## Security and query contract

`GET /api/cms/media/<UUID>/usage` uses the existing Payload/Supabase request
authentication and Arnaud server UUID allowlist. Publicly readable Media is
**not** permission to inspect usage. The administrator check runs before every
read, followed by an access-checked Media lookup. All reads carry the authenticated
request and use `depth: 0`. The Media lookup and singleton settings read use
`overrideAccess: false`.

Payload 3.92 does not forward `showHiddenFields` to filter validation. For the
seven queries filtered on hidden `mediaReferences`, the server explicitly runs
the registered `read` or `readVersions` rule for the exact source. Only a literal
`true` permits the fixed internal query with `overrideAccess: true`. Missing,
denied, row-restricted or throwing rules make that scope unavailable. The caller
cannot supply a filter, field selection or collection. The indexes stay hidden;
responses contain no bodies, hashes, storage keys, original URLs, credentials or
raw backend errors. Global version queries repeat the narrow field selection at
the outer and nested levels because Payload uses different projections for the
database and its global `afterRead` processing.

At most **nine Local API operations** run per explicit check:
one Media lookup; main and version queries for each of three collections; main
and version queries for Site settings. Collection queries are filtered by the
selected Media relationship, use page 1 and a **25-match limit**, and select only
titles/status/reference fields plus routing/version metadata. No whole-body
scan, recursive population, unlimited pagination or raw SQL is introduced.
Current drafts are identified from the native latest draft version, never by
substituting a draft for its published main.

All truncated, unavailable or expansion-disabled areas are shown explicitly.
Disabled expansion tables are not queried. The complete report also always
states that unsaved edits, external links and relationships outside these
sections are not covered. Empty results are **not a deletion or retention
assessment**. This read-only summary adds no delete action, cleanup recommendation
or new role. The separate default-off [unused-file deletion review](media-deletion.md)
requires a different, complete SQL/storage proof and must never consume this bounded
summary as deletion authority.

Responses, including denials, use `Cache-Control: private, no-store` and
`Vary: Cookie, Authorization`. The client uses same-origin credentials,
no-store requests, aborts obsolete/unmounted checks and hides stale data during
refresh/auth failures. This does not modify a Payload form, trigger saves,
restore versions, change publication hooks or relax Media access.

## Integration and verification

The supported `type: "ui"` field persists no column or field value. It uses
Payload's `Field`/`Cell` component paths and `useDocumentInfo`; the import map
has only the corresponding two entries/imports added manually. No schema,
migration, generated types or broad generated-map rewrite is required.

Run `npm run test:media-usage` for mocked access/visibility/bound tests, SSR copy
and escaping checks, and an in-process Happy DOM fixture of the actual client
components. The fixture checks on-demand loading, authenticated/no-store
requests, retry, failure redaction, abort and identity changes. It uses installed
dependencies only; no browser server, database, credentials or external network.

`npm run test:cms` includes the isolated Payload/PGlite migration rehearsal in
`lib/cms/site-migration.test.ts`. It exercises real queries with expansion off
and on, including published and autosaved Journal references, shared photographs,
settings audio history, inactive film selections and private restores. It also
checks the native HLS authorization adapter against the active published film.
The combined CMS and Media usage UI run passed 78 checks, alongside lint and
TypeScript. Real-browser light/dark/mobile presentation and production acceptance
remain outstanding.
