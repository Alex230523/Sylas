import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { monthFlow } from "@/domains/finances/month-flow";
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
