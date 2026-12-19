import type { Queryable } from "../../lib/db";
import { countSlackWaiting } from "../mail/slack";

/**
 * Le compteur « Messages » du menu : ce qui attend vraiment Alex. Les échanges Slack encore en
 * attente, plus les messages du Mac ou partagés qu'il a marqués d'une échéance de réponse. Un
 * message reçu sans échéance n'est pas « à traiter » : il se lit, il ne s'empile pas dans le
 * compteur (l'ancien total comptait tous les extraits gardés, à jamais).
 */
export async function countMessagesToHandle(db: Queryable): Promise<number> {
  const [slack, shared] = await Promise.all([
    countSlackWaiting(db),
    db.query<{ n: number }>(`SELECT count(*)::int AS n FROM shared_messages WHERE reply_due IS NOT NULL`),
  ]);
  return slack + (shared.rows[0]?.n ?? 0);
}
