import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { getMapColors } from "@/domains/travel/map-colors";
import { DEFAULT_MAP_COLORS } from "@/domains/travel/map-palette";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Couleurs de la carte (atlas, lot 11) contre une vraie base : gardées, remises d'origine, refusées quand deux statuts se confondraient. */
let db: TestDatabase;
const owner = { kind: "owner" } as const;

beforeAll(async () => {
  db = await createTestDatabase("atlas_couleurs");
});
afterAll(async () => {
  await db?.drop();
});

describe("couleurs de la carte", () => {
  it("sans réglage : les couleurs d'origine", async () => {
    expect(await getMapColors(db.pool)).toEqual(DEFAULT_MAP_COLORS);
  });

  it("un choix est gardé, avec un événement sans contenu", async () => {
    const colors = { ...DEFAULT_MAP_COLORS, visited: "vert", wishlist: "rose" } as const;
    expect(await runAction(db.pool, owner, "travel.map.colors", { colors })).toEqual(colors);
    expect(await getMapColors(db.pool)).toEqual(colors);
    const event = (await listEvents(db.pool, { limit: 20 })).find((e) => e.type === "travel.map_colors_changed")!;
    expect(event.payload).toEqual({ reset: false });
  });

  it("deux statuts de la même couleur, une couleur hors palette, rien du tout : refusés, rien ne change", async () => {
    const before = await getMapColors(db.pool);
    await expect(
      runAction(db.pool, owner, "travel.map.colors", { colors: { ...DEFAULT_MAP_COLORS, confirmed: "bleu" } }),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      runAction(db.pool, owner, "travel.map.colors", { colors: { ...DEFAULT_MAP_COLORS, visited: "#ff0000" } }),
    ).rejects.toThrow();
    await expect(runAction(db.pool, owner, "travel.map.colors", {})).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(await getMapColors(db.pool)).toEqual(before);
  });

  it("une valeur abîmée en base retombe sur la couleur d'origine, sans erreur", async () => {
    await db.pool.query(`UPDATE travel_map_settings SET colors = '{"visited":"fluo","planned":"rouge"}'`);
    expect(await getMapColors(db.pool)).toEqual({ ...DEFAULT_MAP_COLORS, planned: "rouge" });
  });

  it("« couleurs d'origine » remet tout", async () => {
    expect(await runAction(db.pool, owner, "travel.map.colors", { reset: true })).toEqual(DEFAULT_MAP_COLORS);
    expect(await getMapColors(db.pool)).toEqual(DEFAULT_MAP_COLORS);
  });

  it("un agent et un jeton ne règlent pas les couleurs", async () => {
    await expect(
      runAction(db.pool, { kind: "token", scope: "voyages", tokenId: "00000000-0000-4000-8000-000000000003" }, "travel.map.colors", {
        reset: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
