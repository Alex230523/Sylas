import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createShareLink } from "@/domains/inventory/public-wishlist";
import { settingStates } from "@/domains/settings/states";
import { createCaptureToken } from "@/domains/tasks/capture";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Les états de l'accueil des Réglages contre une vraie base : lus, jamais écrits. Données fictives. */
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("reglages_etats");
});
afterAll(() => db?.drop());

describe("états des réglages", () => {
  it("une base neuve a ses états, et ils suivent ce qu'on ajoute", async () => {
    const before = await settingStates(db.pool);
    expect(before["/reglages/raccourcis"]).toEqual({ tone: "unknown", label: "Aucun jeton" });
    expect(before["/inventaire/wishlist"]).toEqual({ tone: "unknown", label: "Aucun lien" });
    expect(before["/reglages/proches"]).toEqual({ tone: "unknown", label: "Personne" });
    expect(before["/reglages/agents"]).toEqual({ tone: "unknown", label: "Aucun agent" });
    expect(before["/reglages/budget"]?.label).toMatch(/ce mois$/);
    expect(before["/reglages/modules"]?.label).toMatch(/^\d+ sur \d+ allumés$/);
    expect(before["/reglages/contextes"]?.label).toMatch(/^\d+ contextes?$/);

    await createCaptureToken(db.pool, { label: "iPhone fictif", scope: "capture" }, "owner");
    await createShareLink(db.pool, { label: "Famille fictive" }, "owner");
    const events = async () => Number((await db.pool.query(`SELECT count(*) FROM events`)).rows[0].count);
    const count = await events();
    const after = await settingStates(db.pool);
    expect(after["/reglages/raccourcis"]).toEqual({ tone: "warning", label: "1 jeton · 1 jamais utilisé" });
    expect(after["/inventaire/wishlist"]).toEqual({ tone: "ok", label: "1 lien actif" });
    // Lire les états n'écrit rien.
    expect(await events()).toBe(count);
  });
});
