import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { HEALTH_TILE_KINDS, MAX_HEALTH_TILES, normalizeTileKinds, type HealthTileKind } from "../../lib/health-tiles";

/**
 * Les tuiles « Santé générale » d'Aujourd'hui qu'Alex a choisies (décision du
 * 25/12/2026) : une à six sortes de mesure. Le choix ne contient aucune valeur ;
 * les mesures restent chiffrées et ne s'affichent qu'après la reconfirmation.
 */
export const todayTilesSchema = z.object({
  kinds: z
    .array(z.enum(HEALTH_TILE_KINDS))
    .transform((kinds) => normalizeChosen(kinds))
    .refine((kinds) => kinds.length >= 1, "choisis au moins une mesure")
    .refine((kinds) => kinds.length <= MAX_HEALTH_TILES, `six mesures au plus : la grille est en 3 × 2`),
});

/** Sans doublon, dans l'ordre de la grille ; contrairement à la lecture, un choix vide reste vide (et est refusé). */
function normalizeChosen(kinds: readonly HealthTileKind[]): HealthTileKind[] {
  return HEALTH_TILE_KINDS.filter((kind) => kinds.includes(kind));
}

/** Le choix d'Alex, ou les six tuiles d'origine. Lecture sans trousseau : aucune valeur ici. */
export async function getTodayTiles(db: Queryable): Promise<HealthTileKind[]> {
  const row = (await db.query<{ kinds: string[] }>(`SELECT kinds FROM health_today_tiles`)).rows[0];
  return normalizeTileKinds(row?.kinds ?? []);
}

export async function saveTodayTiles(db: Queryable, input: z.input<typeof todayTilesSchema>, actor: Actor): Promise<HealthTileKind[]> {
  const { kinds } = todayTilesSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO health_today_tiles (id, kinds) VALUES (true, $1)
       ON CONFLICT (id) DO UPDATE SET kinds = EXCLUDED.kinds, updated_at = now()`,
      [kinds],
    );
    // Ce qui s'est passé, pas le choix lui-même.
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "today_tiles", action: "updated" } });
  });
  return kinds;
}
