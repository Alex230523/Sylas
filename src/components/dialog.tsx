"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Fenêtre de détail réutilisable (lot 14B), sur l'élément <dialog> natif :
 * `showModal()` donne le piège du focus, la fermeture par Échap et le retour du
 * focus sur le bouton qui l'a ouverte, sans bibliothèque. Un clic sur le fond
 * la ferme aussi. Le contenu n'est rendu que fenêtre ouverte.
 */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Fenêtre large, pour un formulaire à plusieurs colonnes. */
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={wide ? "sheet wide" : "sheet"}
      aria-labelledby="sheet-title"
      onClose={onClose}
      onClick={(event) => {
        // Le clic sur le fond arrive sur le <dialog> lui-même, jamais sur son contenu.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="sheet-body">
          <header className="sheet-head">
            <div className="stack" style={{ gap: 2 }}>
              <h2 id="sheet-title">{title}</h2>
              {subtitle && <p className="tiny soft">{subtitle}</p>}
            </div>
            <button type="button" className="btn small" onClick={onClose}>
              Fermer
            </button>
          </header>
          {children}
          {footer && <footer className="cluster">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
