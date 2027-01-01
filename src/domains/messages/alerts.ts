import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { notify, type Notification } from "../../lib/notifications/notifications";
import type { PushPayload } from "../../lib/notifications/push";
import { localDate, localTime, weekdayOf } from "../../lib/time";
import { busyBetween } from "../calendar/events";
import {
  ALERT_FIELDS,
  alertContent,
  decideAlert,
  GENERIC_ALERT,
  matchingRules,
  quietPeriodAt,
  type AlertDecision,
  type AlertField,
  type AlertMode,
  type AlertRule,
  type AlertSubject,
  type Gestures,
  type QuietPeriod,
} from "./alert-rules";
import { getThread, THREAD_PLATFORMS, type ThreadSummary } from "./threads";

/**
 * Communication V7, étape 09E (MSG9) : alertes de Messages. La relève range toujours les messages ; seule l'alerte
 * suit les règles. Ce qui arrive pendant une période de tranquillité n'est jamais annoncé après coup.
 *
 * Le journal des notifications ne garde qu'une phrase neutre et le lien du fil : le nom et le début du message, si
 * Alex les a demandés, sont lus au dernier moment, à l'envoi, et la confidentialité y est revérifiée.
 */
export type AlertSettings = {
  defaultMode: AlertMode;
  detailed: boolean;
  fields: AlertField[];
  quietInEvents: boolean;
  gestures: Gestures;
};

export async function alertSettings(db: Queryable): Promise<AlertSettings> {
  const r = (
    await db.query<{
      default_mode: AlertMode;
      detailed: boolean;
      fields: AlertField[];
      quiet_in_events: boolean;
      swipe_left: Gestures["swipeLeft"];
      swipe_right: Gestures["swipeRight"];
      bubble_swipe: boolean;
      long_press: boolean;
      double_tap: Gestures["doubleTap"];
      pull_refresh: boolean;
    }>("SELECT * FROM message_alert_settings")
  ).rows[0]!;
  return {
    defaultMode: r.default_mode,
    detailed: r.detailed,
    fields: r.fields,
    quietInEvents: r.quiet_in_events,
    gestures: {
      swipeLeft: r.swipe_left,
      swipeRight: r.swipe_right,
      bubbleSwipe: r.bubble_swipe,
      longPress: r.long_press,
      doubleTap: r.double_tap,
      pullRefresh: r.pull_refresh,
    },
  };
}

export async function listAlertRules(db: Queryable): Promise<AlertRule[]> {
  const rows = await db.query<{
    id: string;
    thread_id: string | null;
    person_id: string | null;
    context_id: string | null;
    platform: string | null;
    mode: AlertMode;
    through_quiet: boolean;
  }>("SELECT id, thread_id, person_id, context_id, platform, mode, through_quiet FROM message_alert_rules ORDER BY created_at, id");
  return rows.rows.map((r) => ({
    id: r.id,
    scope: r.thread_id ? "conversation" : r.person_id ? "contact" : r.context_id ? "projet" : "plateforme",
    target: (r.thread_id ?? r.person_id ?? r.context_id ?? r.platform)!,
    mode: r.mode,
    throughQuiet: r.through_quiet,
  }));
}

export async function listQuietPeriods(db: Queryable): Promise<QuietPeriod[]> {
  const rows = await db.query<{ id: string; days: number[]; starts: string; ends: string }>(
    `SELECT id, days, to_char(starts_at, 'HH24:MI') AS starts, to_char(ends_at, 'HH24:MI') AS ends FROM message_quiet_periods ORDER BY starts_at, id`,
  );
  return rows.rows.map((r) => ({ id: r.id, days: r.days, startsAt: r.starts, endsAt: r.ends }));
}

/** Pourquoi c'est tranquille en ce moment, ou null. L'agenda ne donne jamais le titre de l'événement. */
export async function quietNow(db: Queryable, now = new Date(), settings?: AlertSettings): Promise<string | null> {
  const period = quietPeriodAt(await listQuietPeriods(db), weekdayOf(localDate(now)) + 1, localTime(now));
  if (period) return `de ${period.startsAt} à ${period.endsAt}`;
  const { quietInEvents } = settings ?? (await alertSettings(db));
  if (!quietInEvents || !(await isModuleEnabled(db, "agenda"))) return null;
  const busy = await busyBetween(db, now, new Date(now.getTime() + 1000));
  return busy.timed.length ? "un événement de l'agenda est en cours" : null;
}

const subjectOf = (t: ThreadSummary): AlertSubject => ({
  threadId: t.id,
  personId: t.personId,
  contextId: t.contextId,
  platform: t.platform,
  privateMode: t.privateMode,
  excluded: t.excluded,
  direct: t.kind === "direct",
});

/** Au-delà, un message relevé est du rattrapage : une seule alerte groupée pour tout. */
const LATE_MS = 30 * 60_000;

/** La clé d'une alerte propre à une conversation : une seule à la fois, remplacée par la suivante. */
export const threadAlertKey = (threadId: string) => `messages:fil:${threadId}`;
const threadOfHref = (href: string | null) => /^\/messages\?fil=([0-9a-f-]{36})$/.exec(href ?? "")?.[1] ?? null;

/**
 * Après une relève (`fresh` : conversation → heure de son dernier message reçu) : une alerte par conversation qui a une règle (ou l'affichage détaillé), et une seule alerte
 * groupée pour tout le reste. Une conversation silencieuse n'en crée aucune, nulle part : ses non-lus suffisent.
 */
export async function alertThreads(
  db: Queryable,
  keys: Keyring,
  fresh: ReadonlyMap<string, string>,
  now = new Date(),
): Promise<AlertDecision[]> {
  if (!fresh.size) return [];
  const settings = await alertSettings(db);
  const rules = await listAlertRules(db);
  const quiet = await quietNow(db, now, settings);
  const decisions: AlertDecision[] = [];
  let grouped = false;
  for (const [id, sentAt] of fresh) {
    const thread = await getThread(db, keys, id);
    // Une conversation en sourdine ne sonne jamais, quelle que soit la règle.
    if (!thread || thread.muted) continue;
    // Le Mac se réveille : ce qui date ne sonne pas conversation par conversation, et ce qui est arrivé pendant une
    // période de tranquillité ne sonne pas non plus une fois celle-ci finie.
    const sent = new Date(sentAt);
    const late = now.getTime() - sent.getTime() > LATE_MS;
    const decision = decideAlert(subjectOf(thread), rules, {
      defaultMode: settings.defaultMode,
      quiet: quiet ?? (late ? await quietNow(db, sent, settings) : null),
    });
    decisions.push(decision);
    if (!decision.alert) continue;
    if (late || (!decision.rule && !settings.detailed)) {
      grouped = true;
      continue;
    }
    await closeThreadAlert(db, id);
    await notify(db, {
      level: "info",
      ...GENERIC_ALERT,
      source: "messages",
      href: `/messages?fil=${id}`,
      dedupeKey: threadAlertKey(id),
      push: true,
    });
  }
  if (grouped)
    await notify(db, {
      level: "info",
      ...GENERIC_ALERT,
      source: "messages",
      href: "/messages",
      // Une seule alerte groupée non lue à la fois : une relève toutes les deux minutes n'empile rien.
      dedupeKey: "messages:nouveaux",
      push: true,
    });
  return decisions;
}

/** La conversation est lue (ou une alerte plus récente la remplace) : son alerte n'attend plus. */
export async function closeThreadAlert(db: Queryable, threadId: string): Promise<void> {
  await db.query("UPDATE notifications SET read_at = now() WHERE dedupe_key = $1 AND read_at IS NULL", [threadAlertKey(threadId)]);
}

/** Un échange Slack : les règles de sa conversation s'il en a une (message privé), sinon le contact et le projet choisis. */
export async function slackAlertAllowed(db: Queryable, waitingIds: readonly string[], now = new Date()): Promise<boolean> {
  if (!waitingIds.length) return false;
  const settings = await alertSettings(db);
  const rules = await listAlertRules(db);
  const quiet = await quietNow(db, now, settings);
  const rows = await db.query<{
    kind: string;
    person_id: string | null;
    context_id: string | null;
    thread_id: string | null;
    private: boolean;
    excluded: boolean;
  }>(
    `SELECT w.kind, w.person_id, w.context_id, w.thread_id, coalesce(t.private_mode, false) AS private, t.excluded_at IS NOT NULL AS excluded
       FROM slack_waiting w LEFT JOIN message_threads t ON t.id = w.thread_id WHERE w.id = ANY($1::text[]) AND w.status = 'waiting'`,
    [waitingIds],
  );
  return rows.rows.some(
    (r) =>
      decideAlert(
        {
          threadId: r.thread_id,
          personId: r.person_id,
          contextId: r.context_id,
          platform: "Slack",
          privateMode: r.private,
          excluded: r.excluded,
          direct: r.kind === "dm",
        },
        rules,
        { defaultMode: settings.defaultMode, quiet },
      ).alert,
  );
}

async function factsOf(db: Queryable, thread: ThreadSummary, rules: readonly AlertRule[]) {
  const person = thread.personId
    ? (await db.query<{ title: string }>("SELECT title FROM items WHERE id = $1 AND archived_at IS NULL", [thread.personId])).rows[0]?.title
    : null;
  const project = thread.contextId
    ? (await listContexts(db)).find((c) => c.id === thread.contextId && !c.archived_at && isProjectContext(c))?.label
    : null;
  const last = thread.last?.direction === "in" ? thread.last : null;
  const text = last ? last.text || (last.media ? "Pièce jointe" : "") : "";
  return {
    name: (thread.kind === "direct" ? person : null) ?? thread.title,
    platform: thread.platform,
    project: project ?? null,
    excerpt: text ? (thread.kind !== "direct" && last?.author ? `${last.author.split(" ")[0]} : ${text}` : text) : null,
    unread: thread.unread,
    priority: thread.favorite || matchingRules(rules, subjectOf(thread)).some((r) => r.throughQuiet),
    due: thread.due,
  };
}

/**
 * Le contenu poussé sur l'appareil, calculé à l'envoi et jamais enregistré. Une conversation passée en privé, exclue
 * ou lue entre-temps retombe sur la phrase neutre. Null : ce n'est pas une alerte de conversation.
 */
export async function threadPushPayload(db: Queryable, keys: Keyring, notification: Notification): Promise<PushPayload | null> {
  const threadId = notification.source === "messages" ? threadOfHref(notification.href) : null;
  if (!threadId) return null;
  const base = { href: notification.href!, tag: `fil-${threadId}`, reply: true };
  const settings = await alertSettings(db);
  const thread = settings.detailed ? await getThread(db, keys, threadId) : null;
  if (!thread || thread.privateMode || thread.excluded || notification.read_at) return { ...base, ...GENERIC_ALERT };
  return { ...base, ...alertContent(true, settings.fields, await factsOf(db, thread, await listAlertRules(db))) };
}

/** Réglages : ce qui se passerait maintenant pour cette conversation, la règle gagnante et l'alerte telle qu'elle s'afficherait. */
export async function previewAlert(db: Queryable, keys: Keyring, threadId: string, now = new Date()) {
  const thread = await getThread(db, keys, threadId);
  if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");
  const settings = await alertSettings(db);
  const rules = await listAlertRules(db);
  const decision = decideAlert(subjectOf(thread), rules, { defaultMode: settings.defaultMode, quiet: await quietNow(db, now, settings) });
  return {
    alert: decision.alert,
    reason: decision.reason,
    content: decision.alert ? alertContent(settings.detailed, settings.fields, await factsOf(db, thread, rules)) : null,
  };
}

// ── Écritures ────────────────────────────────────────────────────────────────────────────────

const changed = (db: Queryable, actor: Actor, part: "content" | "rule" | "quiet" | "gestures") =>
  emitEvent(db, { type: "messages.alerts_changed", actor, payload: { part } });

export const alertSettingsInput = z.strictObject({
  defaultMode: z.enum(["notify", "silent"]),
  detailed: z.boolean(),
  fields: z
    .array(z.enum(ALERT_FIELDS))
    .max(ALERT_FIELDS.length)
    .transform((f) => [...new Set(f)]),
  quietInEvents: z.boolean(),
});

export async function saveAlertSettings(db: Queryable, input: z.input<typeof alertSettingsInput>, actor: Actor) {
  const data = alertSettingsInput.parse(input);
  return withTransaction(db, async (client) => {
    await client.query(
      "UPDATE message_alert_settings SET default_mode = $1, detailed = $2, fields = $3, quiet_in_events = $4, updated_at = now()",
      [data.defaultMode, data.detailed, data.fields, data.quietInEvents],
    );
    await changed(client, actor, "content");
    return { saved: true };
  });
}

const ruleTarget = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("conversation"), target: z.uuid() }),
  z.strictObject({ scope: z.literal("contact"), target: z.uuid() }),
  z.strictObject({ scope: z.literal("projet"), target: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/) }),
  z.strictObject({ scope: z.literal("plateforme"), target: z.enum(THREAD_PLATFORMS) }),
]);
const RULE_COLUMN = { conversation: "thread_id", contact: "person_id", projet: "context_id", plateforme: "platform" } as const;
export const alertRuleInput = z.strictObject({
  on: ruleTarget,
  /** « default » retire la règle. */
  mode: z.enum(["notify", "always", "silent", "default"]),
});

/** Une règle par cible : la nouvelle remplace l'ancienne. */
export async function setAlertRule(db: Queryable, input: z.input<typeof alertRuleInput>, actor: Actor) {
  const { on, mode } = alertRuleInput.parse(input);
  const column = RULE_COLUMN[on.scope];
  return withTransaction(db, async (client) => {
    if (mode === "default") await client.query(`DELETE FROM message_alert_rules WHERE ${column} = $1`, [on.target]);
    else {
      const exists = {
        conversation: "SELECT 1 FROM message_threads WHERE id::text = $1",
        contact:
          "SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id::text = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL",
        projet: null,
        plateforme: null,
      }[on.scope];
      const known =
        on.scope === "projet"
          ? (await listContexts(client)).some((c) => c.id === on.target && !c.archived_at && isProjectContext(c))
          : exists === null || (await client.query(exists, [on.target])).rowCount !== 0;
      if (!known) throw new AppError("NOT_FOUND", "Cette cible n'existe pas ou plus.");
      await client.query(
        `INSERT INTO message_alert_rules (${column}, mode, through_quiet) VALUES ($1, $2, $3)
         ON CONFLICT (${column}) DO UPDATE SET mode = excluded.mode, through_quiet = excluded.through_quiet`,
        [on.target, mode === "silent" ? "silent" : "notify", mode === "always"],
      );
    }
    await changed(client, actor, "rule");
    return { saved: true };
  });
}

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure attendue : HH:MM.");
export const quietPeriodInput = z
  .strictObject({
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1, "Choisis au moins un jour.")
      .max(7)
      .transform((d) => [...new Set(d)].sort()),
    startsAt: clock,
    endsAt: clock,
  })
  .refine((p) => p.startsAt !== p.endsAt, "Le début et la fin sont identiques.");

export async function addQuietPeriod(db: Queryable, input: z.input<typeof quietPeriodInput>, actor: Actor) {
  const data = quietPeriodInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query<{ id: string }>(
      "INSERT INTO message_quiet_periods (days, starts_at, ends_at) VALUES ($1, $2, $3) RETURNING id",
      [data.days, data.startsAt, data.endsAt],
    );
    await changed(client, actor, "quiet");
    return { id: row.rows[0]!.id };
  });
}

export async function removeQuietPeriod(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query("DELETE FROM message_quiet_periods WHERE id = $1", [id]);
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Période introuvable.");
    await changed(client, actor, "quiet");
    return { removed: true };
  });
}

const rowGesture = z.enum(["archiver", "lu", "aucun"]);
export const gesturesInput = z.strictObject({
  swipeLeft: rowGesture,
  swipeRight: rowGesture,
  bubbleSwipe: z.boolean(),
  longPress: z.boolean(),
  doubleTap: z.enum(["actions", "repondre", "aucun"]),
  pullRefresh: z.boolean(),
});

export async function saveGestures(db: Queryable, input: z.input<typeof gesturesInput>, actor: Actor) {
  const g = gesturesInput.parse(input);
  return withTransaction(db, async (client) => {
    await client.query(
      `UPDATE message_alert_settings SET swipe_left = $1, swipe_right = $2, bubble_swipe = $3, long_press = $4, double_tap = $5,
              pull_refresh = $6, updated_at = now()`,
      [g.swipeLeft, g.swipeRight, g.bubbleSwipe, g.longPress, g.doubleTap, g.pullRefresh],
    );
    await changed(client, actor, "gestures");
    return { saved: true };
  });
}
