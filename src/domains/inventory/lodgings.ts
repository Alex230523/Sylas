import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { SITES, type Site } from "../homestead/plan-format";
import { consumableCount } from "./consumables";

/**
 * Un onglet par logement (30/12/2026, demande d'Alex) : chaque logement qu'Alex utilise est une zone de rangement
 * possible. Les logements ne sont pas une liste de plus : ce sont les deux maisons du plan 3D (« Chez moi »,
 * Homestead) et les biens de Finances cochés « J'utilise ce logement ». Cocher un bien fait donc naître son onglet.
 *
 * Un objet ou un consommable dit dans quel logement il est rangé ; les livres gardent leur place par meuble et
 * étagère dans Bibliothèque.
 */
export type Lodging = {
  /** « home », « homestead », ou l'identifiant du bien. */
  key: string;
  label: string;
  kind: "site" | "property";
  objects: number;
  consumables: number;
};

const SITE_ORDER: Site[] = ["home", "homestead"];
const isSite = (key: string): key is Site => key === "home" || key === "homestead";

/** Le bien doit exister, être en cours et utilisé par Alex : sinon ce n'est pas un logement où ranger. */
const PROPERTY_LODGING = `p.used_by_me AND p.stage = 'actif' AND i.archived_at IS NULL`;

type Target = { site: Site | null; propertyId: string | null };

async function targetOf(db: Queryable, key: string): Promise<Target> {
  if (isSite(key)) return { site: key, propertyId: null };
  if (!z.uuid().safeParse(key).success) throw new AppError("NOT_FOUND", "logement introuvable");
  const found = await db.query(`SELECT 1 FROM properties p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND ${PROPERTY_LODGING}`, [
    key,
  ]);
  if (!found.rowCount) throw new AppError("NOT_FOUND", "logement introuvable");
  return { site: null, propertyId: key };
}

export const lodgingKey = (row: { lodging_site: string | null; lodging_property_id: string | null }): string | null =>
  row.lodging_site ?? row.lodging_property_id;

export async function listLodgings(db: Queryable): Promise<Lodging[]> {
  const counts = (
    await db.query<{ key: string; objects: number; consumables: number }>(
      `SELECT key, sum(objects)::int AS objects, sum(consumables)::int AS consumables FROM (
         SELECT coalesce(o.lodging_site, o.lodging_property_id::text) AS key, 1 AS objects, 0 AS consumables
           FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE i.archived_at IS NULL
         UNION ALL
         SELECT coalesce(c.lodging_site, c.lodging_property_id::text), 0, 1
           FROM consumables c JOIN items i ON i.id = c.item_id WHERE i.archived_at IS NULL
       ) t WHERE key IS NOT NULL GROUP BY key`,
    )
  ).rows;
  const count = (key: string) => counts.find((c) => c.key === key) ?? { objects: 0, consumables: 0 };
  const properties = (
    await db.query<{ id: string; title: string }>(
      `SELECT p.item_id AS id, i.title FROM properties p JOIN items i ON i.id = p.item_id WHERE ${PROPERTY_LODGING} ORDER BY lower(i.title) LIMIT 50`,
    )
  ).rows;
  return [
    ...SITE_ORDER.map((s) => ({ key: s as string, label: SITES[s], kind: "site" as const, ...pick(count(s)) })),
    ...properties.map((p) => ({ key: p.id, label: p.title, kind: "property" as const, ...pick(count(p.id)) })),
  ];
}
const pick = (c: { objects: number; consumables: number }) => ({ objects: c.objects, consumables: c.consumables });

export type LodgingContents = {
  objects: { id: string; name: string; room: string | null; valueCents: number | null }[];
  consumables: { id: string; name: string; count: string; low: boolean }[];
  /** Objets et consommables qui ne disent pas encore où ils sont. */
  unplaced: { objects: number; consumables: number };
};

export async function lodgingContents(db: Queryable, key: string): Promise<LodgingContents> {
  const { site, propertyId } = await targetOf(db, key);
  const here = (alias: string) => `(${alias}.lodging_site = $1 OR ${alias}.lodging_property_id = $2)`;
  const [objects, consumables, unplaced] = await Promise.all([
    db.query<{ id: string; title: string; room: string | null; value_cents: string | null }>(
      `SELECT o.item_id AS id, i.title, o.room, coalesce(o.value_cents, o.price_cents) AS value_cents
         FROM inventory_objects o JOIN items i ON i.id = o.item_id
        WHERE i.archived_at IS NULL AND ${here("o")} ORDER BY o.room NULLS LAST, lower(i.title) LIMIT 2000`,
      [site, propertyId],
    ),
    db.query<{ id: string; title: string; quantity: number; unit: string | null; alert_at: number | null }>(
      `SELECT c.item_id AS id, i.title, c.quantity, c.unit, c.alert_at FROM consumables c JOIN items i ON i.id = c.item_id
        WHERE i.archived_at IS NULL AND ${here("c")} ORDER BY lower(i.title) LIMIT 2000`,
      [site, propertyId],
    ),
    db.query<{ objects: number; consumables: number }>(
      `SELECT (SELECT count(*)::int FROM inventory_objects o JOIN items i ON i.id = o.item_id
                WHERE i.archived_at IS NULL AND o.lodging_site IS NULL AND o.lodging_property_id IS NULL) AS objects,
              (SELECT count(*)::int FROM consumables c JOIN items i ON i.id = c.item_id
                WHERE i.archived_at IS NULL AND c.lodging_site IS NULL AND c.lodging_property_id IS NULL) AS consumables`,
    ),
  ]);
  return {
    objects: objects.rows.map((r) => ({
      id: r.id,
      name: r.title,
      room: r.room,
      valueCents: r.value_cents === null ? null : Number(r.value_cents),
    })),
    consumables: consumables.rows.map((r) => ({
      id: r.id,
      name: r.title,
      count: consumableCount(r.quantity, r.unit),
      low: r.alert_at !== null && r.quantity <= r.alert_at,
    })),
    unplaced: unplaced.rows[0]!,
  };
}

/** Le logement d'un objet ou d'un consommable, ou null. */
export async function lodgingOf(db: Queryable, itemId: string): Promise<string | null> {
  const row = (
    await db.query<{ lodging_site: string | null; lodging_property_id: string | null }>(
      `SELECT lodging_site, lodging_property_id FROM inventory_objects WHERE item_id = $1
       UNION ALL SELECT lodging_site, lodging_property_id FROM consumables WHERE item_id = $1`,
      [itemId],
    )
  ).rows[0];
  return row ? lodgingKey(row) : null;
}

export const lodgingSetSchema = z.object({ itemId: z.uuid(), lodging: z.string().min(1).max(60).nullable() });

/** Range un objet ou un consommable dans un logement (ou nulle part : `lodging` null). */
export async function setLodging(db: Queryable, input: z.input<typeof lodgingSetSchema>, actor: Actor): Promise<void> {
  const { itemId, lodging } = lodgingSetSchema.parse(input);
  await withTransaction(db, async (client) => {
    const item = (
      await client.query<{ kind: string }>(
        `SELECT kind FROM items WHERE id = $1 AND archived_at IS NULL AND kind IN ('object', 'consumable') FOR UPDATE`,
        [itemId],
      )
    ).rows[0];
    if (!item) throw new AppError("NOT_FOUND", "objet ou consommable introuvable");
    const target: Target = lodging === null ? { site: null, propertyId: null } : await targetOf(client, lodging);
    await client.query(
      `UPDATE ${item.kind === "object" ? "inventory_objects" : "consumables"} SET lodging_site = $2, lodging_property_id = $3 WHERE item_id = $1`,
      [itemId, target.site, target.propertyId],
    );
    await emitEvent(client, {
      type: "inventory.lodging_changed",
      actor,
      itemId,
      payload: {
        kind: item.kind === "object" ? "object" : "consumable",
        lodging: lodging === null ? "none" : target.site ? "site" : "property",
      },
    });
  });
}

export const lodgingAdoptSchema = z.object({ lodging: z.string().min(1).max(60) });

/**
 * « Tout ce qui n'a pas de logement est ici » : pour démarrer sans ouvrir chaque fiche. Ne touche que ce qui ne dit
 * rien ; ce qui est déjà rangé ailleurs ne bouge pas.
 */
export async function adoptUnplaced(
  db: Queryable,
  input: z.input<typeof lodgingAdoptSchema>,
  actor: Actor,
): Promise<{ objects: number; consumables: number }> {
  const { lodging } = lodgingAdoptSchema.parse(input);
  return withTransaction(db, async (client) => {
    const target = await targetOf(client, lodging);
    const move = async (table: "inventory_objects" | "consumables") =>
      (
        await client.query(
          `UPDATE ${table} t SET lodging_site = $1, lodging_property_id = $2 FROM items i
            WHERE i.id = t.item_id AND i.archived_at IS NULL AND t.lodging_site IS NULL AND t.lodging_property_id IS NULL`,
          [target.site, target.propertyId],
        )
      ).rowCount ?? 0;
    const counts = { objects: await move("inventory_objects"), consumables: await move("consumables") };
    await emitEvent(client, {
      type: "inventory.lodging_adopted",
      actor,
      payload: { ...counts, lodging: target.site ? "site" : "property" },
    });
    return counts;
  });
}
