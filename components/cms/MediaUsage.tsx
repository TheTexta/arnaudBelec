"use client";

import { useEffect, useState } from "react";
import { useDocumentInfo } from "@payloadcms/ui";
import type { DefaultCellComponentProps } from "payload";
import type { MediaUsageReport } from "@/lib/cms/media-usage";
import { cmsRequest } from "./request";
import { MediaUsageSummary } from "./MediaUsageSummary";
import { Action, Notice } from "@/lib/shared-cms/react";
import "./media-usage.css";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; report: MediaUsageReport };

function Usage({ id }: { id: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void cmsRequest(`/api/cms/media/${encodeURIComponent(id)}/usage`, { signal: request.signal }).then(data => {
      if (!request.signal.aborted) setState({ kind: "ready", report: data as unknown as MediaUsageReport });
    }, () => {
      if (!request.signal.aborted) setState({ kind: "error" });
    });
    return () => request.abort();
  }, [id, revision]);
  return <div className="cms-media-usage" aria-busy={state.kind === "loading"}>
    {state.kind === "loading" ? <Notice>Checking saved relationships and public visibility…</Notice>
      : state.kind === "error" ? <Notice error>Usage could not be checked. Sign in again if needed, then retry.</Notice>
        : <MediaUsageSummary report={state.report} />}
    <Action disabled={state.kind === "loading"} onClick={() => { setState({ kind: "loading" }); setRevision(value => value + 1); }}>{state.kind === "error" ? "Retry usage check" : "Refresh usage"}</Action>
  </div>;
}

export function MediaUsageField() {
  const { id } = useDocumentInfo();
  return <section className="cms-media-usage-field" aria-label="Used in">
    <h3>Used in</h3>
    {typeof id === "string" ? <Usage key={id} id={id} /> : <p>Finish saving this upload to check its saved relationships.</p>}
  </section>;
}

export function MediaUsageCell({ rowData }: DefaultCellComponentProps) {
  const [open, setOpen] = useState(false);
  const id = typeof rowData.id === "string" ? rowData.id : null;
  if (!id) return <span>Save to check usage</span>;
  return <details className="cms-media-usage-cell" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Check visibility and usage</summary>
    {open ? <Usage key={id} id={id} /> : null}
  </details>;
}
