import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { z } from "zod";
import { recordAdvice } from "./advice-log";
import type { LoadUnit } from "./exercises";
import { sessionsOf } from "./performance";
import { adviseLoad, explainAdvice, formatAdvice, type AdviceReason } from "./progression";
import { exerciseHistory } from "./sets";

/**
 * La prochaine séance de salle, exercice par exercice (31/12/2026, conseiller unique, étape 4) : UNE charge
 * proposée par exercice, celle de la règle validée par Alex (`progression.ts`), et un bouton pour l'écrire dans
 * la séance type. L'IA commente, elle ne donne plus un second chiffre.
 *
 * La forme du jour n'entre pas ici : elle allège une séance un jour donné, alors qu'appliquer change la séance
 * type pour toutes les fois suivantes.
 */
export type RoutineLoadLine = {
  exerciseId: string;
  name: string;
  /** La charge écrite aujourd'hui dans la séance type. */
  current: number | null;
  /** La charge proposée par la règle. */
  proposed: number | null;
  loadUnit: LoadUnit;
  reason: AdviceReason;
  /** « 4 × 8 à 62,5 kg » et la raison, en clair. */
  text: string;
  why: string;
  /** Vrai quand appliquer changerait la séance type. */
  changes: boolean;
};

export type RoutineLoads = { routineId: string; routineName: string; lines: RoutineLoadLine[]; changes: number };

export async function routineLoads(db: Queryable, routineId: string): Promise<RoutineLoads | null> {
  if (!z.uuid().safeParse(routineId).success) return null;
  const routine = (await db.query<{ name: string }>(`SELECT name FROM sport_routines WHERE id = $1 AND archived_at IS NULL`, [routineId]))
    .rows[0];
  if (!routine) return null;
  const rows = (
    await db.query<{
      exercise_id: string;
      name: string;
      sets: number;
      target_min: number | null;
      target_max: number | null;
      load: string | null;
      load_unit: LoadUnit;
      load_step: string | null;
    }>(
      `SELECT re.exercise_id, e.name, re.sets, re.target_min, re.target_max, re.load::text, re.load_unit, e.load_step::text
         FROM sport_routine_exercises re JOIN sport_exercises e ON e.id = re.exercise_id
        WHERE re.routine_id = $1 ORDER BY re.position`,
      [routineId],
    )
  ).rows;
  const history = await exerciseHistory(
    db,
    rows.map((r) => r.exercise_id),
  );
  const lines = rows.map((r): RoutineLoadLine => {
    const current = r.load === null ? null : Number(r.load);
    const past = sessionsOf(history.get(r.exercise_id) ?? []).map((s) => ({
      day: s.day,
      sets: s.sets.map((x) => ({ amount: x.amount, load: x.load, loadUnit: x.loadUnit })),
    }));
    const advice = adviseLoad({
      target: { sets: r.sets, amount: r.target_max ?? r.target_min, load: current, loadUnit: r.load_unit },
      history: past,
      step: r.load_step === null ? null : Number(r.load_step),
    });
    return {
      exerciseId: r.exercise_id,
      name: r.name,
      current,
      proposed: advice.load,
      loadUnit: advice.loadUnit,
      reason: advice.reason,
      text: formatAdvice(advice),
      why: explainAdvice(advice),
      // Une première fois ou un exercice sans charge ne changent rien ; sinon, seulement si le chiffre diffère.
      changes: advice.load !== null && advice.reason !== "first" && advice.reason !== "no_load" && advice.load !== current,
    };
  });
  return { routineId, routineName: routine.name, lines, changes: lines.filter((l) => l.changes).length };
}

/**
 * Écrit dans la séance type les charges proposées par la règle. Le navigateur n'envoie que la séance : les
 * charges sont recalculées ici, dans la même transaction. Les séances déjà faites gardent leur instantané.
 */
export async function applyRoutineLoads(db: Queryable, keyring: Keyring, routineId: string, actor: Actor): Promise<{ changed: number }> {
  return withTransaction(db, async (client) => {
    const found = await client.query(`SELECT 1 FROM sport_routines WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [routineId]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "séance introuvable");
    const loads = (await routineLoads(client, routineId))!;
    const changing = loads.lines.filter((l) => l.changes);
    if (changing.length === 0) throw new AppError("CONFLICT", "les charges de cette séance sont déjà celles proposées");
    const now = new Date();
    for (const l of changing) {
      await client.query(`UPDATE sport_routine_exercises SET load = $3, load_unit = $4 WHERE routine_id = $1 AND exercise_id = $2`, [
        routineId,
        l.exerciseId,
        l.proposed,
        l.loadUnit,
      ]);
      await recordAdvice(
        client,
        keyring,
        {
          source: "rule",
          scope: "gym",
          kind: "load",
          dedupeKey: `rule:load:${routineId}:${l.exerciseId}:${now.toISOString()}`,
          body: { title: `${l.name} : ${l.text}`, why: l.why },
          decision: "accepted",
        },
        now,
      );
    }
    await audit(client, { actor, action: "sport.routine_updated", target: routineId, details: { loads: changing.length } });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "routine", verb: "updated" } });
    return { changed: changing.length };
  });
}
