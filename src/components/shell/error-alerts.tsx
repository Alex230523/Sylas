"use client";

import { useEffect, useState } from "react";

/** Les morceaux de code d'une version précédente ne sont plus servis après une mise à jour. */
const STALE_CODE =
  /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/**
 * Le filet de sécurité de l'interface : une erreur qu'aucun écran n'a
 * attrapée (un clic qui lève, une promesse rejetée) s'affiche ici au lieu de
 * laisser un bouton « sans effet ». Le message dit quoi faire ; le détail
 * technique n'est jamais envoyé nulle part.
 */
export function ErrorAlerts() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const show = (reason: unknown) => {
      const text = reason instanceof Error ? `${reason.name} ${reason.message}` : String(reason ?? "");
      if (STALE_CODE.test(text)) return setMessage("SYLAS a été mis à jour : recharge la page pour continuer.");
      // Une navigation annulée n'est pas une panne. Un écart d'hydratation non plus :
      // React le rattrape tout seul en redessinant (erreurs 418, 423, 425).
      if (/AbortError|NEXT_REDIRECT|NEXT_NOT_FOUND/.test(text)) return;
      if (/Minified React error #(418|423|425)\b|Hydration failed|hydrating/i.test(text)) return;
      const detail = reason instanceof Error && reason.message ? ` (${reason.message.slice(0, 160)})` : "";
      setMessage(`Quelque chose n'a pas marché${detail}. Réessaie ; si le bouton ne répond plus, recharge la page.`);
    };
    const onError = (event: ErrorEvent) => show(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => show(event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  if (!message) return null;
  return (
    <div className="error-toast alert" data-tone="critical" role="alert">
      <p>{message}</p>
      <div className="cluster">
        <button type="button" className="btn small" onClick={() => window.location.reload()}>
          Recharger la page
        </button>
        <button type="button" className="btn small" onClick={() => setMessage(null)}>
          Fermer
        </button>
      </div>
    </div>
  );
}
