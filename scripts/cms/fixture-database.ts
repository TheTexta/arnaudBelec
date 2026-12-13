import { readFile } from "node:fs/promises";
import type { PGlite } from "@electric-sql/pglite";
import { migrations } from "../../migrations";

// Only for a fresh, disposable PGlite instance. Never runs on server startup.
export async function initializeFixture(pg: PGlite) {
  await pg.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const file of ["supabase/migrations/20261030231725_create_arnaud_blog.sql", "deploy/cms/roles.sql"]) {
    await pg.exec(await readFile(new URL(`../../${file}`, import.meta.url), "utf8"));
  }
  await pg.exec("set role arnaud_cms_migrator");
  for (const migration of migrations) await migration.up({ db: { execute: statement => pg.exec(statement) } });
  await pg.exec("reset role");
}
