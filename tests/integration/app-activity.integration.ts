import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { companyRevenue, repoSummary, supportRequests } from "@/domains/business/app-activity";
import { getProjectSettings, setProjectSettings } from "@/domains/business/projects";
import { tasksFromDeadlines } from "@/domains/tasks/deadlines";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 33 : l'activité de Prêt contre PostgreSQL — revenus de la société (seul son budget),
 * demandes d'aide, dépôt GitHub, réglage du dépôt, rappels nés d'une échéance. Données FICTIVES.
 */
let db: TestDatabase;
const today = "2026-12-20";
const now = new Date("2026-12-20T12:00:00Z");

async function transaction(key: string, connector: string, day: string, cents: number, category: string | null, extra = "") {
  const id = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO items (kind, title, source, context_id) VALUES ('transaction', $1, 'actual', $2) RETURNING id`,
      [`Rentrée ${key} (exemple)`, connector === "actual-societe" ? "pret" : "perso"],
    )
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, category_remote_id, fingerprint${extra ? ", transfer" : ""})
     VALUES ($1, $2, $3, $4, $5, $6, 'Client (exemple)', $7, $3${extra ? ", true" : ""})`,
    [id, connector, key, connector === "actual-societe" ? "societe" : "perso", day, cents, category],
  );
}

async function request(title: string, status: string, priority: string, origin: "app" | "mail", received: string, updated: string | null) {
  const id = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO items (kind, title, source, context_id) VALUES ('app_request', $1, 'hub', 'pret') RETURNING id`,
      [title],
    )
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO hub_requests (item_id, origin, connector_id, remote_id, app, status, priority, received_at, remote_updated_at)
     VALUES ($1, $2, $3, $4, 'pret', $5, $6, $7, $8)`,
    [id, origin, origin === "app" ? "hub-pret" : null, origin === "app" ? title : null, status, priority, received, updated],
  );
  return id;
}

beforeAll(async () => {
  db = await createTestDatabase("app_activity");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config)
     VALUES ('actual-societe', 'actual-budget', 'Budget de la société', true, 'pret', '{"budgetName":"Société (exemple)"}'),
            ('actual-perso', 'actual-budget', 'Budget perso', true, 'perso', '{"budgetName":"Perso (exemple)"}'),
            ('hub-pret', 'sylas-contract', 'Prêt', true, 'pret', '{"appId":"pret"}'),
            ('github', 'github', 'GitHub', true, NULL, '{"repos":["exemple/pret"]}')`,
  );
  await db.pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-societe', 'societe', 'Compte de la société'),
                                                                        ('actual-perso', 'perso', 'Compte perso')`,
  );
  await db.pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
     VALUES ('actual-societe', 'abos', 'Abonnements', 'Rentrées', true), ('actual-societe', 'com', 'Commissions de location', 'Rentrées', true),
            ('actual-societe', 'divers', 'Divers', 'Rentrées', true)`,
  );
  await transaction("q1-abo", "actual-societe", "2026-02-10", 210000, "abos");
  await transaction("q1-com", "actual-societe", "2026-03-10", 30000, "com");
  await transaction("q2-abo", "actual-societe", "2026-05-10", 240000, "abos");
  await transaction("q4-div", "actual-societe", "2026-11-10", 5000, "divers");
  await transaction("q4-out", "actual-societe", "2026-11-12", -90000, "abos"); // dépense : jamais un revenu
  await transaction("q4-vir", "actual-societe", "2026-11-13", 999900, null, "transfer"); // virement interne
  await transaction("old", "actual-societe", "2025-03-01", 100000, "abos"); // même période l'an passé
  await transaction("old-late", "actual-societe", "2025-12-30", 777700, "abos"); // après le même jour : hors comparaison
  await transaction("perso", "actual-perso", "2026-04-01", 500000, null); // budget perso : jamais la société
});

afterAll(async () => {
  await db?.drop();
});

describe("revenus de la société", () => {
  it("seul le budget rangé sous le projet ; abonnements et commissions séparés ; dépenses et virements écartés", async () => {
    const r = await companyRevenue(db.pool, "pret", today);
    expect(r.budgets).toEqual(["actual-societe"]);
    expect(r.year).toBe(2026);
    expect(r.quarters[0]).toEqual({ quarter: 1, subscriptions: 2100, commissions: 300, other: 0, total: 2400 });
    expect(r.quarters[1]).toEqual({ quarter: 2, subscriptions: 2400, commissions: 0, other: 0, total: 2400 });
    expect(r.quarters[3]).toEqual({ quarter: 4, subscriptions: 0, commissions: 0, other: 50, total: 50 });
    expect(r.yearToDateEur).toBe(4850);
    // La même période de 2025 (1er janvier au 20 décembre) : 1 000 €, pas la rentrée du 30 décembre.
    expect(r.previousSamePeriodEur).toBe(1000);
  });

  it("un projet sans budget : rien à montrer, et pas d'année d'avant", async () => {
    const r = await companyRevenue(db.pool, "tigerstorm", today);
    expect(r).toMatchObject({ budgets: [], yearToDateEur: 0, previousSamePeriodEur: null });
    expect(r.quarters.every((b) => b.total === 0)).toBe(true);
  });
});

describe("demandes d'aide", () => {
  it("ouvertes et fermées depuis 90 jours, avec leur arrivée", async () => {
    await request("Accès bloqué (exemple)", "new", "urgent", "mail", "2026-12-19T20:00:00Z", null);
    await request("Question d'import (exemple)", "open", "normal", "app", "2026-12-18T09:00:00Z", "2026-12-18T10:00:00Z");
    await request("Fermée récemment (exemple)", "closed", "normal", "app", "2026-12-10T09:00:00Z", "2026-12-10T18:00:00Z");
    await request("Fermée il y a longtemps (exemple)", "closed", "low", "app", "2026-06-10T09:00:00Z", "2026-06-11T09:00:00Z");
    const list = await supportRequests(db.pool, ["pret"], now);
    expect(list.map((r) => r.title)).toEqual(["Fermée récemment (exemple)", "Question d'import (exemple)", "Accès bloqué (exemple)"]);
    expect(list.find((r) => r.priority === "urgent")?.origin).toBe("mail");
    expect(await supportRequests(db.pool, [], now)).toEqual([]);
  });
});

describe("dépôt GitHub", () => {
  it("rien lu : null ; puis pull requests ouvertes, échecs récents, dernière version", async () => {
    expect(await repoSummary(db.pool, "exemple/pret", now)).toBeNull();
    await db.pool.query(
      `INSERT INTO github_activity (connector_id, repo, kind, remote_id, title, url, state, occurred_at) VALUES
       ('github', 'exemple/pret', 'pull_request', '9', '#9 Statistiques v9', 'https://github.com/exemple/pret/pull/9', 'open', '2026-12-19T10:00:00Z'),
       ('github', 'exemple/pret', 'pull_request', '8', '#8 Déjà fusionnée', 'https://github.com/exemple/pret/pull/8', 'closed', '2026-12-18T10:00:00Z'),
       ('github', 'exemple/pret', 'workflow_failure', 'r1', 'CI en échec', 'https://github.com/exemple/pret/actions/runs/1', NULL, '2026-12-19T11:00:00Z'),
       ('github', 'exemple/pret', 'workflow_failure', 'r0', 'Vieil échec', 'https://github.com/exemple/pret/actions/runs/0', NULL, '2026-12-01T11:00:00Z'),
       ('github', 'exemple/pret', 'release', 'v9', 'v9', 'https://github.com/exemple/pret/releases/v9', NULL, '2026-12-18T08:00:00Z'),
       ('github', 'exemple/pret', 'commit', 'c1', 'Dernier commit', 'https://github.com/exemple/pret/commit/c1', NULL, '2026-12-19T12:00:00Z'),
       ('github', 'exemple/autre', 'pull_request', '1', '#1 Autre dépôt', 'https://github.com/exemple/autre/pull/1', 'open', '2026-12-19T10:00:00Z')`,
    );
    const s = (await repoSummary(db.pool, "exemple/pret", now))!;
    expect(s.openPulls.map((p) => p.title)).toEqual(["#9 Statistiques v9"]);
    expect(s.failures.map((f) => f.title)).toEqual(["CI en échec"]);
    expect(s.lastRelease?.title).toBe("v9");
    expect(s.lastCommit?.title).toBe("Dernier commit");
  });

  it("le dépôt d'un projet se règle, s'efface, et refuse une adresse", async () => {
    await setProjectSettings(db.pool, { contextId: "pret", githubRepo: "exemple/pret" }, "owner");
    expect((await getProjectSettings(db.pool, "pret")).githubRepo).toBe("exemple/pret");
    // Changer l'étoile ne touche pas au dépôt.
    await setProjectSettings(db.pool, { contextId: "pret", favorite: true }, "owner");
    expect(await getProjectSettings(db.pool, "pret")).toMatchObject({ favorite: true, githubRepo: "exemple/pret" });
    await expect(setProjectSettings(db.pool, { contextId: "pret", githubRepo: "https://github.com/x/y" }, "owner")).rejects.toThrow();
    await setProjectSettings(db.pool, { contextId: "pret", githubRepo: "" }, "owner");
    expect((await getProjectSettings(db.pool, "pret")).githubRepo).toBeNull();
  });
});

describe("rappels nés d'une échéance récurrente", () => {
  it("reconnaît les tâches créées par une échéance, et seulement elles", async () => {
    const task = async (title: string) =>
      (
        await db.pool.query<{ id: string }>(
          `INSERT INTO items (kind, title, source, context_id) VALUES ('task', $1, 'manual', 'pret') RETURNING id`,
          [title],
        )
      ).rows[0]!.id;
    const renew = await task("Renouveler le domaine (exemple)");
    const other = await task("Tâche ordinaire (exemple)");
    const deadline = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO recurring_deadlines (title, context_id, first_due_on, recurrence) VALUES ('Domaine (exemple)', 'pret', '2027-03-03', 'FREQ=YEARLY') RETURNING id`,
      )
    ).rows[0]!.id;
    await db.pool.query(`INSERT INTO recurring_deadline_tasks (deadline_id, due_on, task_item_id) VALUES ($1, '2027-03-03', $2)`, [
      deadline,
      renew,
    ]);
    expect([...(await tasksFromDeadlines(db.pool, [renew, other]))]).toEqual([renew]);
    expect((await tasksFromDeadlines(db.pool, [])).size).toBe(0);
  });
});
