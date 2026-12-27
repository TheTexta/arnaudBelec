import assert from "node:assert/strict";
import { test } from "node:test";
import { journalMedia } from "@/app/blog/journal-media";
import type { RichTextBody, RichTextNode } from "@/lib/site/content-types";

const body = (...children: RichTextNode[]): RichTextBody => ({
  root: { type: "root", children, direction: null, format: "", indent: 0, version: 1 },
});
const upload = (url: string, mimeType: string): RichTextNode => ({
  type: "upload", version: 1, relationTo: "media", value: { url, mimeType, caption: "Original title" },
});
const text = (value: string): RichTextNode => ({ type: "text", text: value, version: 1 });
const paragraph = (...children: RichTextNode[]): RichTextNode => ({ type: "paragraph", version: 1, children });
const link = (url: string, label = url): RichTextNode => ({ type: "link", version: 1, url, children: [text(label)] });

test("only standalone authorized media are promoted to the journal grid", () => {
  const audio = upload("/api/cms/media/file/song.wav", "audio/wav");
  const clip = upload("/api/cms/media/file/recital.mp4", "video/mp4");
  const draft = upload("/blog/media/draft", "audio/mpeg");
  const foreign = upload("https://example.invalid/other.mp4", "video/mp4");
  const embedded = paragraph(text("Here is a recording"), audio);
  const source = body(audio, clip, draft, foreign, embedded);
  const original = structuredClone(source);
  const result = journalMedia(source, "Example", false);
  assert.deepEqual(result.media.map(item => item.kind), ["audio", "video"]);
  assert.equal(result.media[0].title, "Original title");
  assert.deepEqual(result.body.root.children, [draft, foreign, embedded]);
  assert.deepEqual(journalMedia(source, "Example", true).media.map(item => item.kind), ["audio", "video", "audio"]);
  assert.deepEqual(source, original);
});

test("journal channel promotion requires a standalone YouTube link and respects authored labels", () => {
  const channel = "https://www.youtube.com/@test";
  const labelled = paragraph(link(channel, "Watch our set"));
  const nested = paragraph(text("Also on "), link(channel));
  const foreign = paragraph(link("https://www.youtube.com.example.invalid/view"));
  assert.equal(journalMedia(body(nested, foreign), "Entry", false).channel, undefined);
  assert.deepEqual(journalMedia(body(labelled), "Entry", false).body.root.children[0], labelled);
  const result = journalMedia(body(paragraph(link(channel))), "Entry", false);
  assert.equal(result.channel, channel);
  assert.match(JSON.stringify(result.body), /Entry on YouTube/);
});

test("only contributor lists receive the compact credit treatment", () => {
  const channel = paragraph(link("https://youtu.be/example"));
  const credits = ["Jess: vocals,guitar", "Andre: bass", "Lou: multi-instrumentalist", "Ben: drums"]
    .map(line => paragraph(text(line)));
  const source = body(...credits, channel);
  const formatted = journalMedia(source, "Band", false).body.root.children;
  assert.equal(formatted[0].children?.[0].text, "Jess  /  Vocals, guitar");
  assert.equal(formatted[1].children?.[0].text, "Andre  /  Bass");
  assert.equal(formatted[2].children?.[0].text, "Lou  /  Multi-instrumentalist");
  assert.equal(formatted[3].children?.[0].text, "Ben  /  Drums");
  const mixed = body(...credits, paragraph(text("A new album.")), channel);
  assert.deepEqual(journalMedia(mixed, "Band", false).body.root.children.slice(0, credits.length), credits);
});

test("a YouTube link does not turn authored metadata into credits", () => {
  const channel = paragraph(link("https://youtu.be/example", "Watch"));
  const metadata = body(paragraph(text("Location: NYC")), paragraph(text("Format: VHS")), channel);
  assert.deepEqual(journalMedia(metadata, "Entry", false).body, metadata);
});
