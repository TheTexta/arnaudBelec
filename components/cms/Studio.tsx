"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Full navigations honour the editor's beforeunload recovery protection. */
import { useEffect, useState } from "react";
import type { Doc, Kind } from "@/lib/cms/model";
import { Action, Field, Notice, ThemeSelect, Workspace } from "@/lib/shared-cms/react";
import DocumentEditor from "./DocumentEditor";
import MediaLibrary from "./MediaLibrary";
import { PhotographsClient } from "./PhotographsClient";
import { RetiredJournalCleanup } from "./RetiredJournalCleanup";
import { cmsRequest, startCmsSessionRefresh } from "./request";
import { displayDate, editorPath, labels, publicationLabel, studioRoute, text } from "./studio-model";

function Collection({ kind }: { kind: Exclude<Kind, "site-settings"> }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  useEffect(() => {
    const controller = new AbortController();
    void cmsRequest(`/api/cms/documents/${kind}`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setDocs(data.docs as Doc[]); setError(""); }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "The collection could not be loaded."); });
    return () => controller.abort();
  }, [kind, attempt]);
  const matches = docs?.filter(doc => `${text(doc.title)} ${text(doc.slug)}`.toLowerCase().includes(search.toLowerCase()) &&
    (status === "all" || status === "live" && doc.isLive || status === "private" && !doc.isLive));
  return <section>
    <div className="cms-row cms-studio-page-header"><h1 className="cms-title">{labels[kind]}</h1><a className="cms-action" data-tone="primary" href={editorPath(kind)}>Create {kind === "posts" ? "post" : kind === "videos" ? "video" : "project"}</a></div>
    <p className="cms-note">{kind === "videos" ? "Change public video order in Site settings. " : ""}Drafts and autosaves stay private until you publish.</p>
    <div className="cms-studio-filters"><Field label={`Find ${labels[kind].toLowerCase()}`}><input type="search" value={search} onChange={event => setSearch(event.target.value)} /></Field>
      <Field label="Publication"><select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All documents</option><option value="live">Live on site</option><option value="private">Private only</option></select></Field></div>
    {error ? <><Notice error>{error}</Notice><Action onClick={() => { setError(""); setAttempt(value => value + 1); }}>Retry collection</Action></>
      : !docs ? <Notice>Loading {labels[kind].toLowerCase()}…</Notice>
        : !matches?.length ? <Notice>{docs.length ? "No documents match these filters." : "Nothing here yet. Create a private draft to begin."}</Notice>
          : <ul className="cms-studio-list">{matches.map(doc => <li className="cms-entry" key={text(doc.id)}>
            <div className="cms-row"><a className="cms-studio-document-link" href={editorPath(kind, text(doc.id))}>{text(doc.title) || "Untitled"}</a><span>{publicationLabel(doc)}</span></div>
            <div className="cms-row cms-note"><span>{text(doc.slug)}</span><span>Saved {displayDate(doc.updatedAt)}</span></div>
          </li>)}</ul>}
  </section>;
}

function Overview({ expansion }: { expansion: boolean }) {
  const items = [
    ["/cms/photographs", "Photographs", "Upload originals and manage photograph descriptions, palettes and catalogue order."],
    ["/cms/collections/posts", "Journal", "Write, preview and publish posts. Recover earlier work from private version history."],
    ["/cms/collections/media", "Media", "Upload and verify images, films and audio. Review saved uses before removing a file."],
    ...(expansion ? [
      ["/cms/collections/videos", "Videos", "Choose uploaded films or YouTube, project covers, galleries and credits."],
      ["/cms/collections/fashion-projects", "Fashion projects", "Arrange project images and garment frames, writing and page colours."],
      ["/cms/globals/site-settings", "Site settings", "Publish homepage covers, video order, contact details and curated photographs."],
    ] : []),
  ];
  return <section><h1 className="cms-title">Your workspace</h1><p className="cms-note">Choose what to work on. Drafts and autosaves remain private until you deliberately publish.</p>
    <ul className="cms-studio-list">{items.map(([href, label, description]) => <li key={href} className="cms-entry"><a className="cms-studio-document-link" href={href}>{label}</a><p className="cms-note">{description}</p></li>)}</ul>
  </section>;
}

export default function Studio({ segments, expansion, email, userId }: { segments: string[]; expansion: boolean; email: string; userId: string }) {
  const route = studioRoute(segments, expansion);
  const [sessionError, setSessionError] = useState<string | null>(null);
  useEffect(() => startCmsSessionRefresh(setSessionError), []);
  const links = [["/cms", "Overview"], ["/cms/photographs", "Photographs"], ["/cms/collections/posts", "Journal"], ["/cms/collections/media", "Media"],
    ...(expansion ? [["/cms/collections/videos", "Videos"], ["/cms/collections/fashion-projects", "Fashion"], ["/cms/globals/site-settings", "Settings"]] : [])];
  const pathname = `/cms${segments.length ? `/${segments.join("/")}` : ""}`;
  return <Workspace title="Arnaud Belec" className="cms-studio" navigation={links.map(([href, label]) => <a key={href} href={href} aria-current={(href === "/cms" ? pathname === href : pathname.startsWith(href)) ? "page" : undefined}>{label}</a>)}
    account={<><a href="/cms/account">{email || "Account details"}</a><a href="/cms/logout">Sign out</a></>}>
    <RetiredJournalCleanup />
    <a className="cms-studio-skip" href="#cms-content">Skip to content</a>
    <main className="cms-body" id="cms-content">
      {sessionError ? <Notice error>{sessionError} <a href="/cms/login" target="_blank" rel="noopener noreferrer">Sign in in another tab</a>.</Notice> : null}
      {route.view === "overview" ? <Overview expansion={expansion} />
        : route.view === "account" ? <section className="cms-studio-section"><h1 className="cms-title">Account</h1><p>Signed in as <strong>{email}</strong>.</p><p className="cms-note">Access is limited to this workspace. Your sign-in is managed by the shared Supabase identity service.</p>
          <Field label="Appearance"><ThemeSelect /></Field><div className="cms-actions"><a className="cms-action" href="/" target="_blank" rel="noopener noreferrer">View site</a><a className="cms-action" href="/cms/logout">Sign out</a></div></section>
          : route.view === "photographs" ? <PhotographsClient userId={userId} email={email} />
            : route.view === "media" ? <section><h1 className="cms-title">Media</h1><MediaLibrary key={route.id || "library"} id={route.id} /></section>
              : route.view === "list" ? <Collection key={route.kind} kind={route.kind} />
                : route.view === "editor" ? <DocumentEditor key={`${route.kind}/${route.id || "new"}/${route.history ? route.versionId || "history" : "edit"}`} {...route} expansion={expansion} />
                  : <section><h1 className="cms-title">Page not found</h1><p>This editor page is unavailable or its section is disabled.</p><a href="/cms">Return to your workspace</a></section>}
    </main>
  </Workspace>;
}
