import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { localDate, zonedTimeToInstant } from "../../lib/time";
import { createLocalEvent } from "../calendar/events";
import { sentences } from "./detect";
import { meetingIn } from "./meeting-detect";
import { messageTexts, sentenceHash } from "./sources";

/**
 * « SYLAS propose » (31/12/2026, maquette « À valider · Messages », nouveauté 1) : un rendez-vous lu dans une
 * conversation, qu'Alex ajoute à l'agenda en un clic ou ignore. Rien n'est créé sans lui. Seule sa réponse
 * s'enregistre (une empreinte, jamais la phrase) ; la proposition, elle, est relue à chaque fois.
 */
export const MEETING_DAYS = 14;
const DEFAULT_MINUTES = 60;

export type MeetingProposal = {
  key: string;
  entryId: string;
  title: string;
  date: string;
  time: string;
};

type Thread = { hidden: boolean; direct: boolean; personId: string | null; name: string | null };

async function threadOf(db: Queryable, threadId: string): Promise<Thread> {
  const row = (
    await db.query<{ hidden: boolean; direct: boolean; person_id: string | null; name: string | null }>(
      `SELECT t.private_mode OR t.excluded_at IS NOT NULL OR t.muted_at IS NOT NULL AS hidden, t.kind = 'direct' AS direct, t.person_id, pi.title AS name
         FROM message_threads t LEFT JOIN items pi ON pi.id = t.person_id AND pi.archived_at IS NULL WHERE t.id = $1`,
      [threadId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Conversation introuvable.");
  return { hidden: row.hidden, direct: row.direct, personId: row.name ? row.person_id : null, name: row.name };
}

/** Les rendez-vous à venir lus dans la conversation, sans réponse d'Alex et absents de l'agenda. Le plus récent d'abord. */
async function candidates(db: Queryable, keys: Keyring, threadId: string, thread: Thread, now: Date): Promise<MeetingProposal[]> {
  // Mode privé, conversation exclue ou en sourdine : elle se lit, rien n'en est tiré. Sans agenda, rien à proposer.
  if (thread.hidden || !(await isModuleEnabled(db, "agenda"))) return [];
  const { texts } = await messageTexts(db, keys, { since: new Date(now.getTime() - MEETING_DAYS * 86_400_000), threadId });
  const today = localDate(now);
  const found: MeetingProposal[] = [];
  for (const t of texts) {
    for (const s of sentences(t.text)) {
      const signal = meetingIn(s, t.at);
      if (!signal || signal.date < today) continue;
      found.push({
        key: sentenceHash(`${t.ref.id}/${s}`),
        entryId: t.ref.id,
        title: signal.title || (thread.direct && thread.name ? `Rendez-vous avec ${thread.name}` : "Rendez-vous"),
        date: signal.date,
        time: signal.time,
      });
    }
  }
  if (!found.length) return [];
  const answered = new Set(
    (
      await db.query<{ proposal_key: string }>(
        "SELECT proposal_key FROM message_meeting_answers WHERE thread_id = $1 AND proposal_key = ANY($2)",
        [threadId, found.map((f) => f.key)],
      )
    ).rows.map((r) => r.proposal_key),
  );
  // Déjà à l'agenda à cette heure-là : rien à proposer.
  const starts = found.map((f) => zonedTimeToInstant(f.date, f.time));
  const taken = new Set(
    (
      await db.query<{ starts_at: Date }>(
        `SELECT DISTINCT o.starts_at FROM calendar_occurrences o JOIN items i ON i.id = o.event_item_id AND i.archived_at IS NULL
          WHERE o.starts_at = ANY($1::timestamptz[])`,
        [starts],
      )
    ).rows.map((r) => r.starts_at.getTime()),
  );
  const seen = new Set<string>();
  return found
    .filter((f, i) => !answered.has(f.key) && !taken.has(starts[i]!.getTime()))
    .reverse()
    .filter((f) => {
      // Le même moment redit dans deux messages : une seule proposition, celle du plus récent.
      const moment = `${f.date} ${f.time}`;
      if (seen.has(moment)) return false;
      seen.add(moment);
      return true;
    });
}

export async function threadMeeting(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  now = new Date(),
): Promise<{ proposal: MeetingProposal | null }> {
  const thread = await threadOf(db, threadId);
  return { proposal: (await candidates(db, keys, threadId, thread, now))[0] ?? null };
}

export const meetingAnswerInput = z.strictObject({
  threadId: z.uuid(),
  /** L'empreinte reçue avec la proposition : le navigateur n'envoie ni titre ni date, SYLAS relit la conversation. */
  key: z.string().regex(/^[0-9a-f]{64}$/),
  answer: z.enum(["add", "ignore"]),
});

export async function answerMeeting(
  db: Queryable,
  keys: Keyring,
  input: z.input<typeof meetingAnswerInput>,
  actor: Actor,
  now = new Date(),
): Promise<{ answer: "added" | "ignored"; eventId: string | null }> {
  const data = meetingAnswerInput.parse(input);
  return withTransaction(db, async (client) => {
    const thread = await threadOf(client, data.threadId);
    const proposal = (await candidates(client, keys, data.threadId, thread, now)).find((p) => p.key === data.key);
    if (!proposal) throw new AppError("CONFLICT", "Cette proposition n'est plus d'actualité.");
    const answer = data.answer === "add" ? "added" : "ignored";
    const first = await client.query(
      `INSERT INTO message_meeting_answers (thread_id, proposal_key, answer) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [data.threadId, data.key, answer],
    );
    // Deux clics en même temps : le second ne crée pas un second événement.
    if (!first.rowCount) throw new AppError("CONFLICT", "Cette proposition a déjà reçu une réponse.");
    let eventId: string | null = null;
    if (answer === "added") {
      const event = await createLocalEvent(
        client,
        {
          title: proposal.title,
          startDate: proposal.date,
          startTime: proposal.time,
          durationMinutes: DEFAULT_MINUTES,
          peopleIds: thread.direct && thread.personId ? [thread.personId] : [],
        },
        actor,
        now,
      );
      eventId = event.id;
      await client.query("UPDATE message_meeting_answers SET event_item_id = $3 WHERE thread_id = $1 AND proposal_key = $2", [
        data.threadId,
        data.key,
        eventId,
      ]);
    }
    await emitEvent(client, { type: "engagements.changed", actor, payload: { what: "rendez-vous", state: answer } });
    return { answer, eventId };
  });
}
