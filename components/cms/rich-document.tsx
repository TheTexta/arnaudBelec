import type { CSSProperties } from "react";
import { sharedNodeSelection } from "@/lib/dextery-media/placements";

export type RichNode = Record<string, unknown> & { type: string; children?: RichNode[] };

export function richRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Never permit protocol-relative URLs, control characters, or active schemes. */
export function richHref(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const href = value.trim();
  if (!href || /[\u0000-\u0020\u007f\\]/.test(href)) return;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (href.startsWith("#")) return href;
  try {
    if (["https:", "http:", "mailto:", "tel:"].includes(new URL(href).protocol)) return href;
  } catch { /* Invalid links are rendered as text. */ }
}

export function richLinkHref(node: Record<string, unknown>): string | undefined {
  const fields = richRecord(node.fields);
  if (!fields) return richHref(node.url);
  if (fields.linkType !== "internal") return richHref(fields.url);
  const doc = richRecord(fields.doc);
  const value = richRecord(doc?.value);
  const prefix = doc?.relationTo === "posts" ? "/blog/" : doc?.relationTo === "videos" ? "/video/" : doc?.relationTo === "fashion" ? "/fashion/" : null;
  return prefix && typeof value?.slug === "string" && value.slug ? `${prefix}${encodeURIComponent(value.slug)}` : undefined;
}

/** DTO URLs only: never render a stored bucket URL or an arbitrary remote src. */
export function richMediaUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  if (/^\/blog\/media\/[a-zA-Z0-9_-]+$/.test(value)) return value;
  if (!value.startsWith("/api/cms/media/file/")) return;
  const name = value.slice("/api/cms/media/file/".length);
  try {
    const decoded = decodeURIComponent(name);
    if (name && !/[/?#\\\u0000-\u001f\u007f]/.test(decoded) && decoded !== "." && decoded !== "..") return value;
  } catch { /* Reject malformed percent encoding. */ }
}

export function richBlockStyle(node: Record<string, unknown>): CSSProperties | undefined {
  const style: CSSProperties = {};
  if (["left", "center", "right", "justify", "start", "end"].includes(String(node.format))) style.textAlign = node.format as CSSProperties["textAlign"];
  if (Number.isInteger(node.indent) && Number(node.indent) > 0) style.paddingInlineStart = `${Math.min(Number(node.indent), 20) * 40}px`;
  return Object.keys(style).length ? style : undefined;
}

const elementKeys = ["type", "version", "children", "direction", "format", "indent", "textFormat", "textStyle", "$"];
const keys: Record<string, readonly string[]> = {
  root: elementKeys,
  paragraph: elementKeys,
  heading: [...elementKeys, "tag"],
  quote: [...elementKeys, "shadowRoot"],
  list: [...elementKeys, "listType", "start", "tag"],
  listitem: [...elementKeys, "value", "checked"],
  text: ["type", "version", "text", "detail", "format", "mode", "style", "$"],
  linebreak: ["type", "version", "$"],
  tab: ["type", "version", "text", "detail", "format", "mode", "style", "$"],
};

export type RichDocumentInput = { serialized?: string; problem?: string };

/**
 * A new document may be empty, but an unfamiliar document must never become a
 * fresh paragraph. Keep it read-only instead of letting Lexical omit its nodes.
 * Custom link/upload nodes preserve their complete original metadata.
 */
export function prepareRichDocument(value: unknown): RichDocumentInput {
  if (value == null) return {};
  let serialized: string;
  try { serialized = JSON.stringify(value); } catch { return { problem: "This document is not valid JSON. Editing is disabled to protect its content." }; }
  if (!serialized || serialized.length > 1024 * 1024) return { problem: "This document is too large to edit safely." };
  const document = richRecord(value);
  const root = richRecord(document?.root);
  if (!document || Object.keys(document).some(key => key !== "root") || root?.type !== "root" || !Array.isArray(root.children)) return { problem: "This document has an unsupported structure. Editing is disabled to protect its content." };
  let count = 0;
  let problem: string | undefined;
  function visit(value: unknown, depth: number) {
    if (problem) return;
    const node = richRecord(value);
    if (!node || typeof node.type !== "string" || ++count > 10000 || depth > 100) { problem = "This document is invalid or too complex to edit safely."; return; }
    if ((keys[node.type] || node.type === "link" || node.type === "upload") && node.version !== undefined && (!Number.isInteger(node.version) || Number(node.version) < 1 || Number(node.version) > (node.type === "link" || node.type === "upload" ? 3 : 1))) {
      problem = "This document uses an unsupported content version. Editing is disabled to protect it.";
      return;
    }
    if (node.type === "link") {
      if (!richRecord(node.fields) && typeof node.url !== "string") problem = "A link has an unsupported structure. Editing is disabled to protect it.";
    } else if (node.type === "upload") {
      if (!sharedNodeSelection(node) && (node.relationTo !== "media" || !(typeof node.value === "string" || richRecord(node.value)))) problem = "A media insertion has an unsupported structure. Editing is disabled to protect it.";
    } else if (!keys[node.type]) {
      problem = `Unsupported content type “${node.type}”. Editing is disabled; the original document is unchanged.`;
    } else if (Object.keys(node).some(key => !keys[String(node.type)].includes(key))) {
      problem = `Unrecognized ${node.type} metadata. Editing is disabled to protect the original document.`;
    }
    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) { problem = "This document contains invalid child content."; return; }
      for (const child of node.children) visit(child, depth + 1);
    } else if (["root", "paragraph", "heading", "quote", "list", "listitem", "link"].includes(node.type)) {
      problem = "This document contains an incomplete text block.";
    }
  }
  visit(root, 0);
  // Lexical cannot apply a completely empty serialized root. It is still a
  // valid blank document, so let its normal paragraph initialization run.
  return problem ? { problem } : root.children.length ? { serialized } : {};
}
