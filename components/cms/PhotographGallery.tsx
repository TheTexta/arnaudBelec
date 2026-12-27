"use client";

import { useEffect, useState } from "react";
import { galleryLink, imageURL } from "@/lib/gallery/model";
import { Action, Field, ImageGallery, Notice, galleryItem } from "@/lib/shared-cms/react";
import { PreviewImage } from "./PreviewImage";
import { cmsRequest } from "./request";

type Photograph = { id: string; title: string; url: string };

export function usePublishedPhotographs(loadInitially: boolean) {
  const [photos, setPhotos] = useState<Map<string, Photograph> | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(loadInitially ? 1 : 0);
  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    void cmsRequest("/api/cms/photographs", { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setPhotos(new Map((data.docs as Photograph[]).map(photo => [photo.id, photo])));
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Photographs could not be loaded."); });
    return () => controller.abort();
  }, [attempt]);
  return { photos, error, load: () => setAttempt(value => value || 1), refresh: () => { setError(""); setAttempt(value => value + 1); } };
}

export type Catalogue = ReturnType<typeof usePublishedPhotographs>;

export function PhotographGallery({ catalogue, onSelect }: { catalogue: Catalogue; onSelect?: (id: string) => void }) {
  const { photos, error, refresh } = catalogue;
  const [search, setSearch] = useState("");
  if (error) return <><Notice error>{error}</Notice><Action onClick={refresh}>Retry photographs</Action></>;
  if (!photos) return <Notice>Loading published photographs…</Notice>;
  if (!photos.size) return <Notice>No published photographs yet.</Notice>;
  const query = search.trim().toLowerCase();
  const matches = [...photos.values()].filter(photo => `${photo.title} ${photo.id}`.toLowerCase().includes(query));
  return <div className="cms-studio-photo-choices">
    <Field label="Find a photograph"><input type="search" value={search} onChange={event => setSearch(event.target.value)} /></Field>
    {!matches.length ? <p>No matching published photographs.</p> : <ImageGallery label="Published photographs">{matches.map(photo => {
      const title = photo.title || photo.id;
      const preview = <PreviewImage src={imageURL({ src: photo.url }, 384)} alt={title} />;
      return <div key={photo.id} {...galleryItem()}>
        {onSelect
          ? <button className="cms-thumbnail" type="button" aria-label={`Choose ${title}`} onClick={() => onSelect(photo.id)}>{preview}</button>
          : <a className="cms-thumbnail" href={galleryLink({ id: photo.id, mode: "all" })} target="_blank" rel="noopener noreferrer" aria-label={`View ${title} in a new tab`}>{preview}</a>}
        <span className="cms-gallery-caption" title={title}>{title}</span>
      </div>;
    })}</ImageGallery>}
  </div>;
}
