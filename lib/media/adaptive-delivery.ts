import { createHash } from "node:crypto";
import { adaptiveConfig, type AdaptiveConfig } from "./adaptive-config";

export const ADAPTIVE_LIMITS = {
  receipt: 1024 * 1024, playlist: 256 * 1024, init: 2 * 1024 * 1024,
  segment: 16 * 1024 * 1024, poster: 4 * 1024 * 1024,
  assets: 4096, variants: 8, total: 8 * 1024 ** 3, source: 8 * 1024 ** 3,
} as const;
export type AdaptiveSource = { sha256: string; bytes: number };
export type AdaptiveAsset = { path: string; size: number; contentType: string; sha256: string };
export type AdaptiveReceipt = {
  version: 1; site: "arnaudbelec"; videoId: string; mediaId: string; generation: string;
  sourceSha256: string; sourceBytes: number; profile: "film"; assets: AdaptiveAsset[];
};
export type AdaptiveObject = { size: number; contentType?: string; body: AsyncIterable<Uint8Array>; cancel?: () => void };
export type AdaptiveParams = { videoId: string; generation: string; asset: string[] };
export type AdaptiveDependencies = {
  env: Record<string, string | undefined>;
  // Must return null unless this exact film is the CURRENT published, active
  // uploaded primary and its immutable verified original identity is readable.
  getSource: (config: AdaptiveConfig) => Promise<AdaptiveSource | null>;
  read: (key: string, signal: AbortSignal) => Promise<AdaptiveObject>;
};
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const hash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const integer = (value: unknown, maximum: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= maximum;
function reject(): never { throw new Error("Adaptive asset denied."); }
const exact = (value: unknown, keys: string[]): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join(",") === [...keys].sort().join(","));

export function adaptiveAssetPolicy(path: string) {
  if (path === "master.m3u8" || /^v\d{1,5}\/index\.m3u8$/.test(path)) return { type: "application/vnd.apple.mpegurl", maximum: ADAPTIVE_LIMITS.playlist };
  if (path === "poster.jpg") return { type: "image/jpeg", maximum: ADAPTIVE_LIMITS.poster };
  if (/^v\d{1,5}\/init\.mp4$/.test(path)) return { type: "video/mp4", maximum: ADAPTIVE_LIMITS.init };
  if (/^v\d{1,5}\/segment-\d{6}\.m4s$/.test(path)) return { type: "video/mp4", maximum: ADAPTIVE_LIMITS.segment };
  return null;
}

export function parseAdaptiveReceipt(bytes: Uint8Array, config: AdaptiveConfig, source: AdaptiveSource): AdaptiveReceipt {
  if (!bytes.length || bytes.length > ADAPTIVE_LIMITS.receipt || digest(bytes) !== config.receiptSha256 ||
      !hash(source.sha256) || !integer(source.bytes, ADAPTIVE_LIMITS.source)) reject();
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!exact(value, ["version", "site", "videoId", "mediaId", "generation", "sourceSha256", "sourceBytes", "profile", "assets"]) ||
      value.version !== 1 || value.site !== "arnaudbelec" || value.profile !== "film" ||
      value.videoId !== config.videoId || value.mediaId !== config.mediaId || value.generation !== config.generation ||
      value.sourceSha256 !== source.sha256 || value.sourceBytes !== source.bytes ||
      !Array.isArray(value.assets) || !value.assets.length || value.assets.length > ADAPTIVE_LIMITS.assets) reject();
  const paths = new Set<string>(), variants = new Set<string>();
  let total = 0;
  for (const asset of value.assets) {
    if (!exact(asset, ["path", "size", "contentType", "sha256"]) || typeof asset.path !== "string") reject();
    const policy = adaptiveAssetPolicy(asset.path);
    if (!policy || paths.has(asset.path) || asset.contentType !== policy.type ||
        !integer(asset.size, policy.maximum) || !hash(asset.sha256)) reject();
    total += asset.size;
    if (total > ADAPTIVE_LIMITS.total) reject();
    paths.add(asset.path);
    if (asset.path.startsWith("v")) variants.add(asset.path.split("/")[0]);
  }
  if (!paths.has("master.m3u8") || !paths.has("poster.jpg") || variants.size < 2 || variants.size > ADAPTIVE_LIMITS.variants) reject();
  for (const variant of variants) {
    if (!paths.has(`${variant}/index.m3u8`) || !paths.has(`${variant}/init.mp4`)) reject();
    const segments = [...paths].filter(path => path.startsWith(`${variant}/segment-`)).sort();
    if (!segments.length || segments.some((path, index) => path !== `${variant}/segment-${String(index).padStart(6, "0")}.m4s`)) reject();
  }
  return value as AdaptiveReceipt;
}

// This intentionally supports the shared offline encoder's self-contained VOD
// format, not arbitrary HLS. A signed hash never licenses remote/key/subtitle,
// absolute, traversal, query, variable or unlisted child URLs.
export function validateAdaptivePlaylist(path: string, bytes: Uint8Array, receipt: AdaptiveReceipt) {
  const lines = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim().split(/\r?\n/);
  if (lines[0] !== "#EXTM3U" || lines.some(line => !line || line.length > 1024)) reject();
  const expected = new Set(receipt.assets.map(asset => asset.path));
  if (path === "master.m3u8") {
    if (lines[1] !== "#EXT-X-VERSION:7" || lines[2] !== "#EXT-X-INDEPENDENT-SEGMENTS" || lines.length < 7 || (lines.length - 3) % 2) reject();
    const listed = new Set<string>();
    let audio: boolean | undefined;
    for (let index = 3; index < lines.length; index += 2) {
      const match = /^#EXT-X-STREAM-INF:BANDWIDTH=([1-9]\d{0,8}),CODECS="avc1\.[a-f0-9]{6}(,mp4a\.40\.2)?",RESOLUTION=([1-9]\d{0,3})x([1-9]\d{0,3}),FRAME-RATE=(\d{1,2}(?:\.\d{1,3})?)$/.exec(lines[index]);
      const child = lines[index + 1];
      if (!match || !/^v\d{1,5}\/index\.m3u8$/.test(child) || !expected.has(child) || listed.has(child) ||
          +match[3] > 4096 || +match[4] > 4096 || +match[3] * +match[4] > 8_847_360 || +match[5] < 1 || +match[5] > 30) reject();
      const hasAudio = Boolean(match[2]);
      if (audio !== undefined && audio !== hasAudio) reject();
      audio = hasAudio; listed.add(child);
    }
    if (listed.size !== receipt.assets.filter(asset => /^v\d+\/index\.m3u8$/.test(asset.path)).length) reject();
    return;
  }
  if (!/^v\d{1,5}\/index\.m3u8$/.test(path) || lines.at(-1) !== "#EXT-X-ENDLIST") reject();
  const directory = path.slice(0, path.indexOf("/"));
  const headers = new Set<string>();
  let segments = 0, started = false;
  for (let index = 1; index < lines.length - 1; index++) {
    const line = lines[index];
    if (line.startsWith("#EXTINF:")) {
      const duration = /^#EXTINF:(\d+(?:\.\d{1,6})?),$/.exec(line);
      const child = lines[++index];
      if (!duration || +duration[1] <= 0 || +duration[1] > 10 ||
          child !== `segment-${String(segments).padStart(6, "0")}.m4s` || !expected.has(`${directory}/${child}`)) reject();
      started = true; segments++; continue;
    }
    if (started || headers.has(line) || ![
      "#EXT-X-VERSION:7", "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD",
      "#EXT-X-INDEPENDENT-SEGMENTS", '#EXT-X-MAP:URI="init.mp4"', "#EXT-X-DISCONTINUITY-SEQUENCE:0",
    ].includes(line) && !/^#EXT-X-TARGETDURATION:(?:[1-9]|10)$/.test(line)) reject();
    headers.add(line);
  }
  if (!segments || !headers.has("#EXT-X-VERSION:7") || !headers.has("#EXT-X-MEDIA-SEQUENCE:0") ||
      !headers.has("#EXT-X-PLAYLIST-TYPE:VOD") || !headers.has('#EXT-X-MAP:URI="init.mp4"') ||
      [...headers].filter(line => line.startsWith("#EXT-X-TARGETDURATION:")).length !== 1 ||
      segments !== receipt.assets.filter(asset => asset.path.startsWith(`${directory}/segment-`)).length) reject();
}

async function readBounded(read: AdaptiveDependencies["read"], key: string, maximum: number, signal: AbortSignal, asset?: AdaptiveAsset) {
  signal.throwIfAborted();
  const object = await read(key, signal);
  try {
    if (!integer(object.size, maximum) || asset && (object.size !== asset.size || object.contentType !== asset.contentType)) reject();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for await (const chunk of object.body) {
      signal.throwIfAborted();
      if (!(chunk instanceof Uint8Array) || !chunk.byteLength) reject();
      length += chunk.byteLength;
      if (length > object.size) reject();
      chunks.push(chunk);
    }
    if (length !== object.size) reject();
    const bytes = Buffer.concat(chunks, length);
    if (asset && digest(bytes) !== asset.sha256) reject();
    return bytes;
  } finally { object.cancel?.(); }
}

const privateHeaders = {
  "Cache-Control": "private, no-store", Pragma: "no-cache", "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "same-origin",
};

function rangeFor(value: string, size: number): [number, number] | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (![start, end, Number(match[1] || match[2])].every(Number.isSafeInteger) ||
      (!match[1] && Number(match[2]) < 1) || start < 0 || start >= size || end < start) return null;
  return [start, end];
}

export function createAdaptiveHandler(dependencies: AdaptiveDependencies) {
  return async (request: Request, params: AdaptiveParams) => {
    const config = adaptiveConfig(dependencies.env);
    if (!config || params.videoId !== config.videoId || params.generation !== config.generation ||
        !Array.isArray(params.asset) || params.asset.some(part => typeof part !== "string" || part.includes("/")) ||
        !adaptiveAssetPolicy(params.asset.join("/"))) return new Response(null, { status: 404, headers: privateHeaders });
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers: { ...privateHeaders, Allow: "GET, HEAD" } });
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
      const source = await dependencies.getSource(config);
      signal.throwIfAborted();
      if (!source) reject();
      const prefix = `adaptive/${config.mediaId}/${config.generation}/`;
      const receipt = parseAdaptiveReceipt(await readBounded(dependencies.read, `${prefix}receipt.json`, ADAPTIVE_LIMITS.receipt, signal), config, source);
      const path = params.asset.join("/");
      const asset = receipt.assets.find(asset => asset.path === path);
      if (!asset) reject();
      const bytes = await readBounded(dependencies.read, `${prefix}${path}`, adaptiveAssetPolicy(path)!.maximum, signal, asset);
      if (asset.contentType === "application/vnd.apple.mpegurl") validateAdaptivePlaylist(path, bytes, receipt);
      signal.throwIfAborted();
      const headers = new Headers({ ...privateHeaders, "Content-Type": asset.contentType, "Accept-Ranges": "bytes", "Content-Length": String(bytes.length) });
      const range = request.headers.get("range");
      if (range !== null) {
        const selected = rangeFor(range, bytes.length);
        if (!selected) {
          headers.set("Content-Range", `bytes */${bytes.length}`); headers.set("Content-Length", "0");
          return new Response(null, { status: 416, headers });
        }
        const [start, end] = selected;
        headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`); headers.set("Content-Length", String(end - start + 1));
        return new Response(request.method === "HEAD" ? null : new Uint8Array(bytes.subarray(start, end + 1)), { status: 206, headers });
      }
      return new Response(request.method === "HEAD" ? null : new Uint8Array(bytes), { headers });
    } catch {
      // Identical fail-closed response for private/unpublished/mismatched/missing
      // data and unavailable dependencies. Never return keys, URLs or diagnostics.
      return new Response(null, { status: 404, headers: privateHeaders });
    }
  };
}
