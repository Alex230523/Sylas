"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Fenêtre d'une adresse (lot 14B) : `/projets/tigerstorm` suivie depuis la
 * page Aujourd'hui s'ouvre ici, par-dessus la page. Fermer (bouton, Échap,
 * clic sur le fond) revient en arrière : l'adresse redevient celle de la page,
 * et le bouton « précédent » du navigateur ferme aussi la fenêtre.
 */
export function RouteDialog({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet wide"
      aria-labelledby={labelledBy}
      onClose={() => router.back()}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="sheet-body">
        <button type="button" className="btn small sheet-close" onClick={() => ref.current?.close()}>
          Fermer
        </button>
        {children}
      </div>
    </dialog>
  );
}
