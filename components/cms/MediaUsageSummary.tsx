import type { MediaUsageReport } from "@/lib/cms/media-usage";

const sources = { posts: "Journal", videos: "Video", "fashion-projects": "Fashion", "site-settings": "Site settings" };
const states = { published: "Published main", "unpublished-main": "Unpublished main", "latest-draft": "Latest saved draft", history: "Saved history" };
const visibility = { public: "Public access allowed", private: "New public access denied", unknown: "Public visibility could not be confirmed" };

export function MediaUsageSummary({ report }: { report: MediaUsageReport }) {
  const incomplete = report.coverage.filter(check => check.state !== "complete");
  return <div className="cms-media-usage__summary">
    <p><strong>{visibility[report.visibility]}</strong></p>
    {report.visibility === "private" && !report.verified ? <p>The original is not verified.</p> : null}
    {report.visibility === "unknown" ? <p>Refresh usage to check again.</p> : null}
    <p>Existing links may work for up to 60 seconds.</p>
    {incomplete.length ? <div role="status">
      <p>Coverage is incomplete:</p>
      <ul>{incomplete.map((check, index) => <li key={`${check.source}-${check.area}-${index}`}>{sources[check.source]} {check.area === "main" ? "current records" : "saved versions"}: {check.state === "limited" ? "first 25 matches only" : check.state === "disabled" ? "section disabled; not checked" : "check unavailable"}.</li>)}</ul>
    </div> : null}
    {report.usage.length ? <ul className="cms-media-usage__list">
      {report.usage.map((use, index) => <li key={`${use.href}-${use.state}-${index}`}>
        <a href={use.href}>{use.title}</a>
        <p>{sources[use.source]}: {states[use.state]}.{use.retainedOnly ? " Retained selection only. No public access from this entry." : ""}</p>
        {use.updatedAt ? <time dateTime={use.updatedAt}>{new Date(use.updatedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</time> : null}
      </li>)}
    </ul> : <p>No saved uses found in the sections checked.</p>}
    <p>Unsaved edits, external links and other sections aren’t checked. This check doesn’t approve deletion.</p>
    <p>Checked <time dateTime={report.checkedAt}>{new Date(report.checkedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</time>. Refresh after changes.</p>
  </div>;
}
