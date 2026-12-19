import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setModuleEnabled } from "@/lib/modules/settings";
import { addDays } from "@/lib/time";
import { financeForecast } from "@/domains/finances/forecast";
import { monthFlow } from "@/domains/finances/month-flow";
import { forecastCards } from "@/domains/finances/projection";
import { todayFinance } from "@/domains/finances/today";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le bloc Finances d'Aujourd'hui (plan unique 27) contre PostgreSQL : mêmes montants que la page
 * Finances au même jour et pour le même périmètre, catégories réelles, mouvements à venir signés,
 * accès bancaire à renouveler, budget en panne, et les cas sans budget. Données FICTIVES.
 */
let db: TestDatabase;
const today = "2026-12-19";
let n = 0;

async function tx(connector: string, on: string, cents: number, payee: string, category?: string) {
  n++;
  const item = (
    await db.pool.query<{ id: string }>(`INSERT INTO items (kind, title, source) VALUES ('transaction', $1, 'actual') RETURNING id`, [
      payee,
    ])
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, category_remote_id, fingerprint)
     VALUES ($1, $2, $3, 'courant', $4, $5, $6, $7, 'f')`,
    [item, connector, `t${n}`, on, cents, payee, category ?? null],
  );
}

beforeAll(async () => {
  db = await createTestDatabase("finances_aujourdhui");
  await setModuleEnabled(db.pool, "finances", true, "owner");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_sync_at, context_id, config) VALUES
       ('actual-perso', 'actual-budget', 'Perso', true, 'ok', $1::date + time '08:00', 'perso', '{"budgetName":"Perso"}'),
       ('actual-club', 'actual-budget', 'Club', true, 'error', $1::date - 3 + time '08:00', 'tigerstorm', '{"budgetName":"Club"}')`,
    [today],
  );
  await db.pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name, off_budget, balance_cents, bank_sync_source, consent_given_on, consent_days) VALUES
       ('actual-perso', 'courant', 'Courant Exemple', false, 100000, 'goCardless', $1::date - 157, 180),
       ('actual-club', 'courant', 'Compte du club', false, 300000, NULL, NULL, 90)`,
    [today],
  );
  await db.pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income) VALUES
       ('actual-perso', 'cat-loyer', 'Logement', 'Fixe', false), ('actual-perso', 'cat-courses', 'Courses', 'Vie', false)`,
  );
  await tx("actual-perso", "2026-12-02", 250000, "Employeur Exemple");
  await tx("actual-perso", "2026-12-05", -75000, "Propriétaire Exemple", "cat-loyer");
  await tx("actual-perso", "2026-12-10", -12000, "Épicerie Exemple", "cat-courses");
  await tx("actual-perso", "2026-12-12", -3000, "Divers Exemple");
  // À venir : ce mois et le début du suivant.
  await tx("actual-perso", "2026-12-24", 20000, "Remboursement Exemple");
  await tx("actual-perso", "2026-12-28", -5000, "Électricité Exemple");
  await tx("actual-perso", "2027-01-02", -70000, "Propriétaire Exemple");
  await tx("actual-club", "2026-12-03", -9000, "Ballons Exemple");
});

afterAll(async () => {
  await db?.drop();
});

describe("Finances sur Aujourd'hui", () => {
  it("dit les mêmes montants que la page Finances, au même jour et pour le même périmètre", async () => {
    const data = await todayFinance(db.pool, today);
    expect(data.state).toBe("ready");
    if (data.state !== "ready") return;
    expect(data.perimeters.map((p) => p.label)).toEqual(["Perso", "Tigerstorm"]);
    const forecast = await financeForecast(db.pool, today);
    if (forecast.state !== "ready") throw new Error("prévision absente");
    for (const [i, perimeter] of forecast.perimeters.entries()) {
      const page = Object.fromEntries(forecastCards(perimeter.projection, "finances", perimeter.label).map((c) => [c.key, c.cents]));
      const mine = data.perimeters[i]!;
      // Ordre M1 : solde, entrées, sorties, prévu ; mêmes centimes que les cartes de la page Finances.
      expect(mine.cards.map((c) => c.key)).toEqual(["balance", "income", "spent", "endOfMonth"]);
      for (const c of mine.cards) expect(c.cents).toBe(page[c.key]);
      const full = await monthFlow(db.pool, perimeter.projection.month, {
        connectorIds: perimeter.connectorIds,
        top: 100,
        until: perimeter.projection.asOf,
      });
      expect(mine.categories).toEqual(full.categories.slice(0, 5));
    }
    const perso = data.perimeters[0]!;
    expect(perso.cards[0]).toMatchObject({ label: "Solde aujourd'hui", cents: 100000 });
    expect(perso.cards[1]).toMatchObject({ label: "Entrées du mois", cents: 270000, nature: "mixte" });
    expect(perso.cards[2]).toMatchObject({ label: "Sorties du mois", cents: 95000 });
    expect(perso.cards[3]).toMatchObject({ label: "Prévu au 31 décembre", cents: 115000, nature: "prevu" });
    expect(perso.categories).toEqual([
      { name: "Logement", spentCents: 75000 },
      { name: "Courses", spentCents: 12000 },
      { name: "À classer", spentCents: 3000 },
    ]);
    // Le « Reste du mois » d'avant, en détail : entrées moins sorties déjà passées.
    expect(perso.restCents).toBe(250000 - 90000);
    expect(perso.toClassify).toBe(5);
    expect(perso.upcoming.map((m) => [m.on, m.amountCents])).toEqual([
      ["2026-12-24", 20000],
      ["2026-12-28", -5000],
      ["2027-01-02", -70000],
    ]);
    expect(perso.renewal).toEqual({ account: "Courant Exemple", expiresOn: addDays(today, 23), inDays: 23, everyDays: 180, reauth: false });
    expect(perso.partial).toBe(false);
  });

  it("un budget en panne garde ses derniers chiffres et le dit", async () => {
    const data = await todayFinance(db.pool, today);
    if (data.state !== "ready") throw new Error("état inattendu");
    const club = data.perimeters.find((p) => p.label === "Tigerstorm")!;
    expect(club.partial).toBe(true);
    expect(club.sources).toEqual([{ name: "Club", kind: "budget", syncedAt: expect.any(Date), broken: true }]);
    expect(club.cards[0]!.label).toBe("Solde au 16 décembre");
    expect(club.renewal).toBeNull();
  });

  it("module coupé, jamais lu, aucun budget", async () => {
    await setModuleEnabled(db.pool, "finances", false, "owner");
    expect(await todayFinance(db.pool, today)).toEqual({ state: "off" });
    await setModuleEnabled(db.pool, "finances", true, "owner");
    await db.pool.query(`UPDATE connectors SET last_sync_at = NULL WHERE kind = 'actual-budget'`);
    expect(await todayFinance(db.pool, today)).toEqual({ state: "empty", reason: "never_synced" });
    await db.pool.query(`UPDATE connectors SET enabled = false WHERE kind = 'actual-budget'`);
    expect(await todayFinance(db.pool, today)).toEqual({ state: "empty", reason: "no_budget" });
  });
});
