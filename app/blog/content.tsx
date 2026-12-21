import { Fragment, type ReactNode } from "react";
import { OriginalVideo } from "@/components/media/OriginalVideo";
import { SharedMedia } from "@/components/media/SharedMedia";
import { sharedPlayback } from "@/lib/dextery-media/placements";
import { richBlockStyle, richLinkHref, richMediaUrl, richRecord } from "@/components/cms/rich-document";

function formattedText(node: Record<string, unknown>): ReactNode {
  let text: ReactNode = typeof node.text === "string" ? node.text : "";
  const format = typeof node.format === "number" ? node.format : 0;
  if (format & 1) text = <strong>{text}</strong>;
  if (format & 2) text = <em>{text}</em>;
  if (format & 4) text = <s>{text}</s>;
  if (format & 8) text = <span style={{ textDecoration: "underline" }}>{text}</span>;
  if (format & 16) text = <code>{text}</code>;
  if (format & 32) text = <sub>{text}</sub>;
  if (format & 64) text = <sup>{text}</sup>;
  if (format & 128) text = <mark>{text}</mark>;
  if (format & 256) text = <span style={{ textTransform: "lowercase" }}>{text}</span>;
  if (format & 512) text = <span style={{ textTransform: "uppercase" }}>{text}</span>;
  if (format & 1024) text = <span style={{ textTransform: "capitalize" }}>{text}</span>;
  return text;
}

function dimension(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function mediaNode(node: Record<string, unknown>, preview: boolean): ReactNode {
  if (node.relationTo !== "media") return null;
  const media = richRecord(node.value);
  const src = richMediaUrl(media?.url);
  if (!media || !src || (!preview && src.startsWith("/blog/media/"))) return null;
  const caption = typeof media.caption === "string" ? media.caption : "";
  const alt = typeof media.alt === "string" ? media.alt : "";
  const filename = typeof media.filename === "string" ? media.filename : "";
  const mime = typeof media.mimeType === "string" ? media.mimeType : "";
  if (!/^(image|video|audio)\//.test(mime)) return null;
  return <figure>
    {mime.startsWith("image/") ? (
      // Access-controlled redirects deliberately bypass the public image optimizer.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt} width={dimension(media.width)} height={dimension(media.height)} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    ) : mime.startsWith("video/") ? <OriginalVideo src={src} label={caption || filename || "Video"} />
      : <audio src={src} controls preload="metadata" aria-label={caption || filename || "Audio"} />}
    {caption ? <figcaption>{caption}</figcaption> : null}
  </figure>;
}

/** Render a closed set of JSX tags. No stored HTML, arbitrary props, or CSS. */
export default function BlogContent({ body, preview = false }: { body: unknown; preview?: boolean }) {
  const root = richRecord(richRecord(body)?.root);
  if (root?.type !== "root" || !Array.isArray(root.children)) return null;
  let count = 0;
  function renderNode(value: unknown, depth: number): ReactNode {
    const node = richRecord(value);
    if (!node || ++count > 10000 || depth > 100) return null;
    const children = Array.isArray(node.children) ? node.children.map((child, index) => <Fragment key={index}>{renderNode(child, depth + 1)}</Fragment>) : null;
    const props = { dir: node.direction === "rtl" || node.direction === "ltr" ? node.direction : undefined, style: richBlockStyle(node) } as const;
    switch (node.type) {
      case "text": return formattedText(node);
      case "tab": return "\t";
      case "linebreak": return <br />;
      case "paragraph": return <p {...props}>{children?.length ? children : <br />}</p>;
      case "heading": {
        const tag = typeof node.tag === "string" && /^h[1-6]$/.test(node.tag) ? node.tag : "h2";
        if (tag === "h1") return <h1 {...props}>{children}</h1>;
        if (tag === "h3") return <h3 {...props}>{children}</h3>;
        if (tag === "h4") return <h4 {...props}>{children}</h4>;
        if (tag === "h5") return <h5 {...props}>{children}</h5>;
        if (tag === "h6") return <h6 {...props}>{children}</h6>;
        return <h2 {...props}>{children}</h2>;
      }
      case "quote": return <blockquote {...props}>{children}</blockquote>;
      case "list": return node.listType === "number" || node.tag === "ol" ? <ol className="list-number" {...props} start={dimension(node.start)}>{children}</ol> : <ul {...props}>{children}</ul>;
      case "listitem": return <li {...props} value={dimension(node.value)}>{typeof node.checked === "boolean" ? <input type="checkbox" checked={node.checked} readOnly disabled aria-label="Checklist item" /> : null}{children}</li>;
      case "link":
      case "autolink": {
        const href = richLinkHref(node);
        const fields = richRecord(node.fields);
        const newTab = fields ? fields.newTab === true : node.target === "_blank";
        return href ? <a href={href} target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}>{children}</a> : children;
      }
      case "upload": return mediaNode(node, preview);
      case "shared-upload": {
        const media = sharedPlayback(node.value, preview);
        return media ? <figure><SharedMedia key={media.id} media={media} /></figure> : null;
      }
      case "horizontalrule": return <hr />;
      // An unfamiliar container cannot inject markup, but its readable children
      // are still useful. The editor refuses to rewrite unsupported documents.
      default: return children;
    }
  }
  return <div className="journal-content"><div>{root.children.map((child, index) => <Fragment key={index}>{renderNode(child, 0)}</Fragment>)}</div></div>;
}
