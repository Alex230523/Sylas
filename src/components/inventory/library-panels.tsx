"use client";

import { useState } from "react";
import { BOOK_GENRE_IDS, BOOK_GENRES } from "@/domains/inventory/library-format";
import { submitHandler } from "../forms";
import { Panel } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Panneaux de la bibliothèque (lot 12, ADR 0039) : les genres proposés à
 * valider, la proposition de rangement par genre, et le rangement d'un livre
 * (ou, lot 12B, d'un objet) « à ranger » sur une étagère choisie.
 */
type Proposal = { id: string; title: string; authors: string[]; proposal: string; source: "openlibrary" | "claude" };

const genreLabel = (g: string) => BOOK_GENRES[g as keyof typeof BOOK_GENRES] ?? g;

/**
 * Genres proposés : chaque liste est préremplie ; « Valider » enregistre tout
 * ce qui est affiché. Le bloc reste en place (avec sa confirmation) quand la
 * dernière proposition vient d'être validée : sans ça, le rafraîchissement le
 * retirait avant qu'Alex ait lu « genre(s) validé(s) ».
 */
export function GenreProposals({ proposals }: { proposals: Proposal[] }) {
  const { busy, error, notice, run } = useAction();
  const shown = proposals.slice(0, 60);
  if (!proposals.length && !notice && !error) return null;
  return (
    <Panel id="genres" title="Genres proposés" aside={<b>{proposals.length}</b>} span={12}>
      <p className="tiny muted">
        D&apos;après Open Library, ou proposés par Claude (titre et auteur seulement). Corrige si besoin, puis valide.
      </p>
      {proposals.length ? (
        <GenreForm shown={shown} total={proposals.length} busy={busy} error={error} notice={notice} run={run} />
      ) : (
        <Feedback error={error} notice={notice} />
      )}
    </Panel>
  );
}

function GenreForm({
  shown,
  total,
  busy,
  error,
  notice,
  run,
}: {
  shown: Proposal[];
  total: number;
  busy: boolean;
  error: string;
  notice: string;
  run: ReturnType<typeof useAction>["run"];
}) {
  return (
    <form
      className="stack"
      style={{ gap: 8 }}
      onSubmit={submitHandler(async (data) => {
        const books = shown.map((p) => ({ id: p.id, genre: String(data.get(`genre-${p.id}`) ?? p.proposal) }));
        await run(() => api("/api/inventaire/livres/genres", { body: { books } }), `${books.length} genre(s) validé(s).`);
      })}
    >
      <Feedback error={error} notice={notice} />
      <ul className="list" style={{ gap: 6 }}>
        {shown.map((p) => (
          <li key={p.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <span style={{ minWidth: 0 }}>
              {p.title}
              <span className="tiny muted">
                {" "}
                · {p.authors[0] ?? "auteur inconnu"} · {p.source === "openlibrary" ? "d'après Open Library" : "proposé par Claude"}
              </span>
            </span>
            <select className="select" name={`genre-${p.id}`} defaultValue={p.proposal} aria-label={`Genre de ${p.title}`}>
              {BOOK_GENRE_IDS.map((g) => (
                <option key={g} value={g}>
                  {BOOK_GENRES[g]}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <div className="cluster">
        <button type="submit" className="btn small primary" disabled={busy}>
          Valider {shown.length > 1 ? `les ${shown.length} genres` : "ce genre"}
        </button>
        {total > shown.length && <span className="tiny muted">Les suivants s&apos;afficheront ensuite.</span>}
      </div>
    </form>
  );
}

type Preview = {
  placed: number;
  labels: number;
  withoutGenre: number;
  shelves: { id: string; partId: string; name: string; genre: string | null; titles: string[] }[];
  unplaced: { title: string; reason: "no_room" | "too_tall" }[];
};

/** « Proposer un rangement » : un aperçu d'abord, rien ne bouge avant « Appliquer ». */
export function ShelvingProposal({ site, furniture }: { site: "home" | "homestead"; furniture: Record<string, string> }) {
  const { busy, error, notice, run } = useAction();
  const [keepPlaced, setKeepPlaced] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Feedback error={error} notice={notice} />
      <label className="cluster" style={{ gap: 6 }}>
        <input type="checkbox" checked={keepPlaced} onChange={(e) => setKeepPlaced(e.target.checked)} />
        <span>Ne pas bouger les livres déjà rangés</span>
      </label>
      <div className="cluster" style={{ gap: 6 }}>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            run(async () => setPreview(await api<Preview>("/api/inventaire/rangement/proposition", { body: { site, keepPlaced } })))
          }
        >
          Proposer un rangement
        </button>
        {preview && preview.placed > 0 && (
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={async () => {
              if (
                await run(
                  () => api("/api/inventaire/rangement/appliquer", { body: { site, keepPlaced } }),
                  `Rangement appliqué : ${preview.placed} livre(s) posé(s).`,
                )
              )
                setPreview(null);
            }}
          >
            Appliquer ce rangement
          </button>
        )}
      </div>
      {preview && (
        <div className="stack" style={{ gap: 6 }} role="region" aria-label="Aperçu du rangement">
          <p className="tiny">
            {preview.placed} livre(s) à poser, {preview.labels} étagère(s) qui reçoivent un genre
            {preview.withoutGenre ? `, ${preview.withoutGenre} livre(s) sans genre rangés à la fin` : ""}.
          </p>
          <ul className="list" style={{ gap: 6 }}>
            {preview.shelves.map((s) => (
              <li key={s.id} className="stack" style={{ gap: 2 }}>
                <span>
                  <b>{furniture[s.partId] ?? "Meuble"}</b> · {s.name}
                  {s.genre ? ` · ${genreLabel(s.genre)}` : " · sans genre"}
                </span>
                <span className="tiny muted">
                  {s.titles.slice(0, 6).join(" · ")}
                  {s.titles.length > 6 ? ` · et ${s.titles.length - 6} autre(s)` : ""}
                </span>
              </li>
            ))}
          </ul>
          {preview.unplaced.length > 0 && (
            <p className="tiny" data-tone="warning">
              Sans place : {preview.unplaced.length} livre(s) (
              {preview.unplaced
                .slice(0, 5)
                .map((u) => `${u.title} — ${u.reason === "too_tall" ? "trop haut" : "plus de place"}`)
                .join(" ; ")}
              ). Ajoute une étagère ou un meuble.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Ranger un livre ou un objet « à ranger » : choisir l'étagère, il se pose au bout. */
export function PlaceItem({ itemId, title, targets }: { itemId: string; title: string; targets: { id: string; label: string }[] }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      style={{ gap: 6 }}
      onSubmit={submitHandler(async (data) => {
        await run(() => api("/api/inventaire/rangement", { body: { itemId, shelfId: String(data.get("shelfId")) } }), "Rangé.");
      })}
    >
      <select className="select" name="shelfId" aria-label={`Étagère pour ${title}`} required defaultValue="">
        <option value="" disabled>
          Choisir une étagère…
        </option>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
      <button type="submit" className="btn small" disabled={busy}>
        Ranger<span className="sr"> : {title}</span>
      </button>
      {error && (
        <span role="alert" className="tiny" data-tone="critical">
          {error}
        </span>
      )}
    </form>
  );
}
