import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { cancelAwayPlan } from "../domains/home/away";
import { clearAutoReply, type AutoReplyDeps } from "./mail-auto-reply";

/**
 * « Annuler le mode absence » (lot 9) : le plan est annulé en base (plus
 * aucune scène), puis la réponse automatique est coupée dans chaque boîte où
 * elle avait été posée. Une boîte qui refuse est NOMMÉE dans la réponse : Alex
 * la coupe à la main, rien n'est caché.
 */
export async function cancelAwayAndReplies(
  pool: Pool,
  keyring: Keyring,
  tripId: string,
  actor: Actor,
  deps: AutoReplyDeps = {},
): Promise<{ cleared: number; failed: string[] }> {
  const { repliesSet } = await cancelAwayPlan(pool, tripId, actor);
  const failed: string[] = [];
  let cleared = 0;
  for (const mailbox of repliesSet) {
    try {
      await clearAutoReply(pool, keyring, mailbox, deps);
      cleared++;
    } catch (error) {
      failed.push((error as Error).message);
    }
  }
  return { cleared, failed };
}
