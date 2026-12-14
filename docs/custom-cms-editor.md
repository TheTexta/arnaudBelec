# Custom CMS editor

`components/cms/Studio.tsx` is the authenticated client workspace. Its props are
`segments: string[]`, `expansion: boolean`, `email: string`, `userId: string`
and `expiresAt: number` (verified expiry in seconds).
The server route owns authentication, feature gates and authorization; showing or
hiding a control is never an access boundary. No Payload UI provider, import map,
CSS, or editor route is needed.

## Routing and styling

Keep `/cms/collections/{posts,videos,fashion-projects,media}` and each collection’s
`/create` and `/:id` routes. Document history is `/:id/versions` and
`/:id/versions/:versionId`. Site settings uses `/cms/globals/site-settings` with
the same `/versions` suffixes. Overview, `/cms/account`, `/cms/preferences`, and
`/cms/photographs` use the same workspace shell.

The layout loads `app/globals.css`, `app/site-font.css`, `app/blog/blog.css`,
`lib/shared-cms/workspace.css` and `components/cms/cms.css`. The last file imports
the retained media-usage styles. No body or html CMS class is required. The shared
workspace owns its remembered System/Light/Dark appearance. Existing photograph
upload UI and its recovery/leave protection remain in `PhotographsClient`.

Studio selects use the pinned `Field` binding callback and `Select`; the simple
newsletter choice uses `Checkbox` with an associated release-gate note. These
controls do not change publication or sending. Native colour pickers, Lexical
commands and the photograph queue's existing rich labels remain host-owned.
Removing a focused queued photograph returns focus to the nearest remaining
Remove control (following row on a tie), or the surviving Add photos input.
It only focuses the native picker; it does not open it or move focus away from
another surviving field. Preview-only removal and upload guards are unchanged.

Metadata Save and sign-in reserve their pending labels and synchronously guard
form submission before awaiting a response. Sign-in keeps its separate session
typography through narrowly scoped pending-label styles, not a second workspace
root. The host review dialog retains an independently disabled confirmation
(including typed deletion), explicitly focuses Cancel on open, and restores its
trigger on cancellation.

Private preview routes remain server-owned: `/cms/preview?id=…`,
`/cms/project-preview?collection=…&id=…` and `/cms/video-page-preview`.
Preview links only appear when the document is saved, with no unresolved command.
They open separately; previews never include unsaved local text.

## Document API and state

The workspace uses `GET /api/cms/documents/{kind}?id=…` for latest documents and
`&history=1` for private history. Responses contain `docs`; history documents add
`versionId`, `versionDate` and `autosave`. Relationships use ID strings. Latest
documents expose `id`, `editRevision`, `isLive`, and `_status`.

Commands are `POST /api/cms/documents/{kind}` with `action`, optional `id`,
`revision`, and authored `data` only for Save, Autosave or Publish. Restore sends
`versionId`; permanent post deletion sends `confirmationTitle`. Server results
contain `doc` (or null after deletion). The server must enforce revision checks
and preserve live snapshots on draft saves and restores.

- Autosave waits 1.5 seconds after editing and never publishes.
- A save captures one revision and one data snapshot. Newer typing is retained
  while the response updates the saved revision and unchanged fields.
- Writes are serialized. Publication review pauses autosave.
- A conflict stops all writes until the author explicitly reloads. An unknown
  outcome also stops retries; the author can download local edits first.
- Validation/session errors pause autosave and retain the form; a deliberate Save
  can be tried after fixing the issue or signing in again in a separate tab.
- Unpublish, private restore and deletion require saved, unchanged content.
- Permanent post deletion is available only for saved, unpublished posts and
  requires typing the exact saved title. Its confirmation cannot be reused after
  failure or a revision change. Media originals and newsletter receipts remain.

Navigation uses full page links so browser unload protection covers local edits
and active writes. In-app links also ask before discarding unconfirmed work.
Local draft downloads contain private authored data; keep them out of Git.

## Media and settings contracts

`RichEditor` takes `value`, `onChange` and optional `disabled`. It is keyed by the
record (or historical version), never by edit revision. `MediaLibrary` takes
optional `id`, `kind: image|video|audio`, and `onSelect(id)`. Relationship pickers
mount it only when opened. Private selected-image previews use `/blog/media/:id`.

Site settings opens with **Homepage gallery**. Featured photograph sets the
opening. Expand **Arrange colour photographs** or **Arrange monochrome
photographs** to review thumbnails and reorder each list independently. A photo
in both lists appears only in All frames. **Index previews** uses the existing
homepage slots. Previous homepage colours remain editable for compatibility.
**Films programme** uses the existing video page fields. Saving a draft does
not change the live selections.

Settings photograph choices and selected thumbnails share one per-editor
`GET /api/cms/photographs` lookup returning `{docs: [{id,title,url}]}`.
The form retains IDs if the lookup fails. Video choices use the video document list and offer
only live IDs. Ordered selections have keyboard-operable Move up/down controls.
Source switching retains the unused original selection. The server validates
all selected media, photographs and live video references before publication.

`MediaUsageField` checks visibility and usage on demand. Inspecting a file
does not authorize deletion. There is no file-removal control.

The adaptive review panel is metadata-only and explicitly requested through
`GET /api/cms/videos/:id/adaptive-review`; it never reads a master, processes a
film, changes playback, or publishes.

## Session renewal

`request.ts` uses same-origin HttpOnly cookies, no-store requests and a deduplicated
`POST /api/cms/cms-users/refresh-token`. The authenticated shell refreshes at
mount to obtain `{user,exp}` and schedules renewal one minute before expiry,
also checking after focus/visibility changes. No token is exposed or persisted.

One GET/HEAD retry is permitted after a definite 401 and successful renewal.
Mutations are **never replayed automatically**, including after a 401. A failed
renewal reports how to sign in separately and leaves the local editor untouched.
Unknown mutation outcomes require reconciliation rather than blind retries.

## Offline verification

Run `npm run lint`, `npm run typecheck` and the CMS component tests with
`node --import ./scripts/validation/preload.mjs --import tsx --test components/cms/*.test.ts components/cms/*.test.tsx`.
The DOM tests exercise actual draft state, revision conflicts, in-flight edits,
destructive review, retained usage checks and session renewal against mocked
fetches. They are not evidence of signed-in production behavior or a real-browser
accessibility/playback review.

`test:cms:workspace` also runs `scripts/cms/verify-controls.ts` against the built
app: real label activation, native select arrows, same-turn form submissions,
stable pending geometry, rejected metadata retention and the newsletter note.
The same fixture exercises last/middle native photo removal with Enter/Space,
focus elsewhere, once-only preview revocation and zero removal requests or file
chooser openings. The queue DOM suite additionally mocks the local transfer
adapter to check native labels/values and existing busy/publication/retry guards.
It shares the existing disposable Auth/PGlite lifecycle; no persistent service,
storage transfer or newsletter delivery is required.
