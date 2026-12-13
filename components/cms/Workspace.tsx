"use client";

import { useAuth, useTheme } from "@payloadcms/ui";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Workspace, Notice } from "@/lib/shared-cms/react";
import { setTheme as rememberTheme } from "@/lib/shared-cms/core";

const links = [
  ["/cms", "Overview"], ["/cms/photographs", "Photographs"],
  ["/cms/collections/posts", "Journal"], ["/cms/collections/media", "Media"],
] as const;

export function WorkspaceHeader() {
  const { user } = useAuth();
  const { theme, autoMode, setTheme } = useTheme();
  const pathname = usePathname();
  if (!user) return null;
  const collectionIndex = pathname === "/cms/collections/posts" || pathname === "/cms/collections/media";
  return <Workspace title="Arnaud Belec" appearance={false} className={collectionIndex ? "arnaud-workspace-header arnaud-collection-index" : "arnaud-workspace-header"}
    account={<><select className="cms-theme" aria-label="Appearance" disabled={autoMode === undefined} value={autoMode === false ? theme : "system"} onChange={event => {
      const value = event.currentTarget.value;
      rememberTheme(document.documentElement, value);
      // Payload supports Auto at runtime; retain its cookie/provider as the
      // authority for the entire native editor, drawers and version views.
      if (value === "system") {
        // @ts-expect-error Payload 3.92 omits its supported Auto choice.
        setTheme("auto");
      } else if (value === "light" || value === "dark") setTheme(value);
    }}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select>
      <Link prefetch={false} href="/cms/logout">Sign out</Link></>}
    navigation={links.map(([href, label]) => <Link key={href} href={href} aria-current={(href === "/cms" ? pathname === href : pathname.startsWith(href)) ? "page" : undefined}>{label}</Link>)} />;
}

export function WorkspaceGuidance({ expansionEnabled = false }: { expansionEnabled?: boolean }) {
  return <section className="cms-workspace-guidance" aria-label="Editing guide">
    <Notice>Drafts and autosaves stay private until you publish.</Notice>
    <ul>
      {expansionEnabled ? <>
        <li><Link href="/cms/collections/videos">Videos</Link></li>
        <li><Link href="/cms/collections/fashion-projects">Fashion projects</Link></li>
        <li><Link href="/cms/globals/site-settings">Site settings</Link>: publish homepage covers and video order separately.</li>
      </> : null}
      <li><Link href="/cms/collections/media">Media</Link></li>
    </ul>
  </section>;
}
