import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem } from "../../lib/items/items";
import { isLocalDate, localDate } from "../../lib/time";
import { listSkills } from "../sport/plan";
import { medalLabel, RECORD_LABELS, type RecordKind } from "../sport/progress";
import { sportLabel } from "../sport/format";
import { getGoal, goalTrophyAward } from "../sport/goals";
import { getWorkout } from "../sport/workouts";
import { countryName } from "../travel/countries";
import { getPlace, personalContextId } from "../travel/places";
import { FILM_MILESTONES } from "../streameo/format";
import { filmMilestoneDays } from "../streameo/watch";
import { TROPHY_CATEGORIES, type TrophyCategory } from "./format";

/**
 * Trophées (élément `trophy`, ADR 0031). Un trophée AUTOMATIQUE a un code
 * unique (« pays-jp », « medaille-seances-100 ») : il n'est gagné qu'une
 * fois, et un trophée retiré par Alex ne revient pas (son code reste pris).
 * Alex peut aussi ajouter les siens (sans code) : permis, diplôme, sommet.
 */
export type Trophy = {
  id: string;
  title: string;
  code: string | null;
  category: TrophyCategory;
  earnedOn: string;
  description: string | null;
  sourceItemId: string | null;
  automatic: boolean;
  createdAt: Date;
};

type TrophyRow = {
  item_id: string;
  title: string;
  code: string | null;
  category: TrophyCategory;
  earned_on: string;
  description: string | null;
  source_item_id: string | null;
  created_at: Date;
};

const SELECT = `SELECT t.item_id, i.title, t.code, t.category, t.earned_on::text, t.description, t.source_item_id, i.created_at
                  FROM trophies t JOIN items i ON i.id = t.item_id`;

const toTrophy = (r: TrophyRow): Trophy => ({
  id: r.item_id,
  title: r.title,
  code: r.code,
  category: r.category,
  earnedOn: r.earned_on,
  description: r.description,
  sourceItemId: r.source_item_id,
  automatic: r.code !== null,
  createdAt: r.created_at,
});

const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");

export const trophyInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.enum(TROPHY_CATEGORIES).default("vie"),
  earnedOn: date,
  description: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
});

export type TrophyAward = {
  code: string;
  category: TrophyCategory;
  title: string;
  earnedOn: string;
  description?: string | null;
  sourceItemId?: string | null;
};

const codeSchema = z.string().regex(/^[a-z0-9-]{1,120}$/, "code de trophée invalide");

async function insertTrophy(
  db: Queryable,
  data: {
    code: string | null;
    category: TrophyCategory;
    title: string;
    earnedOn: string;
    description: string | null;
    sourceItemId: string | null;
  },
  actor: Actor,
): Promise<string> {
  const item = await createItem(
    db,
    {
      kind: "trophy",
      title: data.title.slice(0, 200),
      contextId: await personalContextId(db),
      metadata: { module: "hall-of-fame" },
      occurredAt: new Date(`${data.earnedOn}T12:00:00Z`),
    },
    actor,
  );
  await db.query(`INSERT INTO trophies (item_id, code, category, earned_on, description, source_item_id) VALUES ($1, $2, $3, $4, $5, $6)`, [
    item.id,
    data.code,
    data.category,
    data.earnedOn,
    data.description?.slice(0, 500) ?? null,
    data.sourceItemId,
  ]);
  await emitEvent(db, {
    type: "hof.trophy_earned",
    actor,
    itemId: item.id,
    payload: { category: data.category, automatic: data.code !== null },
  });
  return item.id;
}

/** Trophée d'Alex (sans code). */
export async function createTrophy(db: Queryable, input: z.input<typeof trophyInputSchema>, actor: Actor): Promise<string> {
  const data = trophyInputSchema.parse(input);
  return withTransaction(db, (client) => insertTrophy(client, { ...data, code: null, sourceItemId: null }, actor));
}

/** Trophée automatique : rien n'est fait si son code a déjà été gagné (ou retiré). */
export async function awardTrophy(db: Queryable, award: TrophyAward, actor: Actor): Promise<{ id: string; created: boolean }> {
  const code = codeSchema.parse(award.code);
  if (!isLocalDate(award.earnedOn)) throw new AppError("INVALID_INPUT", "date du trophée invalide");
  return withTransaction(db, async (client) => {
    // Deux règles qui gagnent le même trophée en même temps : le verrou les fait passer l'une après l'autre.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('trophy:' || $1))`, [code]);
    const existing = (await client.query<{ item_id: string }>(`SELECT item_id FROM trophies WHERE code = $1`, [code])).rows[0];
    if (existing) return { id: existing.item_id, created: false };
    const id = await insertTrophy(
      client,
      {
        code,
        category: award.category,
        title: award.title,
        earnedOn: award.earnedOn,
        description: award.description ?? null,
        sourceItemId: award.sourceItemId ?? null,
      },
      actor,
    );
    return { id, created: true };
  });
}

/**
 * Plan unique 43 : inscrire au Hall of Fame le résultat d'un objectif
 * sportif, s'il le mérite (`goalTrophyAward`). Même code que la règle et le
 * rattrapage : une seule inscription, et un trophée retiré ne revient pas.
 */
export async function inscribeSportGoal(db: Queryable, goalId: string, actor: Actor): Promise<{ id: string; created: boolean } | null> {
  const goal = await getGoal(db, goalId);
  const award = goal ? goalTrophyAward(goal) : null;
  return award ? awardTrophy(db, award, actor) : null;
}

/** L'écran d'où vient un trophée automatique, quand il en a un (objectif sportif). */
export function trophySourceHref(trophy: Pick<Trophy, "code" | "sourceItemId">): string | null {
  if (trophy.code?.startsWith("objectif-sport-") && trophy.sourceItemId) return `/sport/objectifs/${trophy.sourceItemId}`;
  return null;
}

export async function getTrophy(db: Queryable, id: string): Promise<Trophy | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<TrophyRow>(`${SELECT} WHERE t.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toTrophy(row) : null;
}

export async function listTrophies(
  db: Queryable,
  filter: { year?: number; category?: TrophyCategory; limit?: number } = {},
): Promise<Trophy[]> {
  const where = ["i.archived_at IS NULL"];
  const params: unknown[] = [];
  if (filter.year) {
    params.push(`${filter.year}-01-01`, `${filter.year}-12-31`);
    where.push(`t.earned_on BETWEEN $1::date AND $2::date`);
  }
  if (filter.category) {
    params.push(filter.category);
    where.push(`t.category = $${params.length}`);
  }
  params.push(Math.min(Math.max(filter.limit ?? 500, 1), 2000));
  const rows = await db.query<TrophyRow>(
    `${SELECT} WHERE ${where.join(" AND ")} ORDER BY t.earned_on DESC, i.created_at DESC, t.item_id LIMIT $${params.length}`,
    params,
  );
  return rows.rows.map(toTrophy);
}

export async function countTrophiesBetween(db: Queryable, from: string, to: string): Promise<number> {
  return (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM trophies t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.earned_on BETWEEN $1::date AND $2::date`,
      [from, to],
    )
  ).rows[0]!.n;
}

/** Retire un trophée ; un trophée automatique retiré n'est jamais regagné. */
export async function removeTrophy(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getTrophy(client, id))) throw new AppError("NOT_FOUND", "trophée introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "hof.trophy_removed", target: id });
  });
}

// ── Trophées gagnés par les événements des autres modules ──────────────

/** Les événements qui peuvent faire gagner un trophée (règle « Trophées automatiques »). */
export const TROPHY_EVENTS = [
  "sport.record_set",
  "sport.medal_earned",
  "sport.skill_progressed",
  "sport.goal_achieved",
  "sport.goal_confirmed",
  "travel.country_discovered",
  "hof.bucket_checked",
  "hof.goal_achieved",
  "media.playback_finished",
] as const;

export type TrophyEvent = { type: string; itemId: string | null; payload: Record<string, unknown>; occurredAt: Date };

/**
 * Le trophée qu'un événement fait gagner, ou null. Lit les titres dans les
 * modules concernés (par leurs fonctions publiques) : la charge utile de
 * l'événement, elle, ne contient jamais de contenu.
 */
export async function trophyForEvent(db: Queryable, event: TrophyEvent): Promise<TrophyAward | null> {
  const day = localDate(event.occurredAt);
  switch (event.type) {
    case "sport.record_set": {
      if (!event.itemId) return null;
      const workout = await getWorkout(db, event.itemId);
      const kinds = (Array.isArray(event.payload.kinds) ? event.payload.kinds : []).filter((k): k is RecordKind =>
        Object.hasOwn(RECORD_LABELS, String(k)),
      );
      if (!workout || !kinds.length) return null;
      return {
        code: `record-${event.itemId}`,
        category: "sport",
        title: `Record : ${kinds.map((k) => RECORD_LABELS[k]).join(", ")} (${sportLabel(workout.sport).toLowerCase()})`,
        earnedOn: localDate(workout.startedAt),
        sourceItemId: event.itemId,
      };
    }
    case "sport.medal_earned": {
      const code = String(event.payload.code ?? "");
      if (!/^[a-z]+-\d+$/.test(code)) return null;
      return {
        code: `medaille-${code}`,
        category: "sport",
        title: `Médaille : ${medalLabel(code)}`,
        earnedOn: day,
        sourceItemId: event.itemId,
      };
    }
    case "sport.skill_progressed": {
      const skillId = typeof event.payload.skillId === "string" ? event.payload.skillId : null;
      if (!skillId || event.payload.step !== event.payload.steps) return null;
      const skill = (await listSkills(db)).find((s) => s.id === skillId);
      if (!skill) return null;
      return { code: `competence-${skillId}`, category: "sport", title: `Compétence maîtrisée : ${skill.name}`, earnedOn: day };
    }
    // Plan unique 43 : plus d'inscription d'office. L'objectif doit avoir
    // l'option Hall of Fame, et une course, un temps confirmé.
    case "sport.goal_achieved":
    case "sport.goal_confirmed": {
      if (!event.itemId) return null;
      const goal = await getGoal(db, event.itemId);
      return goal ? goalTrophyAward(goal) : null;
    }
    case "travel.country_discovered": {
      if (!event.itemId) return null;
      const place = await getPlace(db, event.itemId);
      if (!place?.countryCode) return null;
      return {
        code: `pays-${place.countryCode.toLowerCase()}`,
        category: "voyage",
        title: `Nouveau pays : ${countryName(place.countryCode)}`,
        earnedOn: place.firstVisitedOn ?? day,
        description: `Premier lieu : ${place.name}`,
        sourceItemId: place.id,
      };
    }
    case "hof.bucket_checked": {
      if (!event.itemId || event.payload.done !== true) return null;
      const goal = await getItem(db, event.itemId);
      if (!goal) return null;
      const doneOn = typeof goal.metadata.doneOn === "string" && isLocalDate(goal.metadata.doneOn) ? goal.metadata.doneOn : day;
      return {
        code: `bucket-${event.itemId}`,
        category: "bucket",
        title: `Bucket list : ${goal.title}`,
        earnedOn: doneOn,
        sourceItemId: event.itemId,
      };
    }
    case "hof.goal_achieved": {
      if (!event.itemId) return null;
      const goal = await getItem(db, event.itemId);
      if (!goal) return null;
      return {
        code: `objectif-${event.itemId}`,
        category: "objectif",
        title: `Objectif atteint : ${goal.title}`,
        earnedOn: day,
        sourceItemId: event.itemId,
      };
    }
    case "media.playback_finished": {
      // Un film vu pour la première fois peut faire passer un palier (10, 25, 50… films différents).
      if (event.payload.kind !== "movie" || event.payload.firstTime !== true) return null;
      const { count, reachedOn } = await filmMilestoneDays(db, FILM_MILESTONES);
      const milestone = FILM_MILESTONES.find((m) => m === count);
      if (!milestone) return null;
      return filmTrophy(milestone, localDate(reachedOn.get(milestone) ?? event.occurredAt));
    }
    default:
      return null;
  }
}

/** Trophée d'un palier de films vus sur Streameo (code unique : jamais deux fois). */
export function filmTrophy(milestone: number, earnedOn: string): TrophyAward {
  return { code: `films-${milestone}`, category: "culture", title: `Cinéphile : ${milestone} films sur Streameo`, earnedOn };
}
