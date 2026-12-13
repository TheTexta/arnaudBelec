"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Keep full-navigation upload and unsaved-change protection. */
import { useState } from "react";
import { Action, Notice } from "@/lib/shared-cms/react";
import { cmsRequest } from "./request";
import { ReviewDialog } from "./ReviewDialog";

type Review = { eligible: boolean; filename: string; blockers: string[]; originalFiles: number | null; derivativeFiles: number | null; plan: string | null };

export function MediaLibraryGuidance() {
  return <div className="cms-media-usage"><p>Manage catalogue images in <a href="/cms/photographs">Photographs</a>.</p></div>;
}

export function MediaDeletionField({ id, disabled = false, onDeleted }: { id?: string; disabled?: boolean; onDeleted?: () => void }) {
  return id ? <DeletionReview key={id} id={id} disabled={disabled} onDeleted={onDeleted} /> : null;
}

function DeletionReview({ id, disabled, onDeleted }: { id: string; disabled: boolean; onDeleted?: () => void }) {
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmedFilename, setConfirmedFilename] = useState<string | null>(null);
  const busy = disabled || pending;
  async function inspect() {
    if (busy) return;
    setPending(true); setError(""); setReview(null);
    try { setReview(await cmsRequest(`/api/cms/media/${encodeURIComponent(id)}/deletion-review`) as Review); }
    catch (error) { setError(error instanceof Error ? error.message : "Inspection is unavailable."); }
    finally { setPending(false); }
  }
  async function remove() {
    if (busy || !review?.eligible || !review.plan || confirmedFilename !== review.filename) return;
    setPending(true); setError("");
    try {
      await cmsRequest(`/api/cms/media/${encodeURIComponent(id)}/delete-unused`, { method: "POST", body: JSON.stringify({ confirm: true, filename: review.filename, plan: review.plan }) });
      setConfirmedFilename(null); setReview(null);
      if (onDeleted) onDeleted();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      else window.location.assign("/cms/collections/media");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Deletion needs reconciliation. Do not retry blindly.");
      setReview(null);
    } finally { setPending(false); }
  }
  return <section className="cms-media-usage" aria-label="Unused-file deletion">
    <h3>Unused-file deletion</h3>
    <Action disabled={busy} onClick={() => void inspect()}>{pending ? "Checking…" : "Check if this file can be deleted"}</Action>
    {error && confirmedFilename === null ? <Notice error>{error}</Notice> : null}
    {review ? review.eligible ? <>
      <p>Verified unused: <strong>{review.filename}</strong>. One original; no generated derivatives. Confirm within five minutes.</p>
      <Action disabled={busy} onClick={() => setConfirmedFilename(review.filename)}>Delete unused file permanently…</Action>
    </> : <div role="status"><p>Deletion blocked.</p><ul>{review.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul></div> : null}
    {confirmedFilename !== null ? <ReviewDialog title="Permanently delete this unused file?" confirm="Permanently delete unused file" destructive busy={pending}
      disabled={disabled || !review?.eligible || !review.plan} onCancel={() => setConfirmedFilename(null)} onConfirm={() => void remove()}>
      <p>Delete the original file <strong>“{confirmedFilename}”</strong> and its Media record? This cannot be undone.</p>
      {error ? <Notice error>{error}</Notice> : null}
    </ReviewDialog> : null}
  </section>;
}
