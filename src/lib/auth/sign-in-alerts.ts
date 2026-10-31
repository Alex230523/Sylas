import type { Queryable } from "../db";
import { notify } from "../notifications/notifications";

export { describeUserAgent } from "./devices";

/**
 * Alerte « connexion inhabituelle » (plan directeur, Mises à jour et surveillance).
 *
 * Derrière Tailscale, chaque appareil garde la même adresse (100.x.y.z) : une
 * session ouverte depuis une adresse jamais vue signifie un NOUVEL appareil
 * dans le tailnet. SYLAS l'annonce aussitôt sur l'iPhone (niveau « warning »,
 * donc notification push), avec le lien vers les sessions pour la fermer.
 *
 * La toute première connexion (installation) n'alerte pas : il n'y a rien à
 * comparer. À appeler APRÈS l'écriture de l'audit `auth.session_created` de
 * cette connexion (src/lib/auth/config.ts) : elle compte déjà dans le total.
 */
export async function alertOnNewSignInAddress(db: Queryable, ipAddress: string | null, device: string): Promise<boolean> {
  if (!ipAddress) return false;
  const counts = await db.query<{ total: number; same: number }>(
    `SELECT count(*)::int AS total, (count(*) FILTER (WHERE ip_address = $1))::int AS same
       FROM audit_log WHERE action = 'auth.session_created'`,
    [ipAddress],
  );
  const { total, same } = counts.rows[0]!;
  if (total <= 1 || same > 1) return false;
  await notify(db, {
    level: "warning",
    title: "Connexion depuis un nouvel appareil",
    body: `${device} · adresse ${ipAddress}. Si ce n'est pas toi : ferme la session et révoque l'appareil dans Tailscale.`,
    href: "/reglages/securite",
    source: "system",
    dedupeKey: `signin:${ipAddress}`,
  });
  return true;
}
