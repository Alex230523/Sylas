import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { monthFlow, monthlyFlows } from "@/domains/finances/month-flow";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le mois en un coup d'œil (bloc Finances de la page Aujourd'hui) contre une
 * vraie base : entrées, sorties, dépenses par catégorie ; ni les virements,
 * ni les soldes d'ouverture, ni les comptes hors budget, ni un autre mois.
 */
let db: TestDatabase;
let n = 0;

async function tx(
  amount: number,
  opts: { on?: string; category?: string | null; account?: string; transfer?: boolean; starting?: boolean } = {},
) {
  n++;
  const item = (
    await db.pool.query<{ id: string }>(`INSERT INTO items (kind, title, source) VALUES ('transaction', $1, 'actual') RETURNING id`, [
      `Ligne ${n}`,
    ])
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, category_remote_id, transfer, starting_balance, fingerprint)
     VALUES ($1, 'actual-test', $2, $3, $4, $5, $6, $7, $8, 'f')`,
    [
      item,
      `t${n}`,
      opts.account ?? "courant",
      opts.on ?? "2026-12-05",
      amount,
      opts.category ?? null,
      opts.transfer ?? false,
      opts.starting ?? false,
    ],
  );
}

beforeAll(async () => {
  db = await createTestDatabase("finances_month");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('actual-test', 'actual', 'Budget de test', false)`);
  await db.pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name, off_budget) VALUES ('actual-test', 'courant', 'Courant', false), ('actual-test', 'epargne', 'Épargne', true)`,
  );
  await db.pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name) VALUES
       ('actual-test', 'logement', 'Logement', 'Fixe'), ('actual-test', 'courses', 'Courses', 'Quotidien'),
       ('actual-test', 'transport', 'Transport', 'Quotidien'), ('actual-test', 'sport', 'Sport', 'Loisirs'),
       ('actual-test', 'abos', 'Abonnements', 'Fixe'), ('actual-test', 'cadeaux', 'Cadeaux', 'Loisirs')`,
  );
  await tx(250000); // salaire
  await tx(-75000, { category: "logement" });
  await tx(-20000, { category: "courses" });
  await tx(-21200, { category: "courses", on: "2026-12-12" });
  await tx(-18600, { category: "transport" });
  await tx(-13900, { category: "sport" });
  await tx(-6300, { category: "abos" });
  await tx(-2500, { category: "cadeaux" });
  await tx(-4000); // pas encore classée
  await tx(-50000, { transfer: true }); // virement vers l'épargne
  await tx(900000, { starting: true }); // solde d'ouverture
  await tx(-99900, { account: "epargne", category: "logement" }); // compte hors budget
  await tx(-11100, { category: "courses", on: "2026-11-30" }); // mois précédent
});
afterAll(async () => {
  await db?.drop();
});

describe("le mois en un coup d'œil", () => {
  it("compte les entrées et les sorties du mois, hors virements, soldes d'ouverture et comptes hors budget", async () => {
    const flow = await monthFlow(db.pool, "2026-12-01");
    expect([flow.incomeCents, flow.spentCents]).toEqual([250000, 161500]);
  });

  it("range les dépenses par catégorie, la plus grosse d'abord, cinq au plus, le reste dans « Autres »", async () => {
    const flow = await monthFlow(db.pool, "2026-12-01");
    expect(flow.categories).toEqual([
      { name: "Logement", spentCents: 75000 },
      { name: "Courses", spentCents: 41200 },
      { name: "Transport", spentCents: 18600 },
      { name: "Sport", spentCents: 13900 },
      { name: "Abonnements", spentCents: 6300 },
    ]);
    expect(flow.otherCents).toBe(4000 + 2500);
  });

  it("un mois sans rien est vide", async () => {
    expect(await monthFlow(db.pool, "2027-01-01")).toEqual({
      month: "2027-01-01",
      incomeCents: 0,
      spentCents: 0,
      categories: [],
      otherCents: 0,
    });
  });
});

describe("mois par mois, par périmètre (plan unique 26)", () => {
  it("six mois jusqu'au mois en cours : un mois sans transaction dit « pas de données »", async () => {
    const months = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"];
    const flows = await monthlyFlows(db.pool, ["actual-test"], months, "2026-12-31");
    expect(flows).toHaveLength(6);
    expect(flows.slice(0, 4).every((f) => f.empty && f.incomeCents === 0)).toBe(true);
    expect(flows[4]).toMatchObject({ month: "2026-11-01", spentCents: 11100, empty: false });
    expect(flows[5]).toMatchObject({ month: "2026-12-01", incomeCents: 250000, empty: false });
    // Un autre budget ne s'y mêle pas.
    expect((await monthlyFlows(db.pool, ["un-autre"], months, "2026-12-31")).every((f) => f.empty)).toBe(true);
  });

  it("la répartition détaillée garde toutes les catégories, un périmètre et une date limite", async () => {
    const all = await monthFlow(db.pool, "2026-12-01", { connectorIds: ["actual-test"], top: 100 });
    expect(all.otherCents).toBe(0);
    expect(all.categories.length).toBeGreaterThan(5);
    const early = await monthFlow(db.pool, "2026-12-01", { connectorIds: ["actual-test"], until: "2026-12-06" });
    expect(early.categories.find((c) => c.name === "Courses")?.spentCents).toBe(20000);
    expect((await monthFlow(db.pool, "2026-12-01", { connectorIds: ["un-autre"] })).spentCents).toBe(0);
  });
});
