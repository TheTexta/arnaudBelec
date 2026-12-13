import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createEditor, $getRoot, $isTextNode } from "lexical";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListItemNode, ListNode } from "@lexical/list";
import BlogContent from "../../app/blog/content";
import { prepareRichDocument, richHref, richMediaUrl } from "./rich-document";
import { editorDocument, JournalLinkNode, journalLinkReplacement, JournalUploadNode, storedDocument } from "./rich-nodes";

const id = "12345678-1234-4234-8234-123456789abc";
const text = (value: string, format = 0) => ({ type: "text", version: 1, text: value, format, detail: 0, mode: "normal", style: "" });
const block = (type: string, children: unknown[], extra = {}) => ({ type, version: 1, children, direction: null, format: "", indent: 0, ...extra });
const document = (children: unknown[]) => ({ root: block("root", children) });
function roundTrip(value: unknown) {
  const editor = createEditor({ namespace: "rich-document-test", nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, JournalLinkNode, journalLinkReplacement, JournalUploadNode], onError: error => { throw error; } });
  editor.setEditorState(editor.parseEditorState(editorDocument(JSON.stringify(value))));
  return { editor, value: storedDocument(editor.getEditorState().toJSON()) as ReturnType<typeof document> };
}

test("production heading/text/Payload links/uploads survive a real Lexical parse/export and text edit", () => {
  const internalFields = { linkType: "internal", newTab: true, doc: { relationTo: "posts", value: { id, slug: "été & notes" } }, customLabel: "retain" };
  const externalFields = { linkType: "custom", newTab: false, url: "https://example.com/photo?x=1", retained: "metadata" };
  const upload = { type: "upload", version: 3, id: "upload-node-id", relationTo: "media", value: { id, url: `/blog/media/${id}`, filename: "original.jpg", mimeType: "image/jpeg" }, fields: { retained: { caption: "original" } } };
  const input = document([
    block("heading", [text("A heading", 3)], { tag: "h2" }),
    block("paragraph", [
      text("A "),
      block("link", [text("private destination")], { version: 3, id: "link-node-id", fields: internalFields }),
      text(" and "),
      block("link", [text("external")], { version: 3, fields: externalFields }),
    ]),
    upload,
  ]);
  assert.equal(prepareRichDocument(input).problem, undefined);
  const result = roundTrip(input);
  const paragraph = result.value.root.children[1] as ReturnType<typeof block>;
  const internal = paragraph.children[1] as Record<string, unknown>;
  const external = paragraph.children[3] as Record<string, unknown>;
  assert.equal(internal.type, "link");
  assert.equal(internal.version, 3);
  assert.equal(internal.id, "link-node-id");
  assert.deepEqual(internal.fields, internalFields);
  assert.deepEqual(external.fields, externalFields);
  assert.deepEqual(result.value.root.children[2], upload);
  assert.doesNotMatch(JSON.stringify(result.value), /journal-link|"original":/);
  result.editor.update(() => {
    const node = $getRoot().getFirstDescendant();
    assert.ok($isTextNode(node));
    node.setTextContent("An edited heading");
  }, { discrete: true });
  const edited = storedDocument(result.editor.getEditorState().toJSON()) as ReturnType<typeof document>;
  assert.deepEqual(edited.root.children[2], upload);
  assert.match(JSON.stringify(edited), /An edited heading/);
  assert.deepEqual(((edited.root.children[1] as ReturnType<typeof block>).children[1] as Record<string, unknown>).fields, internalFields);
});

test("unpopulated links and upload IDs retain their destination and all custom metadata", () => {
  const fields = { linkType: "internal", newTab: false, doc: { relationTo: "posts", value: id } };
  const upload = { type: "upload", version: 3, relationTo: "media", value: id, fields: {}, futureMetadata: { keep: true } };
  const result = roundTrip(document([block("paragraph", [block("link", [text("Unpopulated")], { version: 2, fields })]), upload])).value;
  assert.deepEqual(((result.root.children[0] as ReturnType<typeof block>).children[0] as Record<string, unknown>).fields, fields);
  assert.deepEqual(result.root.children[1], upload);
});

test("new block formats survive round trips", () => {
  const value = document([
    block("quote", [text("A quote", 8)]),
    block("list", [block("listitem", [text("First")], { value: 4 }), block("listitem", [text("Second")], { value: 5 })], { listType: "number", tag: "ol", start: 4 }),
    block("paragraph", [text("code", 16), { type: "linebreak", version: 1 }, text("sub", 32)], { format: "center" }),
  ]);
  assert.equal(prepareRichDocument(value).problem, undefined);
  const result = roundTrip(value).value;
  assert.equal((result.root.children[0] as Record<string, unknown>).type, "quote");
  assert.equal((result.root.children[1] as Record<string, unknown>).listType, "number");
  assert.equal((result.root.children[1] as Record<string, unknown>).start, 4);
  assert.equal((result.root.children[2] as Record<string, unknown>).format, "center");
});

test("unknown nodes, unknown ordinary-node metadata and malformed documents are protected instead of normalized away", () => {
  assert.match(prepareRichDocument(document([{ type: "future-widget", version: 7, secretData: "keep", children: [] }])).problem ?? "", /Unsupported content type/);
  assert.match(prepareRichDocument(document([block("paragraph", [text("Keep")], { futureMetadata: "keep" })])).problem ?? "", /metadata/);
  assert.match(prepareRichDocument({ root: { type: "root", children: "not-an-array" } }).problem ?? "", /structure/);
  assert.match(prepareRichDocument(document([{ type: "upload", relationTo: "users", value: id }])).problem ?? "", /media insertion/);
  const cyclic: Record<string, unknown> = {}; cyclic.root = cyclic;
  assert.match(prepareRichDocument(cyclic).problem ?? "", /JSON/);
  assert.deepEqual(prepareRichDocument(null), {});
  assert.deepEqual(prepareRichDocument(document([])), {});
});

test("safe URL policies reject active schemes, host escapes, path traversal and untrusted media origins", () => {
  for (const href of ["javascript:alert(1)", "data:text/html,test", "//evil.example", "/\\evil.example", "https://example.com/\nscript", "java\tscript:alert(1)"]) assert.equal(richHref(href), undefined, href);
  for (const href of ["https://example.com/photo", "/blog/entry", "#section", "mailto:hello@example.com", "tel:+33123456789"]) assert.equal(richHref(href), href);
  for (const src of ["https://bucket.example/original.jpg", "//evil.example/photo", "/api/cms/media/file/../secret", "/api/cms/media/file/%2e%2e%2fsecret", "/api/cms/media/file/a?x=1", "/blog/media/id?token=x", "/api/cms/media/file/%ZZ"]) assert.equal(richMediaUrl(src), undefined, src);
  assert.equal(richMediaUrl(`/blog/media/${id}`), `/blog/media/${id}`);
  assert.equal(richMediaUrl("/api/cms/media/file/photo%20one.jpg"), "/api/cms/media/file/photo%20one.jpg");
});

test("public renderer keeps visual wrappers, semantic formatting, populated links, DTO media and OriginalVideo", () => {
  const media = (mimeType: string, url: string, caption: string) => ({ type: "upload", version: 3, relationTo: "media", value: { id, mimeType, url, caption, filename: "original", alt: "A photograph", width: 640, height: 480 } });
  const body = document([
    block("heading", [text("A <heading>")], { tag: "h2" }),
    block("paragraph", [text("Strong", 1), text("Italic", 2), text("Underline", 8), block("link", [text("Read")], { fields: { linkType: "internal", newTab: true, doc: { relationTo: "posts", value: { id, slug: "été & notes" } } } })]),
    block("quote", [text("A quote")]),
    block("list", [block("listitem", [text("Item")], { value: 3 })], { tag: "ol", listType: "number", start: 3 }),
    media("image/jpeg", `/blog/media/${id}`, "Image caption"),
    media("video/mp4", "/api/cms/media/file/film.mp4", "Film caption"),
    media("audio/mpeg", "/api/cms/media/file/audio.mp3", "Audio caption"),
  ]);
  const html = renderToStaticMarkup(<BlogContent body={body} preview />);
  assert.match(html, /class="journal-content"><div>/);
  assert.match(html, /<h2>A &lt;heading&gt;<\/h2>/);
  assert.match(html, /<strong>Strong<\/strong>/);
  assert.match(html, /<em>Italic<\/em>/);
  assert.match(html, /text-decoration:underline/);
  assert.match(html, /href="\/blog\/%C3%A9t%C3%A9%20%26%20notes"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<ol class="list-number" start="3">/);
  assert.match(html, /src="\/blog\/media\//);
  assert.match(html, /loading="lazy" decoding="async" referrerPolicy="no-referrer"/);
  assert.match(html, /<video .*preload="metadata"/);
  assert.match(html, /Open the original video/);
  assert.match(html, /<audio /);
  assert.match(html, /<figcaption>Film caption<\/figcaption>/);
});

test("public renderer escapes text and captions and never applies stored HTML, event handlers, CSS or arbitrary media URLs", () => {
  const body = document([
    block("paragraph", [{ ...text("<script>attack()</script>"), style: "background:url(https://evil.example/track)", onClick: "attack()" }, block("link", [text("Unsafe")], { fields: { linkType: "custom", url: "javascript:alert(1)", newTab: true } })]),
    { type: "upload", relationTo: "media", value: { mimeType: "image/jpeg", url: "https://evil.example/private.jpg", caption: "<script>caption</script>" } },
    { type: "upload", relationTo: "media", value: { mimeType: "image/jpeg", url: `/blog/media/${id}`, caption: "<script>caption</script>" } },
    block("heading", [text("Invalid heading")], { tag: "script" }),
    block("unknown-html", [text("Readable unknown children")], { html: "<script>attack()</script>" }),
  ]);
  const html = renderToStaticMarkup(<BlogContent body={body} preview />);
  assert.doesNotMatch(html, /<script>|javascript:|evil\.example|onclick=|background:/i);
  assert.match(html, /&lt;script&gt;attack\(\)&lt;\/script&gt;/);
  assert.match(html, /&lt;script&gt;caption&lt;\/script&gt;/);
  assert.match(html, /<h2>Invalid heading<\/h2>/);
  assert.match(html, /Readable unknown children/);
  assert.equal(renderToStaticMarkup(<BlogContent body={null} />), "");
});
