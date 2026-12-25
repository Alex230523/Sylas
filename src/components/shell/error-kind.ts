/**
 * Ce qu'une erreur que personne n'a attrapée veut dire pour Alex, d'après son texte. Sans navigateur :
 * la décision se teste seule, la fenêtre (`error-alerts.tsx`) ne fait que l'appliquer.
 */
export type ErrorKind = "stale" | "ignore" | "network" | "error";

/** Les morceaux de code d'une version précédente ne sont plus servis après une mise à jour. */
const STALE_CODE =
  /ChunkLoadError|Loading chunk|Failed to load chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/**
 * Pas des pannes : une navigation annulée, un écart d'hydratation que React rattrape en redessinant
 * (erreurs 418, 423, 425), l'avis « ResizeObserver loop » du navigateur (un graphique qui se remesure une
 * fois de trop : rien n'est cassé), et « Script error. », le message vide d'un script d'une autre origine
 * (une extension du navigateur).
 */
const HARMLESS =
  /AbortError|NEXT_REDIRECT|NEXT_NOT_FOUND|Minified React error #(418|423|425)\b|Hydration failed|hydrating|ResizeObserver loop|^Script error\.?$/i;

/** Le réseau a manqué pendant une lecture lancée en arrière-plan : les mots de Chrome, de Safari et de Firefox. */
const NETWORK =
  /Failed to fetch|Load failed|NetworkError when attempting|The network connection was lost|The Internet connection appears to be offline/i;

export function errorKind(text: string): ErrorKind {
  const t = text.trim();
  if (STALE_CODE.test(t)) return "stale";
  if (HARMLESS.test(t)) return "ignore";
  if (NETWORK.test(t)) return "network";
  return "error";
}

/** Entre deux rechargements automatiques : assez pour ne jamais tourner en rond si le nouveau code manque aussi. */
export const AUTO_RELOAD_GAP_MS = 60_000;

/**
 * Après une mise à jour de SYLAS, faut-il recharger tout seul ? Oui, sauf si Alex est en train d'écrire
 * (il perdrait sa saisie) ou si on vient déjà de le faire.
 */
export function shouldAutoReload(input: { editing: boolean; lastReloadAt: number | null; now: number }): boolean {
  if (input.editing) return false;
  return input.lastReloadAt === null || input.now - input.lastReloadAt > AUTO_RELOAD_GAP_MS;
}
