/**
 * Démarrage du serveur web (Next appelle `register` une fois, avant de
 * répondre) : pose le chronomètre du journal des pages lentes
 * (Réglages › Système). Seulement dans Node : le proxy tourne ailleurs.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [http, { installRequestTimer }] = await Promise.all([import("node:http"), import("@/server/slow-requests")]);
  installRequestTimer(http);
}
