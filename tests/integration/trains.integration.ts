import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { createIRailClient } from "@/connectors/irail";
import { listTrainRoutes, MAX_TRAIN_ROUTES, trainBoards } from "@/domains/travel/trains";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_STATIONS, FakeIRail } from "../support/fake-irail";

/**
 * Trajets en train habituels (lot 20) contre un faux iRail : ajout et retrait
 * par les actions (événement, audit), garde-fous, prochains trains et
 * perturbations, panne d'iRail qui ne casse rien.
 */
let db: TestDatabase;
let irail: FakeIRail;
const [north, south, halt] = FAKE_STATIONS;
const route = (from: (typeof FAKE_STATIONS)[number], to: (typeof FAKE_STATIONS)[number], label: string | null = null) => ({
  label,
  fromStationId: from.id,
  fromName: from.name,
  toStationId: to.id,
  toName: to.name,
});

beforeAll(async () => {
  db = await createTestDatabase("trains");
  irail = await new FakeIRail().start();
});

afterAll(async () => {
  await irail?.stop();
  await db?.drop();
});

describe("trajets habituels", () => {
  it("s'ajoutent par l'action, sans doublon ni gare inventée, et l'événement ne nomme aucune gare", async () => {
    const { id } = await runAction(db.pool, { kind: "owner" }, "travel.train_route.add", route(north, south, "Boulot"));
    await expect(runAction(db.pool, { kind: "owner" }, "travel.train_route.add", route(north, south))).rejects.toThrow(/déjà/);
    await expect(
      runAction(db.pool, { kind: "owner" }, "travel.train_route.add", { ...route(north, south), toStationId: "Namur" }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(await listTrainRoutes(db.pool)).toMatchObject([{ id, label: "Boulot", fromName: north.name, toName: south.name }]);
    const event = (await listEvents(db.pool, { limit: 5 })).find((e) => e.type === "travel.train_route_changed")!;
    expect(event.payload).toEqual({ routeId: id, action: "added" });
    expect(JSON.stringify(event)).not.toContain("Témoin");
  });

  it(`n'en garde que ${MAX_TRAIN_ROUTES} au plus`, async () => {
    const pairs = [
      [south, north],
      [north, halt],
      [halt, north],
      [south, halt],
      [halt, south],
    ] as const;
    for (const [a, b] of pairs) await runAction(db.pool, { kind: "owner" }, "travel.train_route.add", route(a, b));
    expect(await listTrainRoutes(db.pool)).toHaveLength(MAX_TRAIN_ROUTES);
    await db.pool.query(`DELETE FROM train_routes WHERE label IS NULL`);
  });

  it("montrent les prochains trains et les perturbations de leurs gares, et survivent à une panne d'iRail", async () => {
    await runAction(db.pool, { kind: "owner" }, "travel.train_route.add", route(south, halt));
    const source = createIRailClient({ baseUrl: irail.url });
    const [boulot, travaux] = await trainBoards(db.pool, source);
    expect(boulot!.trips.map((t) => [t.departureDelay, t.canceled, t.transfers, t.train])).toEqual([
      [5, false, 0, "IC 1832"],
      [0, true, 0, "IC 1832"],
      [0, false, 1, "IC 1832"],
    ]);
    // « Travaux entre Gare-Témoin Sud et Halte d'Essai » concerne les deux trajets ; « Grève ailleurs », aucun.
    expect(boulot!.disturbances.map((d) => d.title)).toEqual(["Travaux entre Gare-Témoin Sud et Halte d'Essai"]);
    expect(travaux!.disturbances).toHaveLength(1);
    expect(irail.requests.every((r) => r.userAgent?.startsWith("SYLAS/"))).toBe(true);
    // Seuls des identifiants de gares partent chez iRail.
    expect(irail.requests.filter((r) => r.path === "/connections/").map((r) => new URLSearchParams(r.query).get("from"))).toEqual([
      north.id,
      south.id,
    ]);

    irail.down = true;
    try {
      const fresh = createIRailClient({ baseUrl: irail.url });
      const boards = await trainBoards(db.pool, fresh, { limit: 1 });
      expect(boards).toEqual([expect.objectContaining({ unavailable: true, trips: [], disturbances: [] })]);
    } finally {
      irail.down = false;
    }
  });

  it("se retirent par l'action, notée au journal d'audit", async () => {
    const [first] = await listTrainRoutes(db.pool);
    await runAction(db.pool, { kind: "owner" }, "travel.train_route.remove", { id: first!.id });
    expect((await listTrainRoutes(db.pool)).map((r) => r.id)).not.toContain(first!.id);
    expect((await listAudit(db.pool, { limit: 5 })).find((a) => a.action === "travel.train_route_removed")?.target).toBe(first!.id);
    await expect(runAction(db.pool, { kind: "owner" }, "travel.train_route.remove", { id: first!.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
