import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFunding, listFunding } from "@/domains/business/business";
import { seasonOf } from "@/domains/business/club";
import { addInstallment, clubFinance, linkReceipt, removeInstallment, unlinkReceipt } from "@/domains/business/club-finance";
import { listEvents } from "@/lib/events/events";
import { withMemberScope } from "@/lib/db/member-scope";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 32 : finances du club contre PostgreSQL — compte du club et compte personnel, saison,
 * subside en deux tranches, promesse sans montant, rapprochement sans doublon. Données FICTIVES.
 */
let db: TestDatabase;
const today = "2026-12-19";
const season = seasonOf(today);
const tx: Record<string, string> = {};

async function transaction(key: string, connector: string, day: string, cents: number, payee: string, category: string | null = null) {
  const context = connector === "actual-club" ? "tigerstorm" : "perso";
  const id = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO items (kind, title, source, context_id) VALUES ('transaction', $1, 'actual', $2) RETURNING id`,
      [payee, context],
    )
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, category_remote_id, fingerprint)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $3)`,
    [id, connector, key, connector === "actual-club" ? "compte-club" : "compte-perso", day, cents, payee, category],
  );
  tx[key] = id;
}

beforeAll(async () => {
  db = await createTestDatabase("club_finance");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config)
     VALUES ('actual-club', 'actual-budget', 'Budget du club', true, 'tigerstorm', '{"budgetName":"Compte du club (exemple)"}'),
            ('actual-perso', 'actual-budget', 'Budget perso', true, 'perso', '{"budgetName":"Perso (exemple)"}')`,
  );
  await db.pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-club', 'compte-club', 'Compte courant du club'),
                                                                        ('actual-perso', 'compte-perso', 'Compte courant perso')`,
  );
  await db.pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
     VALUES ('actual-club', 'subsides', 'Subsides', 'Rentrées', true), ('actual-club', 'sponsors', 'Sponsors', 'Rentrées', true),
            ('actual-club', 'salle', 'Salle', 'Club', false)`,
  );
  await transaction("t1", "actual-club", "2026-10-20", 300000, "Organisme public (exemple)", "subsides");
  await transaction("t2", "actual-club", "2026-11-05", 250000, "Sponsor Exemple", "sponsors");
  await transaction("t3", "actual-club", "2026-11-10", -45000, "Salle Exemple", "salle");
  await transaction("t4", "actual-club", "2026-06-10", 100000, "Ancienne rentrée", "subsides"); // saison passée
  await transaction("p1", "actual-perso", "2026-11-12", 250000, "Sponsor Exemple"); // compte perso : jamais le club
});

afterAll(async () => {
  await db?.drop();
});

describe("finances du club", () => {
  it("revenus et dépenses de la saison sur le compte du club seulement, par origine", async () => {
    const fin = await clubFinance(db.pool, "tigerstorm", season, today);
    expect(fin.account?.names).toEqual(["Compte du club (exemple)"]);
    expect(fin).toMatchObject({ incomeEur: 5500, spentEur: 450 });
    expect(fin.origins).toEqual([
      { name: "Subsides", amountEur: 3000 },
      { name: "Sponsors", amountEur: 2500 },
    ]);
    // Le compte perso n'est pas proposé au rapprochement ; une dépense non plus.
    expect(fin.candidates.map((c) => c.itemId).sort()).toEqual([tx.t1, tx.t2, tx.t4].sort());
    // Sans budget sous la casquette : pas de compte du club, rien d'inventé.
    expect(await clubFinance(db.pool, "volte", season, today)).toMatchObject({
      account: null,
      incomeEur: null,
      spentEur: null,
      origins: [],
    });
  });

  it("subside en deux tranches, promesse sans montant, rapprochement sans doublon", async () => {
    const subsidy = await createFunding(
      db.pool,
      { contextId: "tigerstorm", kind: "subsidy", name: "Subside exemple", amountEur: 6000, reportOn: "2027-01-15" },
      "owner",
    );
    await addInstallment(db.pool, { fundingId: subsidy, dueOn: "2026-10-15", amountEur: 3000 }, "owner");
    const second = await addInstallment(db.pool, { fundingId: subsidy, dueOn: "2027-02-15", amountEur: 3000 }, "owner");
    const promise = await createFunding(
      db.pool,
      { contextId: "tigerstorm", kind: "sponsor", name: "Sponsor promis", amountEur: null, stage: "promised", perYear: true },
      "owner",
    );
    expect((await listFunding(db.pool, "tigerstorm")).find((f) => f.id === promise)).toMatchObject({ stage: "promised", amountEur: null });

    await linkReceipt(db.pool, { fundingId: subsidy, transactionItemId: tx.t1! }, "owner");
    // La même rentrée ne compte pas deux fois, ni pour un autre financement.
    await expect(linkReceipt(db.pool, { fundingId: subsidy, transactionItemId: tx.t1! }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(linkReceipt(db.pool, { fundingId: promise, transactionItemId: tx.t1! }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // Ni le compte perso, ni une dépense.
    await expect(linkReceipt(db.pool, { fundingId: promise, transactionItemId: tx.p1! }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(linkReceipt(db.pool, { fundingId: subsidy, transactionItemId: tx.t3! }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    let fin = await clubFinance(db.pool, "tigerstorm", season, today);
    const line = fin.funding.find((f) => f.id === subsidy)!;
    expect(line.figures).toMatchObject({ grantedEur: 6000, receivedEur: 3000, leftEur: 3000, nextInstallment: { dueOn: "2027-02-15" } });
    expect(line.figures.installments.map((i) => i.received)).toEqual([true, false]);
    expect(fin.candidates.map((c) => c.itemId)).not.toContain(tx.t1);
    // Le revenu de la saison ne double pas : le versement rapproché reste une seule rentrée.
    expect(fin.incomeEur).toBe(5500);

    // Défaire puis refaire ; retirer une tranche.
    await unlinkReceipt(db.pool, tx.t1!, "owner");
    await linkReceipt(db.pool, { fundingId: subsidy, transactionItemId: tx.t1! }, "owner");
    await removeInstallment(db.pool, second.id, "owner");
    fin = await clubFinance(db.pool, "tigerstorm", season, today);
    expect(fin.funding.find((f) => f.id === subsidy)!.figures.nextInstallment).toBeNull();

    const payloads = (await listEvents(db.pool, { type: "business.funding_changed" })).map((e) => e.payload);
    expect(payloads.map((p) => (p as { action: string }).action)).toEqual(
      expect.arrayContaining(["installment_added", "receipt_linked", "receipt_unlinked", "installment_removed"]),
    );
    expect(JSON.stringify(payloads)).not.toMatch(/exemple|3000|6000/i);
  });

  it("un proche ne lit ni les tranches ni les rapprochements", async () => {
    for (const table of ["project_funding_installments", "project_funding_receipts"]) {
      await expect(withMemberScope(db.pool, "proche", (c) => c.query(`SELECT * FROM ${table}`))).rejects.toMatchObject({ code: "42501" });
    }
  });
});
