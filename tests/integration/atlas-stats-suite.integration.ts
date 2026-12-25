import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createItem } from "@/lib/items/items";
import { setModuleEnabled } from "@/lib/modules/settings";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { computeAtlasStats } from "@/domains/travel/stats";
import { loadStatsExtras } from "@/domains/travel/stats-store";
import { linkTripTransaction } from "@/domains/travel/trips";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Statistiques de l'atlas, lot 12, contre une vraie base : les dépenses rattachées à un voyage et ses photos
 * arrivent dans les chiffres ; Finances éteint, rien n'est lu. Voyage, banque et photos fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const TODAY = "2026-12-25";
let trip = "";
const figure = async (id: string) => {
  const stats = computeAtlasStats(await loadAtlasFacts(db.pool), { today: TODAY, extras: await loadStatsExtras(db.pool, TODAY) });
  return stats.sections.flatMap((s) => s.figures).find((f) => f.id === id)!;
};

async function transaction(remoteId: string, bookedOn: string, cents: number, payee: string) {
  const item = await createItem(
    db.pool,
    { kind: "transaction", title: payee, source: "actual-perso", externalId: remoteId },
    "connector:actual-perso",
  );
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
     VALUES ($1, 'actual-perso', $2, 'compte-courant', $3, $4, $5, $2)`,
    [item.id, remoteId, bookedOn, cents, payee],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("atlas_stats_suite");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config) VALUES ('actual-perso', 'actual-budget', 'Perso', true, 'perso', '{"budgetName":"Perso"}')`,
  );
  trip = (await runAction(db.pool, owner, "travel.trip.create", { title: "Escale fictive", startsOn: "2025-03-01", endsOn: "2025-03-04" }))
    .id;
  await runAction(db.pool, owner, "travel.stop.add", {
    tripId: trip,
    stop: {
      place: { name: "Lisbonne", kind: "city", city: "Lisbonne", countryCode: "PT", latitude: 38.7, longitude: -9.1 },
      arriveOn: "2025-03-01",
      leaveOn: "2025-03-04",
    },
  });
});
afterAll(async () => {
  await db?.drop();
});

describe("statistiques : dépenses et photos lues en base", () => {
  it("rien de rattaché : indisponible, avec la raison", async () => {
    expect(await figure("budget")).toMatchObject({
      nature: "unavailable",
      method: expect.stringContaining("Aucune dépense n'est rattachée"),
    });
    expect(await figure("memories")).toMatchObject({ nature: "unavailable" });
  });

  it("une dépense rattachée au voyage entre dans le total et la moyenne par jour ; une dépense non rattachée, non", async () => {
    await linkTripTransaction(db.pool, trip, await transaction("d1", "2025-03-02", -40_000, "Hôtel fictif"), "owner");
    await transaction("d2", "2025-03-03", -9900, "Dépense non rattachée");
    const budget = await figure("budget");
    expect(budget.value).toBe(400);
    expect(budget.text.replace(/\s/g, " ")).toBe("400 € · 100 € par jour");
    expect(budget.items.map((i) => i.label)).toEqual(["Escale fictive"]);
    // Le libellé d'une dépense ne sort jamais : seulement le voyage et des montants.
    expect(JSON.stringify(budget)).not.toContain("Hôtel fictif");
  });

  it("les photos du voyage sont comptées, pas lues", async () => {
    for (const [i, favorite] of [true, false, false].entries()) {
      await db.pool.query(
        `INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day, favorite) VALUES ($1, $2, now(), '2025-03-02', $3)`,
        [trip, `00000000-0000-4000-8000-00000000000${i}`, favorite],
      );
    }
    expect(await figure("memories")).toMatchObject({ value: 3, text: "3 photos, dont 1 favorite" });
  });

  it("la capitale visitée est reconnue à son nom", async () => {
    const capitals = await figure("capitals");
    expect(capitals.value).toBe(1);
    expect(capitals.items.map((i) => i.label)).toEqual(["Lisbonne"]);
  });

  it("module Finances éteint : aucune dépense n'est lue, les photos restent", async () => {
    await setModuleEnabled(db.pool, "finances", false, "owner");
    expect((await loadStatsExtras(db.pool, TODAY)).money).toBeNull();
    expect(await figure("budget")).toMatchObject({ nature: "unavailable", method: expect.stringContaining("Finances est éteint") });
    expect((await figure("memories")).value).toBe(3);
    await setModuleEnabled(db.pool, "finances", true, "owner");
  });
});
