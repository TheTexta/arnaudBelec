"use client";

import { useEffect, useRef, useState } from "react";
import { useDocumentInfo } from "@payloadcms/ui";
import type { AdaptiveReviewReport } from "@/lib/cms/adaptive-review";
import { Action, Notice } from "@/lib/shared-cms/react";
import { cmsRequest } from "./request";

export function AdaptiveReviewPanel({ id }: { id: string | null }) {
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [report, setReport] = useState<AdaptiveReviewReport | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function review() {
    if (!id) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setState("loading"); setReport(null);
    try {
      const data = await cmsRequest(`/api/cms/videos/${encodeURIComponent(id)}/adaptive-review`, { signal: request.signal });
      if (!request.signal.aborted) { setReport(data as unknown as AdaptiveReviewReport); setState("ready"); }
    } catch {
      if (!request.signal.aborted) setState("error");
    }
  }
  function saveEvidence() {
    if (!report?.evidence || !id) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report.evidence, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = `arnaud-adaptive-review-${id}.json`; link.click();
    URL.revokeObjectURL(url);
  }
  return <section className="cms-editor-guidance cms-adaptive-evidence" aria-label="Adaptive pilot review" aria-busy={state === "loading"}>
    <h3>Adaptive pilot review</h3>
    <p>Check the saved, published primary film only. This reads metadata, not master bytes. It does not prepare playback, change publication or enable the pilot.</p>
    {!id ? <p>Save this Video first. Only a published uploaded MP4 can be a candidate.</p> : null}
    <Action disabled={!id || state === "loading"} onClick={() => void review()}>{state === "loading" ? "Checking metadata…" : "Review published film metadata"}</Action>
    {state === "error" ? <Notice error>Metadata could not be checked. Sign in again if needed, then retry.</Notice> : null}
    {report ? <>
      <Notice>{report.eligibleForMetadataReview ? "Metadata candidate only. Full-byte verification, codec probing and separate owner approval are still required." : "Not a metadata candidate."}</Notice>
      {report.denials.length ? <ul>{report.denials.map(reason => <li key={reason}>{reason.replaceAll("-", " ")}</li>)}</ul> : null}
      <p>Checked {report.checkedAt}. Unsaved edits and private drafts were not reviewed. Refresh after publication or source changes.</p>
      {report.evidence ? <><Action onClick={saveEvidence}>Save private operator evidence</Action><p className="cms-note">Contains private source identity and checksum, not credentials. Keep out of Git. Evidence expires after 15 minutes and never authorizes source reads, processing or publication.</p></> : null}
    </> : null}
  </section>;
}

export function AdaptiveReviewField() {
  const { id } = useDocumentInfo();
  return <AdaptiveReviewPanel key={String(id)} id={typeof id === "string" ? id : null} />;
}
