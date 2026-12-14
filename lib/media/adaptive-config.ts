import { ADAPTIVE_UUID } from "./adaptive-url";
export { adaptiveMasterUrl } from "./adaptive-url";
const uuid = new RegExp(`^${ADAPTIVE_UUID}$`);
export type AdaptiveConfig = { videoId: string; mediaId: string; generation: string; receiptSha256: string };

export function adaptiveConfig(env: Record<string, string | undefined> = process.env): AdaptiveConfig | null {
  if (env.ARNAUD_CMS_ENABLED !== "true" || env.ARNAUD_SITE_EXPANSION_ENABLED !== "true" || env.ARNAUD_ADAPTIVE_PLAYBACK_ENABLED !== "true") return null;
  try {
    const value = JSON.parse(env.ARNAUD_ADAPTIVE_PLAYBACK_PILOT_JSON ?? "");
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).sort().join(",") !== "generation,mediaId,receiptSha256,videoId" ||
        ![value.videoId, value.mediaId, value.generation].every(id => typeof id === "string" && uuid.test(id)) ||
        typeof value.receiptSha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.receiptSha256)) return null;
    return { videoId: value.videoId, mediaId: value.mediaId, generation: value.generation, receiptSha256: value.receiptSha256 };
  } catch { return null; }
}

