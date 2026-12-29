import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { patchOf } from "../../lib/patch";
import { localDate } from "../../lib/time";
import { formatNumber, paceOf, type ObjectiveCard } from "./format";

/**
 * Objectifs de carrière (ADR 0076) : chaque objectif vit dans un cadre, un
 * projet de SYLAS ou « Mon emploi ». La mesure est facultative et se tient à
 * la main ; le projet apporte ses tâches (ouvertes, faites), lues telles
 * quelles.
 *
 * Un événement dit qu'un objectif a changé et son cadre, jamais son titre, un
 * nom de projet ni un chiffre.
 */
export const CAREER_STATUSES = { active: "En cours", achieved: "Atteint", abandoned: "Abandonné" } as const;
export type CareerStatus = keyof typeof CAREER_STATUSES;
const STATUS_IDS = Object.keys(CAREER_STATUSES) as [CareerStatus, ...CareerStatus[]];

export const JOB_FRAME = "Mon emploi";

export type CareerGoal = {
  id: string;
  title: string;
  notes: string | null;
  frame: "project" | "job";
  /** Le projet du cadre, quand il existe encore. */
  projectId: string | null;
  projectTitle: string | null;
  status: CareerStatus;
  startsOn: string;
  targetOn: string | null;
  achievedOn: string | null;
  target: number | null;
  value: number;
  unit: string | null;
  /** Part atteinte, 0 à 100 ; `null` sans mesure. */
  percent: number | null;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const careerShape = z.object({
  title: z.string().trim().min(1, "titre requis").max(200),
  notes: text(2000),
  /** Vide : le cadre « Mon emploi ». */
  projectId: z.uuid().nullish(),
  status: z.enum(STATUS_IDS).default("active"),
  /** Vide : aujourd'hui. */
  startsOn: localDaySchema.nullish(),
  targetOn: localDaySchema.nullish(),
  target: z.number().positive().max(1_000_000_000).nullish(),
  value: z.number().min(0).max(1_000_000_000).default(0),
  unit: text(40),
});
export const careerInputSchema = careerShape;
// Le cadre ne change pas après coup : un objectif pensé pour un projet n'a pas de sens ailleurs.
export const careerPatchSchema = patchOf(careerShape.omit({ projectId: true }));

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  frame: "project" | "job";
  project_id: string | null;
  project_title: string | null;
  status: CareerStatus;
  starts_on: string;
  target_on: string | null;
  achieved_on: string | null;
  target: string | null;
  value: string;
  unit: string | null;
};

// Un projet archivé n'est plus montré : l'objectif passe « sans projet ».
const SELECT = `SELECT g.item_id, i.title, i.summary, g.frame, pi.id AS project_id, pi.title AS project_title, g.status,
       g.starts_on::text, g.target_on::text, g.achieved_on::text, g.target::text, g.value::text, g.unit
  FROM career_goals g
  JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL
  LEFT JOIN items pi ON pi.id = g.project_id AND pi.archived_at IS NULL`;

function toGoal(r: Row): CareerGoal {
  const target = r.target === null ? null : Number(r.target);
  const value = Number(r.value);
  return {
    id: r.item_id,
    title: r.title,
    notes: r.summary,
    frame: r.frame,
    projectId: r.project_id,
    projectTitle: r.project_title,
    status: r.status,
    startsOn: r.starts_on,
    targetOn: r.target_on,
    achievedOn: r.achieved_on,
    target,
    value,
    unit: r.unit,
    percent: r.status === "achieved" ? 100 : target ? Math.min(100, Math.round((value / target) * 100)) : null,
  };
}

/** Tous les objectifs de carrière : en cours d'abord, puis par échéance. */
export async function listCareerGoals(db: Queryable): Promise<CareerGoal[]> {
  return (
    await db.query<Row>(
      `${SELECT} ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'achieved' THEN 1 ELSE 2 END, g.target_on NULLS LAST, i.created_at LIMIT 1000`,
    )
  ).rows.map(toGoal);
}

export async function getCareerGoal(db: Queryable, id: string): Promise<CareerGoal | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE g.item_id = $1`, [id])).rows[0];
  return row ? toGoal(row) : null;
}

export type CareerFrame = {
  /** `job`, l'identifiant du projet, ou `none` pour les objectifs dont le projet n'existe plus. */
  key: string;
  title: string;
  projectId: string | null;
  goals: CareerGoal[];
};

/** Les cadres : « Mon emploi » toujours, puis un cadre par projet qui a des objectifs, par nom ; « Sans projet » à la fin s'il y en a. */
export function careerFrames(goals: readonly CareerGoal[]): CareerFrame[] {
  const job: CareerFrame = { key: "job", title: JOB_FRAME, projectId: null, goals: goals.filter((g) => g.frame === "job") };
  const byProject = new Map<string, CareerFrame>();
  const orphans: CareerGoal[] = [];
  for (const goal of goals) {
    if (goal.frame !== "project") continue;
    if (!goal.projectId) {
      orphans.push(goal);
      continue;
    }
    const frame = byProject.get(goal.projectId) ?? {
      key: goal.projectId,
      title: goal.projectTitle ?? "Projet",
      projectId: goal.projectId,
      goals: [],
    };
    frame.goals.push(goal);
    byProject.set(goal.projectId, frame);
  }
  const projects = [...byProject.values()].sort((a, b) => a.title.localeCompare(b.title, "fr"));
  return [job, ...projects, ...(orphans.length > 0 ? [{ key: "none", title: "Sans projet", projectId: null, goals: orphans }] : [])];
}

const changed = (db: Queryable, actor: Actor, itemId: string, action: "created" | "updated" | "removed", frame: "project" | "job") =>
  emitEvent(db, { type: "objective.career_changed", actor, itemId, payload: { action, frame } });

/** Les dates qui vont avec un état : une fin seulement quand l'objectif est atteint. */
function check(startsOn: string, targetOn: string | null, achievedOn: string | null): void {
  if (targetOn && targetOn < startsOn) throw new AppError("INVALID_INPUT", "l'échéance doit suivre le début");
  if (achievedOn && achievedOn < startsOn) throw new AppError("INVALID_INPUT", "l'objectif est atteint avant d'avoir commencé");
}

export async function createCareerGoal(
  db: Queryable,
  input: z.input<typeof careerInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = careerInputSchema.parse(input);
  const startsOn = data.startsOn ?? today;
  const achievedOn = data.status === "achieved" ? (today < startsOn ? startsOn : today) : null;
  check(startsOn, data.targetOn ?? null, achievedOn);
  return withTransaction(db, async (client) => {
    let contextId: string | null = null;
    if (data.projectId) {
      const project = (
        await client.query<{ context_id: string | null }>(
          `SELECT i.context_id FROM projects p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL WHERE p.item_id = $1`,
          [data.projectId],
        )
      ).rows[0];
      if (!project) throw new AppError("INVALID_INPUT", "ce projet n'existe pas (ou plus)");
      contextId = project.context_id;
    }
    const item = await createItem(
      client,
      { kind: "career_goal", title: data.title, summary: data.notes, contextId, metadata: { module: "hall-of-fame" } },
      actor,
    );
    const frame = data.projectId ? "project" : "job";
    await client.query(
      `INSERT INTO career_goals (item_id, frame, project_id, status, starts_on, target_on, achieved_on, target, value, unit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        item.id,
        frame,
        data.projectId ?? null,
        data.status,
        startsOn,
        data.targetOn ?? null,
        achievedOn,
        data.target ?? null,
        data.value,
        data.unit,
      ],
    );
    await changed(client, actor, item.id, "created", frame);
    return item.id;
  });
}

async function lock(db: Queryable, id: string): Promise<CareerGoal> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  const locked = (
    await db.query(
      `SELECT 1 FROM career_goals g JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL WHERE g.item_id = $1 FOR UPDATE OF g`,
      [id],
    )
  ).rowCount;
  if (!locked) throw new AppError("NOT_FOUND", "objectif introuvable");
  return toGoal((await db.query<Row>(`${SELECT} WHERE g.item_id = $1`, [id])).rows[0]!);
}

export async function updateCareerGoal(
  db: Queryable,
  id: string,
  patch: z.input<typeof careerPatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = careerPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = await lock(client, id);
    if (data.title !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title !== undefined ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const status = data.status ?? current.status;
    const startsOn = data.startsOn ?? current.startsOn;
    const targetOn = data.targetOn !== undefined ? (data.targetOn ?? null) : current.targetOn;
    // Atteint : daté une fois ; rouvert : la date s'efface.
    const achievedOn = status === "achieved" ? (current.achievedOn ?? (today < startsOn ? startsOn : today)) : null;
    check(startsOn, targetOn, achievedOn);
    await client.query(
      `UPDATE career_goals SET status = $2, starts_on = $3, target_on = $4, achieved_on = $5, target = $6, value = $7, unit = $8 WHERE item_id = $1`,
      [
        id,
        status,
        startsOn,
        targetOn,
        achievedOn,
        data.target !== undefined ? (data.target ?? null) : current.target,
        data.value ?? current.value,
        data.unit !== undefined ? data.unit : current.unit,
      ],
    );
    await changed(client, actor, id, "updated", current.frame);
  });
}

export async function removeCareerGoal(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const current = await lock(client, id);
    await archiveItem(client, id, actor);
    await changed(client, actor, id, "removed", current.frame);
  });
}

/** Ce qui se lit d'un coup d'œil : la mesure, sinon l'échéance. */
export function careerDetail(goal: CareerGoal): string {
  if (goal.target) return `${formatNumber(goal.value)} sur ${formatNumber(goal.target)}${goal.unit ? ` ${goal.unit}` : ""}`;
  return goal.targetOn ? `pour le ${goal.targetOn.split("-").reverse().join("/")}` : "sans mesure ni échéance";
}

/** La carte d'un objectif de carrière pour l'aperçu. Sans mesure, pas de rythme : seulement « échéance passée ». */
export function careerCard(goal: CareerGoal, today: string): ObjectiveCard {
  const running = () => {
    if (goal.percent !== null) return paceOf(goal.percent, goal.startsOn, goal.targetOn, today);
    return goal.targetOn && goal.targetOn < today ? ("late" as const) : null;
  };
  return {
    id: goal.id,
    area: "carriere",
    title: goal.title,
    href: `/objectifs/carriere#objectif-${goal.id}`,
    origin: goal.frame === "job" ? JOB_FRAME : (goal.projectTitle ?? "Sans projet"),
    detail: careerDetail(goal),
    percent: goal.percent,
    pace: goal.status === "achieved" ? "done" : goal.status === "abandoned" ? null : running(),
    startsOn: goal.startsOn,
    endsOn: goal.targetOn,
    status: goal.status,
  };
}
