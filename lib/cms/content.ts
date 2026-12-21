import { CmsError } from "./database";
import { mediaId } from "./site-access";
import { sharedNodeSelection, type SharedSelection } from "../dextery-media/placements";

const fail = (message = "The rich-text document is invalid."): never => { throw new CmsError(message, 400); };
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
};
const containers = new Set(["root", "paragraph", "heading", "quote", "list", "listitem", "link", "autolink"]);
const leaves = new Set(["text", "tab", "linebreak", "upload", "horizontalrule"]);

export function safeContentUrl(value: unknown): boolean {
  if (typeof value !== "string" || !value || value.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(value)) return false;
  if ((value.startsWith("/") && !value.startsWith("//")) || value.startsWith("#")) return true;
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol)) return Boolean(url.hostname && !url.username && !url.password);
    if (url.protocol === "mailto:") return !url.search && !url.hash && /^[^\s<>@:]+@[^\s<>@:]+\.[^\s<>@:]+$/.test(decodeURIComponent(url.pathname));
    if (url.protocol === "tel:") return /^\+?[\d().-]+$/.test(url.pathname) && !url.search && !url.hash;
  } catch { /* Fail closed for malformed links. */ }
  return false;
}

/** Validate the existing Lexical JSON format without rewriting its node data. */
export function validateContent(value: unknown): { mediaReferences: string[]; sharedSelections: SharedSelection[]; hasText: boolean } {
  let serialized: string;
  try { serialized = JSON.stringify(value); } catch { return fail(); }
  if (!serialized || Buffer.byteLength(serialized) > 1024 * 1024) return fail("The journal entry is too large.");
  const document = object(value);
  const root = object(document.root);
  if (root.type !== "root" || !Array.isArray(root.children)) return fail();
  const ids = new Set<string>();
  const sharedSelections: SharedSelection[] = [];
  let count = 0, hasText = false;
  function visit(node: unknown, depth: number) {
    if (++count > 10000 || depth > 100) return fail("The journal document is invalid or too large.");
    const item = object(node);
    if (typeof item.type !== "string" || (!containers.has(item.type) && !leaves.has(item.type)) || (item.type === "root" && depth !== 0)) return fail();
    if (item.version !== undefined && (!Number.isInteger(item.version) || Number(item.version) < 1)) return fail();
    if (item.direction !== undefined && item.direction !== null && (typeof item.direction !== "string" || !["ltr", "rtl"].includes(item.direction))) return fail();
    if (item.indent !== undefined && (!Number.isInteger(item.indent) || Number(item.indent) < 0 || Number(item.indent) > 100)) return fail();
    if (containers.has(item.type) && item.format !== undefined && (typeof item.format !== "string" || !["", "left", "start", "center", "right", "end", "justify"].includes(item.format))) return fail();
    if (item.type === "text" || item.type === "tab") {
      if (typeof item.text !== "string" || (item.format !== undefined && (!Number.isInteger(item.format) || Number(item.format) < 0 || Number(item.format) > 2047))) return fail();
      if (item.mode !== undefined && (typeof item.mode !== "string" || !["normal", "token", "segmented"].includes(item.mode))) return fail();
      if (item.detail !== undefined && (!Number.isInteger(item.detail) || Number(item.detail) < 0 || Number(item.detail) > 3)) return fail();
      if (item.style !== undefined && typeof item.style !== "string") return fail();
      if (typeof item.style === "string" && /url\s*\(|expression\s*\(|@import|[<>]/i.test(item.style)) return fail("Remove unsafe rich-text styling.");
      hasText ||= Boolean(item.text.trim());
    }
    if (item.type === "heading" && (typeof item.tag !== "string" || !["h1", "h2", "h3", "h4", "h5", "h6"].includes(item.tag))) return fail();
    if (item.type === "list" && (typeof item.listType !== "string" || !["bullet", "number", "check"].includes(item.listType))) return fail();
    if (item.type === "list" && item.tag !== undefined && (typeof item.tag !== "string" || !["ul", "ol"].includes(item.tag))) return fail();
    if (item.type === "list" && item.start !== undefined && (!Number.isSafeInteger(item.start) || Number(item.start) < 0)) return fail();
    if (item.type === "listitem" && item.checked !== undefined && typeof item.checked !== "boolean") return fail();
    if (item.type === "listitem" && item.value !== undefined && (!Number.isSafeInteger(item.value) || Number(item.value) < 0)) return fail();
    if (item.type === "link" || item.type === "autolink") {
      const fields = object(item.fields);
      if (fields.newTab !== undefined && typeof fields.newTab !== "boolean") return fail("Choose a valid link target.");
      if (fields.doc != null || fields.linkType === "internal") {
        const doc = object(fields.doc);
        if (doc.relationTo !== "posts" || !mediaId(doc.value)) return fail("Select a journal post for internal links.");
      }
      if (fields.linkType !== "internal" && (fields.linkType !== "custom" || !safeContentUrl(fields.url))) return fail("Use a safe web, email, telephone or relative link.");
    }
    if (item.type === "upload") {
      if (item.relationTo === "shared-media") {
        const selection = sharedNodeSelection(item);
        if (!selection || item.version !== 3 ||
          Object.keys(item).some(key => !["type", "version", "relationTo", "value", "fields"].includes(key)) ||
          Object.keys(object(item.fields)).some(key => key !== "kind")) return fail("Choose a shared media item from the library.");
        sharedSelections.push(selection);
      } else {
        const id = mediaId(item.value);
        if (item.relationTo !== "media" || !id) return fail("Finish or remove every empty media insertion.");
        ids.add(id);
        // Earlier uploads without additional fields used JSON null.
        if (item.fields != null) object(item.fields);
      }
    }
    if (containers.has(item.type)) {
      if (!Array.isArray(item.children)) return fail();
      item.children.forEach(child => visit(child, depth + 1));
    } else if (item.children !== undefined) return fail();
  }
  visit(root, 0);
  return { mediaReferences: [...ids], sharedSelections, hasText };
}

export const contentMedia = (value: unknown): string[] => validateContent(value).mediaReferences;
