"use client";

/** « Imprimer les étiquettes » : la feuille d'impression ne garde que les cartons (lot 12B). */
export function PrintButton() {
  return (
    <button type="button" className="btn small" onClick={() => window.print()}>
      Imprimer les étiquettes
    </button>
  );
}
