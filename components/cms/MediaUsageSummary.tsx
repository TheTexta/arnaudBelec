import type { MediaUsageReport } from "@/lib/cms/media-usage";

const sources = { posts: "Journal", videos: "Video", "fashion-projects": "Fashion", "site-settings": "Site settings" };
const states = { published: "Published main", "unpublished-main": "Unpublished main", "latest-draft": "Latest saved draft", history: "Saved history" };
const visibility = { public: "Public access allowed", private: "New public access denied", unknown: "Public visibility could not be confirmed" };

export function MediaUsageSummary({ report }: { report: MediaUsageReport }) {
  const incomplete = report.coverage.filter(check => check.state !== "complete");
  return <div className="cms-media-usage__summary">
    <p><strong>{visibility[report.visibility]}</strong></p>
    <p>{report.visibility === "public"
      ? "A current published reference permits anonymous access. The original still lives in private storage."
      : report.visibility === "private"
        ? report.verified ? "No current published grant was found in the completed visibility checks." : "This original is not verified, so anonymous access is denied."
        : "Some current-publication checks were incomplete. Retry before relying on this status."}
      {" "}Previously issued file links can remain valid for up to 60 seconds.</p>
    {incomplete.length ? <div role="status">
      <p>Coverage is incomplete:</p>
      <ul>{incomplete.map((check, index) => <li key={`${check.source}-${check.area}-${index}`}>{sources[check.source]} {check.area === "main" ? "current records" : "saved versions"}: {check.state === "limited" ? "first 25 matches only" : check.state === "disabled" ? "section disabled; not checked" : "check unavailable"}.</li>)}</ul>
    </div> : null}
    {report.usage.length ? <ul className="cms-media-usage__list">
      {report.usage.map((use, index) => <li key={`${use.href}-${use.state}-${index}`}>
        <a href={use.href}>{use.title}</a>
        <p>{sources[use.source]}: {states[use.state]}.{use.retainedOnly ? " Retained selection only; this relationship grants no public access." : ""}</p>
        {use.updatedAt ? <time dateTime={use.updatedAt}>{new Date(use.updatedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</time> : null}
      </li>)}
    </ul> : <p>No matching saved relationships found in the completed checks.</p>}
    <p>Drafts and history do not make a file public. Unsaved edits, external links and relationships outside these sections are not checked. This is not a deletion or retention assessment.</p>
    <p>Checked <time dateTime={report.checkedAt}>{new Date(report.checkedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</time>. Refresh after saving or publishing changes.</p>
  </div>;
}
