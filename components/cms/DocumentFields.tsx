"use client";

/* eslint-disable @next/next/no-img-element -- Private, access-checked CMS media and published contact sheets. */
import { useEffect, useId, useState, type ReactNode } from "react";
import type { Doc, Kind } from "@/lib/cms/model";
import { Action, Checkbox, Field, ImageGallery, Notice, Select, galleryItem } from "@/lib/shared-cms/react";
import { DEFAULT_HOME_PALETTE, HOME_SECTIONS, validHexColour } from "@/lib/site/homepage";
import { imageURL } from "@/lib/gallery/model";
import RichEditor from "./RichEditor";
import MediaLibrary from "./MediaLibrary";
import SharedMediaLibrary from "./SharedMediaLibrary";
import { SharedMedia } from "@/components/media/SharedMedia";
import { cmsRequest } from "./request";
import { ids, object, rows, text } from "./studio-model";

type Change = (value: unknown) => void;

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return <section className="cms-studio-section"><h2>{title}</h2>{hint ? <p className="cms-note">{hint}</p> : null}{children}</section>;
}

function Text({ label, value, onChange, disabled, multiline = false, limit, hint, type = "text" }: {
  label: string; value: unknown; onChange: Change; disabled: boolean; multiline?: boolean; limit?: number; hint?: string; type?: string;
}) {
  return <Field label={label} hint={hint}>{multiline
    ? <textarea rows={label === "Credits" ? 5 : 3} value={text(value)} maxLength={limit} disabled={disabled} onChange={event => onChange(event.target.value)} />
    : <input type={type} value={text(value)} maxLength={limit} disabled={disabled} onChange={event => onChange(event.target.value)} />}</Field>;
}

function Colour({ label, value, fallback = "#000000", onChange, disabled }: { label: string; value: unknown; fallback?: string; onChange: Change; disabled: boolean }) {
  const id = useId();
  const colour = text(value) || fallback;
  return <div className="cms-studio-colour"><Field label={label}>
    <input value={colour} maxLength={7} disabled={disabled} onChange={event => onChange(event.target.value)} aria-describedby={`${id}-hint`} />
  </Field><input type="color" aria-label={`${label} picker`} disabled={disabled} value={validHexColour(colour) ? colour : "#000000"} onChange={event => onChange(event.target.value)} />
    <small className="cms-note" id={`${id}-hint`}>Six-digit hex colour.</small></div>;
}

function Palette({ value, onChange, disabled }: { value: unknown; onChange: Change; disabled: boolean }) {
  const palette = object(value);
  return <Section title="Page palette" hint="Inherit the section palette or choose custom colours. Publish separately to change the live page.">
    <Field label="Palette">{binding => <Select {...binding} value={text(palette.mode) || "inherit"} disabled={disabled} onChange={event => onChange({ ...palette, mode: event.target.value })}>
      <option value="inherit">Section palette</option><option value="custom">Custom palette</option>
    </Select>}</Field>
    {palette.mode === "custom" ? <div className="cms-studio-fields">{[["background", "Background"], ["colourA", "Atmosphere colour A"], ["colourB", "Atmosphere colour B"], ["accent", "Accent"]].map(([key, label]) =>
      <Colour key={key} label={label} value={palette[key]} onChange={next => onChange({ ...palette, [key]: next })} disabled={disabled} />)}</div> : null}
  </Section>;
}

function move<T,>(values: T[], index: number, offset: number) {
  const next = [...values];
  [next[index], next[index + offset]] = [next[index + offset], next[index]];
  return next;
}

function OrderActions({ label, index, length, disabled, onMove, onRemove }: {
  label: string; index: number; length: number; disabled: boolean; onMove: (offset: number) => void; onRemove: () => void;
}) {
  return <div className="cms-actions">
    <Action disabled={disabled || index === 0} onClick={() => onMove(-1)} aria-label={`Move ${label} up`}>Move up</Action>
    <Action disabled={disabled || index === length - 1} onClick={() => onMove(1)} aria-label={`Move ${label} down`}>Move down</Action>
    <Action disabled={disabled} onClick={onRemove} aria-label={`Remove ${label}`}>Remove</Action>
  </div>;
}

function PrivateThumbnail({ id, label }: { id: string; label: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <span className="cms-note">Preview unavailable</span> : <img src={`/blog/media/${encodeURIComponent(id)}`} alt={label} loading="lazy" onError={() => setFailed(true)} />;
}

function MediaField({ label, value, kind, multiple = false, onChange, disabled, hint }: {
  label: string; value: unknown; kind: "image" | "video" | "audio"; multiple?: boolean; onChange: Change; disabled: boolean; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = multiple ? ids(value) : text(value) ? [text(value)] : [];
  function select(id: string) {
    if (disabled) return;
    onChange(multiple ? [...new Set([...selected, id])] : id);
    setOpen(false);
  }
  return <fieldset className="cms-studio-picker"><legend>{label}</legend>{hint ? <p className="cms-note">{hint}</p> : null}
    {selected.length ? <ol className="cms-studio-selections">{selected.map((id, index) => <li key={`${id}-${index}`}>
      {kind === "image" ? <div className="cms-studio-thumb"><PrivateThumbnail key={id} id={id} label={`${label} ${index + 1}`} /></div> : null}
      <a href={`/cms/collections/media/${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer">{kind === "image" ? "Image" : kind === "video" ? "Film" : "Audio"} {multiple ? index + 1 : ""}<span className="cms-note"> · {id}</span></a>
      {multiple ? <OrderActions label={`${label} ${index + 1}`} index={index} length={selected.length} disabled={disabled}
        onMove={offset => onChange(move(selected, index, offset))} onRemove={() => onChange(selected.filter((_, row) => row !== index))} />
        : <Action disabled={disabled} onClick={() => onChange(null)}>Clear {label.toLowerCase()}</Action>}
    </li>)}</ol> : <p className="cms-note">None selected.</p>}
    {!disabled ? <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{multiple ? "Add" : selected.length ? "Replace" : "Choose"} {label.toLowerCase()}</summary>
      {open ? <MediaLibrary kind={kind} onSelect={select} /> : null}
    </details> : null}
  </fieldset>;
}

function SharedFilmField({ id, disabled, onChange }: { id: string; disabled: boolean; onChange: Change }) {
  const [open, setOpen] = useState(false);
  return <fieldset className="cms-studio-picker"><legend>Shared film</legend>
    {id ? <>
      <SharedMedia key={id} media={{ id, kind: "video", label: "Shared film", private: true }} />
      <Action disabled={disabled} onClick={() => onChange(null)}>Clear shared film</Action>
    </> : <p className="cms-note">None selected.</p>}
    {!disabled ? <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{id ? "Replace shared film" : "Choose a shared film"}</summary>
      {open ? <SharedMediaLibrary kind="video" onSelect={item => { onChange(item.id); setOpen(false); }} /> : null}
    </details> : null}
  </fieldset>;
}

type Photograph = { id: string; title: string; url: string };

function usePublishedPhotographs(hasSelections: boolean) {
  const [photos, setPhotos] = useState<Map<string, Photograph> | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(hasSelections ? 1 : 0);
  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    void cmsRequest("/api/cms/photographs", { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setPhotos(new Map((data.docs as Photograph[]).map(photo => [photo.id, photo])));
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Photographs could not be loaded."); });
    return () => controller.abort();
  }, [attempt]);
  return { photos, error, load: () => setAttempt(value => value || 1), retry: () => { setError(""); setAttempt(value => value + 1); } };
}

type Catalogue = ReturnType<typeof usePublishedPhotographs>;

function PhotographChoices({ catalogue, onSelect, disabled }: { catalogue: Catalogue; onSelect: (id: string) => void; disabled: boolean }) {
  const { photos, error, retry } = catalogue;
  const [search, setSearch] = useState("");
  if (error) return <><Notice error>{error}</Notice><Action onClick={retry}>Retry photographs</Action></>;
  if (!photos) return <Notice>Loading published photographs…</Notice>;
  const matches = [...photos.values()].filter(photo => `${photo.title} ${photo.id}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="cms-studio-photo-choices"><Field label="Find a photograph"><input type="search" value={search} onChange={event => setSearch(event.target.value)} /></Field>
    {!matches.length ? <p>No matching published photographs.</p> : <ImageGallery label="Published photographs">{matches.map(photo => <div key={photo.id} {...galleryItem()}>
      <button className="cms-thumbnail" type="button" disabled={disabled} aria-label={`Choose ${photo.title || "photograph"}`} onClick={() => onSelect(photo.id)}>
        <img src={imageURL({ src: photo.url }, 384)} alt={photo.title} loading="lazy" />
      </button><span className="cms-gallery-caption">{photo.title || photo.id}</span>
    </div>)}</ImageGallery>}
  </div>;
}

function PhotographField({ catalogue, label, value, onChange, disabled, multiple = false }: { catalogue: Catalogue; label: string; value: unknown; onChange: Change; disabled: boolean; multiple?: boolean }) {
  const [open, setOpen] = useState(false);
  const selected = multiple ? rows(value).map(row => text(row.photographId)) : text(value) ? [text(value)] : [];
  const apply = (values: string[]) => onChange(multiple ? values.map(photographId => ({ photographId })) : values[0] || null);
  const list = <ol className="cms-studio-selections">{selected.map((id, index) => {
      const photo = catalogue.photos?.get(id);
      return <li key={`${id}-${index}`}>
        {photo ? <div className="cms-studio-thumb"><img src={imageURL({ src: photo.url }, 384)} alt="" loading="lazy" /></div> : null}
        <span title={id}>{multiple ? `${index + 1}. ` : ""}{photo?.title || id}</span>
        {multiple ? <OrderActions label={`${label} ${index + 1}`} index={index} length={selected.length} disabled={disabled}
          onMove={offset => apply(move(selected, index, offset))} onRemove={() => apply(selected.filter((_, row) => row !== index))} />
          : <Action disabled={disabled} onClick={() => apply([])}>Clear photograph</Action>}
      </li>;
    })}</ol>;
  return <fieldset className="cms-studio-picker"><legend>{label}</legend>
    {!selected.length ? <p className="cms-note">None selected.</p> : multiple ?
      <details><summary>{disabled ? "View" : "Arrange"} {label.toLowerCase()} ({selected.length})</summary>{list}</details> : list}
    {!disabled ? <details open={open} onToggle={event => {
      setOpen(event.currentTarget.open);
      if (event.currentTarget.open) catalogue.load();
    }}><summary>{multiple ? "Add a photograph" : "Choose a photograph"}</summary>
      {open ? <PhotographChoices catalogue={catalogue} disabled={disabled} onSelect={id => { apply(multiple ? [...new Set([...selected, id])] : [id]); setOpen(false); }} /> : null}
    </details> : null}
  </fieldset>;
}

function VideoChoices({ onSelect, disabled }: { onSelect: (id: string) => void; disabled: boolean }) {
  const [videos, setVideos] = useState<Doc[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void cmsRequest("/api/cms/documents/videos?live=1", { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setVideos((data.docs as Doc[]).filter(doc => doc.isLive));
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Videos could not be loaded."); });
    return () => controller.abort();
  }, [attempt]);
  return error ? <><Notice error>{error}</Notice><Action onClick={() => { setError(""); setAttempt(value => value + 1); }}>Retry videos</Action></>
    : !videos ? <Notice>Loading published videos…</Notice> : <Field label="Published video" hint={!videos.length ? "Publish a video first." : undefined}>{binding => <Select {...binding} disabled={disabled} value="" onChange={event => { if (event.target.value) onSelect(event.target.value); }}>
      <option value="">Choose a video</option>{videos.map(video => <option key={text(video.id)} value={text(video.id)}>{text(video.title) || "Untitled"}</option>)}
    </Select>}</Field>;
}

function VideoField({ label, value, onChange, disabled, multiple = false }: { label: string; value: unknown; onChange: Change; disabled: boolean; multiple?: boolean }) {
  const [open, setOpen] = useState(false);
  const selected = multiple ? rows(value).map(row => text(row.video)) : text(value) ? [text(value)] : [];
  const apply = (values: string[]) => onChange(multiple ? values.map(video => ({ video })) : values[0] || null);
  return <fieldset className="cms-studio-picker"><legend>{label}</legend>
    <ol className="cms-studio-selections">{selected.map((id, index) => <li key={`${id}-${index}`}><a href={`/cms/collections/videos/${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer">Video {index + 1} <span className="cms-note">{id}</span></a>
      {multiple ? <OrderActions label={`video ${index + 1}`} index={index} length={selected.length} disabled={disabled}
        onMove={offset => apply(move(selected, index, offset))} onRemove={() => apply(selected.filter((_, row) => row !== index))} />
        : <Action disabled={disabled} onClick={() => apply([])}>Clear featured video</Action>}</li>)}</ol>
    {!selected.length ? <p className="cms-note">None selected.</p> : null}
    {!disabled ? <details open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>{multiple ? "Add a published video" : "Choose a published video"}</summary>
      {open ? <VideoChoices disabled={disabled} onSelect={id => { apply(multiple ? [...new Set([...selected, id])] : [id]); setOpen(false); }} /> : null}
    </details> : null}
  </fieldset>;
}

function SiteSettingsFields({ doc, onChange, disabled }: { doc: Doc; onChange: (next: Doc) => void; disabled: boolean }) {
  const newsletterNote = useId();
  const home = object(doc.homepage), palette = object(home.palette), videoPage = object(doc.videoPage);
  const set = (key: string, value: unknown) => onChange({ ...doc, [key]: value });
  const homeSet = (key: string, value: unknown) => set("homepage", { ...home, [key]: value });
  const videoSet = (key: string, value: unknown) => set("videoPage", { ...videoPage, [key]: value });
  const links = rows(doc.socialLinks);
  const catalogue = usePublishedPhotographs(Boolean(doc.featuredPhotoId || rows(doc.colourPhotoIds).length ||
    rows(doc.monochromePhotoIds).length || HOME_SECTIONS.some(({ key }) => object(home[key]).source === "photograph")));
  return <>
    <Section title="Homepage gallery" hint="The featured photograph opens the gallery. Publish Site settings to make your choices visible.">
      <PhotographField catalogue={catalogue} label="Featured photograph" value={doc.featuredPhotoId} disabled={disabled} onChange={next => set("featuredPhotoId", next)} />
      <p className="cms-note">Arrange each collection in viewing order. Photographs in both lists or neither appear only in All frames.</p>
      <PhotographField catalogue={catalogue} label="Colour photographs" value={doc.colourPhotoIds} multiple disabled={disabled} onChange={next => set("colourPhotoIds", next)} />
      <PhotographField catalogue={catalogue} label="Monochrome photographs" value={doc.monochromePhotoIds} multiple disabled={disabled} onChange={next => set("monochromePhotoIds", next)} />
    </Section>
    <Section title="Index previews" hint="The Index uses published images from each section by default. Choose an override here. A published photograph selected for Photography also opens the gallery when no featured photograph is set.">
      {HOME_SECTIONS.map(({ key, label }) => {
        const choice = object(home[key]);
        return <fieldset className="cms-studio-group" key={key}><legend>{label}</legend>
          <Field label={`${label} image source`}>{binding => <Select {...binding} disabled={disabled} value={text(choice.source) || "none"} onChange={event => homeSet(key, { ...choice, source: event.target.value })}>
            <option value="none">Section default</option><option value="photograph">Published photograph</option><option value="media">Media library</option>
          </Select>}</Field>
          {choice.source === "photograph" ? <PhotographField catalogue={catalogue} label={`${label} photograph`} value={choice.photographId} disabled={disabled} onChange={next => homeSet(key, { ...choice, photographId: next })} />
            : choice.source === "media" ? <MediaField label={`${label} section image`} kind="image" value={choice.image} disabled={disabled} onChange={next => homeSet(key, { ...choice, image: next })} /> : null}
        </fieldset>;
      })}
    </Section>
    <Section title="Films programme" hint="The featured video appears first, followed by the videos in your chosen order, then any other published videos.">
      <Text label="Video page heading" value={videoPage.heading} disabled={disabled} limit={200} onChange={next => videoSet("heading", next)} />
      <Text label="Video page introduction" value={videoPage.intro} disabled={disabled} multiline limit={5000} onChange={next => videoSet("intro", next)} />
      <VideoField label="Featured video" value={videoPage.featuredVideo} disabled={disabled} onChange={next => videoSet("featuredVideo", next)} />
      <VideoField label="Video display order" value={videoPage.orderedVideos} multiple disabled={disabled} onChange={next => videoSet("orderedVideos", next)} />
    </Section>
    <Section title="About and contact">
      <Text label="Introduction" value={doc.intro} disabled={disabled} multiline limit={5000} hint="Shown when the homepage has no photographs." onChange={next => set("intro", next)} />
      <Text label="Contact email" value={doc.contactEmail} type="email" disabled={disabled} limit={320} hint="Enter the address without mailto: or leave it blank to hide the email link." onChange={next => set("contactEmail", next)} />
      <fieldset className="cms-studio-group"><legend>Social links</legend>{links.map((link, index) => <div className="cms-studio-array-row" key={text(link.id) || index}>
        <Text label={`Link ${index + 1} label`} value={link.label} disabled={disabled} limit={100} onChange={next => set("socialLinks", links.map((row, i) => i === index ? { ...row, label: next } : row))} />
        <Text label={`Link ${index + 1} URL`} value={link.url} disabled={disabled} limit={2048} hint="Use https:// or mailto:." onChange={next => set("socialLinks", links.map((row, i) => i === index ? { ...row, url: next } : row))} />
        <OrderActions label={`social link ${index + 1}`} index={index} length={links.length} disabled={disabled}
          onMove={offset => set("socialLinks", move(links, index, offset))} onRemove={() => set("socialLinks", links.filter((_, i) => i !== index))} />
      </div>)}<Action disabled={disabled || links.length >= 50} onClick={() => set("socialLinks", [...links, { label: "", url: "" }])}>Add social link</Action></fieldset>
    </Section>
    <Section title="Sound and newsletter">
      <MediaField label="Ambient audio" kind="audio" value={doc.ambientAudio} disabled={disabled} onChange={next => set("ambientAudio", next)} />
      <fieldset className="cms-studio-newsletter"><legend>Newsletter</legend>
        <Checkbox label="Enable the newsletter on the site" aria-describedby={newsletterNote} disabled={disabled} checked={doc.newsletterEnabled === true} onChange={event => set("newsletterEnabled", event.target.checked)} />
      </fieldset>
      <p className="cms-note" id={newsletterNote}>This setting does not enable sending or bypass the newsletter’s separate release gates.</p>
    </Section>
    <details>
      <summary>Previous homepage colours</summary>
      <p className="cms-note">These saved colours do not affect the photographic gallery.</p>
      <div className="cms-studio-fields">{Object.entries(DEFAULT_HOME_PALETTE).map(([key, fallback]) =>
        <Colour key={key} label={key === "fluidA" ? "Fluid colour A" : key === "fluidB" ? "Fluid colour B" : "Background / filler"}
          value={palette[key]} fallback={fallback} disabled={disabled} onChange={next => homeSet("palette", { ...DEFAULT_HOME_PALETTE, ...palette, [key]: next })} />)}</div>
    </details>
  </>;
}

export function DocumentFields({ kind, doc, onChange, disabled, expansion, recordKey, sharedMedia = false }: {
  kind: Kind; doc: Doc; onChange: (next: Doc) => void; disabled: boolean; expansion: boolean; recordKey: string; sharedMedia?: boolean;
}) {
  if (kind === "site-settings") return <SiteSettingsFields doc={doc} onChange={onChange} disabled={disabled} />;
  const set = (key: string, value: unknown) => onChange({ ...doc, [key]: value });
  const project = kind !== "posts";
  const source = text(doc.videoSource) || (doc.film ? "upload" : "none");
  const sharedFilm = sharedMedia ? <SharedFilmField id={text(doc.sharedFilm)} disabled={disabled} onChange={next => set("sharedFilm", next)} /> : null;
  return <>
    <Section title={project ? "Project details" : "Post details"}>
      <Text label="Title" value={doc.title} disabled={disabled} limit={200} onChange={next => set("title", next)} />
      <Text label="URL slug" value={doc.slug} disabled={disabled || Boolean(doc.firstPublishedAt)} limit={100}
        hint={doc.firstPublishedAt ? "Fixed after first publication." : "Lowercase letters, numbers and hyphens. Generated for drafts when blank."} onChange={next => set("slug", next)} />
      <Text label="Excerpt" value={doc.excerpt} disabled={disabled} multiline limit={500} onChange={next => set("excerpt", next)} />
      {project ? <><Text label="Year" value={doc.year} disabled={disabled} limit={20} onChange={next => set("year", next)} />
        <MediaField label="Project cover" value={doc.cover} kind="image" disabled={disabled} onChange={next => set("cover", next)} hint="Keep the list cover separate from the project gallery. Add alt text in Media." /></> : null}
    </Section>
    {kind === "videos" ? <Section title="Primary video">
      <Field label="Video source">{binding => <Select {...binding} value={text(doc.videoSource)} disabled={disabled} onChange={event => set("videoSource", event.target.value || null)}>
        <option value="">Automatic (uploaded film if selected)</option><option value="upload">Uploaded film</option>
        {sharedMedia || source === "shared" ? <option value="shared" disabled={!sharedMedia}>Shared film</option> : null}
        <option value="youtube">YouTube</option><option value="none">None</option>
      </Select>}</Field>
      <p className="cms-note">Switching sources keeps the original selection.</p>
      {source === "youtube" ? <Text label="YouTube URL or video ID" value={doc.youtubeUrl} disabled={disabled} limit={2048} onChange={next => set("youtubeUrl", next)} />
        : source === "shared" ? sharedFilm ?? <Notice>Shared media is disabled.</Notice>
          : source === "upload" || !doc.videoSource ? <MediaField label="Primary film" kind="video" value={doc.film} disabled={disabled} onChange={next => set("film", next)} />
          : <Notice>No primary player. Only text and images will appear.</Notice>}
    </Section> : kind === "fashion-projects" ? <Section title="Film" hint={sharedMedia ? "A selected shared film appears in place of the native film. The native selection is kept." : undefined}>
      <MediaField label="Film" kind="video" value={doc.film} disabled={disabled} onChange={next => set("film", next)} />
      {sharedFilm}
    </Section> : null}
    <Section title={project ? "Project story" : "Writing"}>
      <RichEditor key={recordKey} value={doc.body} disabled={disabled} sharedMedia={sharedMedia} onChange={(next: unknown) => set("body", next)} />
    </Section>
    {project ? <>
      <Section title="Images" hint="Use the controls to arrange reading and playback order. Originals remain in Media when removed from a project.">
        <MediaField label="Gallery" kind="image" multiple value={doc.gallery} disabled={disabled} onChange={next => set("gallery", next)} />
        <MediaField label="Turntable frames" kind="image" multiple value={doc.turntableFrames} disabled={disabled} onChange={next => set("turntableFrames", next)} />
      </Section>
      <Section title="Credits"><Text label="Credits" value={doc.credits} multiline limit={5000} disabled={disabled} onChange={next => set("credits", next)} /></Section>
    </> : null}
    {kind === "fashion-projects" || kind === "posts" && expansion ? <Palette value={doc.palette} disabled={disabled} onChange={next => set("palette", next)} /> : null}
  </>;
}
