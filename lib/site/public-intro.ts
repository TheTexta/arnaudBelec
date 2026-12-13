import { defaultSiteSettings, type SiteSettings } from "./types";

const unavailable = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "08006", "57P01", "57P03"]);

// Remember one string from the anonymous published global, never the populated
// settings, media references, contact details, selection or newsletter state.
export function withPublicIntro(read: () => Promise<SiteSettings | null>, now = Date.now) {
  let last: { intro: string; at: number } | undefined;
  let generation = 0;
  return async (): Promise<SiteSettings> => {
    const attempt = ++generation;
    const at = now();
    try {
      const current = await read();
      if (attempt === generation) last = current ? { intro: current.intro, at } : undefined;
      return current ?? structuredClone(defaultSiteSettings);
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (typeof code !== "string" || !unavailable.has(code)) {
        if (attempt === generation) last = undefined;
        throw error;
      }
      const age = last ? now() - last.at : Infinity;
      if (!last || age < 0 || age >= 300_000) throw error;
      console.warn("Public CMS unavailable; rendering recent introduction without CMS media.");
      return { ...structuredClone(defaultSiteSettings), intro: last.intro, contactEmail: "" };
    }
  };
}
