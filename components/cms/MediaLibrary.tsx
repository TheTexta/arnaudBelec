"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Action, Field, ImageGallery, Notice, Select, galleryItem } from "@/lib/shared-cms/react";
import { MEDIA_FORMATS, validateMedia } from "@/lib/blog/media";
import { cmsRequest } from "./request";
import { MediaUsageField } from "./MediaUsage";
import { mediaSource, PreviewImage } from "./PreviewImage";
import "./media-library.css";

type Kind = "image" | "video" | "audio";
type MediaItem = {
  id: string; filename: string; mimeType: string; filesize: number; verified: boolean;
  alt?: string | null; caption?: string | null; width?: number | null; height?: number | null;
  sha256?: string; uploadIdentity?: string; updatedAt: string;
};
type Prepared = { receipt: string; upload: { url: string; headers: Record<string, string> }; file: { id: string } };
type Props = { id?: string; kind?: Kind; onSelect?: (id: string) => void };
const bytes = (size: number) => size >= 1024 ** 3 ? `${(size / 1024 ** 3).toFixed(2)} GiB`
  : size >= 1024 ** 2 ? `${(size / 1024 ** 2).toFixed(1)} MiB` : `${Math.ceil(size / 1024)} KiB`;

function MediaGallery({ items, inspect, picker }: { items: MediaItem[]; inspect: (id: string) => void; picker: boolean }) {
  return <ImageGallery label="Media files">{items.map(item =>
    <div key={item.id} {...galleryItem(item.width, item.height)}>
      <button type="button" className="cms-thumbnail" onClick={() => inspect(item.id)}>
        <span className="sr-only">{picker ? "Inspect / select" : "Inspect file"} {item.filename} {item.alt}</span>
        {item.verified && item.mimeType.startsWith("image/") ? <PreviewImage src={mediaSource(item.id)} alt="" />
          : <span>{item.mimeType.startsWith("video/") ? "Video" : item.mimeType.startsWith("audio/") ? "Audio" : "Image"}
            {!item.verified ? <><br />Not verified</> : null}</span>}
      </button>
      <span className="cms-gallery-caption" title={item.filename}>{item.filename}</span>
    </div>
  )}</ImageGallery>;
}

function MediaDetail({ item, onBack, onSaved, onSelect }: {
  item: MediaItem; onBack?: () => void; onSaved: (item: MediaItem) => void; onSelect?: Props["onSelect"];
}) {
  const [alt, setAlt] = useState(item.alt ?? "");
  const [caption, setCaption] = useState(item.caption ?? "");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [usage, setUsage] = useState(false);
  const dirty = alt !== (item.alt ?? "") || caption !== (item.caption ?? "");
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || savingRef.current) return;
    savingRef.current = true; setSaving(true); setError(""); setNotice("");
    try {
      const data = await cmsRequest(`/api/cms/media/${item.id}`, {
        method: "PATCH", body: JSON.stringify({ alt, caption, updatedAt: item.updatedAt }),
      });
      onSaved(data.doc as MediaItem); setNotice("Description and caption saved.");
    } catch (failure) { setError((failure as Error).message); }
    finally { savingRef.current = false; setSaving(false); }
  }
  const leave = () => { if (!dirty || window.confirm("Leave without saving the description and caption?")) onBack?.(); };
  return <section className="cms-media-library__detail" aria-label="Media item">
    <div className="cms-row">
      <h2>{item.filename}</h2>
      <div className="cms-actions">{onBack ? <Action onClick={leave} disabled={saving}>Back to files</Action> : <Link href="/cms/collections/media">All files</Link>}
        {onSelect ? <Action tone="primary" disabled={!item.verified || dirty || saving} onClick={() => onSelect(item.id)}>Use this file</Action> : null}</div>
    </div>
    <div className="cms-media-library__inspection">
      <div className="cms-media-library__preview">
        {!item.verified ? <Notice>The original is not verified. Preview is unavailable.</Notice>
          : item.mimeType.startsWith("image/") ? <PreviewImage src={mediaSource(item.id)} alt={item.alt ?? ""} width={item.width} height={item.height} loading="eager" />
            : item.mimeType.startsWith("video/") ? <video src={mediaSource(item.id)} controls preload="metadata" aria-label={item.filename} />
              : <audio src={mediaSource(item.id)} controls preload="none" aria-label={item.filename} />}
      </div>
      <dl className="cms-media-library__metadata">
        <div><dt>Original</dt><dd>{item.verified ? "Verified" : "Not verified"} · {bytes(item.filesize)}</dd></div>
        <div><dt>Format</dt><dd>{item.mimeType}</dd></div>
        {item.width && item.height ? <div><dt>Dimensions</dt><dd>{item.width} × {item.height}</dd></div> : null}
        {item.sha256 ? <div><dt>SHA-256</dt><dd><code>{item.sha256}</code></dd></div> : null}
        {item.uploadIdentity ? <div><dt>Upload identity</dt><dd><code>{item.uploadIdentity}</code></dd></div> : null}
      </dl>
    </div>
    <form className="cms-media-library__descriptions" onSubmit={save}>
      <Field label="Image description" hint="Describe the image for screen readers. Required before an image can be published.">
        <input value={alt} maxLength={500} onChange={event => setAlt(event.target.value)} />
      </Field>
      <Field label="Caption"><textarea value={caption} maxLength={1000} rows={3} onChange={event => setCaption(event.target.value)} /></Field>
      <div className="cms-actions"><Action type="submit" tone="primary" disabled={!dirty || saving} loading={saving} loadingLabel="Saving…">Save description and caption</Action></div>
      {error ? <Notice error>{error}</Notice> : notice ? <Notice>{notice}</Notice> : null}
    </form>
    <div className="cms-media-library__retention">
      <p>Original files are immutable and remain in private storage. Upload a new file to replace one. File deletion is disabled.</p>
      <Action onClick={() => setUsage(value => !value)} aria-expanded={usage}>{usage ? "Hide visibility and usage" : "Check visibility and usage"}</Action>
    </div>
    {usage ? <MediaUsageField key={item.updatedAt} id={item.id} /> : null}
  </section>;
}

function Library({ id, kind, onSelect }: Props) {
  const searchId = useId();
  const [selectedId, setSelectedId] = useState(id);
  const [item, setItem] = useState<MediaItem | null>(null);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Kind | "">(kind ?? "");
  const [page, setPage] = useState(1);
  const [next, setNext] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploadsEnabled, setUploadsEnabled] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [stage, setStage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search, page: String(page), limit: "12" });
    if (kind || filter) params.set("kind", kind || filter);
    const path = selectedId ? `/api/cms/media/${encodeURIComponent(selectedId)}` : `/api/cms/media?${params}`;
    cmsRequest(path, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (selectedId) setItem(data as unknown as MediaItem);
      else { setItems(data.docs as MediaItem[]); setNext(data.hasNextPage === true); }
      setUploadsEnabled(data.uploadsEnabled === true); setLoading(false);
    }).catch(failure => { if (!controller.signal.aborted) { setError((failure as Error).message); setLoading(false); } });
    return () => controller.abort();
  }, [selectedId, search, filter, kind, page, revision]);
  const refresh = () => { setError(""); setLoading(true); setRevision(value => value + 1); };
  const inspect = (value: string) => { setSelectedId(value); setItem(null); setError(""); setLoading(true); };
  const back = () => { setSelectedId(undefined); setItem(null); setError(""); setLoading(true); setRevision(value => value + 1); };
  async function commit(ticket: Prepared) {
    setStage("Verifying the private original…");
    const data = await cmsRequest("/api/cms/media/commit", { method: "POST", body: JSON.stringify({ receipt: ticket.receipt }) });
    const registered = data.doc as MediaItem;
    setPrepared(null); setFile(null); if (input.current) input.current.value = "";
    setItem(registered); setSelectedId(registered.id); setStage("");
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy.current) return;
    busy.current = true; setUploadError("");
    try {
      const format = validateMedia({ filename: file.name, size: file.size });
      if (kind && !format.contentType.startsWith(`${kind}/`)) throw new Error(`Choose an ${kind === "video" ? "video" : kind} file for this field.`);
      setStage("Preparing a private upload…");
      const ticket = await cmsRequest("/api/cms/media/prepare", {
        method: "POST", body: JSON.stringify({ filename: file.name, size: file.size, mimeType: format.contentType }),
      }) as unknown as Prepared;
      setPrepared(ticket); setStage("Uploading directly to private storage…");
      const result = await fetch(ticket.upload.url, {
        method: "PUT", headers: ticket.upload.headers, body: file, credentials: "omit", redirect: "error",
      });
      if (!result.ok) throw new Error("Upload unconfirmed. Verify the original below. This won't overwrite any files.");
      await commit(ticket);
    } catch (failure) { setUploadError((failure as Error).message); setStage(""); }
    finally { busy.current = false; }
  }
  async function retryVerification() {
    if (!prepared || busy.current) return;
    busy.current = true; setUploadError("");
    try { await commit(prepared); } catch (failure) { setUploadError((failure as Error).message); setStage(""); }
    finally { busy.current = false; }
  }
  return <section className={`cms-media-library${onSelect ? " cms-media-library--picker" : ""}`} aria-label={onSelect ? "Choose a media file" : "Media library"}>
    {!selectedId ? <>
      <h1 className="cms-title">{onSelect ? `Choose ${kind ?? "media"}` : "Media"}</h1>
      <p className="cms-note">Files become public only while used on the live site. Drafts and saved history retain their files. File deletion is disabled.</p>
      <form className="cms-media-library__filters" onSubmit={event => { event.preventDefault(); setSearch(query); setPage(1); refresh(); }}>
        <Field id={searchId} label="Find a file"><input id={searchId} type="search" value={query} onChange={event => setQuery(event.target.value)} maxLength={200} /></Field>
        {!kind ? <Field label="File type">{binding => <Select {...binding} value={filter} onChange={event => { setFilter(event.target.value as Kind | ""); setPage(1); setLoading(true); setError(""); }}>
          <option value="">All files</option><option value="image">Images</option><option value="video">Video</option><option value="audio">Audio</option>
        </Select>}</Field> : null}
        <Action type="submit">Search</Action>
      </form>
    </> : null}
    {loading ? <Notice>Loading {selectedId ? "file" : "files"}…</Notice> : error ? <Notice error>{error} <Action onClick={refresh}>Retry</Action></Notice>
      : selectedId && item ? <MediaDetail key={item.id} item={item} onBack={id ? undefined : back} onSaved={setItem}
        onSelect={onSelect && (!kind || item.mimeType.startsWith(`${kind}/`)) ? onSelect : undefined} />
        : !selectedId ? <>
          {items.length ? <MediaGallery items={items} inspect={inspect} picker={Boolean(onSelect)} />
            : <Notice>{search || filter || kind ? "No matching files. Change the search or filters, or upload a new original." : "No media yet. Upload an original to begin."}</Notice>}
          <nav className="cms-actions" aria-label="Media pages">
            <Action disabled={page === 1} onClick={() => { setPage(value => value - 1); setLoading(true); }}>Previous</Action>
            <span>Page {page}</span>
            <Action disabled={!next} onClick={() => { setPage(value => value + 1); setLoading(true); }}>Next</Action>
          </nav>
        </> : null}
    {!selectedId ? <section className="cms-media-library__upload" aria-label="Upload an original">
      <h2>Upload an original</h2>
      <p className="cms-note">JPG, PNG, WebP, MP4, WebM, MP3, Ogg or WAV. Up to 100 MiB. Larger operator-imported originals remain available in the library.</p>
      {!uploadsEnabled && !loading ? <Notice>New uploads are currently disabled. Existing originals remain available.</Notice> : null}
      <form onSubmit={upload} className="cms-media-library__upload-form">
        <Field label="Original file"><input ref={input} type="file" disabled={!uploadsEnabled || Boolean(stage) || Boolean(prepared)}
          accept={[...new Set(Object.values(MEDIA_FORMATS).map(format => format.contentType))].filter(type => !kind || type.startsWith(`${kind}/`)).join(",")}
          onChange={event => { setFile(event.target.files?.[0] ?? null); setUploadError(""); }} /></Field>
        <Action type="submit" tone="primary" disabled={!uploadsEnabled || !file || Boolean(stage) || Boolean(prepared)}>Upload and verify</Action>
      </form>
      {stage ? <Notice>{stage} Keep this page open.</Notice> : null}
      {uploadError ? <Notice error>{uploadError}</Notice> : null}
      {prepared && !stage ? <div className="cms-actions"><Action onClick={retryVerification}>Verify uploaded original</Action>
        <Action onClick={() => { setPrepared(null); setFile(null); setUploadError(""); if (input.current) input.current.value = ""; }}>Start a new upload</Action>
        <p className="cms-note">Verification can be retried without uploading again. Any unregistered private object is retained; no file cleanup runs.</p></div> : null}
    </section> : null}
  </section>;
}

export default function MediaLibrary(props: Props) {
  return <Library key={`${props.id ?? "library"}:${props.kind ?? "all"}:${Boolean(props.onSelect)}`} {...props} />;
}
