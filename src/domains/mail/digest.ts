import type { Pool, Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { localDate, startOfWeek } from "../../lib/time";
import { responseText } from "../../ai/claude";
import { callClaude, type AiDeps } from "../../ai/gateway";
import { DIGEST_SYSTEM } from "../../ai/prompts/briefings";
import { truncate, untrusted } from "../../ai/untrusted";
import { saveBriefing, type Briefing } from "../assistant/briefings";
import { stripQuotedReply } from "./html";
import { senderLabel } from "./message";

/**
 * « Newsletters en digest » (vendredi) : les newsletters et notifications des
 * sept derniers jours, que le tri a sorties de la boîte (vue « Newsletters »),
 * résumées en un seul texte par Claude Haiku, sans outil. Au plus 60 envois,
 * 600 caractères chacun : un digest coûte moins d'un centime.
 */
const MAX_NEWSLETTERS = 60;
const EXCERPT_CHARS = 600;
const WINDOW_DAYS = 7;

/** Nombre de newsletters reçues depuis `since` (écran Mails, essai à blanc de la règle). */
export async function newsletterCount(db: Queryable, since: Date): Promise<number> {
  const row = (
    await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM mail_messages m JOIN mail_triage t ON t.item_id = m.item_id JOIN items i ON i.id = m.item_id
        WHERE t.type = 'newsletter' AND m.received_at >= $1 AND m.folder NOT IN ('spam', 'trash') AND i.archived_at IS NULL`,
      [since],
    )
  ).rows[0];
  return row?.count ?? 0;
}

export async function createNewsletterDigest(
  pool: Pool,
  deps: AiDeps,
  options: { now?: Date; actor: Actor; force?: boolean; signal?: AbortSignal },
): Promise<{ briefing: Briefing | null; created: boolean; newsletters: number }> {
  const now = options.now ?? deps.now?.() ?? new Date();
  const today = localDate(now);
  const periodStart = startOfWeek(today);
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const existing = (
    await pool.query<{ id: string }>(`SELECT id FROM briefings WHERE kind = 'newsletter_digest' AND period_start = $1`, [periodStart])
  ).rows[0];
  if (existing && !options.force) return { briefing: null, created: false, newsletters: 0 };
  const rows = (
    await pool.query<{ from_name: string | null; from_address: string | null; subject: string; snippet: string; body_text: string | null }>(
      `SELECT m.from_name, m.from_address, m.subject, m.snippet, left(m.body_text, 4000) AS body_text
         FROM mail_messages m JOIN mail_triage t ON t.item_id = m.item_id JOIN items i ON i.id = m.item_id
        WHERE t.type = 'newsletter' AND m.received_at >= $1 AND m.folder NOT IN ('spam', 'trash') AND i.archived_at IS NULL
        ORDER BY m.received_at DESC
        LIMIT $2`,
      [since, MAX_NEWSLETTERS],
    )
  ).rows;
  if (!rows.length) return { briefing: null, created: false, newsletters: 0 };
  const entries = rows.map((r) => {
    const from = senderLabel(r.from_address ? { name: r.from_name, address: r.from_address } : null);
    const excerpt = truncate(
      stripQuotedReply(r.body_text ?? r.snippet)
        .replace(/\s+/g, " ")
        .trim(),
      EXCERPT_CHARS,
    );
    return `- de ${from} : « ${r.subject} »\n  ${excerpt}`;
  });
  const result = await callClaude(pool, deps, {
    purpose: "digest",
    system: DIGEST_SYSTEM,
    messages: [
      {
        role: "user",
        content: `${rows.length} envoi(s) reçus ces sept derniers jours :\n\n${untrusted("newsletters", entries.join("\n"))}`,
      },
    ],
    maxTokens: 1000,
    actor: options.actor,
    signal: options.signal,
  });
  const briefing = await saveBriefing(
    pool,
    {
      kind: "newsletter_digest",
      periodStart,
      periodEnd: today,
      content: responseText(result.response) || "Rien d'important cette semaine.",
      facts: { newsletters: rows.length },
      replace: options.force,
    },
    { actor: options.actor, notification: { title: "Le digest des newsletters est prêt", href: "/mails/digest", push: false } },
  );
  return { briefing, created: true, newsletters: rows.length };
}
