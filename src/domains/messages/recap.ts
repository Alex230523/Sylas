import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { decisionMarks } from "../engagements/decisions";
import { decisionsOf } from "../engagements/detect";
import { pointsOf, type Demand, type Shift } from "../engagements/points";
import type { SlackWaiting } from "../mail/slack";
import { readForPoints } from "./catch-up";
import { setThreadRead } from "./reading";
import { heardVoices } from "./transcripts";
import { parseEntry } from "./plain-text";

/**
 * Le résumé « Derniers messages reçus » (Communication V7, MSG6). Ce qui est arrivé dans SYLAS depuis la dernière
 * consultation effective du résumé — l'heure d'arrivée, pas l'heure d'envoi : un message livré tard après une panne
 * reste une nouveauté —, regroupé par conversation, une carte par fil.
 *
 * Sans service d'IA autorisé pour ce module, le résumé est fait d'extraits, de compteurs et, depuis 17A, de ce que des
 * règles y lisent (changements, demandes), chaque fois avec le message d'origine — jamais d'une synthèse inventée. Un fil en mode privé, exclu ou effacé n'y entre pas. Le résumé ne marque rien
 * lu ; seule la commande explicite « Marquer les messages résumés comme lus » le fait, pour ce lot-là seulement.
 */
export const RECAP_PERIODS = ["depuis", "24h", "7j", "precedent"] as const;
export type RecapPeriod = (typeof RECAP_PERIODS)[number];
export const RECAP_PERIOD_LABELS: Record<RecapPeriod, string> = {
  depuis: "Depuis ma dernière consultation",
  "24h": "Dernières 24 heures",
  "7j": "7 derniers jours",
  precedent: "Résumé précédent",
};
export const RECAP_FILTERS = ["toutes", "a-repondre", "mentions"] as const;
export type RecapFilter = (typeof RECAP_FILTERS)[number];

/** Au-delà de cet écart entre l'envoi et l'arrivée, c'est un import d'historique, pas une nouveauté. */
const HISTORY_GAP_DAYS = 30;

export type RecapExcerpt = {
  entryId: string;
  author: string | null;
  at: Date;
  text: string;
  media: number;
  /** Un vocal sans texte écrit : « lu » par sa transcription (passages sûrs), ou « non-lu ». */
  voice: "lu" | "non-lu" | null;
};
export type RecapCard = {
  key: string;
  /** Une conversation durable (s'ouvre par `?fil=`) ou un message Slack en attente (s'ouvre dans la liste). */
  kind: "thread" | "slack";
  threadId: string | null;
  slackKey: string | null;
  title: string;
  platform: string;
  group: boolean;
  /** Dernier entrant du lot. */
  lastAt: Date;
  incoming: number;
  authors: string[];
  contextId: string | null;
  categories: string[];
  excerpts: RecapExcerpt[];
  /** Alex a écrit après le dernier entrant : ce n'est plus « en attente » ; null si l'historique sortant manque. */
  answered: boolean | null;
  channel: boolean;
  mention: boolean;
  /** La dernière décision encore confirmée de ce lot (étape 12C) ; son historique est dans Infos → Décisions. */
  decision: { entryId: string; text: string } | null;
  /** Ce qui a changé et ce qui est demandé dans ce lot (17A) ; une demande réglée depuis n'y est plus. */
  changes: Shift[];
  demands: Demand[];
  /** Les messages de ce lot, pour « Marquer les messages résumés comme lus » (jamais un message arrivé depuis). */
  entryIds: string[];
  /** Tout ce lot est déjà lu (« Lu » du résumé, ou la conversation ouverte depuis) : l'écran ne le montre plus d'office. */
  read: boolean;
};

export type Recap = {
  period: RecapPeriod;
  from: Date;
  until: Date;
  /** Premier accès sans repère : on propose les dernières 24 heures, et l'écran le dit. */
  firstVisit: boolean;
  /** Il y a un résumé précédent à revoir. */
  hasPrevious: boolean;
  cards: RecapCard[];
  conversations: number;
  incoming: number;
  awaitingReply: number;
  demands: number;
  changes: number;
};

async function anchor(db: Queryable): Promise<{ seenUntil: Date; previous: Date | null } | null> {
  const row = (
    await db.query<{ seen_until: Date; previous_until: Date | null }>(`SELECT seen_until, previous_until FROM message_recap_views`)
  ).rows[0];
  return row ? { seenUntil: row.seen_until, previous: row.previous_until } : null;
}

export async function buildRecap(
  db: Queryable,
  keys: Keyring,
  options: { period: RecapPeriod; slack?: SlackWaiting[]; now?: Date },
): Promise<Recap> {
  const now = options.now ?? new Date();
  const seen = await anchor(db);
  const day = 86_400_000;
  let from: Date;
  let until = now;
  let firstVisit = false;
  if (options.period === "24h") from = new Date(now.getTime() - day);
  else if (options.period === "7j") from = new Date(now.getTime() - 7 * day);
  else if (options.period === "precedent" && seen?.previous) {
    from = seen.previous;
    until = seen.seenUntil;
  } else if (seen) from = seen.seenUntil;
  else {
    firstVisit = true;
    from = new Date(now.getTime() - day);
  }

  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      content_encrypted: string;
      sent_at: Date;
      received_at: Date;
      kind: string;
      title_encrypted: string | null;
      thread_kind: string;
      platform: string;
      context_id: string | null;
      categories: string[];
      answered: boolean;
      read: boolean;
    }>(
      `SELECT e.id, e.thread_id, e.content_encrypted, e.sent_at, e.received_at, e.kind, t.title_encrypted, t.kind AS thread_kind,
              a.platform, t.context_id, (t.read_sort_key IS NOT NULL AND e.sort_key <= t.read_sort_key) AS read,
              coalesce((SELECT array_agg(c.category_id ORDER BY c.category_id) FROM message_thread_categories c WHERE c.thread_id = t.id), '{}') AS categories,
              EXISTS (SELECT 1 FROM message_entries o WHERE o.thread_id = t.id AND o.direction = 'out' AND o.deleted_at IS NULL
                        AND o.sort_key > (SELECT max(i.sort_key) FROM message_entries i WHERE i.thread_id = t.id AND i.direction = 'in'
                                            AND i.deleted_at IS NULL AND i.received_at > $1 AND i.received_at <= $2)) AS answered
         FROM message_entries e
         JOIN message_threads t ON t.id = e.thread_id
         JOIN message_accounts a ON a.id = t.account_id
        WHERE e.direction = 'in' AND e.deleted_at IS NULL AND e.received_at > $1 AND e.received_at <= $2
          AND t.excluded_at IS NULL AND NOT t.private_mode AND t.muted_at IS NULL
          AND e.sent_at > e.received_at - make_interval(days => $3)
        ORDER BY e.sort_key, e.id`,
      [from, until, HISTORY_GAP_DAYS],
    )
  ).rows;

  const heard = await heardVoices(
    db,
    keys,
    rows.filter((r) => r.kind === "media").map((r) => r.id),
  );
  const byThread = new Map<string, RecapCard>();
  for (const r of rows) {
    const content = parseEntry(decryptField(keys, r.content_encrypted, `message_entries/${r.id}`)) as {
      author: string | null;
      text: string;
      media: { type?: string }[];
    };
    const card =
      byThread.get(r.thread_id) ??
      ({
        key: `thread/${r.thread_id}`,
        kind: "thread",
        threadId: r.thread_id,
        slackKey: null,
        title: r.title_encrypted
          ? decryptField(keys, r.title_encrypted, `message_threads/${r.thread_id}`)
          : r.thread_kind === "direct"
            ? "Conversation"
            : r.thread_kind === "channel"
              ? "Canal"
              : "Groupe",
        platform: r.platform,
        group: r.thread_kind !== "direct",
        lastAt: r.received_at,
        incoming: 0,
        authors: [],
        contextId: r.context_id,
        categories: r.categories,
        excerpts: [],
        // Un canal n'attend pas Alex : seule une mention ou une demande le fait (18A).
        answered: r.thread_kind === "channel" ? null : r.answered,
        channel: r.thread_kind === "channel",
        mention: false,
        decision: null,
        changes: [],
        demands: [],
        entryIds: [],
        read: true,
      } satisfies RecapCard);
    // Un seul message non lu suffit : la conversation reste dans le résumé.
    if (!r.read) card.read = false;
    card.incoming++;
    card.entryIds.push(r.id);
    if (r.received_at > card.lastAt) card.lastAt = r.received_at;
    if (content.author && !card.authors.includes(content.author)) card.authors.push(content.author);
    const voice = !content.text.trim() && content.media?.some((m) => m.type === "audio");
    const said = voice ? (heard.get(r.id)?.text ?? "") : "";
    card.excerpts.push({
      entryId: r.id,
      author: content.author,
      at: r.sent_at,
      text: said || content.text,
      media: content.media?.length ?? 0,
      voice: said ? "lu" : voice ? "non-lu" : null,
    });
    byThread.set(r.thread_id, card);
  }
  const cards = [...byThread.values()];
  const marks = await decisionMarks(
    db,
    rows.map((r) => r.id),
  );
  for (const card of cards.filter((c) => c.group)) {
    const said = decisionsOf(
      card.excerpts.map((x) => ({ id: x.entryId, author: x.author, at: x.at, text: x.text })),
      marks,
    ).findLast((d) => d.state === "confirmee");
    if (said) card.decision = { entryId: said.entryId, text: said.text };
  }
  // Tes réponses depuis le premier message du lot : elles disent quelle demande est réglée.
  const replies = (
    await db.query<{ thread_id: string; id: string; direction: "in" | "out"; content: string; sent_at: Date; sort_key: string }>(
      `SELECT e.thread_id, e.id, e.direction, e.content_encrypted AS content, e.sent_at, e.sort_key FROM message_entries e
        WHERE e.id = ANY($1) OR (e.direction = 'out' AND e.deleted_at IS NULL AND e.thread_id = ANY($2)
          AND e.sort_key > (SELECT min(f.sort_key) FROM message_entries f WHERE f.thread_id = e.thread_id AND f.id = ANY($1)))
        ORDER BY e.sort_key, e.id`,
      [rows.map((r) => r.id), [...byThread.keys()]],
    )
  ).rows;
  for (const card of cards) {
    const entries = await readForPoints(
      db,
      keys,
      card.threadId!,
      replies.filter((r) => r.thread_id === card.threadId),
    );
    const points = pointsOf(entries, { group: card.group, marks });
    card.changes = points.changes;
    card.demands = points.demands.filter((d) => d.state !== "repondu");
  }
  for (const s of options.slack ?? []) {
    // Un message privé a déjà la carte de sa conversation : elle attend ta réponse, sans seconde carte (16A).
    const own = s.threadId ? byThread.get(s.threadId) : undefined;
    if (own) own.answered = false;
    if (s.threadId) continue;
    if (s.receivedAt <= from || s.receivedAt > until) continue;
    // Rien d'une conversation privée n'entre dans une synthèse, sa mention comprise.
    if (s.inChannel?.private) continue;
    // Une mention d'un canal déjà au résumé se dit sur sa carte : un même message n'y est pas deux fois (18A).
    const channel = s.inChannel ? byThread.get(s.inChannel.threadId) : undefined;
    if (channel) {
      channel.mention = true;
      channel.answered = false;
      continue;
    }
    cards.push({
      key: `slack/${s.id}`,
      kind: "slack",
      threadId: null,
      slackKey: `slack/${s.id}`,
      title: s.author,
      platform: "Slack",
      group: s.kind === "mention",
      lastAt: s.receivedAt,
      incoming: s.messages,
      authors: [s.author],
      contextId: s.contextId ?? null,
      categories: [],
      excerpts: [{ entryId: s.id, author: s.author, at: s.receivedAt, text: s.excerpt, media: 0, voice: null }],
      answered: false,
      channel: false,
      mention: s.kind === "mention",
      decision: null,
      changes: [],
      demands: [],
      entryIds: [],
      // Un message Slack en attente n'a pas d'état « lu » : il reste tant qu'il attend.
      read: false,
    });
  }
  // Ce qu'on demande à Alex, puis ce qui attend une réponse, puis le plus récent ; une seule carte par fil, déjà dédoublonnée.
  const asks = (c: RecapCard) => Number(c.demands.some((d) => d.to === "toi" && d.state === "attend"));
  cards.sort(
    (a, b) => asks(b) - asks(a) || Number(a.answered !== false) - Number(b.answered !== false) || b.lastAt.getTime() - a.lastAt.getTime(),
  );
  return {
    period: firstVisit ? "24h" : options.period,
    from,
    until,
    firstVisit,
    hasPrevious: Boolean(seen?.previous),
    cards,
    conversations: cards.length,
    incoming: cards.reduce((n, c) => n + c.incoming, 0),
    awaitingReply: cards.filter((c) => c.answered === false).length,
    demands: cards.reduce((n, c) => n + c.demands.length, 0),
    changes: cards.reduce((n, c) => n + c.changes.length, 0),
  };
}

/** Le filtre rapide du résumé : Toutes, À répondre, Mentions. Les compteurs disent le périmètre affiché. */
export function filterRecap(cards: RecapCard[], filter: RecapFilter): RecapCard[] {
  if (filter === "a-repondre") return cards.filter((c) => c.answered === false);
  if (filter === "mentions") return cards.filter((c) => c.mention);
  return cards;
}

export const recapSeenInput = z.strictObject({
  /** La fin du lot affiché : le repère n'avance jamais au-delà de ce qu'Alex a vu. */
  until: z.coerce.date(),
});

/**
 * Le résumé a été affiché, réussi et visible : le repère avance jusqu'à la fin de ce lot. Il ne recule jamais, et
 * deux consultations simultanées (Mac, iPhone) n'en font qu'une : la plus avancée l'emporte.
 */
export async function markRecapSeen(db: Queryable, input: z.input<typeof recapSeenInput>, actor: Actor, now = new Date()) {
  const data = recapSeenInput.parse(input);
  const until = data.until.getTime() > now.getTime() ? now : data.until;
  return withTransaction(db, async (client) => {
    const moved = await client.query(
      `INSERT INTO message_recap_views (id, seen_until) VALUES (true, $1)
       ON CONFLICT (id) DO UPDATE SET previous_until = message_recap_views.seen_until, seen_until = $1, updated_at = now()
         WHERE message_recap_views.seen_until < $1`,
      [until],
    );
    if (moved.rowCount) await emitEvent(client, { type: "messages.recap_seen", actor, payload: {} });
    return { moved: (moved.rowCount ?? 0) > 0 };
  });
}

export const recapReadInput = z.strictObject({ entryIds: z.array(z.uuid()).min(1).max(2000) });

/**
 * « Marquer les messages résumés comme lus » : pour chaque conversation, jusqu'au dernier message du lot présenté —
 * jamais un message arrivé depuis. La lecture suit ensuite la règle de chaque fil (vers la source seulement si le
 * fil entier est lu).
 */
export async function markRecapRead(db: Queryable, input: z.input<typeof recapReadInput>, actor: Actor) {
  const data = recapReadInput.parse(input);
  const latest = (
    await db.query<{ thread_id: string; id: string }>(
      `SELECT DISTINCT ON (thread_id) thread_id, id FROM message_entries WHERE id = ANY($1) ORDER BY thread_id, sort_key DESC, id DESC`,
      [data.entryIds],
    )
  ).rows;
  let unread = 0;
  for (const row of latest)
    unread += (await setThreadRead(db, { threadId: row.thread_id, upToEntryId: row.id, origin: "geste" }, actor)).unread;
  return { conversations: latest.length, unreadLeft: unread };
}
