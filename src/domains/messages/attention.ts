import type { Queryable } from "../../lib/db";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { asksForReply } from "../mail/followup-rules";
import { maskCodes } from "../mail/conversations";
import { listThreads, type ThreadSummary } from "./threads";

/**
 * Les conversations qui attendent une réponse d'Alex (Communication V7, étape 10B, 12.4) : une échéance de réponse, ou
 * un échange direct dont le dernier message vient de l'autre et reste non lu ou pose une question. Une conversation
 * privée, exclue, archivée ou en sourdine n'y figure jamais, ni une conversation qu'Alex a dite « traitée » tant qu'aucun message
 * n'est arrivé depuis ; rien n'est marqué lu.
 */
export type ThreadAttention = {
  id: string;
  title: string;
  platform: string;
  contextId: string | null;
  excerpt: string;
  at: Date;
  due: string | null;
  unread: number;
  reasons: ("due" | "unread" | "question")[];
};

const RECENT_DAYS = 14;

export function threadReasons(
  t: Pick<ThreadSummary, "kind" | "due" | "unread" | "last" | "lastMessageAt">,
  now: Date,
): ThreadAttention["reasons"] {
  if (t.last?.direction !== "in" || !t.lastMessageAt) return t.due ? ["due"] : [];
  const reasons: ThreadAttention["reasons"] = t.due ? ["due"] : [];
  const recent = now.getTime() - t.lastMessageAt.getTime() < RECENT_DAYS * 86_400_000;
  if (t.kind !== "direct" || !recent) return reasons;
  if (t.unread > 0) reasons.push("unread");
  if (asksForReply(t.last.text)) reasons.push("question");
  return reasons;
}

export async function threadsNeedingReply(db: Queryable, keys: Keyring, now = new Date()): Promise<ThreadAttention[]> {
  // Slack a sa propre liste (« slack_waiting ») : le relire ici le montrerait deux fois.
  const { threads } = await listThreads(db, keys, { limit: 200, source: "beeper" });
  return threads
    .filter((t) => !t.privateMode && !t.archived && !t.muted && !t.handled)
    .map((t) => ({ t, reasons: threadReasons(t, now) }))
    .filter((x) => x.reasons.length > 0)
    .map(({ t, reasons }) => ({
      id: t.id,
      title: t.title ?? `Conversation ${t.platform}`,
      platform: t.platform,
      contextId: t.contextId,
      excerpt: maskCodes((t.last?.text ?? "").replace(/\s+/g, " ").trim()).slice(0, 140),
      at: t.lastMessageAt!,
      due: t.due,
      unread: t.unread,
      reasons,
    }))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.at.getTime() - b.at.getTime());
}
