"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Modal, useDocumentInfo, useFormModified, useFormProcessing, useFormBackgroundProcessing, useModal } from "@payloadcms/ui";
import { Action, Notice } from "@/lib/shared-cms/react";
import { cmsRequest } from "./request";

type Review = { eligible: boolean; filename: string; blockers: string[]; originalFiles: number | null; derivativeFiles: number | null; plan: string | null };
export function MediaLibraryGuidance() {
  return <div className="cms-media-usage">
    <p>This library lists editor-managed image, audio and video uploads, including unused originals. Open an item for its saved uses, history and guarded deletion review.</p>
    <p><Link href="/cms/photographs">Inspect photograph catalogue</Link> — catalogue originals are used by the photography archive. Catalogue removal is not unused-file cleanup and is not enabled here.</p>
  </div>;
}

export function MediaDeletionField() {
  const { id } = useDocumentInfo();
  return typeof id === "string" ? <DeletionReview key={id} id={id} /> : <p>Save the upload before inspecting unused-file deletion.</p>;
}

function DeletionReview({ id }: { id: string }) {
  const { documentIsLocked } = useDocumentInfo();
  const modified = useFormModified(), processing = useFormProcessing(), background = useFormBackgroundProcessing();
  const { openModal, closeModal, isModalOpen } = useModal();
  const router = useRouter();
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmedFilename, setConfirmedFilename] = useState("");
  const slug = `delete-unused-media-${id}`;
  const inspectionId = `${slug}-inspect`;
  const busy = modified || processing || background || pending || documentIsLocked;
  async function inspect() {
    setPending(true); setError(""); setReview(null);
    try { setReview(await cmsRequest(`/api/cms/media/${id}/deletion-review`) as Review); }
    catch (error) { setError(error instanceof Error ? error.message : "Inspection is unavailable."); }
    finally { setPending(false); }
  }
  async function remove() {
    if (busy || !review?.eligible || !review.plan) return;
    setPending(true); setError("");
    try {
      await cmsRequest(`/api/cms/media/${id}/delete-unused`, { method: "POST", body: JSON.stringify({ confirm: true, filename: review.filename, plan: review.plan }) });
      router.push("/cms/collections/media"); router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Deletion needs reconciliation. Do not retry blindly.");
      setReview(null); setPending(false);
    }
  }
  return <section className="cms-media-usage" aria-label="Unused-file deletion">
    <h3>Unused-file deletion</h3>
    <p>Only a complete, current check can authorize deletion. Any saved use, including private history, active jobs, unclear ownership or untracked derivatives blocks removal. Media visibility alone is not proof that a file is unused.</p>
    <Action id={inspectionId} disabled={busy} onClick={inspect}>{pending ? "Checking…" : "Inspect unused-file deletion"}</Action>
    {error && !isModalOpen(slug) ? <Notice error>{error}</Notice> : null}
    {review ? review.eligible ? <>
      <p>Verified unused: <strong>{review.filename}</strong>. One original; no generated derivatives. All saved-content/history scopes and native relationship guards were checked. Confirmation expires after five minutes and is rechecked before removal.</p>
      <Action disabled={busy} onClick={() => { setConfirmedFilename(review.filename); openModal(slug); }}>Delete unused file permanently…</Action>
    </> : <div role="status"><p>Deletion blocked. No files have been removed.</p><ul>{review.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul></div> : null}
    {isModalOpen(slug) ? <Modal slug={slug} className="confirmation-modal" closeOnBlur={false} focusTrapOptions={{ setReturnFocus: previous => previous?.isConnected ? previous : document.getElementById(inspectionId) || false }} aria-labelledby={`${slug}-heading`} aria-describedby={`${slug}-description`}>
      <div className="confirmation-modal__wrapper">
        <div className="confirmation-modal__content">
          <h2 id={`${slug}-heading`}>Permanently delete this unused file?</h2>
          <p id={`${slug}-description`}>Delete <strong>“{confirmedFilename}”</strong>, its verified original bytes and its Media record? No generated derivatives were found. This cannot be undone. Catalogue photographs and other uploads are not included.</p>
          {error ? <p role="alert">{error}</p> : null}
        </div>
        <div className="confirmation-modal__controls">
          <Button type="button" buttonStyle="secondary" size="large" disabled={pending} onClick={() => closeModal(slug)}>Keep file</Button>
          <Button type="button" size="large" disabled={busy || !review?.eligible} onClick={remove}>{pending ? "Deleting file…" : "Permanently delete unused file"}</Button>
        </div>
      </div>
    </Modal> : null}
  </section>;
}
