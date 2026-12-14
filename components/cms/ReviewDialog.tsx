"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Action } from "@/lib/shared-cms/react";

export function ReviewDialog({ title, children, confirm, onConfirm, onCancel, busy = false, disabled = false, destructive = false }: {
  title: string; children: ReactNode; confirm: string; onConfirm: () => void; onCancel: () => void;
  busy?: boolean; disabled?: boolean; destructive?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId(), description = useId();
  useEffect(() => {
    const previous = document.activeElement;
    const node = dialog.current;
    node?.showModal();
    cancel.current?.focus();
    return () => {
      node?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={dialog} className="cms-review" aria-labelledby={heading} aria-describedby={description}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 className="cms-title" id={heading}>{title}</h2>
    <div id={description}>{children}</div>
    <div className="cms-actions">
      <Action ref={cancel} autoFocus disabled={busy} onClick={onCancel}>Cancel</Action>
      <Action tone={destructive ? "danger" : "primary"} disabled={busy || disabled} loading={busy} loadingLabel="Working…" onClick={onConfirm}>{confirm}</Action>
    </div>
  </dialog>;
}
