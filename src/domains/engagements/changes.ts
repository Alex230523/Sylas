import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { addDays, daysBetween, isLocalDate, isLocalTime, localDate, localTime, startOfLocalDay, zonedTimeToInstant } from "../../lib/time";
import {
  deleteLocalEvent,
  deleteOccurrence,
  eventInvitation,
  eventVersion,
  getCalendarEvent,
  listOccurrences,
  updateLocalEvent,
  type OccurrenceView,
} from "../calendar/events";
import { foldText } from "../tasks/quick-add";
import { changeIn, commonWords, topicWords, type ChangeSignal, type Stage } from "./detect";
import { messageTexts, type SourceText } from "./sources";

/**
 * Changements de programme (Communication V7, MSG9, étape 12C) : ce qu'une conversation dit d'un événement déjà à
 * l'agenda. L'agenda ne bouge qu'après la validation d'Alex, sur la version qu'il a sous les yeux.
 */
const MESSAGE_DAYS = 21;
const AHEAD_DAYS = 60;
/** Au-delà, « finalement 11 h » ne suit plus la même discussion. */
const FOLLOW_DAYS = 7;

export type ChangeStep = { entryId: string; author: string; at: string; href: string; text: string; stage: Stage; withdrawn: boolean };
export type ChangeEvent = {
  id: string;
  title: string;
  occurrence: string;
  /** Pour revérifier, au moment d'appliquer, que l'événement n'a pas bougé. */
  version: string;
  date: string;
  time: string | null;
  location: string | null;
  recurring: boolean;
  writable: boolean;
  invited: number;
  calendarName: string;
};
export type ProgramChange = {
  key: string;
  threadId: string;
  threadTitle: string;
  platform: string;
  /** Le dernier message du changement : répondre vaut jusqu'à lui, un nouveau message rouvre la question. */
  entryId: string;
  stage: Stage;
  cancelled: boolean;
  date: string | null;
  time: string | null;
  place: string | null;
  vague: string | null;
  /** Un seul événement possible, ou plusieurs : alors Alex dit lequel. */
  events: ChangeEvent[];
  steps: ChangeStep[];
};

type Scored = { event: OccurrenceView; score: number };

function score(signal: ChangeSignal, text: SourceText, event: OccurrenceView, title: string[]): number {
  const said = [...signal.words, ...topicWords(text.threadTitle), ...topicWords(text.who)];
  const named = commonWords(title, [...new Set(said)]).length;
  const sameDay = signal.date === localDate(event.start);
  const sameHour = signal.oldTime !== null && !event.allDay && signal.oldTime === localTime(event.start);
  const facts = Math.min(named, 2) * 2 + Number(sameDay) * 2 + Number(sameHour) * 2;
  // Le projet départage deux événements ; à lui seul il ne prouve rien.
  return facts && facts + Number(text.contextId !== null && text.contextId === event.contextId);
}

/** Une proposition de rendez-vous n'est pas un changement : il lui faut un lien plus fort avec l'événement. */
const enough = (signal: ChangeSignal) => (signal.moves ? 2 : 4);

export async function listChanges(db: Queryable, keys: Keyring, now = new Date()): Promise<ProgramChange[]> {
  if (!(await isModuleEnabled(db, "agenda"))) return [];
  const { texts } = await messageTexts(db, keys, { since: new Date(now.getTime() - MESSAGE_DAYS * 86_400_000) });
  const signals = texts.flatMap((text) => {
    const signal = changeIn(text.text, text.at);
    return signal ? [{ text, signal }] : [];
  });
  if (!signals.length) return [];
  const occurrences = (
    await listOccurrences(db, startOfLocalDay(localDate(now)), startOfLocalDay(addDays(localDate(now), AHEAD_DAYS)))
  ).filter((o) => o.status !== "cancelled" && o.end > now);
  const titles = new Map(occurrences.map((o) => [o.eventId, topicWords(o.title)]));
  const answers = new Map(
    (
      await db.query<{ thread_id: string; event_item_id: string; up_to_sort_key: string }>(
        "SELECT thread_id, event_item_id, up_to_sort_key FROM message_change_answers",
      )
    ).rows.map((r) => [`${r.thread_id}/${r.event_item_id}`, r.up_to_sort_key]),
  );
  type Group = { events: OccurrenceView[]; steps: { text: SourceText; signal: ChangeSignal }[] };
  const groups: Group[] = [];
  for (const { text, signal } of signals) {
    const scored: Scored[] = occurrences
      .map((event) => ({ event, score: score(signal, text, event, titles.get(event.eventId)!) }))
      .filter((s) => s.score >= enough(signal));
    const best = Math.max(0, ...scored.map((s) => s.score));
    const seen = new Set<string>();
    const events = scored
      .filter((s) => s.score === best)
      .map((s) => s.event)
      // Une série nommée sans date : sa prochaine fois.
      .filter((e) => !seen.has(e.eventId) && seen.add(e.eventId));
    const open = groups.findLast(
      (g) => g.steps[0]!.text.thread === text.thread && text.at.getTime() - g.steps.at(-1)!.text.at.getTime() < FOLLOW_DAYS * 86_400_000,
    );
    // La suite d'une même discussion (« non, 11 h plutôt ») ne renomme pas l'événement.
    if (open && (!events.length || open.events.some((e) => events.some((x) => x.eventId === e.eventId)))) {
      const both = open.events.filter((e) => events.some((x) => x.eventId === e.eventId));
      if (both.length) open.events = both;
      open.steps.push({ text, signal });
    } else if (events.length && !signal.withdrawn) groups.push({ events: events.slice(0, 5), steps: [{ text, signal }] });
  }
  const out: ProgramChange[] = [];
  for (const g of groups) {
    const events = g.events;
    // Déjà répondu pour un événement : seuls les messages venus après comptent.
    const answered = g.events
      .map((e) => answers.get(`${g.steps[0]!.text.thread}/${e.eventId}`) ?? "")
      .sort()
      .at(-1)!;
    const steps = g.steps.filter((s) => s.text.sortKey > answered);
    if (!steps.length) continue;
    const state = {
      cancelled: false,
      date: null as string | null,
      time: null as string | null,
      place: null as string | null,
      vague: null as string | null,
    };
    for (const { signal } of steps) {
      if (signal.withdrawn) Object.assign(state, { cancelled: false, date: null, time: null, place: null, vague: null });
      else if (signal.cancelled) Object.assign(state, { cancelled: true, date: null, time: null, place: null, vague: null });
      else {
        state.cancelled = false;
        state.time = signal.time ?? state.time;
        state.place = signal.place ?? state.place;
        state.vague = signal.vague ?? state.vague;
        // Le jour cité est celui de l'événement (« samedi, c'est à 11 h ») ou un nouveau jour.
        if (signal.date) state.date = events.some((e) => localDate(e.start) === signal.date) ? null : signal.date;
      }
    }
    const differs = (e: OccurrenceView) =>
      state.cancelled ||
      state.vague !== null ||
      (state.date !== null && state.date !== localDate(e.start)) ||
      (state.time !== null && (e.allDay || state.time !== localTime(e.start))) ||
      (state.place !== null && foldText(state.place) !== foldText(e.location ?? ""));
    // Retiré ensuite, ou déjà à l'agenda : il n'y a plus rien à changer.
    const left = events.filter(differs);
    if (!left.length) continue;
    const last = steps.at(-1)!;
    out.push({
      key: `${last.text.thread}/${left[0]!.eventId}`,
      threadId: last.text.thread,
      threadTitle: last.text.threadTitle,
      platform: last.text.place,
      entryId: last.text.ref.id,
      stage: last.signal.stage,
      ...state,
      events: await Promise.all(
        left.map(async (e) => ({
          id: e.eventId,
          title: e.title,
          occurrence: e.start.toISOString(),
          version: (await eventVersion(db, e.eventId)) ?? "",
          date: localDate(e.start),
          time: e.allDay ? null : localTime(e.start),
          location: e.location,
          recurring: e.recurring,
          writable: e.writable,
          invited: (await eventInvitation(db, e.eventId))?.invited.length ?? 0,
          calendarName: e.calendarName,
        })),
      ),
      steps: steps.map(({ text, signal }) => ({
        entryId: text.ref.id,
        author: text.mine ? "Vous" : text.who,
        at: text.at.toISOString(),
        href: text.href,
        text: signal.text,
        stage: signal.stage,
        withdrawn: signal.withdrawn,
      })),
    });
  }
  return out.sort((a, b) => a.events[0]!.occurrence.localeCompare(b.events[0]!.occurrence));
}

const target = { entryId: z.uuid(), eventId: z.uuid() };
export const changeInput = z.discriminatedUnion("answer", [
  z.strictObject({ answer: z.literal("ignored"), ...target }),
  z.strictObject({
    answer: z.literal("applied"),
    ...target,
    occurrence: z.coerce.date(),
    version: z.string().min(1).max(64),
    cancel: z.boolean().default(false),
    date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ").optional(),
    time: z.string().refine(isLocalTime, "heure attendue au format HH:MM").nullable().optional(),
    location: z.string().trim().max(500).nullable().optional(),
    /** Une série, un événement avec des invités : Alex a vu ce que cela entraîne. */
    seriesSeen: z.boolean().default(false),
    guestsSeen: z.boolean().default(false),
  }),
]);

export async function answerChange(db: Queryable, input: z.input<typeof changeInput>, actor: Actor, now = new Date()) {
  const data = changeInput.parse(input);
  return withTransaction(db, async (client) => {
    const entry = (
      await client.query<{ thread_id: string; sort_key: string }>(
        `SELECT e.thread_id, e.sort_key FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
          WHERE e.id = $1 AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode`,
        [data.entryId],
      )
    ).rows[0];
    if (!entry) throw new AppError("NOT_FOUND", "Ce message n'existe plus.");
    const event = await getCalendarEvent(client, data.eventId);
    if (!event) throw new AppError("NOT_FOUND", "Cet événement n'est plus à l'agenda.");
    if (data.answer === "applied") {
      if ((await eventVersion(client, data.eventId, { lock: true })) !== data.version)
        throw new AppError("CONFLICT", "L'événement a changé entre-temps : recharge la page et relis le changement.");
      const invited = (await eventInvitation(client, data.eventId))?.invited.length ?? 0;
      if (invited && !data.guestsSeen)
        throw new AppError("INVALID_INPUT", "Cet événement a des invités : confirme que le changement peut leur être annoncé.");
      if (data.cancel) {
        if (event.recurring) await deleteOccurrence(client, event.id, { occurrence: data.occurrence, scope: "this" }, actor, now);
        else await deleteLocalEvent(client, event.id, actor);
      } else {
        const patch: Parameters<typeof updateLocalEvent>[2] = {};
        if (data.location !== undefined && (data.location || null) !== event.location) {
          if (event.recurring && !data.seriesSeen)
            throw new AppError("INVALID_INPUT", "Le lieu d'une série change pour toutes ses dates : confirme-le.");
          patch.location = data.location || null;
        }
        const date = data.date ?? localDate(data.occurrence);
        const time = data.time === undefined ? (event.allDay ? null : localTime(data.occurrence)) : data.time;
        if (date !== localDate(data.occurrence) || time !== (event.allDay ? null : localTime(data.occurrence))) {
          // La durée ne change pas ; un événement d'une journée qui reçoit une heure dure une heure.
          if (time === null) {
            const days = event.allDay ? daysBetween(localDate(event.start), localDate(event.end)) : 1;
            Object.assign(patch, { allDay: true, startDate: date, endDate: addDays(date, Math.max(days, 1) - 1) });
          } else {
            const length = event.allDay ? 3_600_000 : event.end.getTime() - event.start.getTime();
            const end = new Date(zonedTimeToInstant(date, time).getTime() + length);
            Object.assign(patch, { allDay: false, startDate: date, startTime: time, endDate: localDate(end), endTime: localTime(end) });
          }
        }
        if (!Object.keys(patch).length) throw new AppError("INVALID_INPUT", "Rien ne change : l'agenda dit déjà cela.");
        await updateLocalEvent(client, event.id, patch, actor, now);
      }
    }
    await client.query(
      `INSERT INTO message_change_answers (thread_id, event_item_id, up_to_sort_key, answer)
       -- Un événement jamais envoyé à iCloud disparaît tout de suite : il n'y a plus rien à retenir.
       SELECT $1, id, $3, $4 FROM items WHERE id = $2
       ON CONFLICT (thread_id, event_item_id) DO UPDATE SET up_to_sort_key = greatest(message_change_answers.up_to_sort_key, EXCLUDED.up_to_sort_key),
         answer = EXCLUDED.answer, answered_at = now()`,
      [entry.thread_id, data.eventId, entry.sort_key, data.answer],
    );
    await emitEvent(client, {
      type: "engagements.changed",
      actor,
      itemId: data.eventId,
      payload: { what: "changement", state: data.answer },
    });
    return { saved: true };
  });
}
