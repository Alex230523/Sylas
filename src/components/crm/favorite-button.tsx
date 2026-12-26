"use client";

import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";
import { useInstantValue } from "../use-instant";

/** Ajouter aux favoris de l'annuaire, ou en retirer : distinct de « importante » et de l'importance d'un mail. */
export function FavoriteButton({ id, favorite: saved }: { id: string; favorite: boolean }) {
  const { busy, error, notice, run } = useAction();
  // L'étoile répond au clic ; le serveur confirme derrière, un échec la remet.
  const [favorite, showFavorite] = useInstantValue(saved, busy);
  return (
    <>
      <button
        type="button"
        className="btn"
        aria-pressed={favorite}
        disabled={busy}
        onClick={() => {
          showFavorite(!favorite);
          void run(
            () => api("/api/contacts/favoris", { body: { id, value: !favorite } }),
            favorite ? "Retirée des favoris." : "Ajoutée aux favoris.",
          );
        }}
      >
        {favorite ? "★ Favori" : "☆ Ajouter aux favoris"}
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}
