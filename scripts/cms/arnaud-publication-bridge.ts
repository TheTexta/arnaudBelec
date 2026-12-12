// Trusted server-only operator entry point, not a browser module or HTTP route.
// Import is inert: no dotenv, CMS initialization, connection or master read.
import type { Payload } from "payload";
import { getCms } from "../../lib/cms/client";
import { siteExpansionEnabled } from "../../lib/cms/site-access";
import { createPublicationAuthority } from "../../lib/media/publication-authority";
export { parseAdaptiveReceipt, validateAdaptivePlaylist } from "../../lib/media/adaptive-delivery";

let instance: Promise<Payload> | undefined;
const authority = createPublicationAuthority({
  enabled: () => siteExpansionEnabled(),
  cms: { findByID: async query => {
    instance ??= getCms();
    return (await instance).findByID(query);
  } },
});
export const readCurrentPublication = authority.readCurrentPublication;

export async function close() {
  const pending = instance;
  instance = undefined;
  if (!pending) return;
  const cms = await pending;
  await cms.destroy();
  await cms.db.pool.end();
}
