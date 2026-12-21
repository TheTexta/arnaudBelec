"use client";

import { useEffect, useRef, useState } from "react";
import { Action, Field, Notice } from "@/lib/shared-cms/react";
import { createMediaClient, type Asset, type MediaKind, type MediaList } from "@/lib/dextery-media/dextery-media";
import { sharedAssetId, sharedMediaBase, type SharedSelection } from "@/lib/dextery-media/placements";
import { SharedMedia } from "../media/SharedMedia";

const client = createMediaClient(sharedMediaBase);
const pageSize = 12;
const maxBytes = 10 * 1024 ** 3;
const selectable = (asset: Asset) => asset.status === "ready" || asset.status === "published";

export default function SharedMediaLibrary({ kind, onSelect }: { kind?: MediaKind; onSelect: (asset: SharedSelection) => void }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [list, setList] = useState<MediaList | null>(null);
  const [asset, setAsset] = useState<Asset | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const transfer = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const processing = asset?.status === "processing" ? asset.id : null;
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => { active.current = true; return () => { active.current = false; transfer.current?.abort(); }; }, []);
  useEffect(() => {
    let active = true;
    void client.list({ kind, q: query || undefined, limit: pageSize, offset }).then(result => {
      if (active) setList({ ...result, items: result.items.filter(item => item.project === "arnaud" && sharedAssetId(item.id) && (!kind || item.kind === kind)) });
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Shared media could not be loaded."); });
    return () => { active = false; };
  }, [kind, query, offset, revision]);
  useEffect(() => {
    if (!processing) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const next = await client.get(processing!);
        if (!active) return;
        if (next.id !== processing || next.project !== "arnaud") throw new Error("Processing status could not be confirmed.");
        setAsset(next);
        if (next.status === "processing") timer = setTimeout(check, 4000);
        else setRevision(value => value + 1);
      } catch {
        if (active) setError("Processing status is unavailable. Refresh the library to check again.");
      }
    }
    timer = setTimeout(check, 3000);
    return () => { active = false; clearTimeout(timer); };
  }, [processing]);

  async function upload() {
    if (!file || busy || transfer.current) return;
    if (file.size <= 0 || file.size > maxBytes) { setError("Choose a non-empty original no larger than 10 GiB."); return; }
    const controller = new AbortController();
    transfer.current = controller;
    setBusy(true); setError(""); setProgress(0);
    try {
      const next = await client.upload(file, {
        resumeId: asset?.status === "uploading" ? asset.id : undefined,
        signal: controller.signal, onCreated: next => { if (active.current) setAsset(next); }, onProgress: setProgress,
      });
      if (active.current) {
        setAsset(next); setFile(null);
        if (input.current) input.current.value = "";
      }
    } catch (reason) {
      if (active.current && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Upload interrupted. Reselect the original to resume.");
    } finally {
      transfer.current = null;
      if (active.current) { setBusy(false); setProgress(null); refresh(); }
    }
  }

  async function retry(item: Asset) {
    setBusy(true); setError("");
    try {
      const next = await client.retry(item.id);
      if (active.current) { setAsset(next); refresh(); }
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : "Processing could not be restarted.");
    } finally { if (active.current) setBusy(false); }
  }

  const visible = asset ? [asset, ...(list?.items ?? []).filter(item => item.id !== asset.id)] : list?.items;
  return <div className="cms-studio-picker">
    <Field label={asset?.status === "uploading" ? "Reselect the same original to resume" : "Upload to shared media"}>
      <input ref={input} type="file" disabled={busy} accept={kind === "video" ? "video/*,.mov,.m4v" : "video/*,image/*,audio/*,.pdf,.mov,.m4v"} onChange={event => setFile(event.target.files?.[0] ?? null)} />
    </Field>
    <p className="cms-note">Films can be up to 10 GiB and 30 minutes. Uploads remain private until a document using them is published.</p>
    <div className="cms-actions">
      <Action disabled={!file || busy} onClick={() => void upload()}>{asset?.status === "uploading" ? "Resume upload" : "Start upload"}</Action>
      {progress !== null ? <Action onClick={() => transfer.current?.abort()}>Pause upload</Action> : null}
      {!busy && asset?.status === "uploading" ? <Action onClick={() => { setAsset(null); setFile(null); if (input.current) input.current.value = ""; }}>Choose a new upload</Action> : null}
    </div>
    {progress !== null ? <p role="status">Uploading confirmed parts… {progress}% <progress value={progress} max={100} aria-label="Upload progress" /></p> : null}
    {error ? <Notice error>{error}</Notice> : null}
    <Field label="Find shared media"><input type="search" value={search} maxLength={160} onChange={event => setSearch(event.target.value)} onKeyDown={event => {
      if (event.key === "Enter") { event.preventDefault(); setOffset(0); setQuery(search.trim()); }
    }} /></Field>
    <div className="cms-actions">
      <Action onClick={() => { setOffset(0); setQuery(search.trim()); }}>Search</Action>
      <Action disabled={busy} onClick={() => { setError(""); setAsset(null); refresh(); }}>Refresh library</Action>
    </div>
    {!visible && !error ? <Notice>Loading shared media…</Notice> : null}
    {visible?.length === 0 ? <p>No shared media matches this search.</p> : null}
    {visible?.length ? <ul className="cms-studio-selections">{visible.map(item => <li key={item.id}>
      <span>{item.filename} <span className="cms-note"> · {item.kind} · {item.status}{item.progress?.percent === undefined ? "" : ` ${item.progress.percent}%`}</span></span>
      <div className="cms-actions">
        {selectable(item) ? <Action disabled={busy || Boolean(kind && kind !== item.kind)} onClick={() => onSelect({ id: item.id, kind: item.kind })}>Use {item.filename}</Action> : null}
        {selectable(item) || item.previewReady ? <Action disabled={busy} aria-expanded={preview === item.id} onClick={() => setPreview(preview === item.id ? null : item.id)}>Private preview</Action> : null}
        {item.status === "uploading" && asset?.id !== item.id ? <Action disabled={busy} onClick={() => { setAsset(item); setError(""); }}>Resume this upload</Action> : null}
        {item.status === "processing" && asset?.id !== item.id ? <Action disabled={busy} onClick={() => setAsset(item)}>Track processing</Action> : null}
        {item.status === "failed" ? <Action disabled={busy} onClick={() => void retry(item)}>Retry processing</Action> : null}
      </div>
      {preview === item.id ? <SharedMedia key={item.id} media={{ id: item.id, kind: item.kind, label: item.filename, private: true }} /> : null}
      {item.status === "failed" && item.error ? <span className="cms-note">{item.error}</span> : null}
    </li>)}</ul> : null}
    {list && (offset > 0 || offset + pageSize < list.total) ? <div className="cms-actions">
      <Action disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous results</Action>
      <Action disabled={offset + pageSize >= list.total} onClick={() => setOffset(offset + pageSize)}>Next results</Action>
    </div> : null}
  </div>;
}
