"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Command, Doc, Kind } from "@/lib/cms/model";
import { cmsRequest } from "./request";
import { editable, editorPath, fingerprint, newDocument, reconcileSave, text } from "./studio-model";

type Block = "" | "validation" | "conflict" | "uncertain";

export function useLeaveProtection(protectedWork: boolean) {
  useEffect(() => {
    if (!protectedWork) return;
    let approved = false;
    function beforeUnload(event: BeforeUnloadEvent) {
      if (approved) return;
      event.preventDefault(); event.returnValue = "";
    }
    function navigate(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest("a") : null;
      if (!target || target.target === "_blank" || target.hasAttribute("download") || !target.href || target.href.startsWith("mailto:")) return;
      const destination = new URL(target.href, window.location.href);
      if (destination.href === window.location.href || destination.origin === window.location.origin && destination.pathname === window.location.pathname && destination.search === window.location.search && destination.hash) return;
      if (!window.confirm("You have unsaved or unconfirmed changes. Leave this page and lose those changes?")) event.preventDefault();
      else approved = true;
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", navigate, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", navigate, true); };
  }, [protectedWork]);
}

export function useDocumentEditor(kind: Kind, initialId: string | undefined, history: boolean, pauseAutosave = false) {
  const initial = newDocument(kind);
  const [doc, setDoc] = useState<Doc>(initial);
  const [saved, setSaved] = useState<Doc>(initial);
  const [loading, setLoading] = useState(Boolean(initialId));
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<Command["action"] | null>(null);
  const [block, setBlock] = useState<Block>("");
  const [deleted, setDeleted] = useState(false);
  const [generation, setGeneration] = useState(0);
  const current = useRef(doc), baseline = useRef(saved), pending = useRef(false), mounted = useRef(true);
  const dirty = fingerprint(kind, doc) !== fingerprint(kind, saved);
  const id = text(saved.id) || initialId;
  useLeaveProtection(!deleted && !history && (dirty || busy !== null || block === "uncertain"));

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!initialId) return;
    const controller = new AbortController();
    void cmsRequest(`/api/cms/documents/${kind}?id=${encodeURIComponent(initialId)}`, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const received = (result.docs as Doc[] | undefined)?.[0] ??
        (kind === "site-settings" && Array.isArray(result.docs) && !result.docs.length ? newDocument(kind) : null);
      if (!received) throw new Error("This document is unavailable. Return to its collection.");
      current.current = baseline.current = received;
      setDoc(received); setSaved(received); setLoading(false); setLoadError(""); setBlock(""); setError(""); setMessage("");
    }).catch(reason => {
      if (!controller.signal.aborted) { setLoadError(reason instanceof Error ? reason.message : "The document could not be loaded."); setLoading(false); }
    });
    return () => controller.abort();
  }, [kind, initialId, generation]);

  const change = useCallback((next: Doc) => {
    current.current = next; setDoc(next); setMessage("");
  }, []);
  function updateSharedPending(pending: boolean) {
    current.current = { ...current.current, sharedMediaPending: pending };
    baseline.current = { ...baseline.current, sharedMediaPending: pending };
    setDoc(current.current); setSaved(baseline.current);
  }

  const command = useCallback(async (action: Command["action"], extra: Partial<Pick<Command, "versionId" | "confirmationTitle">> = {}) => {
    if (pending.current || history && action !== "restore" || block === "conflict" || block === "uncertain") return false;
    const submitted = current.current;
    const latest = baseline.current;
    const isDirty = fingerprint(kind, submitted) !== fingerprint(kind, latest);
    if (["restore", "unpublish", "delete"].includes(action) && isDirty) {
      setError("Save or discard your changes before continuing."); return false;
    }
    const activeId = text(latest.id) || initialId;
    if (["restore", "unpublish", "delete"].includes(action) && !activeId) return false;
    pending.current = true; setBusy(action); setError(""); setMessage("");
    const body: Command = { action, id: activeId, revision: typeof latest.editRevision === "number" ? latest.editRevision : 0, ...extra };
    if (["save", "autosave", "publish"].includes(action)) body.data = editable(kind, submitted);
    try {
      const result = await cmsRequest(`/api/cms/documents/${kind}`, { method: "POST", body: JSON.stringify(body) });
      if (!mounted.current) return true;
      if (action === "delete") { setDeleted(true); setMessage("The post and its saved versions were permanently deleted."); return true; }
      const received = result.doc as Doc | null;
      if (!received || typeof received.editRevision !== "number" || !text(received.id)) throw new Error("The server did not confirm a saved document. Reload to check before trying again.");
      const next = reconcileSave(kind, submitted, current.current, received);
      current.current = next; baseline.current = received;
      setDoc(next); setSaved(received); setBlock("");
      setMessage(action === "publish" ? received.sharedMediaPending ? "Document published. Shared media is still pending." : "Published. The saved version is now public."
        : action === "unpublish" ? received.sharedMediaPending ? "Document unpublished. Shared media withdrawal is still pending." : "Unpublished. New public access is denied."
          : action === "restore" ? "Restored as a private draft. Publish separately to change the live site."
            : action === "autosave" ? "Autosaved privately." : "Draft saved privately.");
      if (!activeId && kind !== "site-settings") window.history.replaceState(null, "", editorPath(kind, text(received.id)));
      return true;
    } catch (reason) {
      if (!mounted.current) return false;
      const status = (reason as { status?: number }).status;
      setBlock(status === 409 ? "conflict" : status && status < 500 ? "validation" : "uncertain");
      setError(reason instanceof Error ? reason.message : "The command could not be confirmed.");
      return false;
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(null);
    }
  }, [kind, initialId, history, block]);

  useEffect(() => {
    if (!dirty || loading || loadError || busy || block || history || deleted || pauseAutosave) return;
    const timer = window.setTimeout(() => { void command("autosave"); }, 1500);
    return () => window.clearTimeout(timer);
  }, [dirty, doc, loading, loadError, busy, block, history, deleted, command, pauseAutosave]);

  function reload() {
    if (pending.current) return;
    if ((dirty || block) && !window.confirm("Reload the latest saved document? Your unsaved local changes will be discarded. Download a local copy first if needed.")) return;
    setLoading(Boolean(initialId)); setLoadError("");
    if (initialId) setGeneration(value => value + 1);
    else if (text(baseline.current.id)) {
      window.location.assign(editorPath(kind, text(baseline.current.id)));
    }
    else { const next = newDocument(kind); current.current = baseline.current = next; setDoc(next); setSaved(next); setBlock(""); setError(""); }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(editable(kind, current.current), null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = `${kind}-unsaved-draft.json`; link.click(); URL.revokeObjectURL(url);
  }

  return { doc, saved, loading, loadError, message, error, busy, block, deleted, dirty, id, change, command, reload, download, updateSharedPending };
}
