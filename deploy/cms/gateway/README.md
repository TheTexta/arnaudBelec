# Arnaud's PostgreSQL gateway

Dedicated PgBouncer configuration for Arnaud's CMS runtime. It maps the
`arnaud_cms` database alias to Supabase's existing `postgres` database, admitting
only `arnaud_cms_runtime`; schema privileges are provisioned separately.

## Design and requirements

- PgBouncer **1.26.1**, built from a checksum-verified archive on pinned Alpine.
- Transaction pooling: six backend sessions, no reserve, 120 clients; protocol-level
  prepared statements are supported, not session-dependent SQL.
- Traefik PostgreSQL STARTTLS/HostSNI on `arnaud-cms-db.dextery.dev:443`, with
  `sslmode=verify-full`. Private Docker hops are plaintext, not end-to-end TLS.
- One non-root, read-only container, no published database ports, 128 MiB memory.
  The Compose healthcheck establishes liveness only, not database readiness.
- Docker for local build/config review. Actual operation needs the existing
  Supabase Docker network, Coolify/Traefik routing and a privately installed SCRAM
  auth file. This production-specific Compose is not a local database quick start.

## Build and configuration review

From the repository root:

```sh
docker build -t arnaud-cms-pgbouncer:local deploy/cms/gateway
docker compose -f deploy/cms/gateway/compose.yaml config --quiet
```

These do not deploy. The build downloads upstream sources/packages; APK versions
resolve at build time. [compose.yaml](compose.yaml) instead pins the recorded
server-local image digest with `pull_policy: never`; a newly built local tag does
not replace it.

The runtime reads [pgbouncer.ini](pgbouncer.ini), [runtime.hba](runtime.hba) and a
private `users.txt` from the read-only host mount
`/home/dextery/.local/share/arnaud-cms-gateway/`. Use UID 1000, directory mode 0700
and file mode 0600. Never commit/bake `users.txt` or credentials into an image.
Its one SCRAM verifier must match PostgreSQL's exactly, including salt/iterations.
The runtime password belongs only in a server-side environment variable; migration
credentials must never enter PgBouncer or the application deployment.

## Operation and verification

Deployment, credential rotation and host changes require explicit approval.
Follow [the gateway operations guide](../../../docs/cms-gateway.md) for rollout
records, TLS/auth/readiness checks, pool-budget preservation and extension audits.
The verifier contacts the configured production endpoint and attempts deliberately
denied DDL inside a rolled-back transaction; it is not a routine local docs check.

Do not use SQL PREPARE/EXECUTE, LISTEN, session locks or role changes through the
transaction pool. Migrations use the private Tailscale maintenance path.
Do not overlap replicas: two pools defeat the aggregate six-backend budget.
Never open 5432/6432, restart shared Supabase, remove volumes or weaken TLS as a
recovery shortcut.

The native journal reset invalidated old runtime credentials and legacy mutation
grants. An old application deployment is not a data rollback and may be
schema-incompatible. See [native recovery boundaries](../../../docs/native-payload-journal.md#controlled-reset-and-cutover)
and [historical cutover evidence](../../../docs/payload-cutover.md).
