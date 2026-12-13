// Trusted server-only operator entry point, not a browser module or HTTP route.
// Import is inert: no dotenv, CMS initialization, connection or master read.
import type { Pool } from "pg";
import { getPool } from "../../lib/cms/database";
import { adaptiveReviewEnabled } from "../../lib/media/adaptive-publication";
import { createPublicationAuthority } from "../../lib/media/publication-authority";
export { parseAdaptiveReceipt, validateAdaptivePlaylist } from "../../lib/media/adaptive-delivery";

let instance: Pool | undefined;
const authority = createPublicationAuthority({
  enabled: adaptiveReviewEnabled,
  database: { get query() {
    const pool = instance ??= getPool();
    return pool.query.bind(pool);
  } },
});
export const readCurrentPublication = authority.readCurrentPublication;

export async function close() {
  const pending = instance;
  instance = undefined;
  if (!pending) return;
  await pending.end();
}
