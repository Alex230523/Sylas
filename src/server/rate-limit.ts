import "server-only";

/**
 * Limiteur de débit en mémoire (fenêtre glissante), pour les rares routes qui
 * ne passent pas par la session (jetons de capture des Raccourcis iOS).
 * Un seul processus web sur le NAS : la mémoire du processus suffit.
 */
const hits = new Map<string, number[]>();

export function allowRequest(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 1000) {
    for (const [k, times] of hits) if (!times.some((t) => now - t < windowMs)) hits.delete(k);
  }
  return true;
}
