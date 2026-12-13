"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Modal, PopupList, toast, useDocumentInfo, useForm, useFormModified, useFormProcessing, useFormBackgroundProcessing, useModal } from "@payloadcms/ui";
import { cmsRequest } from "./request";

export function PostDelete() {
  const { id, collectionSlug, data, hasPublishedDoc, documentIsLocked } = useDocumentInfo();
  const modified = useFormModified();
  const processing = useFormProcessing();
  const background = useFormBackgroundProcessing();
  const { setModified } = useForm();
  const { openModal, closeModal, isModalOpen } = useModal();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [confirmed, setConfirmed] = useState<{ title: string; editRevision: number } | null>(null);
  const [error, setError] = useState("");
  if (collectionSlug !== "posts" || typeof id !== "string") return null;
  const modalSlug = `delete-journal-${id}`;
  const saving = modified || processing || background;
  const ready = !hasPublishedDoc && !saving && !documentIsLocked && !pending && typeof data?.title === "string" && Number.isSafeInteger(data?.editRevision);
  async function remove() {
    if (!ready || !confirmed || confirmed.editRevision !== data?.editRevision || confirmed.title !== data?.title) {
      toast.error("Wait for saving to finish, then confirm deletion again.");
      return;
    }
    setPending(true);
    try {
      await cmsRequest(`/api/cms/posts/${encodeURIComponent(String(id))}/delete-post`, { method: "POST", body: JSON.stringify({ ...confirmed, confirm: true }) });
      setModified(false);
      toast.success(`“${confirmed.title}” was permanently deleted.`);
      router.push("/cms/collections/posts");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Reload the Journal list before retrying deletion.");
      setConfirmed(null);
      setPending(false);
    }
  }
  return <>
    <PopupList.Button disabled={!ready} onClick={() => {
      setConfirmed({ title: data!.title, editRevision: data!.editRevision });
      setError("");
      openModal(modalSlug);
    }}>{hasPublishedDoc ? "Delete post · unpublish first" : saving ? "Delete post · wait for saving" : "Delete post permanently…"}</PopupList.Button>
    {isModalOpen(modalSlug) ? <Modal slug={modalSlug} className="confirmation-modal" closeOnBlur={false} aria-labelledby={`${modalSlug}-heading`} aria-describedby={`${modalSlug}-description`}>
      <div className="confirmation-modal__wrapper">
        <div className="confirmation-modal__content">
          <h2 id={`${modalSlug}-heading`}>Permanently delete this Journal post?</h2>
          <p id={`${modalSlug}-description`}>Delete <strong>“{confirmed?.title ?? data?.title}”</strong> and all its saved drafts and versions? This cannot be undone in the CMS. Media originals and newsletter delivery records are kept.</p>
          {error ? <p role="alert">{error}</p> : null}
        </div>
        <div className="confirmation-modal__controls">
          <Button type="button" buttonStyle="secondary" size="large" disabled={pending} onClick={() => closeModal(modalSlug)}>Keep post</Button>
          <Button type="button" size="large" disabled={!ready || !confirmed} onClick={remove}>{pending ? "Deleting post…" : "Permanently delete post"}</Button>
        </div>
      </div>
    </Modal> : null}
  </>;
}
