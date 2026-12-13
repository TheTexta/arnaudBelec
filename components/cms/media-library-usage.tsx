"use client";

import { useEffect, useState } from "react";
import { Action, Notice } from "@/lib/shared-cms/react";
import type { MediaUsageReport } from "@/lib/cms/media-usage";
import { cmsRequest } from "./request";

const sources = { posts: "Journal", videos: "Video", "fashion-projects": "Fashion", "site-settings": "Site settings" };
const states = { published: "Published main", "unpublished-main": "Unpublished main", "latest-draft": "Latest saved draft", history: "Saved history" };
const visibility = { public: "Public access allowed", private: "New public access denied", unknown: "Public visibility could not be confirmed" };

export default function MediaLibraryUsage({ id }: { id: string }) {
  const [report, setReport] = useState<MediaUsageReport | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    cmsRequest(`/api/cms/media/${encodeURIComponent(id)}/usage`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setReport(data as unknown as MediaUsageReport); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [id, revision]);
  const refresh = () => { setReport(null); setError(false); setRevision(value => value + 1); };
  if (error) return <Notice error>Usage could not be checked. <Action onClick={refresh}>Retry usage check</Action></Notice>;
  if (!report) return <Notice>Checking visibility and saved uses…</Notice>;
  const incomplete = report.coverage.filter(check => check.state !== "complete");
  return <section className="cms-media-library__usage" aria-label="Visibility and saved uses">
    <div className="cms-row"><strong>{visibility[report.visibility]}</strong><Action onClick={refresh}>Refresh usage</Action></div>
    {!report.verified ? <p>The original is not verified.</p> : null}
    <p className="cms-note">Existing signed links may work for up to 60 seconds.</p>
    {incomplete.length ? <Notice>Coverage is incomplete:
      <ul>{incomplete.map(check => <li key={`${check.source}-${check.area}`}>{sources[check.source]} {check.area === "main" ? "current records" : "saved versions"}: {check.state === "limited" ? "first 25 matches only" : check.state === "disabled" ? "section disabled; not checked" : "check unavailable"}.</li>)}</ul>
    </Notice> : null}
    {report.usage.length ? <ul className="cms-media-library__uses">{report.usage.map((use, index) => <li key={`${use.href}-${index}`}>
      <a href={use.href}>{use.title}</a>
      <p>{sources[use.source]}: {states[use.state]}.{use.retainedOnly ? " Retained selection only; no public access from this entry." : ""}</p>
      {use.updatedAt ? <time dateTime={use.updatedAt}>{new Date(use.updatedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</time> : null}
    </li>)}</ul> : <p>No saved uses found in the sections checked.</p>}
    <p className="cms-note">Unsaved edits and external links aren’t checked. This check doesn’t approve deletion. File deletion is disabled.</p>
    <p className="cms-note">Checked <time dateTime={report.checkedAt}>{new Date(report.checkedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</time>. Refresh after changes.</p>
  </section>;
}
