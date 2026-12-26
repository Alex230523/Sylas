"use client";

import { useEffect, useState } from "react";
import { Dialog } from "../dialog";
import { api } from "../use-api";
import type { MediaFile } from "@/domains/messages/medias";
import type { VoiceState } from "@/domains/messages/transcripts";
import { GALLERY_TABS, type GalleryTab } from "@/domains/messages/media-format";
import { MediaPiece, type Media } from "./media-piece";
import styles from "./media.module.css";

/**
 * La galerie d'une conversation (V7 MSG9, étape 12A) : ce que les messages décrivent, sans rien télécharger. Un fichier
 * ne vient qu'à la demande ; « Voir dans la conversation » ramène au message.
 */
type Item = {
  key: string;
  entryId: string;
  index: number;
  author: string | null;
  outgoing: boolean;
  sentAt: string;
  media: Media | null;
  url: string | null;
  file: MediaFile | null;
  voice: VoiceState | null;
};
type Page = { items: Item[]; authors: string[]; next: { sortKey: string; id: string } | null; scannedTo: string | null };

const LABELS: Record<GalleryTab, string> = { photos: "Photos", videos: "Vidéos", documents: "Documents", liens: "Liens", vocaux: "Vocaux" };
const EMPTY: Record<GalleryTab, string> = {
  photos: "Aucune photo",
  videos: "Aucune vidéo",
  documents: "Aucun document",
  liens: "Aucun lien",
  vocaux: "Aucun vocal",
};
const when = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});
const dayOnly = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Brussels" });

export function MediaGallery({
  threadId,
  title,
  platform,
  available,
  knownAuthors,
  onReveal,
  onClose,
}: {
  threadId: string;
  title: string;
  platform: string;
  available: boolean;
  knownAuthors: string[];
  onReveal: (entryId: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<GalleryTab>("photos");
  const [filters, setFilters] = useState({ q: "", auteur: "tous", du: "", au: "" });
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const path = (after: Page["next"]) => {
    const p = new URLSearchParams({ onglet: tab });
    if (filters.q.trim()) p.set("q", filters.q.trim());
    // « Vous » se demande par un auteur vide : un contact peut s'appeler « Vous ».
    if (filters.auteur !== "tous") p.set("auteur", filters.auteur === "moi" ? "" : filters.auteur.slice(1));
    if (filters.du) p.set("du", filters.du);
    if (filters.au) p.set("au", filters.au);
    if (after) p.set("avant", `${after.sortKey}:${after.id}`);
    return `/api/messages/fils/${threadId}/galerie?${p}`;
  };
  const first = path(null);
  useEffect(() => {
    let live = true;
    // Un court délai : une frappe dans la recherche ne lance pas une lecture par lettre.
    const timer = window.setTimeout(() => {
      api<Page>(first).then(
        (p) => live && (setPage(p), setError("")),
        (e: Error) => live && setError(e.message || "La galerie n'a pas pu être lue."),
      );
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [first]);

  const change = (patch: Partial<typeof filters>) => {
    setPage(null);
    setFilters((f) => ({ ...f, ...patch }));
  };
  const older = async () => {
    if (!page?.next) return;
    setLoading(true);
    try {
      const more = await api<Page>(path(page.next));
      setPage({ ...more, items: [...page.items, ...more.items], authors: [...new Set([...page.authors, ...more.authors])] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const authors = [...new Set([...knownAuthors, ...(page?.authors ?? [])])].sort((a, b) => a.localeCompare(b, "fr"));
  const filtered = Boolean(filters.q.trim() || filters.auteur !== "tous" || filters.du || filters.au);

  return (
    <Dialog open onClose={onClose} title="Galerie" subtitle={title}>
      <div className="thread-infos">
        <div role="tablist" aria-label="Galerie de la conversation" className={`tabs ${styles.tabs}`}>
          {GALLERY_TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`galerie-${t}`}
              aria-selected={tab === t}
              aria-controls="galerie-panneau"
              onClick={() => {
                if (t === tab) return;
                setPage(null);
                setTab(t);
              }}
            >
              {LABELS[t]}
            </button>
          ))}
        </div>
        <div className={styles.filters} role="search" aria-label="Filtrer la galerie">
          <label className="field">
            <span>Chercher</span>
            <input
              className="input"
              type="search"
              value={filters.q}
              placeholder={tab === "liens" ? "Adresse ou texte" : "Nom ou texte"}
              onChange={(e) => change({ q: e.target.value })}
            />
          </label>
          <label className="field">
            <span>De</span>
            <select className="select" value={filters.auteur} onChange={(e) => change({ auteur: e.target.value })}>
              <option value="tous">Tout le monde</option>
              <option value="moi">Vous</option>
              {authors.map((a) => (
                <option key={a} value={`:${a}`}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Depuis le</span>
            <input className="input" type="date" value={filters.du} onChange={(e) => change({ du: e.target.value })} />
          </label>
          <label className="field">
            <span>Jusqu&apos;au</span>
            <input className="input" type="date" value={filters.au} onChange={(e) => change({ au: e.target.value })} />
          </label>
        </div>
        <div role="tabpanel" id="galerie-panneau" aria-labelledby={`galerie-${tab}`} className="thread-infos-panel" tabIndex={0}>
          {error ? (
            <p role="alert">{error}</p>
          ) : !page ? (
            <p role="status">Lecture…</p>
          ) : (
            <>
              {page.items.length === 0 && (
                <p className="muted" role="status">
                  {EMPTY[tab]}
                  {filtered ? " avec ces filtres" : " dans cette conversation"}
                  {page.next && page.scannedTo ? `, jusqu'au ${dayOnly.format(new Date(page.scannedTo))}` : ""}.
                </p>
              )}
              <ul className={tab === "photos" || tab === "videos" ? styles.grid : styles.rows}>
                {page.items.map((i) => {
                  const who = i.outgoing ? "Vous" : (i.author ?? title);
                  const at = when.format(new Date(i.sentAt));
                  return (
                    <li key={i.key} className={styles.item}>
                      {i.media && (
                        <MediaPiece
                          entryId={i.entryId}
                          index={i.index}
                          media={i.media}
                          file={i.file}
                          voice={i.voice}
                          platform={platform}
                          about={`de ${who}, ${at}`}
                          available={available}
                        />
                      )}
                      {i.url && (
                        <a href={i.url} target="_blank" rel="noopener noreferrer nofollow" className={styles.link}>
                          {i.url}
                        </a>
                      )}
                      <p className="tiny soft">
                        {who} · {at}
                      </p>
                      <button type="button" className={styles.reveal} onClick={() => onReveal(i.entryId)}>
                        Voir dans la conversation
                        <span className="sr">
                          {" "}
                          : message de {who}, {at}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {page.next && (
                <button type="button" className="btn small" disabled={loading} onClick={() => void older()}>
                  {loading ? "Lecture…" : "Regarder plus loin"}
                </button>
              )}
            </>
          )}
        </div>
        <p className="tiny soft">
          {available
            ? "Un fichier ne vient dans SYLAS que si tu le demandes ; il y reste sept jours, chiffré, puis s'efface."
            : `${platform} ne donne pas ses fichiers à SYLAS : seuls leurs noms et les liens sont ici.`}{" "}
          Les lieux et les fiches de contact partagés ne sont pas distingués par la relève.
        </p>
      </div>
    </Dialog>
  );
}
