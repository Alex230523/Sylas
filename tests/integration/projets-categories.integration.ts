import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { classifyPersonalEvents } from "@/automations/event-contexts";
import { listContexts } from "@/lib/contexts/contexts";
import { addDays, localDate } from "@/lib/time";
import { loadProjectCards } from "@/server/project-cards";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique, étape 01 : Couple, Famille, Amis, Foyer et Vacances sont des
 * catégories du calendrier, jamais des cartes projet — renommées, pleines
 * d'événements et de tâches, après un rangement automatique — et lire les
 * cartes ne change aucune donnée.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const CATEGORIES = ["couple", "famille", "amis", "foyer", "vacances"];

beforeAll(async () => {
  db = await createTestDatabase("projets_categories");
  // Un calendrier d'Apple « Teuf », rangé dans Amis comme le fait la migration 0049 à la synchronisation.
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('icloud', 'icloud-caldav', 'iCloud', true, '{}')`);
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default, context_id)
     VALUES ('icloud', 'https://caldav.example.test/alex/perso/', 'Perso', true, true, 'perso'),
            ('icloud', 'https://caldav.example.test/alex/teuf/', 'Teuf', true, false, 'amis')`,
  );
});
afterAll(async () => {
  await db?.drop();
});

const counts = async () =>
  (
    await db.pool.query<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM items WHERE kind = 'event') AS events,
              (SELECT count(*)::int FROM items WHERE kind = 'person') AS people,
              (SELECT count(*)::int FROM items WHERE kind = 'task') AS tasks,
              (SELECT count(*)::int FROM item_links) AS links,
              (SELECT count(*)::int FROM contexts) AS contexts,
              (SELECT count(*)::int FROM calendars) AS calendars`,
    )
  ).rows[0];

describe("cartes projet et catégories du calendrier", () => {
  it("aucune carte pour les cinq catégories, même renommées, remplies et rangées par synchronisation", async () => {
    const today = localDate();
    const day = addDays(today, 1);
    // Une catégorie renommée garde son identifiant : la règle ne lit jamais le libellé.
    await runAction(db.pool, owner, "contexts.update", { id: "amis", patch: { label: "Potes" } });
    // Une sous-casquette créée sous Perso est personnelle ; un vrai projet nouveau a sa carte.
    await runAction(db.pool, owner, "contexts.create", { id: "voisins", label: "Voisins", color: "#0EA5E9", parentId: "perso" });
    await runAction(db.pool, owner, "contexts.create", { id: "autre-projet", label: "Autre projet", color: "#2563EB" });
    for (const id of [...CATEGORIES, "voisins", "tigerstorm"]) {
      await runAction(db.pool, owner, "tasks.create", { title: `Tâche d'essai ${id}`, contextId: id, dueOn: today });
      await runAction(db.pool, owner, "calendar.event.create", {
        title: `Rendez-vous d'essai ${id}`,
        startDate: day,
        startTime: "10:00",
        contextId: id,
      });
    }
    await runAction(db.pool, owner, "crm.person.create", {
      givenName: "Lucie",
      familyName: "Exemple",
      tags: ["famille"],
      emails: [{ label: "perso", value: "lucie@example.test" }],
      inICloud: false,
    });
    await runAction(db.pool, owner, "calendar.event.create", { title: "Brunch avec Lucie", startDate: day, startTime: "11:00" });
    // Le rangement par cercle (Lucie → Famille) ne crée pas de projet.
    expect(await classifyPersonalEvents(db.pool)).toHaveLength(1);

    const before = await counts();
    const cards = await loadProjectCards(db.pool, today, new Date());
    const ids = cards.map((c) => c.id);
    for (const id of [...CATEGORIES, "voisins", "perso", "sante", "sport", "homestead"]) expect(ids).not.toContain(id);
    expect(ids).toEqual(expect.arrayContaining(["tigerstorm", "pret", "powerchair-manager", "autre-projet"]));
    // La carte Tigerstorm compte bien sa tâche du jour : un vrai projet n'a rien perdu.
    expect(cards.find((c) => c.id === "tigerstorm")?.bubbles.red).toBeGreaterThan(0);
    expect(await counts()).toEqual(before);

    // Rien n'est retiré des casquettes : agenda, filtres et calendriers les voient toujours.
    const contexts = (await listContexts(db.pool)).map((c) => c.id);
    for (const id of CATEGORIES) expect(contexts).toContain(id);
    expect((await listContexts(db.pool)).find((c) => c.id === "amis")?.label).toBe("Potes");
  });

  it("sans aucun projet, la liste est vide (pas une erreur)", async () => {
    for (const id of ["tigerstorm", "pret", "powerchair-manager", "volte", "autre-projet"]) {
      await runAction(db.pool, owner, "contexts.update", { id, patch: { archived: true } });
    }
    expect(await loadProjectCards(db.pool, localDate(), new Date())).toEqual([]);
  });
});
