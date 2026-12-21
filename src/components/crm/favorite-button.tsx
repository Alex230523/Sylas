"use client";

import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/** Ajouter aux favoris de l'annuaire, ou en retirer : distinct de « importante » et de l'importance d'un mail. */
export function FavoriteButton({ id, favorite }: { id: string; favorite: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn"
        aria-pressed={favorite}
        disabled={busy}
        onClick={() =>
          void run(
            () => api("/api/contacts/favoris", { body: { id, value: !favorite } }),
            favorite ? "Retirée des favoris." : "Ajoutée aux favoris.",
          )
        }
      >
        {favorite ? "★ Favori" : "☆ Ajouter aux favoris"}
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}
