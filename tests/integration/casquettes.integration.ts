import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { classifyPersonalEvents } from "@/automations/event-contexts";
import { listTasks } from "@/domains/tasks/tasks";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate, addDays } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Casquettes du 17/12 contre une vraie base : couleurs et sous-casquettes
 * posées par la migration 0049, habitudes créées, un seul niveau, le filtre
 * « Perso » qui comprend ses sous-casquettes, et les rendez-vous perso rangés
 * par cercle d'après le carnet.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;

beforeAll(async () => {
  db = await createTestDatabase("casquettes");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('icloud', 'icloud-caldav', 'iCloud', true, '{}')`);
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default, context_id)
     VALUES ('icloud', 'https://caldav.example.test/alex/perso/', 'Perso', true, true, 'perso')`,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("migration 0049", () => {
  it("pose les couleurs, Sport, Foyer et les sous-casquettes de Perso", async () => {
    const contexts = await listContexts(db.pool);
    const of = (id: string) => contexts.find((c) => c.id === id);
    expect(of("sante")?.color).toBe("#DB2777");
    expect(of("tigerstorm")?.color).toBe("#F97316");
    expect(of("sport")).toMatchObject({ color: "#6B7280", parent_id: null });
    expect(of("foyer")?.parent_id).toBeNull();
    for (const id of ["couple", "famille", "amis", "vacances"]) expect(of(id)?.parent_id).toBe("perso");
  });

  it("crée les habitudes d'Alex avec leur coche automatique", async () => {
    const habits = await db.pool.query<{ name: string; auto_rule: { kind: string } | null }>(
      `SELECT name, auto_rule FROM habits ORDER BY position`,
    );
    const byName = Object.fromEntries(habits.rows.map((h) => [h.name, h.auto_rule?.kind ?? null]));
    expect(byName).toMatchObject({
      "Méditation 15 min": "mindful",
      "Course 20 min": "workout",
      Salle: "workout",
      "Lecture 10 pages": null,
      "Sommeil 7 h": "sleep",
      "+1 social": null,
    });
  });

  it("refuse une sous-casquette de sous-casquette, avec la raison", async () => {
    await expect(runAction(db.pool, owner, "contexts.update", { id: "amis", patch: { parentId: "couple" } })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(runAction(db.pool, owner, "contexts.update", { id: "perso", patch: { parentId: "sport" } })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const created = await runAction(db.pool, owner, "contexts.create", {
      id: "sorties",
      label: "Sorties",
      color: "#0EA5E9",
      parentId: "perso",
    });
    expect(created).toMatchObject({ parent_id: "perso" });
  });
});

describe("filtre et rangement", () => {
  it("le filtre Perso montre aussi les tâches de ses sous-casquettes", async () => {
    await runAction(db.pool, owner, "tasks.create", { title: "Réserver le resto (couple)", contextId: "couple" });
    const today = localDate();
    const tasks = await listTasks(db.pool, { view: "contextes", today, contextId: "perso" });
    expect(tasks.map((t) => t.title)).toContain("Réserver le resto (couple)");
  });

  it("range un rendez-vous perso d'après le carnet, une seule fois", async () => {
    await runAction(db.pool, owner, "crm.person.create", {
      givenName: "Lucie",
      familyName: "Exemple",
      tags: ["famille"],
      emails: [{ label: "perso", value: "lucie@example.test" }],
      inICloud: false,
    });
    const day = addDays(localDate(), 2);
    const event = (await runAction(db.pool, owner, "calendar.event.create", {
      title: "Brunch avec Lucie",
      startDate: day,
      startTime: "11:00",
      durationMinutes: 90,
    })) as { id: string };
    const other = (await runAction(db.pool, owner, "calendar.event.create", {
      title: "Garagiste",
      startDate: day,
      startTime: "15:00",
    })) as {
      id: string;
    };
    expect(await classifyPersonalEvents(db.pool, new Date(), { dryRun: true })).toEqual([event.id]);
    expect(await classifyPersonalEvents(db.pool)).toEqual([event.id]);
    const contexts = await db.pool.query<{ id: string; context_id: string }>(`SELECT id, context_id FROM items WHERE id = ANY($1)`, [
      [event.id, other.id],
    ]);
    expect(Object.fromEntries(contexts.rows.map((r) => [r.id, r.context_id]))).toEqual({ [event.id]: "famille", [other.id]: "perso" });
    // Remis dans Perso par Alex : il y reste.
    await db.pool.query(`UPDATE items SET context_id = 'perso' WHERE id = $1`, [event.id]);
    expect(await classifyPersonalEvents(db.pool)).toEqual([]);
    const marker = await db.pool.query<{ payload: object }>(`SELECT payload FROM events WHERE type = 'calendar.event_classified'`);
    expect(marker.rows).toEqual([{ payload: { contextId: "famille", via: "name" } }]);
  });
});
