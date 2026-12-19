import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setModuleEnabled } from "@/lib/modules/settings";
import { addDays } from "@/lib/time";
import { financeForecast } from "@/domains/finances/forecast";
import { forecastCards } from "@/domains/finances/projection";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Prévision des finances (plan unique 25) contre PostgreSQL : solde daté, mouvements à venir
 * d'Actual, factures reçues par mail et abonnements détectés ; périmètres jamais mélangés,
 * virements internes, rapprochement et panne partielle. Données FICTIVES.
 */
let db: TestDatabase;
const today = "2026-12-19";
let n = 0;

async function tx(
  connector: string,
  account: string,
  on: string,
  cents: number,
  opts: { payee?: string; notes?: string; transfer?: boolean } = {},
) {
  n++;
  const item = (
    await db.pool.query<{ id: string }>(`INSERT INTO items (kind, title, source) VALUES ('transaction', $1, 'actual') RETURNING id`, [
      opts.payee ?? `Ligne ${n}`,
    ])
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, notes, transfer, fingerprint)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'f')`,
    [item, connector, `t${n}`, account, on, cents, opts.payee ?? null, opts.notes ?? null, opts.transfer ?? false],
  );
  return item;
}

async function bill(context: string, subject: string, body: string, due: string) {
  n++;
  const item = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO items (kind, title, source, external_id, context_id) VALUES ('mail', $1, 'mail-25', $2, $3) RETURNING id`,
      [subject, `m${n}`, context],
    )
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, received_at)
     VALUES ($1, 'mail-25', $2, $2, 'inbox', 'Fournisseur Exemple', 'factures@example.test', $3, $4, $5::date)`,
    [item, `m${n}`, subject, body, addDays(today, -5)],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, due_on) VALUES ($1, 'done', 'facture', 2, 'rules', $2)`,
    [item, due],
  );
  return item;
}

beforeAll(async () => {
  db = await createTestDatabase("finances_prevision");
  await setModuleEnabled(db.pool, "finances", true, "owner");
  await setModuleEnabled(db.pool, "mails", true, "owner");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_sync_at, context_id, config) VALUES
       ('actual-perso', 'actual-budget', 'Perso', true, 'ok', $1::date + time '08:00', 'perso', '{"budgetName":"Perso"}'),
       ('actual-club', 'actual-budget', 'Club', true, 'ok', $1::date + time '08:00', 'tigerstorm', '{"budgetName":"Club"}'),
       ('mail-25', 'gmail', 'Gmail', true, 'ok', $1::date + time '09:00', 'perso', '{"address":"alex@example.test","provider":"google"}')`,
    [today],
  );
  await db.pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name, off_budget, balance_cents) VALUES
       ('actual-perso', 'courant', 'Courant', false, 80000), ('actual-perso', 'carte', 'Carte', false, 20000),
       ('actual-perso', 'epargne', 'Épargne', true, 500000),
       ('actual-club', 'club', 'Compte du club', false, 300000)`,
  );
  // Passé du mois (perso).
  await tx("actual-perso", "courant", "2026-12-02", 250000, { payee: "Employeur Exemple" });
  await tx("actual-perso", "courant", "2026-12-05", -75000, { payee: "Propriétaire Exemple" });
  // À venir dans Actual : + 200 € et − 50 € ce mois ; un virement interne ; un vers l'épargne ; janvier.
  await tx("actual-perso", "courant", "2026-12-24", 20000, { payee: "Remboursement Exemple" });
  await tx("actual-perso", "courant", "2026-12-28", -5000, { payee: "Électricité Exemple" });
  await tx("actual-perso", "courant", "2026-12-22", -10000, { transfer: true });
  await tx("actual-perso", "carte", "2026-12-22", 10000, { transfer: true });
  await tx("actual-perso", "epargne", "2026-12-30", 30000, { transfer: true });
  await tx("actual-perso", "courant", "2026-12-30", -30000, { transfer: true });
  await tx("actual-perso", "courant", "2027-01-02", -75000, { payee: "Propriétaire Exemple" });
  await tx("actual-perso", "courant", "2027-02-02", -75000, { payee: "Propriétaire Exemple" });
  // Le club a son propre budget : jamais dans la prévision perso.
  await tx("actual-club", "club", "2026-12-27", -40000, { payee: "Salle Exemple" });
});

afterAll(async () => {
  await db?.drop();
});

describe("prévision des finances", () => {
  it("1 000 € de solde, + 200 € et − 50 € ce mois : 1 150 € (avant le virement vers l'épargne), sans mêler le club", async () => {
    const forecast = await financeForecast(db.pool, today);
    expect(forecast.state).toBe("ready");
    if (forecast.state !== "ready") return;
    expect(forecast.perimeters.map((p) => p.label)).toEqual(["Perso", "Tigerstorm"]);
    const perso = forecast.perimeters[0]!.projection;
    expect(perso.asOf).toBe(today);
    expect(perso.balanceCents).toBe(100000);
    // + 200 − 50 = 1 150 €, puis − 300 € partis vers l'épargne (hors budget) : 850 € disponibles fin décembre.
    expect(perso.rest).toMatchObject({ incomeCents: 20000, spentCents: 5000, transfersCents: -30000 });
    expect(perso.endOfMonthCents).toBe(85000);
    expect(perso.past).toMatchObject({ incomeCents: 250000, spentCents: 75000 });
    // Le loyer de janvier : seulement dans les 30 jours ; celui de février, nulle part.
    expect(perso.next30.movements.map((m) => m.on)).toContain("2027-01-02");
    expect(perso.next30.movements.map((m) => m.on)).not.toContain("2027-02-02");
    expect(perso.next30.balanceCents).toBe(10000);
    const club = forecast.perimeters[1]!.projection;
    expect(club.balanceCents).toBe(300000);
    expect(club.endOfMonthCents).toBe(260000);
    expect(forecast.perimeters[0]!.sources).toEqual([{ name: "Perso", kind: "budget", syncedAt: expect.any(Date), broken: false }]);
  });

  it("une facture à venir compte, puis disparaît quand la banque la montre (rapprochement)", async () => {
    await bill("perso", "Votre facture Internet", "Montant à payer : 45,00 €\nCommunication : +++090/9337/55493+++", "2026-12-29");
    await bill("perso", "Facture sans montant", "Merci de régler votre facture.", "2026-12-30");
    await bill("homestead", "Facture du chantier", "Montant à payer : 120,00 €", "2026-12-29");
    let forecast = await financeForecast(db.pool, today);
    if (forecast.state !== "ready") throw new Error("prévision attendue");
    let perso = forecast.perimeters[0]!;
    expect(perso.projection.rest.movements.filter((m) => m.source === "facture")).toEqual([
      expect.objectContaining({ amountCents: -4500, label: "Votre facture Internet", estimated: false }),
    ]);
    expect(perso.projection.endOfMonthCents).toBe(80500);
    expect(perso.billsWithoutAmount).toBe(1);
    expect(perso.sources.map((s) => s.name)).toContain("Factures reçues par mail");
    // Le chantier n'a pas de budget : il n'est versé ni dans le perso ni dans le club.
    expect(forecast.unassignedBills).toBe(1);

    // La banque montre la sortie avec la communication : la facture n'est plus comptée qu'une fois.
    await tx("actual-perso", "courant", "2026-12-28", -4500, { payee: "Fournisseur Internet", notes: "+++090/9337/55493+++" });
    forecast = await financeForecast(db.pool, today);
    if (forecast.state !== "ready") throw new Error("prévision attendue");
    perso = forecast.perimeters[0]!;
    expect(perso.projection.rest.movements.filter((m) => m.source === "facture")).toHaveLength(0);
    expect(perso.projection.endOfMonthCents).toBe(80500);
  });

  it("un abonnement détecté s'ajoute, sauf si Actual annonce déjà son échéance", async () => {
    for (const on of ["2026-09-21", "2026-10-21", "2026-11-21"])
      await tx("actual-perso", "courant", on, -1399, { payee: "Streaming Exemple" });
    for (const on of ["2026-09-10", "2026-10-10", "2026-11-10", "2026-12-10"])
      await tx("actual-perso", "courant", on, -2999, { payee: "Salle Exemple" });
    await tx("actual-perso", "courant", "2027-01-11", -2999, { payee: "Salle Exemple" });
    const forecast = await financeForecast(db.pool, today);
    if (forecast.state !== "ready") throw new Error("prévision attendue");
    const subs = forecast.perimeters[0]!.projection.next30.movements.filter((m) => m.source === "abonnement");
    expect(subs).toEqual([expect.objectContaining({ on: "2026-12-21", amountCents: -1399, estimated: true })]);
  });

  it("panne partielle : le budget en panne garde ses chiffres datés et la prévision le dit", async () => {
    await db.pool.query(
      `UPDATE connectors SET status = 'needs_auth', last_sync_at = $1::date - 3 + time '08:00' WHERE id = 'actual-club'`,
      [today],
    );
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, status, context_id, config) VALUES ('actual-neuf', 'actual-budget', 'Neuf', true, 'error', 'tigerstorm', '{"budgetName":"Club 2"}')`,
    );
    const forecast = await financeForecast(db.pool, today);
    if (forecast.state !== "ready") throw new Error("prévision attendue");
    const club = forecast.perimeters.find((p) => p.label === "Tigerstorm")!;
    expect(club.partial).toBe(true);
    expect(club.projection.asOf).toBe(addDays(today, -3));
    expect(club.projection.balanceCents).toBe(300000);
    expect(club.sources).toEqual([
      { name: "Club", kind: "budget", syncedAt: expect.any(Date), broken: true },
      { name: "Club 2", kind: "budget", syncedAt: null, broken: true },
    ]);
    expect(forecast.perimeters[0]!.partial).toBe(false);
    const cards = forecastCards(club.projection, "aujourdhui", club.label);
    expect(cards[0]!.label).toBe("Solde au 16 décembre");
  });

  it("module coupé, aucun budget, jamais synchronisé", async () => {
    await setModuleEnabled(db.pool, "finances", false, "owner");
    expect(await financeForecast(db.pool, today)).toEqual({ state: "off" });
    await setModuleEnabled(db.pool, "finances", true, "owner");
    await db.pool.query(`UPDATE connectors SET last_sync_at = NULL WHERE kind = 'actual-budget'`);
    expect(await financeForecast(db.pool, today)).toEqual({ state: "empty", reason: "never_synced" });
    await db.pool.query(`UPDATE connectors SET enabled = false WHERE kind = 'actual-budget'`);
    expect(await financeForecast(db.pool, today)).toEqual({ state: "empty", reason: "no_budget" });
  });
});
