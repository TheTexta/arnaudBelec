"use client";

import { LinkNode, type LinkAttributes, type SerializedLinkNode } from "@lexical/link";
import { DecoratorNode, type NodeKey, type SerializedLexicalNode } from "lexical";
import { createContext, useContext, type ReactNode } from "react";
import { sharedNodeSelection } from "@/lib/dextery-media/placements";
import { SharedMedia } from "@/components/media/SharedMedia";
import { richHref, richLinkHref, richRecord } from "./rich-document";

type LinkFields = Record<string, unknown> & { linkType: "custom" | "internal"; newTab: boolean };
type JournalLinkJSON = SerializedLinkNode & { fields?: LinkFields; original?: Record<string, unknown> };

/**
 * Lexical's LinkPlugin works on LinkNode subclasses. A distinct *in-memory*
 * type is required by its replacement API; the document boundary below maps
 * it back to Payload's `link` type and `fields` shape before every save.
 */
export class JournalLinkNode extends LinkNode {
  __fields: LinkFields;
  __original: Record<string, unknown>;

  constructor(url = "", attributes: LinkAttributes = {}, key?: NodeKey) {
    super(url, attributes, key);
    this.__fields = { linkType: "custom", newTab: attributes.target === "_blank", url };
    this.__original = {};
  }

  static getType() { return "journal-link"; }
  static clone(node: JournalLinkNode) {
    const clone = new JournalLinkNode(node.__url, { target: node.__target, rel: node.__rel, title: node.__title }, node.__key);
    clone.__fields = node.__fields;
    clone.__original = node.__original;
    return clone;
  }

  static importJSON(serialized: JournalLinkJSON): JournalLinkNode {
    const fields = richRecord(serialized.fields) as LinkFields | null;
    const href = richLinkHref(serialized) ?? "#";
    const node = new JournalLinkNode(href).updateFromJSON({
      ...serialized,
      url: href,
      target: fields?.newTab ? "_blank" : null,
      rel: fields?.newTab ? "noopener noreferrer" : null,
    });
    node.__original = serialized.original ?? serialized;
    node.__fields = fields ?? { linkType: "custom", newTab: serialized.target === "_blank", url: serialized.url };
    return node;
  }

  exportJSON(): JournalLinkJSON {
    return {
      ...super.exportJSON(),
      type: "journal-link",
      fields: { ...this.getFields(), newTab: this.getTarget() === "_blank" },
      original: this.getLatest().__original,
    };
  }

  getFields(): LinkFields { return this.getLatest().__fields; }

  setFields(fields: LinkFields): this {
    const node = this.getWritable();
    node.__fields = { ...fields };
    node.__url = richLinkHref({ fields }) ?? "#";
    node.__target = fields.newTab ? "_blank" : null;
    node.__rel = fields.newTab ? "noopener noreferrer" : null;
    return node;
  }

  setURL(url: string): this {
    const node = super.setURL(url);
    const previous = { ...node.__fields };
    delete previous.doc;
    node.__fields = { ...previous, linkType: "custom", url };
    return node;
  }

  sanitizeUrl(url: string): string { return richHref(url) ?? "#"; }

  shouldMergeAdjacentLink(other: LinkNode): boolean {
    return other instanceof JournalLinkNode && super.shouldMergeAdjacentLink(other) && JSON.stringify(this.getFields()) === JSON.stringify(other.getFields());
  }
}

type UploadJSON = SerializedLexicalNode & { relationTo: string; value: unknown; [key: string]: unknown };
export const SharedUploadPreview = createContext(false);

function UploadPreview({ data }: { data: UploadJSON }) {
  const enabled = useContext(SharedUploadPreview);
  const shared = sharedNodeSelection(data);
  if (shared) return <figure className="rich-editor-media" contentEditable={false}>
    <figcaption>Shared {shared.kind}</figcaption>
    {enabled ? <SharedMedia media={{ ...shared, label: `Shared ${shared.kind}`, private: true }} /> : null}
  </figure>;
  const media = richRecord(data.value);
  const id = media?.id ?? data.value;
  const src = typeof id === "string" && /^[a-zA-Z0-9_-]+$/.test(id) ? `/blog/media/${encodeURIComponent(id)}` : undefined;
  const label = typeof media?.filename === "string" ? media.filename : "Selected media";
  const mime = typeof media?.mimeType === "string" ? media.mimeType : "";
  return <figure className="rich-editor-media" contentEditable={false}>
    {src && mime.startsWith("image/") ? (
      // Always use the authenticated route, never an object URL from stored JSON.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={typeof media?.alt === "string" ? media.alt : ""} loading="lazy" />
    ) : src && mime.startsWith("video/") ? <video src={src} controls preload="none" aria-label={label} />
      : src && mime.startsWith("audio/") ? <audio src={src} controls preload="none" aria-label={label} /> : null}
    <figcaption>{label}{src ? <> — <a href={src} target="_blank" rel="noopener noreferrer">Open private preview</a></> : " — preview unavailable"}</figcaption>
  </figure>;
}

/** Upload JSON (including fields, IDs and future metadata) is retained verbatim. */
export class JournalUploadNode extends DecoratorNode<ReactNode> {
  __data: UploadJSON;
  constructor(data: UploadJSON = { type: "upload", version: 3, relationTo: "media", value: "" }, key?: NodeKey) { super(key); this.__data = data; }
  static getType() { return "upload"; }
  static clone(node: JournalUploadNode) { return new JournalUploadNode(node.__data, node.__key); }
  static importJSON(serialized: UploadJSON) { return new JournalUploadNode(serialized); }
  exportJSON(): UploadJSON { return { ...this.getLatest().__data }; }
  createDOM(): HTMLElement { const dom = document.createElement("div"); dom.className = "rich-editor-upload"; return dom; }
  updateDOM() { return false; }
  isInline() { return false; }
  decorate() { return <UploadPreview data={this.getLatest().__data} />; }
}

export const journalLinkReplacement = {
  replace: LinkNode,
  with: (node: LinkNode) => new JournalLinkNode(node.getURL(), { target: node.getTarget(), rel: node.getRel(), title: node.getTitle() }),
  withKlass: JournalLinkNode,
};

function mapDocument(value: unknown, toEditor: boolean): unknown {
  const record = richRecord(value);
  if (!record) return value;
  const node = { ...record };
  if (toEditor && node.type === "link") {
    node.type = "journal-link";
    node.original = record;
    node.url = richLinkHref(record) ?? "#";
  } else if (!toEditor && node.type === "journal-link") {
    const { original, ...serialized } = node;
    for (const key of ["url", "target", "rel", "title"]) delete serialized[key];
    const source = richRecord(original);
    return {
      ...source,
      ...serialized,
      type: "link",
      version: source?.version ?? 3,
      children: Array.isArray(node.children) ? node.children.map(child => mapDocument(child, false)) : [],
    };
  }
  if (Array.isArray(node.children)) node.children = node.children.map(child => mapDocument(child, toEditor));
  if (node.root) node.root = mapDocument(node.root, toEditor);
  return node;
}

export function editorDocument(serialized: string): string { return JSON.stringify(mapDocument(JSON.parse(serialized), true)); }
export function storedDocument(value: unknown): unknown { return mapDocument(value, false); }
