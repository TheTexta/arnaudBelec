"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Full navigations honour the editor's beforeunload recovery protection. */
import { useEffect, useState } from "react";
import type { Doc, Kind } from "@/lib/cms/model";
import { Action, Notice } from "@/lib/shared-cms/react";
import { AdaptiveReviewPanel } from "./AdaptiveReview";
import { DocumentFields } from "./DocumentFields";
import { PostDelete } from "./PostDelete";
import { ReviewDialog } from "./ReviewDialog";
import { cmsRequest } from "./request";
import { displayDate, documentTitle, editorPath, labels, previewPath, publicationLabel, text } from "./studio-model";
import { useDocumentEditor } from "./useDocumentEditor";

export default function DocumentEditor({ kind, id, history, versionId, expansion }: { kind: Kind; id?: string; history: boolean; versionId?: string; expansion: boolean }) {
  const [review, setReview] = useState<"publish" | "unpublish" | "restore" | null>(null);
  const editor = useDocumentEditor(kind, id, history, Boolean(review));
  const [versions, setVersions] = useState<Doc[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!history || !id) return;
    const controller = new AbortController();
    void cmsRequest(`/api/cms/documents/${kind}?id=${encodeURIComponent(id)}&history=1`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setVersions(data.docs as Doc[]); setHistoryError(""); }
    }).catch(reason => { if (!controller.signal.aborted) setHistoryError(reason instanceof Error ? reason.message : "Saved versions could not be loaded."); });
    return () => controller.abort();
  }, [history, id, kind, attempt]);

  const title = documentTitle(kind, editor.doc);
  const selected = versionId ? versions?.find(version => version.versionId === versionId) : null;
  const blocked = editor.block === "conflict" || editor.block === "uncertain";
  const working = editor.busy !== null;
  const locked = working && editor.busy !== "autosave";
  const path = editorPath(kind, editor.id);
  const publicState = publicationLabel(editor.saved);
  if (editor.deleted) return <section className="cms-studio-section"><h1 className="cms-title">Post deleted</h1><Notice>{editor.message}</Notice><a className="cms-action" href="/cms/collections/posts">Return to Journal</a></section>;
  if (editor.loading) return <Notice>Loading {labels[kind].toLowerCase()}…</Notice>;
  if (editor.loadError) return <><Notice error>{editor.loadError}</Notice><Action onClick={editor.reload}>Retry document</Action></>;

  async function confirm() {
    if (!review) return;
    const ok = await editor.command(review, review === "restore" ? { versionId } : {});
    if (ok) { setReview(null); if (review === "restore") setRestored(true); }
    else setReview(null);
  }

  return <div className="cms-studio-editor">
    <div className="cms-studio-breadcrumbs">
      <a href={kind === "site-settings" ? "/cms" : `/cms/collections/${kind}`}>{kind === "site-settings" ? "Overview" : labels[kind]}</a>
      {history ? <><span aria-hidden="true">/</span><a href={path}>{title}</a><span aria-hidden="true">/</span><span>Version history</span></> : null}
    </div>
    <header className="cms-studio-document-header">
      <div><h1 className="cms-title">{history ? versionId ? "Saved version" : "Version history" : title}</h1>
        <p>{history ? title : publicState}</p></div>
      <div className="cms-actions">
        {editor.id ? <a href={`${path}/versions`} className="cms-action" aria-current={history ? "page" : undefined}>Version history</a> : null}
        {editor.id && !editor.dirty && !working && !blocked ? <a className="cms-action" target="_blank" rel="noopener noreferrer" href={previewPath(kind, editor.id)}>Private preview</a>
          : <span className="cms-note">Save changes to preview.</span>}
      </div>
    </header>

    {editor.error ? <Notice error>{editor.error}</Notice> : null}
    {editor.message ? <Notice>{editor.message}</Notice> : null}
    {blocked ? <section className="cms-studio-recovery" aria-label="Save recovery">
      <p>{editor.block === "conflict" ? "Another tab changed this document. Saving is paused so it cannot overwrite newer work."
        : "The last command’s outcome is unknown. Automatic retries are paused. Check the latest saved document before trying again."}</p>
      <p>Your local edits are still here. Download them before reloading if you need to keep a copy.</p>
      <div className="cms-actions"><Action onClick={editor.download}>Download local draft</Action><Action disabled={working} onClick={editor.reload}>Reload latest saved document</Action></div>
    </section> : editor.block === "validation" ? <p className="cms-note">Autosave is paused. Fix the issue, then choose Save draft. Your local edits have not been discarded.</p> : null}

    {history ? <>
      <Notice>History is private. Restoring creates a private draft; it never publishes the selected version or changes the live snapshot.</Notice>
      {historyError ? <><Notice error>{historyError}</Notice><Action onClick={() => { setHistoryError(""); setAttempt(value => value + 1); }}>Retry history</Action></>
        : !versions ? <Notice>Loading saved versions…</Notice>
          : versionId ? selected ? <>
            <div className="cms-row"><p>{displayDate(selected.versionDate)} · {selected.autosave ? "Autosave" : "Saved version"}</p>
              <Action tone="primary" disabled={working || blocked || restored} onClick={() => setReview("restore")}>Restore as private draft…</Action></div>
            {restored ? <a className="cms-action" href={path}>Edit restored draft</a> : null}
            <DocumentFields kind={kind} doc={selected} disabled onChange={() => {}} expansion={expansion} recordKey={`${kind}/${id}/${versionId}`} />
          </> : <Notice error>This saved version is unavailable. <a href={`${path}/versions`}>Return to history.</a></Notice>
            : versions.length ? <ol className="cms-studio-list">{versions.map(version => <li className="cms-entry" key={text(version.versionId)}>
              <div className="cms-row"><a href={`${path}/versions/${encodeURIComponent(text(version.versionId))}`}>{displayDate(version.versionDate)}</a><span>{version.autosave ? "Autosave" : "Saved version"}</span></div>
              <span className="cms-note">{documentTitle(kind, version)} · {version._status === "published" ? "Published at this version" : "Private draft at this version"}</span>
            </li>)}</ol> : <p>No saved versions yet.</p>}
    </> : <>
      <div className="cms-studio-savebar">
        <div role="status" aria-live="polite">{working ? editor.busy === "autosave" ? "Autosaving privately…" : "Saving…"
          : editor.dirty ? "Unsaved changes" : editor.id ? "All changes saved" : "New private draft"}</div>
        <div className="cms-actions">
          <Action disabled={working || blocked || !editor.dirty && Boolean(editor.id)} onClick={() => void editor.command("save")}>Save draft</Action>
          <Action tone="primary" disabled={working || blocked} onClick={() => setReview("publish")}>Publish…</Action>
          {editor.saved.isLive ? <Action disabled={working || blocked || editor.dirty} onClick={() => setReview("unpublish")}>Unpublish…</Action> : null}
        </div>
      </div>
      <p className="cms-note">Drafts autosave after a pause. Only Publish changes the live site.{editor.saved.isLive ? " Saving a draft leaves the published version unchanged." : ""}</p>
      <DocumentFields kind={kind} doc={editor.doc} onChange={editor.change} disabled={locked || Boolean(review)} expansion={expansion} recordKey={`${kind}/${id || "new"}`} />
      <section className="cms-studio-section cms-studio-metadata" aria-label="Document information">
        <h2>Document information</h2><dl><dt>Status</dt><dd>{publicState}</dd><dt>Saved revision</dt><dd>{String(editor.saved.editRevision ?? 0)}</dd>
          {editor.saved.firstPublishedAt ? <><dt>First published</dt><dd>{displayDate(editor.saved.firstPublishedAt)}</dd></> : null}
          {editor.saved.updatedAt ? <><dt>Last saved</dt><dd>{displayDate(editor.saved.updatedAt)}</dd></> : null}</dl>
        <div className="cms-actions"><Action onClick={editor.download}>Download local draft</Action><Action disabled={working} onClick={editor.reload}>Reload latest saved document</Action></div>
      </section>
      {kind === "videos" ? <AdaptiveReviewPanel key={editor.id} id={editor.id || null} /> : null}
      {kind === "posts" && editor.id ? <PostDelete title={documentTitle(kind, editor.saved)} revision={Number(editor.saved.editRevision ?? 0)} isLive={editor.saved.isLive === true}
        dirty={editor.dirty} busy={working} blocked={blocked} onDelete={confirmationTitle => editor.command("delete", { confirmationTitle })} /> : null}
    </>}
    {review ? <ReviewDialog title={review === "publish" ? `Publish ${title}?` : review === "unpublish" ? `Unpublish ${title}?` : "Restore this saved version?"}
      confirm={review === "publish" ? "Publish now" : review === "unpublish" ? "Unpublish" : "Restore private draft"} busy={working} disabled={blocked}
      onCancel={() => setReview(null)} onConfirm={() => void confirm()}>
      <p>{review === "publish" ? "This publishes the current form, including any unsaved changes, and makes its selected media available on the live site."
        : review === "unpublish" ? "This removes the published version from new public requests. Saved drafts, versions and original media are kept. Existing media links may work briefly."
          : `Restore the version saved ${displayDate(selected?.versionDate)} as a private draft? The current saved work stays in history and the live site is unchanged.`}</p>
    </ReviewDialog> : null}
  </div>;
}
