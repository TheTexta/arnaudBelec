import { createElement, Fragment, type CSSProperties, type ReactNode } from "react";
import type { RichTextBody, RichTextNode } from "@/lib/site/content-types";
import { object, safeLink, text, validSlug } from "@/lib/site/content";
import { OriginalVideo } from "@/components/media/OriginalVideo";

const headings = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

function nodeStyle(node: RichTextNode): CSSProperties {
  const style: CSSProperties = {};
  if (node.format === "center" || node.format === "right" || node.format === "justify") style.textAlign = node.format;
  if (node.format === "end") style.textAlign = "right";
  if (node.format === "start") style.textAlign = "left";
  if (typeof node.indent === "number" && node.indent > 0 && node.type !== "listitem") style.paddingInlineStart = `${Math.min(20, node.indent) * 40}px`;
  return style;
}

function formattedText(node: RichTextNode): ReactNode {
  let value: ReactNode = text(node.text);
  const format = typeof node.format === "number" ? node.format : 0;
  if (format & 1) value = <strong>{value}</strong>;
  if (format & 2) value = <em>{value}</em>;
  if (format & 4) value = <span style={{ textDecoration: "line-through" }}>{value}</span>;
  if (format & 8) value = <span style={{ textDecoration: "underline" }}>{value}</span>;
  if (format & 16) value = <code>{value}</code>;
  if (format & 32) value = <sub>{value}</sub>;
  if (format & 64) value = <sup>{value}</sup>;
  return value;
}

function upload(node: RichTextNode, preview: boolean, style: CSSProperties): ReactNode {
  if (node.relationTo !== "media") return null;
  const media = object(node.value), url = text(media.url), mime = text(media.mimeType);
  if (!/^\/api\/cms\/media\/file\/[^/?#]+$/.test(url) && !(preview && /^\/blog\/media\/[^/?#]+$/.test(url))) return null;
  const caption = text(media.caption), label = caption || text(media.filename);
  return <figure style={style}>
    {mime.startsWith("image/") ? (
      // Access-controlled redirects deliberately bypass the public image optimizer.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={text(media.alt)} width={typeof media.width === "number" ? media.width : undefined} height={typeof media.height === "number" ? media.height : undefined} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    ) : mime.startsWith("video/") ? <OriginalVideo src={url} label={label || "Video"} />
      : mime.startsWith("audio/") ? <audio src={url} controls preload="metadata" aria-label={label || "Audio"} /> : null}
    {caption ? <figcaption>{caption}</figcaption> : null}
  </figure>;
}

// The existing stored Lexical nodes remain readable without loading an editor,
// interpreting HTML, or trusting saved attributes/styles and populated documents.
export default function BlogContent({ body, preview = false }: { body: RichTextBody; preview?: boolean }) {
  let count = 0;
  function render(nodes: RichTextNode[], parent?: RichTextNode, depth = 0): ReactNode {
    if (depth > 100) return null;
    return nodes.map((node, index) => {
      if (++count > 10_000 || !node || typeof node !== "object") return null;
      const children = Array.isArray(node.children) ? render(node.children, node, depth + 1) : null;
      const style = nodeStyle(node);
      let result: ReactNode;
      switch (node.type) {
        case "text": result = formattedText(node); break;
        case "tab": result = text(node.text) || "\t"; break;
        case "linebreak": result = <br />; break;
        case "horizontalrule": result = <hr style={style} />; break;
        case "paragraph": result = <p style={style}>{node.children?.length ? children : <br />}</p>; break;
        case "heading": result = createElement(headings.has(text(node.tag)) ? text(node.tag) : "h1", { style }, children); break;
        case "quote": result = <blockquote style={style}>{children}</blockquote>; break;
        case "list": result = createElement(node.listType === "number" ? "ol" : "ul", { className: `list-${node.listType}`, style }, children); break;
        case "listitem": {
          const nested = node.children?.some(child => child.type === "list");
          const checked = parent?.listType === "check";
          result = <li className={`${checked ? `list-item-checkbox list-item-checkbox-${node.checked ? "checked" : "unchecked"}` : ""}${nested ? " nestedListItem" : ""}`} style={{ ...style, ...(nested || checked ? { listStyleType: "none" } : {}) }} value={typeof node.value === "number" ? node.value : undefined}>
            {checked && !nested ? <><label><input type="checkbox" checked={node.checked === true} readOnly />{children}</label><br /></> : children}
          </li>;
          break;
        }
        case "link":
        case "autolink": {
          const fields = object(node.fields), doc = object(fields.doc), related = object(doc.value), slug = text(related.slug);
          const href = fields.linkType === "internal"
            ? doc.relationTo === "posts" && validSlug(slug) ? `/blog/${encodeURIComponent(slug)}` : "#"
            : safeLink(fields.url);
          result = <a href={href} style={style} target={fields.newTab === true ? "_blank" : undefined} rel={fields.newTab === true ? "noopener noreferrer" : undefined}>{children}</a>;
          break;
        }
        case "upload": result = upload(node, preview, style); break;
        default: result = children;
      }
      return <Fragment key={index}>{result}</Fragment>;
    });
  }
  return body ? <div className="journal-content"><div className="payload-richtext">{render(body.root?.children ?? [])}</div></div> : null;
}
