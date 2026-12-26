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
