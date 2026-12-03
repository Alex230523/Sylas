import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { createTask } from "../tasks/tasks";
import {
  CYCLES,
  DIFFICULTIES,
  EXPOSURES,
  GARDEN_ACTIONS,
  gardenWork,
  HARDINESS,
  MONTHS,
  PLANT_STATUS_IDS,
  SOILS,
  TOXICITY,
  USES,
  type GardenAction,
  type PlantStatus,
} from "./format";
import { homeContextId } from "./spaces";

/**
 * Plantes et calendrier potager (lot 7, ADR 0033). Une plante est un élément
 * `plant` ; ses mois de semis, plantation et récolte font le calendrier, et la
 * règle « Calendrier potager » en tire une tâche par geste et par mois.
 */
export type Plant = {
  id: string;
  name: string;
  notes: string | null;
  cycle: keyof typeof CYCLES | null;
  difficulty: keyof typeof DIFFICULTIES | null;
  status: PlantStatus;
  sowMonths: number[];
  plantMonths: number[];
  harvestMonths: number[];
  exposure: (keyof typeof EXPOSURES)[];
  soil: (keyof typeof SOILS)[];
  hardyTo: (keyof typeof HARDINESS)[];
  toxicTo: (keyof typeof TOXICITY)[];
  uses: (keyof typeof USES)[];
  temperature: string | null;
  spaceId: string | null;
};

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const months = z.array(z.number().int().min(1).max(12)).max(12).default([]);

export const plantInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  notes: z
    .string()
    .trim()
    .max(5000)
    .nullish()
    .transform((v) => v || null),
  cycle: z.enum(keys(CYCLES)).nullish(),
  difficulty: z.enum(keys(DIFFICULTIES)).nullish(),
  status: z.enum(PLANT_STATUS_IDS).default("idea"),
  sowMonths: months,
  plantMonths: months,
  harvestMonths: months,
  exposure: z.array(z.enum(keys(EXPOSURES))).default([]),
  soil: z.array(z.enum(keys(SOILS))).default([]),
  hardyTo: z.array(z.enum(keys(HARDINESS))).default([]),
  toxicTo: z.array(z.enum(keys(TOXICITY))).default([]),
  uses: z.array(z.enum(keys(USES))).default([]),
  temperature: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null),
  spaceId: z.uuid().nullish(),
});
export const plantPatchSchema = plantInputSchema.partial().refine((p) => Object.keys(p).length > 0, "rien à modifier");

type PlantRow = {
  item_id: string;
  title: string;
  summary: string | null;
  cycle: Plant["cycle"];
  difficulty: Plant["difficulty"];
  status: PlantStatus;
  sow_months: number[];
  plant_months: number[];
  harvest_months: number[];
  exposure: Plant["exposure"];
  soil: Plant["soil"];
  hardy_to: Plant["hardyTo"];
  toxic_to: Plant["toxicTo"];
  uses: Plant["uses"];
  temperature: string | null;
  space_id: string | null;
};

const SELECT = `SELECT p.item_id, i.title, i.summary, p.cycle, p.difficulty, p.status, p.sow_months, p.plant_months, p.harvest_months,
                       p.exposure, p.soil, p.hardy_to, p.toxic_to, p.uses, p.temperature, p.space_id
                  FROM plants p JOIN items i ON i.id = p.item_id`;

function toPlant(r: PlantRow): Plant {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    cycle: r.cycle,
    difficulty: r.difficulty,
    status: r.status,
    sowMonths: r.sow_months.map(Number),
    plantMonths: r.plant_months.map(Number),
    harvestMonths: r.harvest_months.map(Number),
    exposure: r.exposure,
    soil: r.soil,
    hardyTo: r.hardy_to,
    toxicTo: r.toxic_to,
    uses: r.uses,
    temperature: r.temperature,
    spaceId: r.space_id,
  };
}

export async function listPlants(db: Queryable, spaceId?: string): Promise<Plant[]> {
  return (
    await db.query<PlantRow>(`${SELECT} WHERE i.archived_at IS NULL AND ($1::uuid IS NULL OR p.space_id = $1) ORDER BY i.title`, [
      spaceId ?? null,
    ])
  ).rows.map(toPlant);
}

async function assertSpace(db: Queryable, spaceId: string | null | undefined): Promise<void> {
  if (!spaceId) return;
  const found = await db.query(
    `SELECT 1 FROM homestead_spaces s JOIN items i ON i.id = s.item_id WHERE s.item_id = $1 AND i.archived_at IS NULL`,
    [spaceId],
  );
  if (!found.rowCount) throw new AppError("INVALID_INPUT", "espace inconnu");
}

const sorted = (m: number[]) => [...new Set(m)].sort((a, b) => a - b);

export async function createPlant(
  db: Queryable,
  input: z.input<typeof plantInputSchema>,
  actor: Actor,
  externalId?: string,
): Promise<string> {
  const data = plantInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    await assertSpace(client, data.spaceId);
    const item = await createItem(
      client,
      {
        kind: "plant",
        title: data.name,
        summary: data.notes,
        contextId: await homeContextId(client),
        source: externalId ? "notion" : "sylas",
        externalId: externalId ?? null,
      },
      actor,
    );
    await client.query(
      `INSERT INTO plants (item_id, cycle, difficulty, status, sow_months, plant_months, harvest_months, exposure, soil, hardy_to, toxic_to, uses,
                           temperature, space_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        item.id,
        data.cycle ?? null,
        data.difficulty ?? null,
        data.status,
        sorted(data.sowMonths),
        sorted(data.plantMonths),
        sorted(data.harvestMonths),
        data.exposure,
        data.soil,
        data.hardyTo,
        data.toxicTo,
        data.uses,
        data.temperature,
        data.spaceId ?? null,
      ],
    );
    return item.id;
  });
}

export async function updatePlant(db: Queryable, id: string, patch: z.input<typeof plantPatchSchema>, actor: Actor): Promise<void> {
  const data = plantPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (await client.query<PlantRow>(`${SELECT} WHERE i.archived_at IS NULL AND p.item_id = $1`, [id])).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "plante introuvable");
    if (data.spaceId !== undefined) await assertSpace(client, data.spaceId);
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const next = { ...toPlant(current), ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) } as Plant &
      typeof data;
    await client.query(
      `UPDATE plants SET cycle = $2, difficulty = $3, status = $4, sow_months = $5, plant_months = $6, harvest_months = $7, exposure = $8,
              soil = $9, hardy_to = $10, toxic_to = $11, uses = $12, temperature = $13, space_id = $14 WHERE item_id = $1`,
      [
        id,
        next.cycle ?? null,
        next.difficulty ?? null,
        next.status,
        sorted(next.sowMonths),
        sorted(next.plantMonths),
        sorted(next.harvestMonths),
        next.exposure,
        next.soil,
        next.hardyTo,
        next.toxicTo,
        next.uses,
        next.temperature ?? null,
        next.spaceId ?? null,
      ],
    );
  });
}

export async function removePlant(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(`${SELECT} WHERE i.archived_at IS NULL AND p.item_id = $1`, [id]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "plante introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "homestead.plant_removed", target: id });
  });
}

// ── Calendrier potager ───────────────────────────────────────────────────

export type GardenReminder = { action: GardenAction; plants: string[]; taskId: string | null; created: boolean };

/**
 * Rappels du mois : une tâche par geste (semer, planter, récolter) qui
 * concerne au moins une plante, échéance le 15 du mois, reliée aux plantes.
 * Une seule fois par mois et par geste, même si la règle repasse.
 */
export async function gardenReminders(db: Queryable, today: string, actor: Actor, dryRun = false): Promise<GardenReminder[]> {
  const month = today.slice(0, 7);
  const monthNumber = Number(today.slice(5, 7));
  const work = gardenWork(await listPlants(db), monthNumber);
  const out: GardenReminder[] = [];
  for (const action of Object.keys(GARDEN_ACTIONS) as GardenAction[]) {
    const plants = work[action];
    if (!plants.length) continue;
    const names = plants.map((p) => p.name);
    if (dryRun) {
      const done = await db.query(`SELECT 1 FROM garden_reminders WHERE month = $1 AND action = $2`, [month, action]);
      out.push({ action, plants: names, taskId: null, created: !done.rowCount });
      continue;
    }
    const result = await withTransaction(db, async (client) => {
      const claimed = await client.query(
        `INSERT INTO garden_reminders (month, action, plants) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING month`,
        [month, action, plants.length],
      );
      if (!claimed.rowCount) return { taskId: null, created: false };
      const due = `${month}-15` < today ? today : `${month}-15`;
      const title = `${GARDEN_ACTIONS[action].title(MONTHS[monthNumber - 1]!)} : ${names.slice(0, 6).join(", ")}${names.length > 6 ? "…" : ""}`;
      const task = await createTask(
        client,
        {
          title: title.slice(0, 300),
          dueOn: due,
          contextId: await homeContextId(client),
          notes: `${GARDEN_ACTIONS[action].verb} : ${names.join(", ")}.`.slice(0, 2000),
        },
        actor,
      );
      for (const plant of plants) {
        await linkItems(client, { fromItemId: task.id, toItemId: plant.id, relation: "involves" }, actor);
      }
      await client.query(`UPDATE garden_reminders SET task_item_id = $3 WHERE month = $1 AND action = $2`, [month, action, task.id]);
      await emitEvent(client, { type: "homestead.garden_reminded", actor, itemId: task.id, payload: { action, plants: plants.length } });
      return { taskId: task.id, created: true };
    });
    out.push({ action, plants: names, ...result });
  }
  return out;
}
