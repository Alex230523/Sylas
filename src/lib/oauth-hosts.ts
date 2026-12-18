/**
 * Où un bouton « Brancher » a le droit d'envoyer le navigateur (plan unique,
 * étape 06). Le serveur rend l'adresse d'autorisation ; le navigateur vérifie
 * qu'elle part bien en HTTPS chez le fournisseur choisi avant de quitter
 * SYLAS. Une réponse altérée (relais, extension, bogue) ne peut donc pas
 * emmener Alex ailleurs, ni chez Microsoft quand il a choisi Google.
 *
 * Pur et sans dépendance : importé par les composants du navigateur.
 * tests/unit/oauth-hosts.test.ts vérifie que ces hôtes sont ceux de
 * OAUTH_PROVIDERS (src/connectors/oauth.ts).
 */
export const AUTHORIZE_HOSTS = {
  google: "accounts.google.com",
  microsoft: "login.microsoftonline.com",
  strava: "www.strava.com",
} as const;

export type AuthorizeProvider = keyof typeof AUTHORIZE_HOSTS;

export const PROVIDER_NAMES: Record<AuthorizeProvider, string> = { google: "Google", microsoft: "Microsoft", strava: "Strava" };

/** L'adresse vérifiée, ou une erreur qui dit quoi faire. */
export function checkAuthorizeUrl(raw: unknown, provider: AuthorizeProvider): string {
  const name = PROVIDER_NAMES[provider];
  if (typeof raw !== "string" || !raw) {
    throw new Error(`SYLAS n'a pas rendu l'adresse de ${name} : recharge la page, puis rebranche.`);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`L'adresse de ${name} rendue par SYLAS est illisible : recharge la page, puis rebranche.`);
  }
  if (url.protocol !== "https:" || url.hostname !== AUTHORIZE_HOSTS[provider] || url.username || url.password) {
    throw new Error(`Adresse inattendue (pas la page de ${name}) : le branchement est annulé. Recharge la page, puis rebranche.`);
  }
  return url.href;
}
