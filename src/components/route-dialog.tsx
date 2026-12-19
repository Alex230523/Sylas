"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Fenêtre d'une adresse (lot 14B) : `/projets/tigerstorm` suivie depuis la
 * page Aujourd'hui s'ouvre ici, par-dessus la page. Fermer (bouton, Échap,
 * clic sur le fond) revient en arrière : l'adresse redevient celle de la page,
 * et le bouton « précédent » du navigateur ferme aussi la fenêtre.
 *
 * Quand c'est l'adresse qui ferme la fenêtre (« précédent », lien suivi depuis
 * la fenêtre), la fenêtre disparaît du DOM sans avoir été fermée. Le
 * navigateur la retirait alors de la couche supérieure sans rendre le focus
 * (il restait sur la page entière, plan unique 07) ; un navigateur qui garde
 * l'arrière-plan inerte bloquerait même tous les clics jusqu'au rechargement.
 * On la ferme donc nous-mêmes, juste avant son retrait, sans revenir une
 * seconde fois en arrière.
 */
export function RouteDialog({
  labelledBy,
  variant,
  children,
}: {
  labelledBy: string;
  /** « project » (plan unique 30) : grande fenêtre arrondie dont l'en-tête teinté prend toute la largeur, fermée par une croix. */
  variant?: "project";
  children: ReactNode;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  // Vrai quand la fermeture vient du changement d'adresse : alors, pas de router.back().
  const leftByRoute = useRef(false);
  // Effet « de mise en page » : son nettoyage passe AVANT le retrait du <dialog>, encore ouvert et attaché.
  useLayoutEffect(() => {
    const dialog = ref.current;
    leftByRoute.current = false;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) {
        leftByRoute.current = true;
        dialog.close();
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={variant ? `sheet wide ${variant}` : "sheet wide"}
      aria-labelledby={labelledBy}
      onClose={() => {
        if (!leftByRoute.current) router.back();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="sheet-body">
        {variant ? (
          <button type="button" className="sheet-x" aria-label="Fermer" onClick={() => ref.current?.close()}>
            <span aria-hidden="true">×</span>
          </button>
        ) : (
          <button type="button" className="btn small sheet-close" onClick={() => ref.current?.close()}>
            Fermer
          </button>
        )}
        {children}
      </div>
    </dialog>
  );
}
