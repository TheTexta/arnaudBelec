"use client";

import { useState } from "react";
import { Action, Field, Notice } from "@/lib/shared-cms/react";
import { ReviewDialog } from "./ReviewDialog";

export function PostDelete({ title, revision, isLive, dirty, busy, blocked, onDelete }: {
  title: string; revision: number; isLive: boolean; dirty: boolean; busy: boolean; blocked: boolean;
  onDelete: (confirmationTitle: string) => Promise<boolean>;
}) {
  const [review, setReview] = useState<{ title: string; revision: number } | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [failed, setFailed] = useState(false);
  const enabled = !isLive && !dirty && !busy && !blocked;
  const valid = enabled && review?.revision === revision && review.title === title && confirmation === review.title && !failed;
  return <section className="cms-studio-danger" aria-label="Permanent post deletion">
    <h2>Delete post</h2>
    <p className="cms-note">{isLive ? "Unpublish this post separately before deleting it." : dirty ? "Save your changes before reviewing deletion." : "Only an unpublished, saved post can be permanently deleted."}</p>
    <Action tone="danger" disabled={!enabled} onClick={() => { setReview({ title, revision }); setConfirmation(""); setFailed(false); }}>Delete post permanently…</Action>
    {review ? <ReviewDialog title="Permanently delete this Journal post?" confirm="Permanently delete post" destructive busy={busy} disabled={!valid}
      onCancel={() => setReview(null)} onConfirm={() => { if (valid) void onDelete(review.title).then(ok => { if (!ok) setFailed(true); }); }}>
      <p>Delete <strong>“{review.title}”</strong> and all its saved drafts and versions? This cannot be undone.</p>
      <p>Media originals and newsletter delivery records are kept.</p>
      <Field label="Type the post title to confirm"><input value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} autoComplete="off" /></Field>
      {failed || blocked || review.revision !== revision || review.title !== title ? <Notice error>The confirmation is no longer valid. Cancel, check the latest saved post and review deletion again.</Notice> : null}
    </ReviewDialog> : null}
  </section>;
}
