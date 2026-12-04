import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { addDays, isLocalDate } from "../../lib/time";

/**
 * Mode absence d'un voyage (lot 9, ADR 0035). Choix d'Alex : SYLAS PROPOSE,
 * Alex VALIDE.
 *
 * 1. La règle « Mode absence » voit un voyage qui part dans les 3 jours et
 *    propose (Assistant › À valider) : la scène d'absence au départ, celle du
 *    retour le dernier jour, et la réponse automatique des boîtes choisies,
 *    programmée sur les dates du voyage.
 * 2. « Valider » ne fait qu'enregistrer le plan (ici, en base) : aucun appel
 *    réseau dans la transaction de la proposition.
 * 3. La règle exécute ensuite le plan, étape par étape, et note chaque étape
 *    faite : une boîte qui refuse est réessayée au passage suivant, une scène
 *    n'est jamais posée deux fois.
 */
const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const scene = z
  .string()
  .regex(/^scene\.[a-z0-9_]+$/)
  .max(255)
  .nullable();

export const awayPlanSchema = z
  .object({
    tripId: z.uuid(),
    startsOn: date,
    endsOn: date,
    awayScene: scene.default(null),
    backScene: scene.default(null),
    mailboxes: z
      .array(
        z
          .string()
          .regex(/^[a-z0-9-]+$/)
          .max(60),
      )
      .max(10)
      .default([]),
    message: z.string().trim().min(1).max(2000).nullable().default(null),
  })
  .refine((p) => p.endsOn >= p.startsOn, "le retour est avant le départ")
  .refine((p) => p.awayScene || p.backScene || p.mailboxes.length > 0, "rien à faire pendant ce voyage")
  .refine((p) => p.mailboxes.length === 0 || p.message, "texte de la réponse automatique manquant");

export type AwayPlanInput = z.infer<typeof awayPlanSchema>;

export type AwayPlan = AwayPlanInput & {
  tripTitle: string;
  awayAppliedAt: Date | null;
  backAppliedAt: Date | null;
  repliesSet: string[];
  acceptedAt: Date;
  cancelledAt: Date | null;
};

function frenchDay(value: string): string {
  return new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`),
  );
}

/** La phrase montrée à Alex, écrite par SYLAS (titre du voyage, noms des scènes et des boîtes lus en base). */
export async function describeAwayPlan(db: Queryable, plan: AwayPlanInput): Promise<string> {
  const trip = (await db.query<{ title: string }>(`SELECT title FROM items WHERE id = $1 AND kind = 'trip'`, [plan.tripId])).rows[0];
  if (!trip) throw new AppError("INVALID_INPUT", "voyage inconnu");
  const names = new Map(
    (
      await db.query<{ entity_id: string; name: string }>(`SELECT entity_id, name FROM home_entities WHERE entity_id = ANY($1::text[])`, [
        [plan.awayScene, plan.backScene].filter(Boolean),
      ])
    ).rows.map((r) => [r.entity_id, r.name] as const),
  );
  const boxes = (
    await db.query<{ label: string }>(`SELECT label FROM connectors WHERE id = ANY($1::text[]) ORDER BY label`, [plan.mailboxes])
  ).rows.map((r) => r.label);
  const parts: string[] = [];
  if (plan.awayScene) parts.push(`scène « ${names.get(plan.awayScene) ?? plan.awayScene} » au départ`);
  if (plan.backScene) parts.push(`« ${names.get(plan.backScene) ?? plan.backScene} » le jour du retour`);
  if (boxes.length) parts.push(`réponse automatique sur ${boxes.join(", ")}`);
  return `Mode absence pour « ${trip.title} » du ${frenchDay(plan.startsOn)} au ${frenchDay(plan.endsOn)} : ${parts.join(" ; ")}`;
}

/** « Valider » : le plan est enregistré ; la règle l'exécutera. Un seul plan actif par voyage. */
export async function recordAwayPlan(db: Queryable, input: AwayPlanInput, actor: Actor): Promise<string> {
  const plan = awayPlanSchema.parse(input);
  return withTransaction(db, async (client) => {
    const existing = (
      await client.query<{ cancelled_at: Date | null }>(`SELECT cancelled_at FROM home_away_plans WHERE trip_id = $1`, [plan.tripId])
    ).rows[0];
    if (existing && !existing.cancelled_at) throw new AppError("CONFLICT", "le mode absence de ce voyage est déjà prévu");
    await client.query(
      `INSERT INTO home_away_plans (trip_id, starts_on, ends_on, away_scene, back_scene, mailboxes, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (trip_id) DO UPDATE SET starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on, away_scene = EXCLUDED.away_scene,
         back_scene = EXCLUDED.back_scene, mailboxes = EXCLUDED.mailboxes, message = EXCLUDED.message, away_applied_at = NULL,
         back_applied_at = NULL, replies_set = '{}', accepted_at = now(), cancelled_at = NULL`,
      [plan.tripId, plan.startsOn, plan.endsOn, plan.awayScene, plan.backScene, plan.mailboxes, plan.message],
    );
    await emitEvent(client, {
      type: "home.away_planned",
      actor,
      itemId: plan.tripId,
      payload: { mailboxes: plan.mailboxes.length, scenes: Number(Boolean(plan.awayScene)) + Number(Boolean(plan.backScene)) },
    });
    return plan.tripId;
  });
}

type PlanRow = {
  trip_id: string;
  title: string;
  starts_on: string;
  ends_on: string;
  away_scene: string | null;
  back_scene: string | null;
  mailboxes: string[];
  message: string | null;
  away_applied_at: Date | null;
  back_applied_at: Date | null;
  replies_set: string[];
  accepted_at: Date;
  cancelled_at: Date | null;
};

const SELECT_PLAN = `SELECT p.trip_id, i.title, p.starts_on::text, p.ends_on::text, p.away_scene, p.back_scene, p.mailboxes, p.message,
  p.away_applied_at, p.back_applied_at, p.replies_set, p.accepted_at, p.cancelled_at
  FROM home_away_plans p JOIN items i ON i.id = p.trip_id`;

function toPlan(r: PlanRow): AwayPlan {
  return {
    tripId: r.trip_id,
    tripTitle: r.title,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    awayScene: r.away_scene,
    backScene: r.back_scene,
    mailboxes: r.mailboxes,
    message: r.message,
    awayAppliedAt: r.away_applied_at,
    backAppliedAt: r.back_applied_at,
    repliesSet: r.replies_set,
    acceptedAt: r.accepted_at,
    cancelledAt: r.cancelled_at,
  };
}

/** Plans pas encore finis (retour pas passé), annulés exclus. */
export async function activeAwayPlans(db: Queryable, today: string): Promise<AwayPlan[]> {
  const rows = await db.query<PlanRow>(`${SELECT_PLAN} WHERE p.cancelled_at IS NULL AND p.ends_on >= $1::date - 1 ORDER BY p.starts_on`, [
    today,
  ]);
  return rows.rows.map(toPlan);
}

export async function getAwayPlan(db: Queryable, tripId: string): Promise<AwayPlan | null> {
  if (!z.uuid().safeParse(tripId).success) return null;
  const row = (await db.query<PlanRow>(`${SELECT_PLAN} WHERE p.trip_id = $1`, [tripId])).rows[0];
  return row ? toPlan(row) : null;
}

/** Ce que la règle doit faire aujourd'hui pour un plan. */
export function planSteps(plan: AwayPlan, today: string): { replies: string[]; away: boolean; back: boolean } {
  if (plan.cancelledAt) return { replies: [], away: false, back: false };
  return {
    // Programmée sur les dates : elle se pose dès la validation, tant que le voyage n'est pas fini.
    replies: plan.endsOn >= today ? plan.mailboxes.filter((m) => !plan.repliesSet.includes(m)) : [],
    away: Boolean(plan.awayScene) && !plan.awayAppliedAt && today >= plan.startsOn && today < plan.endsOn,
    back: Boolean(plan.backScene) && !plan.backAppliedAt && today >= plan.endsOn && today <= addDays(plan.endsOn, 1),
  };
}

export async function markReplySet(db: Queryable, tripId: string, mailbox: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(
      `UPDATE home_away_plans SET replies_set = array_append(replies_set, $2) WHERE trip_id = $1 AND NOT ($2 = ANY(replies_set))`,
      [tripId, mailbox],
    );
    await emitEvent(client, { type: "home.away_reply_set", actor, itemId: tripId, payload: {} });
  });
}

export async function markSceneApplied(db: Queryable, tripId: string, step: "away" | "back", actor: Actor): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const column = step === "away" ? "away_applied_at" : "back_applied_at";
    const result = await client.query(`UPDATE home_away_plans SET ${column} = now() WHERE trip_id = $1 AND ${column} IS NULL`, [tripId]);
    if (!result.rowCount) return false;
    await emitEvent(client, { type: "home.away_scene_applied", actor, itemId: tripId, payload: { step } });
    return true;
  });
}

/** « Annuler le mode absence » : plus aucune scène ; les boîtes où la réponse est posée sont rendues à l'appelant. */
export async function cancelAwayPlan(db: Queryable, tripId: string, actor: Actor): Promise<{ repliesSet: string[] }> {
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ replies_set: string[] }>(
        `UPDATE home_away_plans SET cancelled_at = now() WHERE trip_id = $1 AND cancelled_at IS NULL RETURNING replies_set`,
        [tripId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "aucun mode absence prévu pour ce voyage");
    await emitEvent(client, { type: "home.away_cancelled", actor, itemId: tripId, payload: {} });
    await audit(client, { actor, action: "home.away_cancelled", target: tripId });
    return { repliesSet: row.replies_set };
  });
}

/**
 * Voyages qui partent dans les `horizon` prochains jours (ou sont en cours),
 * sans plan actif ni proposition en attente. Une proposition refusée n'est
 * pas refaite pour le même voyage ; un plan annulé (dates du voyage changées)
 * est reproposé au passage suivant.
 */
export async function tripsNeedingAwayProposal(
  db: Queryable,
  today: string,
  horizon = 3,
): Promise<{ id: string; title: string; startsOn: string; endsOn: string }[]> {
  const rows = await db.query<{ id: string; title: string; starts_on: string; ends_on: string }>(
    `SELECT t.item_id AS id, i.title, t.starts_on::text, t.ends_on::text
       FROM trips t JOIN items i ON i.id = t.item_id
      WHERE i.archived_at IS NULL AND t.starts_on IS NOT NULL AND t.ends_on IS NOT NULL
        AND t.starts_on <= $2::date AND t.ends_on > $1::date
        AND NOT EXISTS (SELECT 1 FROM home_away_plans p WHERE p.trip_id = t.item_id AND p.cancelled_at IS NULL)
        -- Une proposition en attente ou refusée suffit ; un plan annulé (dates changées…) se repropose.
        AND NOT EXISTS (SELECT 1 FROM ai_proposals a WHERE a.kind = 'set_away_mode' AND a.payload->>'tripId' = t.item_id::text
                          AND a.status IN ('proposed', 'rejected'))
      ORDER BY t.starts_on`,
    [today, addDays(today, horizon)],
  );
  return rows.rows.map((r) => ({ id: r.id, title: r.title, startsOn: r.starts_on, endsOn: r.ends_on }));
}
