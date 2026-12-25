import type { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { MAP_STATUSES } from "./map-filter";
import { DEFAULT_MAP_COLORS, mapColorsInput, readMapColors, type MapColors } from "./map-palette";

/** Couleurs de la carte (atlas, lot 11) : ce qu'Alex a choisi, gardé en base. La palette et ses règles : `map-palette.ts`. */
export async function getMapColors(db: Queryable): Promise<MapColors> {
  return readMapColors((await db.query<{ colors: unknown }>(`SELECT colors FROM travel_map_settings`)).rows[0]?.colors);
}

export async function saveMapColors(db: Queryable, input: z.input<typeof mapColorsInput>, actor: Actor): Promise<MapColors> {
  const data = mapColorsInput.parse(input);
  if (!data.reset && !data.colors) throw new AppError("INVALID_INPUT", "Choisis les couleurs, ou reviens aux couleurs d'origine.");
  const next = data.reset ? { ...DEFAULT_MAP_COLORS } : data.colors!;
  if (new Set(Object.values(next)).size !== MAP_STATUSES.length)
    throw new AppError("INVALID_INPUT", "Deux statuts ont la même couleur : sur la carte, on ne les distinguerait plus.");
  return withTransaction(db, async (client) => {
    await client.query(`INSERT INTO travel_map_settings (id, colors) VALUES (true, $1) ON CONFLICT (id) DO UPDATE SET colors = $1`, [
      JSON.stringify(next),
    ]);
    await emitEvent(client, { type: "travel.map_colors_changed", actor, payload: { reset: Boolean(data.reset) } });
    return next;
  });
}
