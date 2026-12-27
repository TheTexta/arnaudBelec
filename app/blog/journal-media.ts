import { richLinkHref, richMediaUrl, richRecord } from "@/components/cms/rich-document";
import { journalSpreads } from "@/lib/blog/presentation";
import type { RichTextBody, RichTextNode } from "@/lib/site/content-types";

function youtubeLink(node: RichTextNode) {
  if (node.type !== "paragraph" || node.children?.length !== 1) return;
  const link = node.children[0];
  if (link.type !== "link" && link.type !== "autolink") return;
  const href = richLinkHref(link);
  if (href && /^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(href)) return href;
}

const contributorRoles = new Set(["vocals", "guitar", "bass", "drums", "multi-instrumentalist"]);

function creditLine(block: RichTextNode) {
  const leaf = block.children?.[0];
  if (block.type !== "paragraph" || block.children?.length !== 1 || leaf?.type !== "text" || typeof leaf.text !== "string" || leaf.format) return;
  const match = leaf.text.match(/^([^:]{1,60}):\s+([a-zA-Z,-]+)$/);
  if (!match) return;
  const roles = match[2].toLowerCase().split(",");
  if (!roles.every(role => contributorRoles.has(role))) return;
  const role = roles.join(", ");
  return { ...block, children: [{ ...leaf, text: `${match[1]}  /  ${role[0].toUpperCase()}${role.slice(1)}` }] };
}

// Only promote standalone, authorized media. Nested blocks stay with their prose.
export function journalMedia(source: RichTextBody, title: string, preview: boolean) {
  const { images, body } = journalSpreads(source, preview);
  const media: { kind: "audio" | "video"; url: string; title: string; caption?: string }[] = [];
  const children: RichTextNode[] = [];
  let channel: string | undefined;
  for (const block of body.root.children) {
    if (block.type === "upload" && block.relationTo === "media") {
      const file = richRecord(block.value);
      const url = richMediaUrl(file?.url);
      const kind = typeof file?.mimeType === "string" && file.mimeType.split("/")[0];
      if (url && (preview || !url.startsWith("/blog/media/")) && (kind === "audio" || kind === "video")) {
        const caption = typeof file?.caption === "string" ? file.caption : undefined;
        media.push({ kind, url, title: caption || title, caption });
        continue;
      }
    }
    // Preserve authored link labels. Only raw YouTube addresses need a display title.
    const href = youtubeLink(block);
    if (href) {
      channel ??= href;
      const link = block.children?.[0];
      const label = link?.children?.[0];
      if (link && label?.text === href && link.children?.length === 1) {
        children.push({ ...block, children: [{ ...link, children: [{ ...label, text: `${title} on YouTube ↗` }] }] });
        continue;
      }
    }
    children.push(block);
  }
  if (channel && children.length > 2 && children.every(block => youtubeLink(block) || creditLine(block))) {
    children.forEach((block, i) => { children[i] = creditLine(block) ?? block; });
  }
  return { images, media, channel, body: { ...body, root: { ...body.root, children } } };
}
