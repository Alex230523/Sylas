import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createItem } from "@/lib/items/items";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { computeAtlasStats } from "@/domains/travel/stats";
import { loadStatsExtras } from "@/domains/travel/stats-store";
import { getTrip, linkTripTransaction, tripSpending } from "@/domains/travel/trips";
import { yearTripMoney } from "@/domains/travel/year-review-store";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Budget d'un voyage dans une autre monnaie, contre une vraie base : le taux noté par Alex et son jour, les règles
 * qui l'effacent, les dépenses toujours en euros, une dépense reliée à deux voyages comptée une fois, un
 * remboursement déduit. Voyages, banque et montants fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const me = "owner";
const TODAY = "2026-12-25";
let trip = "";
const patch = (id: string, body: Record<string, unknown>) => runAction(db.pool, owner, "travel.trip.update", { id, patch: body });
const read = async (id = trip) => (await getTrip(db.pool, id, TODAY))!;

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
  db = await createTestDatabase("voyages_taux");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config) VALUES ('actual-perso', 'actual-budget', 'Perso', true, 'perso', '{"budgetName":"Perso"}')`,
  );
  trip = (
    await runAction(db.pool, owner, "travel.trip.create", {
      title: "Escale fictive",
      startsOn: "2025-03-01",
      endsOn: "2025-03-04",
      budget: 5000,
    })
  ).id;
});
afterAll(async () => {
  await db?.drop();
});

describe("taux de change du budget", () => {
  it("un voyage naît en euros, sans taux", async () => {
    expect(await read()).toMatchObject({ currency: "EUR", budgetCents: 500_000, fxRate: null, fxOn: null });
  });

  it("un budget en euros refuse un taux", async () => {
    await expect(patch(trip, { rate: 0.09 })).rejects.toThrow(/euros n'a pas de taux/);
  });

  it("autre monnaie et taux : le jour du taux est aujourd'hui s'il n'est pas donné", async () => {
    await patch(trip, { currency: "MAD", rate: 0.0925 });
    const saved = await read();
    expect(saved).toMatchObject({ currency: "MAD", fxRate: 0.0925, budgetCents: 500_000 });
    expect(saved.fxOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("le jour du taux se note ; il ne peut pas être à venir", async () => {
    await patch(trip, { rate: 0.093, rateOn: "2025-02-20" });
    expect(await read()).toMatchObject({ fxRate: 0.093, fxOn: "2025-02-20" });
    await expect(patch(trip, { rate: 0.093, rateOn: "2999-01-01" })).rejects.toThrow();
  });

  it("changer autre chose garde le taux et son jour", async () => {
    await patch(trip, { destination: "Ville Fictive" });
    expect(await read()).toMatchObject({ currency: "MAD", fxRate: 0.093, fxOn: "2025-02-20", destination: "Ville Fictive" });
  });

  it("changer de monnaie sans redonner de taux efface l'ancien : il valait pour l'autre monnaie", async () => {
    await patch(trip, { currency: "USD" });
    expect(await read()).toMatchObject({ currency: "USD", fxRate: null, fxOn: null });
  });

  it("un taux se retire ; revenir aux euros l'efface aussi", async () => {
    await patch(trip, { rate: 0.91, rateOn: "2025-02-21" });
    await patch(trip, { rate: null });
    expect(await read()).toMatchObject({ currency: "USD", fxRate: null, fxOn: null });
    await patch(trip, { rate: 0.91 });
    await patch(trip, { currency: "EUR" });
    expect(await read()).toMatchObject({ currency: "EUR", fxRate: null, fxOn: null });
  });

  it("refuse un taux nul, négatif ou démesuré", async () => {
    await patch(trip, { currency: "MAD" });
    for (const rate of [0, -1, 2_000_000]) await expect(patch(trip, { rate })).rejects.toThrow();
  });

  it("l'événement dit qu'un taux a changé, jamais sa valeur", async () => {
    await patch(trip, { rate: 0.0925, rateOn: "2025-02-20" });
    const last = (
      await db.pool.query<{ payload: unknown }>(
        `SELECT payload FROM events WHERE type = 'item.updated' AND item_id = $1 ORDER BY id DESC LIMIT 1`,
        [trip],
      )
    ).rows[0]!;
    expect(last.payload).toEqual({ fields: ["rate"] });
  });
});

describe("dépenses en euros, comptées une fois", () => {
  let other = "";
  let hotel = "";

  beforeAll(async () => {
    other = (
      await runAction(db.pool, owner, "travel.trip.create", { title: "Retour fictif", startsOn: "2025-03-04", endsOn: "2025-03-06" })
    ).id;
    hotel = await transaction("t-hotel", "2025-03-02", -30_000, "Hôtel Fictif");
    const refund = await transaction("t-rembours", "2025-03-05", 5_000, "Hôtel Fictif");
    const train = await transaction("t-train", "2025-03-04", -8_000, "Train Fictif");
    await linkTripTransaction(db.pool, trip, hotel, me);
    await linkTripTransaction(db.pool, trip, refund, me);
    // Le train du jour de la jonction est relié aux deux voyages.
    await linkTripTransaction(db.pool, trip, train, me);
    await linkTripTransaction(db.pool, other, train, me);
  });

  it("le remboursement se déduit ; la dépense partagée est signalée des deux côtés", async () => {
    const mine = await tripSpending(db.pool, trip, TODAY);
    expect(mine.spentCents).toBe(33_000);
    expect(Object.values(mine.shared)).toEqual([[{ id: other, title: "Retour fictif" }]]);
    expect(mine.shared[hotel]).toBeUndefined();
    const theirs = await tripSpending(db.pool, other, TODAY);
    expect(theirs.spentCents).toBe(8_000);
    expect(Object.values(theirs.shared)).toEqual([[{ id: trip, title: "Escale fictive" }]]);
  });

  it("statistiques : le total ne compte le train qu'une fois, en euros, et le budget en dirhams est converti", async () => {
    const stats = computeAtlasStats(await loadAtlasFacts(db.pool), { today: TODAY, extras: await loadStatsExtras(db.pool, TODAY) });
    const budget = stats.sections.flatMap((s) => s.figures).find((f) => f.id === "budget")!;
    // 330 € + 80 € − 80 € comptés deux fois = 330 €.
    expect(budget.value).toBe(330);
    expect(budget.method).toContain("1 dépense reliée à deux voyages compte une seule fois");
    const detail = budget.items.find((i) => i.label === "Escale fictive")!.detail!.replace(/\s/g, " ");
    expect(detail).toContain("330 €");
    expect(detail).toContain("prévu 5 000 MAD (≈ 463 €)");
  });

  it("le bilan de l'année reçoit le taux et les dépenses une à une, sans libellé", async () => {
    const money = (await yearTripMoney(db.pool, 2025, TODAY))!;
    const mine = money.find((m) => m.tripId === trip)!;
    expect(mine).toMatchObject({ spentCents: 33_000, budgetCents: 500_000, currency: "MAD", rate: 0.0925 });
    expect(mine.parts).toHaveLength(3);
    expect(JSON.stringify(mine.parts)).not.toContain("Fictif");
  });
});
