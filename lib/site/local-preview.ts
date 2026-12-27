import { cache } from "react";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PublishedPost } from "../blog/public";
import type { PublicPhotograph } from "../supabase-public";
import type { PublicProject, SiteSettings } from "./types";

type LocalCatalogue = {
  photos: PublicPhotograph[];
  projects: PublicProject[];
  posts: PublishedPost[];
  settings: SiteSettings;
};

// A local opt-in, independent of the CMS. Production always uses live readers.
export const previewEnabled = () => process.env.NODE_ENV === "development" &&
  process.env.PORTFOLIO_PREVIEW === "1" && !process.env.VERCEL;
const directory = join(process.cwd(), ".local", "portfolio-preview");

export const localPreview = cache(async (): Promise<LocalCatalogue | null> => {
  if (!previewEnabled()) return null;
  const catalogue: LocalCatalogue = JSON.parse(await readFile(join(directory, "catalogue.json"), "utf8"));
  return catalogue;
});

export async function localPreviewMedia(request: Request, slug: string[]): Promise<Response | null> {
  if (!previewEnabled() || slug.length !== 3 || slug[0] !== "media" || slug[1] !== "file" ||
      !["GET", "HEAD"].includes(request.method)) return null;
  const name = slug[2];
  if (!/^preview-[a-f0-9-]{36}\.(webp|mp4)$/.test(name)) return null;
  const video = name.endsWith(".mp4");
  if (video && !(await localPreview())?.projects.some(project => project.film?.filename === name)) {
    return new Response(null, { status: 404 });
  }
  const file = await readFile(join(directory, name)).catch(() => null);
  if (!file) return new Response(null, { status: 404 });
  const headers = new Headers({
    "Content-Type": video ? "video/mp4" : "image/webp",
    "Content-Length": String(file.byteLength),
    "Cache-Control": "private, max-age=300",
  });
  if (video) {
    headers.set("Accept-Ranges", "bytes");
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (range && request.method === "GET") {
      const start = Number(range[1]);
      const end = Math.min(Number(range[2] || file.length - 1), file.length - 1);
      if (start > end) return new Response(null, {status: 416, headers: {"Content-Range": `bytes */${file.length}`}});
      headers.set("Content-Range", `bytes ${start}-${end}/${file.length}`);
      headers.set("Content-Length", String(end - start + 1));
      return new Response(new Uint8Array(file.subarray(start, end + 1)), {status: 206, headers});
    }
  }
  return new Response(request.method === "HEAD" ? null : new Uint8Array(file), { headers });
}
