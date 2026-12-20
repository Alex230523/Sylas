import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPayout, deletePayout } from "@/domains/business/business";
import {
  linkPayoutReceipt,
  listTaxValidations,
  personalIncome,
  setTaxValidation,
  unlinkPayoutReceipt,
  updatePayout,
} from "@/domains/business/personal-income";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 34 : ce que Prêt verse à Alex contre PostgreSQL — correction, rapprochement avec le
 * compte PERSONNEL (jamais celui de la société), repères validés, événements sans montant. FICTIF.
 */
let db: TestDatabase;
const today = "2026-12-20";
let perso: Record<string, string> = {};

async function tx(key: string, connector: string, day: string, cents: number, extra: { transfer?: boolean } = {}) {
  const id = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO items (kind, title, source, context_id) VALUES ('transaction', $1, 'actual', $2) RETURNING id`,
      [`Rentrée ${key} (exemple)`, connector === "actual-perso" ? "perso" : "pret"],
    )
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint, transfer)
     VALUES ($1, $2, $3, $4, $5, $6, 'Société (exemple)', $3, $7)`,
    [id, connector, key, connector === "actual-perso" ? "courant" : "societe", day, cents, extra.transfer ?? false],
  );
  return id;
}

beforeAll(async () => {
  db = await createTestDatabase("personal_income");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config)
     VALUES ('actual-perso', 'actual-budget', 'Budget perso', true, 'perso', '{"budgetName":"Perso (exemple)"}'),
            ('actual-societe', 'actual-budget', 'Budget de la société', true, 'pret', '{"budgetName":"Société (exemple)"}')`,
  );
  await db.pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-perso', 'courant', 'Compte courant (exemple)'),
                                                                        ('actual-societe', 'societe', 'Compte de la société (exemple)')`,
  );
  perso = {
    net: await tx("net", "actual-perso", "2026-03-13", 255000),
    other: await tx("autre", "actual-perso", "2026-04-01", 120000),
    expense: await tx("depense", "actual-perso", "2026-04-02", -5000),
    transfer: await tx("virement", "actual-perso", "2026-04-03", 90000, { transfer: true }),
    company: await tx("societe", "actual-societe", "2026-03-10", 1000000),
  };
});

afterAll(async () => {
  await db?.drop();
});

describe("versements à Alex", () => {
  it("un précompte inconnu se note puis se corrige ; l'événement ne porte ni montant ni nom", async () => {
    const id = await createPayout(
      db.pool,
      { contextId: "pret", kind: "royalties", paidOn: "2026-03-12", grossEur: 3000, withholdingRate: null },
      "owner",
    );
    let income = await personalIncome(db.pool, "pret", today);
    expect(income.payouts[0]).toMatchObject({ id, withholdingRate: null, corrected: false, receipt: null });
    await updatePayout(db.pool, id, { withholdingRate: 0.15, grossEur: 3000 }, "owner");
    income = await personalIncome(db.pool, "pret", today);
    expect(income.payouts[0]).toMatchObject({ withholdingRate: 0.15, corrected: true });
    const ev = await db.pool.query<{ payload: unknown }>(
      `SELECT payload FROM events WHERE type = 'business.payout_changed' ORDER BY occurred_at`,
    );
    expect(ev.rows.map((r) => r.payload)).toEqual([
      { action: "created", kind: "royalties" },
      { action: "updated", kind: "royalties" },
    ]);
    await expect(updatePayout(db.pool, id, { withholdingRate: 2 }, "owner")).rejects.toThrow();
    await expect(updatePayout(db.pool, "00000000-0000-4000-8000-000000000000", { grossEur: 10 }, "owner")).rejects.toThrow("introuvable");
  });

  it("rapprochement : seulement une rentrée du compte personnel, une seule fois, et il se défait", async () => {
    const id = (await personalIncome(db.pool, "pret", today)).payouts[0]!.id;
    // Seules les rentrées du compte perso sont proposées : ni la société, ni une dépense, ni un virement.
    expect((await personalIncome(db.pool, "pret", today)).candidates.map((c) => c.transactionItemId).sort()).toEqual(
      [perso.net, perso.other].sort(),
    );
    await expect(linkPayoutReceipt(db.pool, { payoutId: id, transactionItemId: perso.company! }, "owner")).rejects.toThrow(
      "compte personnel",
    );
    await expect(linkPayoutReceipt(db.pool, { payoutId: id, transactionItemId: perso.expense! }, "owner")).rejects.toThrow(
      "Seule une rentrée",
    );
    await expect(linkPayoutReceipt(db.pool, { payoutId: id, transactionItemId: perso.transfer! }, "owner")).rejects.toThrow(
      "Seule une rentrée",
    );
    await linkPayoutReceipt(db.pool, { payoutId: id, transactionItemId: perso.net! }, "owner");
    await expect(linkPayoutReceipt(db.pool, { payoutId: id, transactionItemId: perso.other! }, "owner")).rejects.toThrow("déjà rapproché");
    const income = await personalIncome(db.pool, "pret", today);
    expect(income.payouts[0]!.receipt).toMatchObject({
      transactionItemId: perso.net,
      amountEur: 2550,
      account: "Compte courant (exemple)",
    });
    expect(income.candidates.map((c) => c.transactionItemId)).toEqual([perso.other]);
    await unlinkPayoutReceipt(db.pool, id, "owner");
    expect((await personalIncome(db.pool, "pret", today)).payouts[0]!.receipt).toBeNull();
    await expect(unlinkPayoutReceipt(db.pool, id, "owner")).rejects.toThrow("introuvable");
    // Retirer le versement retire son rapprochement avec lui.
    await linkPayoutReceipt(db.pool, { payoutId: id, transactionItemId: perso.net! }, "owner");
    await deletePayout(db.pool, id, "owner");
    expect((await db.pool.query(`SELECT 1 FROM income_payout_receipts`)).rowCount).toBe(0);
  });

  it("sans budget perso, aucun rapprochement proposé", async () => {
    await db.pool.query(`UPDATE connectors SET context_id = 'pret' WHERE id = 'actual-perso'`);
    const income = await personalIncome(db.pool, "pret", today);
    expect(income.personalBudgets).toEqual([]);
    expect(income.candidates).toEqual([]);
    await db.pool.query(`UPDATE connectors SET context_id = 'perso' WHERE id = 'actual-perso'`);
  });
});

describe("repères fiscaux validés", () => {
  it("la valeur validée est celle du relevé, jamais celle de la requête ; un repère inconnu est refusé", async () => {
    await setTaxValidation(db.pool, { key: "royalties.cap", incomeYear: 2026, validated: true }, today, "owner");
    expect(await listTaxValidations(db.pool)).toEqual([{ key: "royalties.cap", incomeYear: 2026, value: 77220, validatedOn: today }]);
    await expect(setTaxValidation(db.pool, { key: "royalties.cap", incomeYear: 2019, validated: true }, today, "owner")).rejects.toThrow(
      "inconnu",
    );
    await expect(
      setTaxValidation(db.pool, { key: "royalties.cap", incomeYear: 2026, validated: true, value: 1 } as never, today, "owner"),
    ).rejects.toThrow();
    await setTaxValidation(db.pool, { key: "dividend.vvprbis.from_20260701", incomeYear: 2026, validated: true }, today, "owner");
    expect((await listTaxValidations(db.pool)).find((v) => v.key.startsWith("dividend"))?.value).toBe(0.18);
    await setTaxValidation(db.pool, { key: "royalties.cap", incomeYear: 2026, validated: false }, today, "owner");
    expect((await listTaxValidations(db.pool)).map((v) => v.key)).toEqual(["dividend.vvprbis.from_20260701"]);
    const audit = await db.pool.query<{ details: unknown }>(`SELECT details FROM audit_log WHERE action = 'business.tax_param_changed'`);
    expect(audit.rows).toHaveLength(3);
  });
});
