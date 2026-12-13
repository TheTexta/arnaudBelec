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
    <p>Manage catalogue images in <Link href="/cms/photographs">Photographs</Link>.</p>
  </div>;
}

export function MediaDeletionField() {
  const { id } = useDocumentInfo();
  return typeof id === "string" ? <DeletionReview key={id} id={id} /> : null;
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
    <Action id={inspectionId} disabled={busy} onClick={inspect}>{pending ? "Checking…" : "Check if this file can be deleted"}</Action>
    {error && !isModalOpen(slug) ? <Notice error>{error}</Notice> : null}
    {review ? review.eligible ? <>
      <p>Verified unused: <strong>{review.filename}</strong>. One original; no generated derivatives. Confirm within five minutes.</p>
      <Action disabled={busy} onClick={() => { setConfirmedFilename(review.filename); openModal(slug); }}>Delete unused file permanently…</Action>
    </> : <div role="status"><p>Deletion blocked.</p><ul>{review.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul></div> : null}
    {isModalOpen(slug) ? <Modal slug={slug} className="confirmation-modal" closeOnBlur={false} focusTrapOptions={{ setReturnFocus: previous => previous?.isConnected ? previous : document.getElementById(inspectionId) || false }} aria-labelledby={`${slug}-heading`} aria-describedby={`${slug}-description`}>
      <div className="confirmation-modal__wrapper">
        <div className="confirmation-modal__content">
          <h2 id={`${slug}-heading`}>Permanently delete this unused file?</h2>
          <p id={`${slug}-description`}>Delete the original file <strong>“{confirmedFilename}”</strong> and its Media record? This cannot be undone.</p>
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
