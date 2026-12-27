<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Arnaud Belec

## Design decisions

Use the current section of `DESIGN.md` for the affected area. Keep the gallery,
Journal and administration distinct. Research public examples only for a new
direction or on request. Keep private work out of searches. Link what you
inspected, explain what fits and what conflicts, and flag unavailable sources.
Compare options in writing, recommend one and wait for the owner's choice.
Prototype only that choice.

## Production

Keep frontend work local. Only for necessary backend work, check Tailscale
before `ssh dextery@gmkserver.tail077753.ts.net` and obtain any required access.
Treat Coolify and Supabase as live. Destructive actions, network changes and
changes to unrelated services require explicit authorization.

Keep secrets out of the repository. Keep privileged credentials server-side,
including under aliases. Preserve the `arnaudbelec` bucket and Arnaud's tables
across storage, import and schema changes unless explicitly asked otherwise.
Record schema changes in repository migrations wherever practical.

## Validation

For application changes run `npm run lint` and `npm run typecheck`. Also run
`npm run build` for changes that could affect builds, routing, server/client
boundaries, environment, configuration or deployment. See `docs/local-validation.md`
for offline checks.
Fix regressions you introduce. Leave unrelated warnings alone.

Update `readme.md` with changes to developer-facing behavior, setup, environment,
storage, database, import or admin workflows, deployment or infrastructure.
Skip internal changes that leave those unchanged.
