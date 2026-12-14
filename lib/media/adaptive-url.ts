export const ADAPTIVE_UUID = "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";

export function adaptiveMasterUrl(config: { videoId: string; generation: string }) {
  return `/api/video/${config.videoId}/adaptive/${config.generation}/master.m3u8`;
}

export function isNativeAdaptiveUrl(value: unknown): value is string {
  return typeof value === "string" && new RegExp(`^/api/video/${ADAPTIVE_UUID}/adaptive/${ADAPTIVE_UUID}/master\\.m3u8$`).test(value);
}
