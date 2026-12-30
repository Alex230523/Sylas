import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { localDate } from "../../lib/time";
import { listCalendars } from "../calendar/calendars";
import { createLocalEvent, deleteLocalEvent, updateLocalEvent } from "../calendar/events";

/**
 * Objectif de course relié au reste (29/12/2026, demande d'Alex) : le jour de la course dans l'agenda, et les
 * mails de l'épreuve rassemblés sur l'objectif. Tout passe par des liens universels (`item_links`) :
 *   - objectif → événement « planned_in » : le rendez-vous « journée entière » du jour de la course ;
 *   - objectif ↔ mail « related » : les mails qu'Alex a reliés.
 * Rien n'est copié : l'événement vit dans l'Agenda, le mail dans Mails.
 */

export type RaceEvent = { id: string; date: string; title: string };

type GoalRow = { title: string; event_name: string | null; race_on: string | null; kind: string };

async function raceGoal(db: Queryable, goalId: string): Promise<GoalRow> {
  const row = (
    await db.query<GoalRow>(
      `SELECT i.title, g.event_name, g.race_on::text AS race_on, g.kind
         FROM sport_goals g JOIN items i ON i.id = g.item_id WHERE g.item_id = $1 AND i.archived_at IS NULL`,
      [goalId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "objectif introuvable");
  if (row.kind !== "race" || !row.race_on) throw new AppError("INVALID_INPUT", "seule une course datée a son jour dans l'agenda");
  return row;
}

/** Le rendez-vous du jour de la course, s'il existe encore (ni supprimé, ni en cours de suppression). */
export async function raceEventOf(db: Queryable, goalId: string): Promise<RaceEvent | null> {
  const row = (
    await db.query<{ id: string; title: string; starts_at: Date }>(
      `SELECT e.item_id AS id, i.title, e.starts_at
         FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id JOIN items i ON i.id = e.item_id
        WHERE l.from_item_id = $1 AND l.relation = 'planned_in' AND i.archived_at IS NULL AND e.sync_state <> 'pending_delete'
        ORDER BY e.starts_at LIMIT 1`,
      [goalId],
    )
  ).rows[0];
  return row ? { id: row.id, title: row.title, date: localDate(row.starts_at) } : null;
}

/** Un calendrier accepte-t-il les écritures ? Sans lui, l'objectif existe quand même, sans rendez-vous. */
export async function canPlaceRace(db: Queryable): Promise<boolean> {
  return (await listCalendars(db)).some((c) => c.writable && c.syncEnabled);
}

/**
 * Inscrit le jour de la course dans l'agenda (journée entière), une seule fois. Rend null si aucun calendrier
 * n'accepte d'écriture : ce n'est pas une erreur, l'objectif reste entier.
 */
export async function placeRaceInAgenda(db: Queryable, goalId: string, actor: Actor): Promise<RaceEvent | null> {
  return withTransaction(db, async (client) => {
    const goal = await raceGoal(client, goalId);
    const existing = await raceEventOf(client, goalId);
    if (existing) return existing;
    if (!(await canPlaceRace(client))) return null;
    const title = goal.event_name ?? goal.title;
    const event = await createLocalEvent(client, { title, allDay: true, startDate: goal.race_on!, contextId: "sport" }, actor);
    await linkItems(client, { fromItemId: goalId, toItemId: event.id, relation: "planned_in" }, actor);
    return { id: event.id, title, date: goal.race_on! };
  });
}

/** L'objectif a changé (jour, nom) : son rendez-vous suit. Sans rendez-vous, rien. */
export async function syncRaceEvent(db: Queryable, goalId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    // Le rendez-vous d'abord : un objectif de volume n'en a pas, et ce n'est pas une erreur.
    const event = await raceEventOf(client, goalId);
    if (!event) return;
    const goal = await raceGoal(client, goalId);
    const title = goal.event_name ?? goal.title;
    if (event.date === goal.race_on && event.title === title) return;
    await updateLocalEvent(client, event.id, { title, allDay: true, startDate: goal.race_on!, endDate: null }, actor);
  });
}

/** L'objectif est retiré : son rendez-vous aussi (dans SYLAS tout de suite, puis dans Apple Calendar). */
export async function removeRaceEvent(db: Queryable, goalId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const event = await raceEventOf(client, goalId);
    if (event) await deleteLocalEvent(client, event.id, actor);
  });
}

/**
 * L'autre sens : le rendez-vous a été déplacé dans l'agenda (ou sur l'iPhone) → le jour de la course suit. Un
 * résultat confirmé ne bouge plus ; un objectif atteint ou abandonné non plus. Rend les objectifs déplacés.
 */
export async function followAgenda(db: Queryable, actor: Actor): Promise<string[]> {
  return withTransaction(db, async (client) => {
    const rows = (
      await client.query<{ goal_id: string; race_on: string; starts_at: Date }>(
        `SELECT g.item_id AS goal_id, g.race_on::text AS race_on, e.starts_at
           FROM sport_goals g
           JOIN items gi ON gi.id = g.item_id AND gi.archived_at IS NULL
           JOIN item_links l ON l.from_item_id = g.item_id AND l.relation = 'planned_in'
           JOIN calendar_events e ON e.item_id = l.to_item_id AND e.sync_state <> 'pending_delete' AND NOT e.recurring
           JOIN items ei ON ei.id = e.item_id AND ei.archived_at IS NULL
          WHERE g.kind = 'race' AND g.status = 'active' AND g.result_confirmed_at IS NULL
          FOR UPDATE OF g`,
      )
    ).rows;
    const moved: string[] = [];
    for (const row of rows) {
      const day = localDate(row.starts_at);
      if (day === row.race_on) continue;
      await client.query(`UPDATE sport_goals SET race_on = $2 WHERE item_id = $1`, [row.goal_id, day]);
      await client.query(`UPDATE items SET occurred_at = $2, updated_at = now() WHERE id = $1`, [
        row.goal_id,
        new Date(`${day}T12:00:00Z`),
      ]);
      await emitEvent(client, { type: "item.updated", actor, itemId: row.goal_id, payload: { fields: ["raceOn"] } });
      moved.push(row.goal_id);
    }
    return moved;
  });
}

// ── Mails de l'épreuve ───────────────────────────────────────────────────────────────────────────

export type GoalMail = { id: string; linkId: string | null; subject: string; from: string; receivedAt: Date };

/** Les mails reliés à l'objectif, les plus récents d'abord. */
export async function linkedGoalMails(db: Queryable, goalId: string): Promise<GoalMail[]> {
  const rows = (
    await db.query<{ id: string; link_id: string; subject: string; from_name: string | null; from_address: string; received_at: Date }>(
      `SELECT m.item_id AS id, l.id AS link_id, m.subject, m.from_name, m.from_address, m.received_at
         FROM item_links l
         JOIN mail_messages m ON m.item_id = CASE WHEN l.from_item_id = $1 THEN l.to_item_id ELSE l.from_item_id END
         JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
        WHERE l.relation = 'related' AND $1 IN (l.from_item_id, l.to_item_id)
        ORDER BY m.received_at DESC LIMIT 50`,
      [goalId],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    linkId: r.link_id,
    subject: r.subject,
    from: r.from_name ?? r.from_address,
    receivedAt: r.received_at,
  }));
}

/** Les mots qui cherchent : le nom de l'épreuve, sinon le titre ; trop court (moins de 4 lettres), on ne propose rien. */
export function mailSearchTerm(goal: { title: string; eventName: string | null }): string | null {
  const term = (goal.eventName ?? goal.title).trim();
  return term.length >= 4 ? term : null;
}

/**
 * Les mails que SYLAS propose de relier : ceux dont l'objet cite l'épreuve, ni spam ni corbeille, pas encore
 * reliés. Une simple recherche de texte, sans IA : rien ne sort de SYLAS.
 */
export async function suggestedGoalMails(db: Queryable, goalId: string, term: string | null): Promise<GoalMail[]> {
  if (!term) return [];
  const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = (
    await db.query<{ id: string; subject: string; from_name: string | null; from_address: string; received_at: Date }>(
      `SELECT m.item_id AS id, m.subject, m.from_name, m.from_address, m.received_at
         FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
        WHERE m.subject ILIKE $2 AND m.folder NOT IN ('spam', 'trash', 'drafts')
          AND NOT EXISTS (
            SELECT 1 FROM item_links l WHERE l.relation = 'related'
               AND ((l.from_item_id = $1 AND l.to_item_id = m.item_id) OR (l.to_item_id = $1 AND l.from_item_id = m.item_id)))
        ORDER BY m.received_at DESC LIMIT 8`,
      [goalId, pattern],
    )
  ).rows;
  return rows.map((r) => ({ id: r.id, linkId: null, subject: r.subject, from: r.from_name ?? r.from_address, receivedAt: r.received_at }));
}

export async function linkGoalMail(db: Queryable, goalId: string, mailId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const ok = await client.query(
      `SELECT 1 FROM sport_goals g JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL, mail_messages m
        WHERE g.item_id = $1 AND m.item_id = $2`,
      [goalId, mailId],
    );
    if (!ok.rowCount) throw new AppError("NOT_FOUND", "objectif ou mail introuvable");
    await linkItems(client, { fromItemId: goalId, toItemId: mailId, relation: "related" }, actor);
  });
}

export async function unlinkGoalMail(db: Queryable, goalId: string, linkId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const own = await client.query(`SELECT 1 FROM item_links WHERE id = $1 AND relation = 'related' AND $2 IN (from_item_id, to_item_id)`, [
      linkId,
      goalId,
    ]);
    if (!own.rowCount) throw new AppError("NOT_FOUND", "ce mail n'est pas relié à cet objectif");
    await unlinkItems(client, linkId, actor);
  });
}
