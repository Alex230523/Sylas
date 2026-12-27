/**
 * La mémoire du dernier rechargement automatique (stockage de session), partagée par la fenêtre d'erreur
 * (`error-alerts.tsx`) et l'écran d'erreur d'une page (`error-screen.tsx`) : l'un ou l'autre recharge après une
 * mise à jour de SYLAS, jamais deux fois de suite.
 */
const RELOADED_AT = "sylas:rechargement-auto";

export function lastReloadAt(): number | null {
  try {
    const value = Number(window.sessionStorage.getItem(RELOADED_AT));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Note le rechargement ; faux si le stockage de session manque (on ne saurait pas éviter une boucle). */
export function rememberReload(now: number): boolean {
  try {
    window.sessionStorage.setItem(RELOADED_AT, String(now));
    return true;
  } catch {
    return false;
  }
}
