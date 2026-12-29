import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { createProperty } from "@/domains/finances/properties";
import {
  createFinanceGoal,
  financeCard,
  getFinanceGoal,
  listFinanceGoals,
  removeFinanceGoal,
  updateFinanceGoal,
} from "@/domains/objectives/finance";
import { loadObjectives } from "@/domains/objectives/overview";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Objectifs de finance (ADR 0077) contre une vraie base : épargne lue dans des
 * comptes ou tenue à la main, apport pour un bien à l'étude, patrimoine net,
 * budget du mois. Comptes, budgets et montants fictifs.
 */
let db: TestDatabase;
const today = "2027-03-16";

const balance = (remoteId: string, cents: number) =>
  db.pool.query(`UPDATE finance_accounts SET balance_cents = $2 WHERE connector_id = 'actual-perso' AND remote_id = $1`, [remoteId, cents]);

beforeAll(async () => {
  db = await createTestDatabase("objectifs_finance");
});

afterAll(async () => {
  await db?.drop();
});

describe("objectifs de finance", () => {
  it("sans aucun compte : une épargne tenue à la main ; le patrimoine et le budget disent qu'il n'y a rien à lire", async () => {
    const manual = await createFinanceGoal(
      db.pool,
      { kind: "savings", title: "Coussin fictif", target: 5000, manual: 1000, targetOn: "2027-12-31" },
      "owner",
      today,
    );
    let goal = (await getFinanceGoal(db.pool, manual, today))!;
    // Le point de départ est ce qui était déjà de côté : 0 % du chemin le premier jour.
    expect(goal).toMatchObject({ source: "manual", currentCents: 100_000, baselineCents: 100_000, targetCents: 500_000, percent: 0 });
    await updateFinanceGoal(db.pool, manual, { manual: 2000 }, "owner", today);
    goal = (await getFinanceGoal(db.pool, manual, today))!;
    expect(goal).toMatchObject({ currentCents: 200_000, percent: 25, targetOn: "2027-12-31" });

    const worth = await createFinanceGoal(db.pool, { kind: "net_worth", title: "Patrimoine fictif", target: 100000 }, "owner", today);
    expect(await getFinanceGoal(db.pool, worth, today)).toMatchObject({
      source: "net_worth",
      currentCents: null,
      breakdown: null,
      percent: null,
    });
    const budget = await createFinanceGoal(db.pool, { kind: "budget", title: "Budget fictif" }, "owner", today);
    const read = (await getFinanceGoal(db.pool, budget, today))!;
    expect(read).toMatchObject({ source: "budget", currentCents: null, ceilingCents: null, percent: null });
    expect(financeCard(read, today)).toMatchObject({ pace: null, detail: "pas de budget lu ce mois-ci" });

    const event = (await listEvents(db.pool, { type: "objective.finance_changed", itemId: manual }))[0]!;
    expect(Object.keys(event.payload as object).sort()).toEqual(["action", "kind"]);
    await removeFinanceGoal(db.pool, worth, "owner");
    await removeFinanceGoal(db.pool, budget, "owner");
  });

  it("refus : montant visé manquant, comptes ou bien sur la mauvaise sorte, compte inconnu, échéance avant le début", async () => {
    await expect(createFinanceGoal(db.pool, { kind: "savings", title: "X" }, "owner", today)).rejects.toThrow(/montant visé/);
    await expect(
      createFinanceGoal(
        db.pool,
        { kind: "net_worth", title: "X", target: 10, accounts: [{ connectorId: "a", remoteId: "b" }] },
        "owner",
        today,
      ),
    ).rejects.toThrow(/comptes/);
    await expect(
      createFinanceGoal(
        db.pool,
        { kind: "savings", title: "X", target: 10, accounts: [{ connectorId: "a", remoteId: "b" }] },
        "owner",
        today,
      ),
    ).rejects.toThrow(/compte n'existe pas/);
    await expect(
      createFinanceGoal(
        db.pool,
        { kind: "savings", title: "X", target: 10, startsOn: "2027-05-01", targetOn: "2027-04-01" },
        "owner",
        today,
      ),
    ).rejects.toThrow(/échéance/);
    expect((await listFinanceGoals(db.pool, today)).map((g) => g.title)).toEqual(["Coussin fictif"]);
  });

  it("avec des comptes : l'épargne et l'apport se lisent dans les soldes ; l'apport se rattache à un bien à l'étude", async () => {
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, context_id, config)
       VALUES ('actual-perso', 'actual-budget', 'Budget perso', true, 'perso', '{"budgetName":"Perso (exemple)"}')`,
    );
    await db.pool.query(
      `INSERT INTO finance_accounts (connector_id, remote_id, name, balance_cents)
       VALUES ('actual-perso', 'courant', 'Compte courant fictif', 150000), ('actual-perso', 'epargne', 'Livret fictif', 800000),
              ('actual-perso', 'apport', 'Compte apport fictif', 1000000)`,
    );
    const savings = await createFinanceGoal(
      db.pool,
      {
        kind: "savings",
        title: "Vingt mille fictifs",
        target: 20000,
        startsOn: "2027-01-01",
        targetOn: "2027-12-31",
        accounts: [{ connectorId: "actual-perso", remoteId: "epargne" }],
        manual: 99,
      },
      "owner",
      today,
    );
    let goal = (await getFinanceGoal(db.pool, savings, today))!;
    expect(goal).toMatchObject({ source: "accounts", currentCents: 800_000, baselineCents: 800_000, percent: 0 });
    expect(goal.accounts.map((a) => a.name)).toEqual(["Livret fictif"]);
    await balance("epargne", 1_100_000);
    goal = (await getFinanceGoal(db.pool, savings, today))!;
    expect(goal).toMatchObject({ currentCents: 1_100_000, percent: 25 });
    // 25 % du chemin au 16 mars (20 % de l'année passée) : dans les temps.
    expect(financeCard(goal, today).pace).toBe("on_track");

    const property = await createProperty(
      db.pool,
      { name: "Appartement fictif", city: "Bruxelles", postalCode: "1000", region: "bruxelles" },
      "owner",
    );
    const down = await createFinanceGoal(
      db.pool,
      {
        kind: "down_payment",
        title: "Apport fictif",
        target: 40000,
        propertyId: property,
        accounts: [
          { connectorId: "actual-perso", remoteId: "apport" },
          { connectorId: "actual-perso", remoteId: "epargne" },
        ],
      },
      "owner",
      today,
    );
    expect(await getFinanceGoal(db.pool, down, today)).toMatchObject({
      currentCents: 2_100_000,
      propertyId: property,
      propertyName: "Appartement fictif",
    });
    await expect(updateFinanceGoal(db.pool, savings, { propertyId: property }, "owner", today)).rejects.toThrow(/apport/);
    // Détacher les comptes : retour au montant tenu à la main.
    await updateFinanceGoal(db.pool, down, { accounts: [], manual: 5000 }, "owner", today);
    expect(await getFinanceGoal(db.pool, down, today)).toMatchObject({ source: "manual", currentCents: 500_000, accounts: [] });
  });

  it("patrimoine net : tous les comptes des budgets personnels ; point de départ au jour de l'objectif", async () => {
    const worth = await createFinanceGoal(db.pool, { kind: "net_worth", title: "Cinquante mille fictifs", target: 50000 }, "owner", today);
    // 1 500 + 11 000 + 10 000 = 22 500 € ; pas de bien possédé.
    let goal = (await getFinanceGoal(db.pool, worth, today))!;
    expect(goal).toMatchObject({
      currentCents: 2_250_000,
      baselineCents: 2_250_000,
      percent: 0,
      breakdown: { accountsCents: 2_250_000, estateCents: 0 },
    });
    await balance("courant", 700_000);
    goal = (await getFinanceGoal(db.pool, worth, today))!;
    expect(goal).toMatchObject({ currentCents: 2_800_000, percent: 20 });
  });

  it("budget à tenir : dépenses du mois face au plafond fixé, sinon au budgété d'Actual ; les revenus ne comptent pas", async () => {
    await db.pool.query(
      `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
       VALUES ('actual-perso', 'courses', 'Courses', 'Quotidien', false), ('actual-perso', 'loisirs', 'Loisirs', 'Quotidien', false),
              ('actual-perso', 'salaire', 'Salaire', 'Rentrées', true)`,
    );
    await db.pool.query(
      `INSERT INTO finance_budget_months (connector_id, month, category_remote_id, budgeted_cents, spent_cents, balance_cents)
       VALUES ('actual-perso', '2027-03-01', 'courses', 40000, -30000, 10000), ('actual-perso', '2027-03-01', 'loisirs', 20000, -6000, 14000),
              ('actual-perso', '2027-03-01', 'salaire', 0, 250000, 0), ('actual-perso', '2027-02-01', 'courses', 40000, -99000, 0)`,
    );
    const free = await createFinanceGoal(db.pool, { kind: "budget", title: "Budget du mois fictif" }, "owner", today);
    let goal = (await getFinanceGoal(db.pool, free, today))!;
    // 360 € dépensés sur 600 € budgétés : 60 % au 16 du mois (48 % écoulé) : trop vite.
    expect(goal).toMatchObject({ currentCents: 36_000, ceilingCents: 60_000, percent: 60 });
    expect(financeCard(goal, today)).toMatchObject({ pace: "behind", paceLabel: "Trop vite", percent: 60 });
    await updateFinanceGoal(db.pool, free, { target: 300 }, "owner", today);
    goal = (await getFinanceGoal(db.pool, free, today))!;
    expect(goal).toMatchObject({ ceilingCents: 30_000, percent: 120 });
    expect(financeCard(goal, today)).toMatchObject({ paceLabel: "Dépassé", percent: 100 });
    await updateFinanceGoal(db.pool, free, { target: 1000 }, "owner", today);
    expect(financeCard((await getFinanceGoal(db.pool, free, today))!, today).paceLabel).toBe("Dans le budget");
    // Un autre mois, rien de lu : rien d'inventé.
    expect(await getFinanceGoal(db.pool, free, "2027-04-02")).toMatchObject({ currentCents: null, percent: null });
  });

  it("dans l'aperçu ; atteint et rouvert ; retrait ; aucun montant ni nom dans les événements", async () => {
    const cards = (await loadObjectives(db.pool, today)).cards.filter((c) => c.area === "finance");
    expect(cards.map((c) => c.origin).sort()).toEqual([
      "Apport pour un achat",
      "Budget à tenir",
      "Patrimoine net cible",
      "Épargne visée",
      "Épargne visée",
    ]);
    const created = (await runAction(db.pool, { kind: "owner" }, "objectives.finance.create", {
      kind: "savings",
      title: "Par une action",
      target: 100,
    })) as {
      id: string;
    };
    await updateFinanceGoal(db.pool, created.id, { status: "achieved" }, "owner", "2099-01-02");
    expect(await getFinanceGoal(db.pool, created.id, today)).toMatchObject({ status: "achieved", achievedOn: "2099-01-02", percent: 100 });
    await updateFinanceGoal(db.pool, created.id, { status: "active" }, "owner", today);
    expect((await getFinanceGoal(db.pool, created.id, today))!.achievedOn).toBeNull();
    await runAction(db.pool, { kind: "owner" }, "objectives.finance.remove", { id: created.id });
    expect(await getFinanceGoal(db.pool, created.id, today)).toBeNull();
    await expect(removeFinanceGoal(db.pool, created.id, "owner")).rejects.toThrow(/introuvable/);
    const events = JSON.stringify((await listEvents(db.pool, { type: "objective.finance_changed", limit: 200 })).map((e) => e.payload));
    for (const secret of ["fictif", "Livret", "20000", "2000000", "800000"]) expect(events).not.toContain(secret);
  });
});
