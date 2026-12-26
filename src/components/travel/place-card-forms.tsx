"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useInstantValue } from "../use-instant";

/**
 * Fiche d'une destination (atlas, lot 15) : favori et note d'Alex, visite
 * notée à la main, fusion de deux fiches du même lieu.
 */
const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();

/** Favori (oui ou non) et note de 1 à 5 : ce qu'Alex pense du lieu, rien que SYLAS déduise. */
export function PlaceOpinion({
  id,
  name,
  favorite: savedFavorite,
  rating: savedRating,
}: {
  id: string;
  name: string;
  favorite: boolean;
  rating: number | null;
}) {
  const { busy, error, errorCode, run } = useAction();
  // L'étoile et la note répondent au clic ; le serveur confirme derrière, un échec les remet.
  const [favorite, showFavorite] = useInstantValue(savedFavorite, busy);
  const [rating, showRating] = useInstantValue(savedRating, busy);
  const patch = (body: { favorite?: boolean; rating?: number | null }) => {
    if (body.favorite !== undefined) showFavorite(body.favorite);
    if (body.rating !== undefined) showRating(body.rating);
    void run(() => api(`/api/voyages/lieux/${id}`, { method: "PATCH", body }));
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <button type="button" className="btn small" aria-pressed={favorite} disabled={busy} onClick={() => patch({ favorite: !favorite })}>
          {favorite ? "★ Favori" : "☆ Mettre en favori"}
          <span className="sr"> : {name}</span>
        </button>
        <label className="field">
          <span>Ma note</span>
          <select
            className="select"
            value={rating ?? ""}
            disabled={busy}
            onChange={(event) => patch({ rating: event.target.value ? Number(event.target.value) : null })}
          >
            <option value="">—</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} sur 5
              </option>
            ))}
          </select>
        </label>
      </div>
      <Feedback error={error} notice="" code={errorCode} />
    </div>
  );
}

/** Une visite passée, notée à la main : un jour, ou du premier au dernier jour. */
export function PlaceVisitForm({ id, today }: { id: string; today: string }) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      className="stack"
      aria-label="Ajouter une visite"
      onSubmit={submitHandler(async (data, form) => {
        const body = { from: text(data.get("from")), to: text(data.get("to")) || null };
        if (await run(() => api(`/api/voyages/lieux/${id}/visites`, { body }), "Visite notée.")) form.reset();
      })}
    >
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Jour de la visite</span>
          <input className="input mono" type="date" name="from" required min="1900-01-01" max={today} />
        </label>
        <label className="field">
          <span>Dernier jour (si plusieurs)</span>
          <input className="input mono" type="date" name="to" min="1900-01-01" max={today} />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter la visite
        </button>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        SYLAS garde le premier et le dernier jour connus d&apos;un lieu : cette visite les élargit. Pour un séjour avec ses nuits, ajoute le
        lieu comme étape d&apos;un voyage.
      </p>
      <Feedback error={error} notice={notice} code={errorCode} />
    </form>
  );
}

/** Le geste qui écrit, après l'aperçu : la fiche choisie est absorbée, puis on revient sur la fiche gardée. */
export function MergeButton({ keepId, otherId, otherName }: { keepId: string; otherId: string; otherName: string }) {
  const router = useRouter();
  const { busy, error, errorCode, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            const done = await run(() => api(`/api/voyages/lieux/${keepId}/fusion`, { body: { otherId } }), "", { refresh: false });
            if (done) {
              router.replace(`/voyages/lieux/${keepId}?fusionne=1#resume`);
              router.refresh();
            }
          }}
        >
          Fusionner : absorber « {otherName} »
        </button>
      </div>
      <Feedback error={error} notice="" code={errorCode} />
    </div>
  );
}

/**
 * Choisir la couverture d'un lieu parmi les photos prises ici. Les vignettes passent par la route privée des
 * photos de voyage ; seul l'identifiant de la photo choisie est gardé.
 */
export function PlaceCoverPicker({
  id,
  name,
  photos,
  coverAssetId,
  chosen,
  total,
}: {
  id: string;
  name: string;
  photos: { assetId: string; day: string; favorite: boolean }[];
  coverAssetId: string;
  chosen: boolean;
  total: number;
}) {
  const { busy, error, errorCode, run } = useAction();
  const set = (assetId: string | null) => void run(() => api(`/api/voyages/lieux/${id}/couverture`, { method: "PUT", body: { assetId } }));
  return (
    <details>
      <summary className="tiny">Choisir la couverture</summary>
      <div className="stack" style={{ gap: 8, marginTop: 8 }}>
        <ul
          aria-label={`Photos prises à ${name}`}
          style={{ display: "flex", flexWrap: "wrap", gap: 8, listStyle: "none", padding: 0, margin: 0 }}
        >
          {photos.map((photo, index) => {
            const current = photo.assetId === coverAssetId;
            return (
              <li key={photo.assetId}>
                <button
                  type="button"
                  aria-pressed={current}
                  disabled={busy}
                  onClick={() => set(photo.assetId)}
                  style={{
                    padding: 0,
                    border: current ? "3px solid var(--accent)" : "3px solid transparent",
                    borderRadius: 10,
                    background: "transparent",
                    cursor: "pointer",
                    display: "block",
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- photo d'Immich par une route privée */}
                  <img
                    src={`/api/voyages/photos/${photo.assetId}?taille=vignette`}
                    alt={`Photo ${index + 1}, du ${photo.day.split("-").reverse().join("/")}${photo.favorite ? ", favorite" : ""}${current ? ", couverture actuelle" : ""}`}
                    width={96}
                    height={96}
                    loading="lazy"
                    style={{ width: 96, height: 96, objectFit: "cover", borderRadius: 7, display: "block" }}
                  />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="tiny soft" style={{ margin: 0 }}>
          {total > photos.length
            ? `Les ${photos.length} premières des ${total} photos prises ici : favorites d'abord, puis les plus récentes.`
            : "Favorites d'abord, puis les plus récentes."}{" "}
          {chosen ? "Cette couverture est ton choix." : "Sans choix de ta part, SYLAS prend la première."}
        </p>
        {chosen && (
          <div>
            <button type="button" className="btn small" disabled={busy} onClick={() => set(null)}>
              Revenir au choix automatique
            </button>
          </div>
        )}
        <Feedback error={error} notice="" code={errorCode} />
      </div>
    </details>
  );
}
