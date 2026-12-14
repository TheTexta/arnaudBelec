import assert from "node:assert/strict";
import { test } from "node:test";
import { coverProjection, journalCover, journalImage, journalSpreads, journalDate, utcDay } from "./presentation";
import type { RichTextBody, RichTextNode } from "../site/content-types";

const body = (children: RichTextNode[]): RichTextBody => ({ root: { type: "root", children, direction: null, format: "", indent: 0, version: 1 } });
const upload = (url: string, mimeType = "image/jpeg"): RichTextNode => ({ type: "upload", version: 1, relationTo: "media", value: { id: "image", filename: "image.jpg", mimeType, url, alt: "Artwork", caption: "A real caption", width: 900, height: 600 } });

test("UTC groups handle time offsets and unavailable dates without throwing", () => {
  assert.equal(utcDay("2026-11-07T23:30:00-05:00"), "2026-11-08");
  assert.equal(journalDate("2026-11-08"), "8 November 2026");
  assert.equal(utcDay("invalid"), "");
  assert.equal(journalDate(null), "Publication date unavailable");
});

test("only authorized public images or explicitly private preview images become artwork", () => {
  for (const url of ["https://private.invalid/image.jpg", "javascript:alert(1)", "/blog/media/image", "//private.invalid/image"]) assert.equal(journalImage(upload(url)), null);
  assert.ok(journalImage(upload("/blog/media/image"), true));
  assert.ok(journalImage(upload("/api/cms/media/file/image.jpg")));
  assert.equal(journalImage(upload("/api/cms/media/file/image.mp4", "video/mp4")), null);
});

test("cover projection retains only media nodes and selects first authorized image after other uploads", () => {
  const original = body([
    { type: "paragraph", version: 1, children: [{ type: "text", version: 1, text: "Private long prose" }] },
    upload("/api/cms/media/file/audio.mp3", "audio/mp3"),
    { type: "paragraph", version: 1, children: [upload("/api/cms/media/file/image.jpg")] },
  ]);
  const projection = coverProjection(original);
  assert.equal(projection.root.children.length, 2);
  assert.doesNotMatch(JSON.stringify(projection), /Private long prose/);
  assert.equal(journalCover(projection)?.filename, "image.jpg");
});

test("spreads remove only standalone authorized images and preserve all nested rich content", () => {
  const image = upload("/api/cms/media/file/image.jpg");
  const nested = { type: "paragraph", version: 1, children: [image, { type: "text", version: 1, text: "Preserved text" }] };
  const original = body([image, nested, upload("/blog/media/private")]);
  const copy = structuredClone(original);
  const result = journalSpreads(original);
  assert.equal(result.images.length, 1);
  assert.deepEqual(result.body.root.children, [nested, original.root.children[2]]);
  assert.deepEqual(original, copy);
  assert.equal(journalSpreads(original, true).images.length, 2);
});
