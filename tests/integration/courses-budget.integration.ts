import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { groceryBudget } from "@/domains/finances/groceries";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Budget des courses lu dans la copie d'Actual, contre une vraie base. Montants fictifs. */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("courses_budget");
});

afterAll(async () => {
  await db?.drop();
});

describe("budget des courses du mois", () => {
  it("sans budget ni catégorie reconnue : aucun chiffre", async () => {
    expect(await groceryBudget(db.pool, "2027-03-16")).toBeNull();
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, context_id, config)
       VALUES ('actual-perso', 'actual-budget', 'Budget perso', true, 'perso', '{"budgetName":"Perso (exemple)"}')`,
    );
    await db.pool.query(
      `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
       VALUES ('actual-perso', 'loisirs', 'Loisirs', 'Quotidien', false)`,
    );
    await db.pool.query(
      `INSERT INTO finance_budget_months (connector_id, month, category_remote_id, budgeted_cents, spent_cents, balance_cents)
       VALUES ('actual-perso', '2027-03-01', 'loisirs', 20000, -6000, 14000)`,
    );
    expect(await groceryBudget(db.pool, "2027-03-16")).toBeNull();
  });

  it("additionne les catégories de courses du mois en cours, pas les autres mois ni les autres catégories", async () => {
    await db.pool.query(
      `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
       VALUES ('actual-perso', 'courses', 'Courses', 'Quotidien', false), ('actual-perso', 'epicerie', 'Épicerie fine', 'Quotidien', false)`,
    );
    await db.pool.query(
      `INSERT INTO finance_budget_months (connector_id, month, category_remote_id, budgeted_cents, spent_cents, balance_cents)
       VALUES ('actual-perso', '2027-03-01', 'courses', 40000, -30000, 10000), ('actual-perso', '2027-03-01', 'epicerie', 5000, -7000, -2000),
              ('actual-perso', '2027-02-01', 'courses', 40000, -99000, 0)`,
    );
    expect(await groceryBudget(db.pool, "2027-03-16")).toEqual({
      month: "2027-03-01",
      categories: ["Courses", "Épicerie fine"],
      budgetedCents: 45_000,
      spentCents: 37_000,
      balanceCents: 8_000,
    });
    expect(await groceryBudget(db.pool, "2027-04-02")).toBeNull();
  });
});
