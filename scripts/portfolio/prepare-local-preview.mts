// Prepare only published work from the November portfolio intake. This is an
// offline operation. The resulting images and data stay under ignored .local.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import sharp from "sharp";
import { toPublicPost } from "../../lib/blog/public";
import { toPublicProject } from "../../lib/site/public";
import { defaultSiteSettings } from "../../lib/site/types";
import type { PublicPhotograph } from "../../lib/supabase-public";
import type { RichTextNode } from "../../lib/site/content-types";

const root = resolve(process.argv[2] || ".local");
const output = resolve(".local/portfolio-preview");
const publication = join(root, "adobe-portfolio-publication-20261107");
const intake = join(root, "adobe-portfolio-prep-20261106-bundle");
const video = join(root, "adobe-portfolio-final-media-20261107");
await mkdir(output, { recursive: true });
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const candidates = await json(join(publication, "photograph-candidates.json"));
const catalogue = await json(join(publication, "photos-after.json"));
const { inv } = await json(join(publication, "cms-before.json"));
const drafts = await json(join(intake, "cms-drafts.json"));
const approvals = [
  ...(await json(join(publication, "draft-publication.json"))).drafts,
  ...(await json(join(video, "linked-videos-publication.json"))).drafts,
];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
async function resize(id: string, origin: string) {
  assert.match(id, uuid);
  const filename = 'preview-' + id + '.webp';
  const { width, height } = await sharp(origin).rotate()
    .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 87, effort: 3 }).toFile(join(output, filename));
  return { filename, width, height };
}
const files = new Map<string, {file: string; group: string}>();
for (const candidate of candidates) files.set(candidate.filename, candidate);
const photos: PublicPhotograph[] = [];
const mono: string[] = [], colour: string[] = [];
type Row = { sort_order: number | null; filename: string };
catalogue.sort((a: Row,b: Row) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || b.filename.localeCompare(a.filename));
for (const row of catalogue) {
  const candidate = files.get(row.filename);
  const source = candidate ? join(intake, "images", basename(candidate.file))
    : join(publication, "existing-originals", basename(row.storage_path));
  const { width, height, filename } = await resize(row.id, source);
  const palette = [...row.palette].sort((a,b) => a.rank - b.rank)
    .map(c => ({ hex: c.hex, labL: c.lab_l, labA: c.lab_a, labB: c.lab_b, weight: c.weight }));
  photos.push({
    id: row.id, src: "/api/cms/media/file/" + filename, filename: row.filename, width, height,
    title: row.title, altText: row.alt_text, backgroundHex: row.background_hex, palette, hasPaletteAnalysis: !!palette.length,
  });
  // Preserve source categories. Earlier unassigned originals remain in All.
  if (candidate) (candidate.group === "black-and-white" ? mono : colour).push(row.id);
}
const firstMono = photos.find(p => p.title === "Black and white 03");
if (firstMono && mono.includes(firstMono.id)) mono.unshift(...mono.splice(mono.indexOf(firstMono.id), 1));
assert.equal(photos.length, 94);
assert.ok(mono.length > 0 && colour.length > 0);
const settings = { ...defaultSiteSettings, featuredPhotoId: colour[0], colourPhotoIds: colour, monochromePhotoIds: mono };
function published(slug: string, collection: string) {
  const source = inv[collection].find((doc: {slug: string}) => doc.slug === slug);
  assert.ok(source);
  const receipt = approvals.find(entry => entry.id === source.id && entry.slug === slug);
  assert.ok(source._status === "published" || /^verified-public(-link)?$/.test(receipt?.state));
  return { ...source, _status: "published", firstPublishedAt: receipt?.verifiedAt ?? source.firstPublishedAt };
}
async function media(id: string) {
  const row = inv.media.find((item: {id: string}) => item.id === id);
  assert.ok(row?.verified && row.filename === basename(row.filename));
  const folder = row.filename.startsWith('circle-of-fashion-') ? join(root, "circle-of-fashion-20261106") : join(intake, "images");
  const file = await resize(id, join(folder, row.filename));
  return { ...file, id, alt: row.alt, caption: row.caption, verified: true, mimeType: "image/webp" };
}
const posts = [];
for (const slug of ["sunday-missile", "digital-tableaux", "tableaux"]) {
  const source = published(slug, "posts");
  for (const node of source.body.root.children as RichTextNode[]) {
    if (node.type === "upload" && typeof node.value === "string") node.value = await media(node.value);
  }
  posts.push(toPublicPost(source));
}
const projects = [];
for (const slug of ["phassion", "circle-of-fashion", "nightmare-on-mctavish", "a-quiet-gaze-into-tvm-bootcamp", "the-bins-from-trash-to-treasure", "struggles-and-jugglers", "xix-visuals-for-december"]) {
  const fashion = slug === "phassion" || slug === "circle-of-fashion";
  const source = published(slug, fashion ? "fashion-projects" : "videos");
  source.cover = source.cover && await media(source.cover);
  source.gallery = await Promise.all(source.gallery.map(media));
  if (slug === "xix-visuals-for-december") {
    // Only this clip from the supplement was published. Match the original
    // bytes to the verified relationship before making them available locally.
    const file = inv.media.find((item: {id: string}) => item.id === source.film);
    assert.ok(file?.verified && file.mimeType === "video/mp4" && uuid.test(file.id));
    const bytes = await readFile(join(root, "adobe-portfolio-video-supplement-20261107", "videos", "An-nBB7Dn58", "playback.mp4"));
    assert.equal(bytes.length, file.filesize);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
    const filename = `preview-${file.id}.mp4`;
    await writeFile(join(output, filename), bytes);
    source.film = { id: file.id, filename, verified: true, mimeType: file.mimeType };
  }
  if (!fashion && slug !== "xix-visuals-for-december") {
    source.videoSource = "youtube";
    source.youtubeUrl = drafts.find((item: {key: string}) => item.key === slug).externalSource;
  }
  const project = toPublicProject(source, fashion ? "fashion" : "video");
  if (source.videoSource === "youtube") assert.ok(project.youtubeId);
  projects.push(project);
}
const index = join(output, "catalogue.json");
await writeFile(index + ".tmp", JSON.stringify({ photos, projects, posts, settings }));
await rename(index + ".tmp", index);
console.log("Preview ready", { photographs: photos.length, colour: colour.length, mono: mono.length, posts: posts.length, projects: projects.length });
