import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getProjectSettings, projectPilotage, setProjectSettings } from "@/domains/business/projects";
import { createLocalEvent } from "@/domains/calendar/events";
import { createTask } from "@/domains/tasks/tasks";
import type { Queryable } from "@/lib/db";
import { withMemberScope } from "@/lib/db/member-scope";
import { listEvents } from "@/lib/events/events";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La vue de pilotage des projets (plan unique 28) contre PostgreSQL : statut et étoile, prochain
 * rendez-vous, qui on attend, mails, documents et contacts liés, un nombre de requêtes qui ne dépend
 * pas du nombre de projets, et rien pour les proches. Données FICTIVES.
 */
let db: TestDatabase;
const now = new Date("2026-12-19T09:00:00Z");

/** Compte les requêtes envoyées (une fonction du cœur reçoit sa connexion en paramètre). */
function counting(target: Queryable) {
  const counter = { n: 0 };
  const proxy = new Proxy(target, {
    get(obj, key, receiver) {
      if (key !== "query") return Reflect.get(obj, key, receiver);
      return (...args: unknown[]) => {
        counter.n++;
        return (obj.query as (...a: unknown[]) => unknown).apply(obj, args);
      };
    },
  }) as Queryable;
  return { proxy, counter };
}

beforeAll(async () => {
  db = await createTestDatabase("projects_pilotage");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('icloud', 'icloud-caldav', 'iCloud', true, '{}')`);
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default, context_id)
     VALUES ('icloud', 'https://caldav.example.test/alex/perso/', 'Perso', true, true, 'perso')`,
  );
  const item = async (kind: string, title: string, context: string) =>
    (
      await db.pool.query<{ id: string }>(`INSERT INTO items (kind, title, source, context_id) VALUES ($1, $2, 'test', $3) RETURNING id`, [
        kind,
        title,
        context,
      ])
    ).rows[0]!.id;
  await item("document", "Statuts (exemple)", "pret");
  await item("document", "Convention (exemple)", "pret");
  await item("person", "Personne Exemple", "pret");
  await item("organization", "Organisation Exemple", "pret");
  await item("note", "Note", "tigerstorm");
  await createTask(
    db.pool,
    { title: "Relancer le devis (exemple)", status: "waiting", waitingFor: "le menuisier", contextId: "pret" },
    "owner",
  );
  const event = await createLocalEvent(db.pool, { title: "Réunion (exemple)", startDate: "2026-12-22", startTime: "10:00" }, "owner", now);
  await db.pool.query(`UPDATE items SET context_id = 'pret' WHERE id = $1`, [event.id]);
});

afterAll(async () => {
  await db?.drop();
});

describe("pilotage des projets", () => {
  it("statut et étoile, sans toucher à la casquette ; jamais pour une catégorie du calendrier", async () => {
    expect(await getProjectSettings(db.pool, "pret")).toEqual({ status: "active", favorite: false });
    await setProjectSettings(db.pool, { contextId: "pret", favorite: true }, "owner");
    await setProjectSettings(db.pool, { contextId: "pret", status: "waiting" }, "owner");
    expect(await getProjectSettings(db.pool, "pret")).toEqual({ status: "waiting", favorite: true });
    const context = await db.pool.query(`SELECT archived_at FROM contexts WHERE id = 'pret'`);
    expect(context.rows[0].archived_at).toBeNull();
    await expect(setProjectSettings(db.pool, { contextId: "famille", favorite: true }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(setProjectSettings(db.pool, { contextId: "inconnu", favorite: true }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const events = await listEvents(db.pool, { type: "project.settings_changed" });
    expect(events).toHaveLength(2);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain("Prêt");
  });

  it("rendez-vous, attente et éléments liés, en quatre requêtes quel que soit le nombre de projets", async () => {
    const two = counting(db.pool);
    const map = await projectPilotage(two.proxy, ["pret", "tigerstorm"], now);
    const five = counting(db.pool);
    await projectPilotage(five.proxy, ["pret", "tigerstorm", "volte", "parasport", "autre"], now);
    expect(two.counter.n).toBe(five.counter.n);
    expect(two.counter.n).toBeLessThanOrEqual(5);
    const pret = map.get("pret")!;
    expect(pret).toMatchObject({
      status: "waiting",
      favorite: true,
      counts: { mails: 0, documents: 2, contacts: 1 },
      waiting: { who: "le menuisier", title: "Relancer le devis (exemple)", others: 0 },
    });
    expect(pret.nextEvent).toMatchObject({ title: "Réunion (exemple)" });
    expect(pret.lastActivity).toBeInstanceOf(Date);
    expect(map.get("tigerstorm")).toMatchObject({ status: "active", favorite: false, nextEvent: null, waiting: null });
  });

  it("un proche ne lit rien des projets", async () => {
    await expect(withMemberScope(db.pool, "proche", (c) => c.query(`SELECT * FROM project_settings`))).rejects.toMatchObject({
      code: "42501",
    });
  });
});
