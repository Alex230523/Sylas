"use client";

import { useEffect } from "react";
import { lastReloadAt, rememberReload } from "./auto-reload";
import { errorKind, shouldAutoReload } from "./error-kind";

/**
 * L'écran d'une page qui n'a pas pu s'afficher (fichiers `error.tsx` de `src/app`). Sans lui, une erreur du
 * serveur ou d'un composant montrait l'écran par défaut de Next.js : en anglais, sans menu, sans bouton.
 *
 * Il ne montre jamais le détail technique : en production, une erreur du serveur n'arrive ici qu'avec une
 * référence (`digest`), la même que dans le journal du serveur. C'est elle qu'on affiche, pour retrouver la ligne.
 *
 * Après une mise à jour de SYLAS, une page déjà ouverte demande du code qui n'existe plus : comme la fenêtre
 * d'erreur (`error-alerts.tsx`), l'écran recharge alors la page tout seul, une fois.
 */
export function ErrorScreen({ error, retry, standalone = false }: { error: unknown; retry: () => void; standalone?: boolean }) {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  const kind = errorKind(text);
  const digest =
    typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string" ? error.digest.slice(0, 40) : null;

  useEffect(() => {
    // La page a déjà disparu : aucune saisie en cours à protéger.
    if (
      kind === "stale" &&
      shouldAutoReload({ editing: false, lastReloadAt: lastReloadAt(), now: Date.now() }) &&
      rememberReload(Date.now())
    ) {
      window.location.reload();
    }
  }, [kind]);

  const message =
    kind === "stale"
      ? "SYLAS a été mis à jour pendant que cette page était ouverte. Recharge-la pour continuer."
      : kind === "network"
        ? "La connexion à SYLAS a coupé pendant le chargement. Vérifie le réseau (Tailscale), puis réessaie."
        : "SYLAS a rencontré une erreur en préparant cette page. Ce qui était déjà enregistré n'est pas touché.";

  const panel = (
    <div className="panel error-screen" role="alert">
      <h1>Cette page n&apos;a pas pu s&apos;afficher</h1>
      <p className="soft">{message}</p>
      <div className="cluster">
        {kind === "stale" ? (
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            Recharger la page
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => retry()}>
            Réessayer
          </button>
        )}
        {/* Un vrai chargement de page, pas une navigation de l'application : elle repart d'un état propre. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="btn" href="/">
          Retour à Aujourd&apos;hui
        </a>
      </div>
      {digest && (
        <p className="tiny muted">
          Référence de l&apos;erreur dans le journal du serveur : <span className="mono">{digest}</span>
        </p>
      )}
    </div>
  );

  return standalone ? (
    <main id="main" className="access">
      {panel}
    </main>
  ) : (
    panel
  );
}
