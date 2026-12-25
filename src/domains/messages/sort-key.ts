import type { IncomingEntry } from "./threads";

/**
 * Ordre stable : une clé numérique de la source est complétée à gauche (« 9 » passe avant « 10 ») ;
 * sans clé, l'heure ISO puis l'identifiant départagent deux messages de la même seconde.
 */
export function entrySortKey(entry: Pick<IncomingEntry, "sortKey" | "timestamp" | "id">): string {
  const key = entry.sortKey?.trim();
  if (key && /^\d{1,40}$/.test(key)) return key.padStart(40, "0").slice(-40);
  if (key && /^\d{1,20}\.\d{1,9}$/.test(key)) {
    const [whole, fraction] = key.split(".");
    return `${whole!.padStart(20, "0")}.${fraction!.padEnd(9, "0")}`;
  }
  if (key) return `k${key}`.slice(0, 120);
  return `t${new Date(entry.timestamp).toISOString()}#${entry.id}`.slice(0, 120);
}
