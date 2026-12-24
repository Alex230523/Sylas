import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { conversationQuery, listConversations, type ConversationRow } from "./conversations";
import { MANAGE_MAX, manageMails } from "./manage";

/**
 * « Tous les résultats » (V7 M6, étape 11A) : le même geste sur toute une vue ou une recherche, au-delà des lignes
 * visibles. Le serveur relit la vue et n'agit que si le nombre est encore celui qu'Alex a sous les yeux.
 */
export const RESULTS_MAX = 500;

export const manageResultsInput = z.strictObject({
  query: conversationQuery.omit({ limit: true }),
  action: z.enum(["archive", "trash", "restore", "spam", "unspam", "read", "unread", "star"]),
  /** Le nombre de conversations annoncé à Alex. */
  expected: z.number().int().min(1).max(RESULTS_MAX),
});

const targets = (r: ConversationRow, action: z.infer<typeof manageResultsInput>["action"]) =>
  action === "read" ? r.unreadIds : action === "unread" || action === "star" ? [r.mailId] : action === "archive" ? r.inboxIds : r.mailIds;

export async function manageResults(db: Queryable, input: z.input<typeof manageResultsInput>, actor: Actor) {
  const data = manageResultsInput.parse(input);
  const { rows, total } = await listConversations(db, { ...data.query, limit: RESULTS_MAX });
  if (total !== data.expected)
    throw new AppError("CONFLICT", `Il y a maintenant ${total} conversation${total > 1 ? "s" : ""} : recharge la vue puis recommence.`);
  const mailIds = [...new Set(rows.flatMap((r) => targets(r, data.action)))];
  if (mailIds.length > MANAGE_MAX)
    throw new AppError("INVALID_INPUT", `C'est trop de mails en une fois (${mailIds.length}) : affine la recherche.`);
  if (!mailIds.length) return { changed: 0, conversations: 0 };
  const { changed } = await manageMails(db, { mailIds, action: data.action }, actor);
  return { changed, conversations: rows.length };
}
