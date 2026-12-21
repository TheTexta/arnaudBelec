export const sharedMediaBase = "/api/cms/dextery-media";
const sharedMediaKinds = ["video", "image", "gif", "audio", "document"] as const;
export type SharedKind = typeof sharedMediaKinds[number];
export type SharedSelection = { id: string; kind: SharedKind };
export type SharedPlayback = SharedSelection & { label: string; url?: string; poster?: string; private?: boolean };

export function sharedAssetId(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value) ? value : null;
}

export function isSharedKind(value: unknown): value is SharedKind {
  return sharedMediaKinds.some(kind => kind === value);
}

export function sharedNodeSelection(node: Record<string, unknown>): SharedSelection | null {
  const id = sharedAssetId(node.value);
  const fields = node.fields as { kind?: unknown } | null | undefined;
  if (node.type !== "upload" || node.relationTo !== "shared-media" || !id || !isSharedKind(fields?.kind)) return null;
  return { id, kind: fields.kind };
}

export function sharedPublicUrl(value: unknown, id: string, video = false) {
  if (typeof value !== "string" || !sharedAssetId(id)) return null;
  try {
    const url = new URL(value);
    const prefix = `/public/arnaud/${id}/`;
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || !url.pathname.startsWith(prefix)) return null;
    if (video && !url.pathname.endsWith("/master.m3u8")) return null;
    return url.href;
  } catch { return null; }
}

export function sharedPlayback(value: unknown, preview: boolean): SharedPlayback | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const id = sharedAssetId(input.id), kind = input.kind;
  if (!id || !isSharedKind(kind)) return null;
  const label = typeof input.label === "string" && input.label ? input.label.slice(0, 255) : `Shared ${kind}`;
  if (preview && input.private === true) return { id, kind, label, private: true };
  const url = sharedPublicUrl(input.url, id, kind === "video");
  const poster = sharedPublicUrl(input.poster, id);
  return url ? { id, kind, label, url, ...(poster ? { poster } : {}) } : null;
}
