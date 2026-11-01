/**
 * Description lisible d'un appareil, sans aucune dépendance : ce module est
 * importé à la fois par le serveur (alertes de connexion) et par un composant
 * client (liste des sessions). Il ne doit JAMAIS importer la base ou un
 * secret, sinon le code serveur finirait dans le navigateur (le build échoue).
 */

/** Nom lisible d'un appareil à partir de son User-Agent (« iPhone · Safari »). */
export function describeUserAgent(agent: string | null | undefined): string {
  if (!agent) return "Appareil inconnu";
  const device = /iPhone/.test(agent)
    ? "iPhone"
    : /iPad/.test(agent)
      ? "iPad"
      : /Macintosh/.test(agent)
        ? "Mac"
        : /Android/.test(agent)
          ? "Android"
          : /Windows/.test(agent)
            ? "Windows"
            : /Linux/.test(agent)
              ? "Linux"
              : "Navigateur";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Chrome\//.test(agent)
      ? "Chrome"
      : /Firefox\//.test(agent)
        ? "Firefox"
        : /Safari\//.test(agent)
          ? "Safari"
          : "";
  return browser ? `${device} · ${browser}` : device;
}
