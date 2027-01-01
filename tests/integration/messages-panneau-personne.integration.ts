import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordEncounter } from "@/domains/crm/encounters";
import { saveGift } from "@/domains/crm/gifts";
import { addIdentity, addPersonRole } from "@/domains/crm/identities";
import { createPerson } from "@/domains/crm/people";
import { personPanel } from "@/domains/crm/person-panel";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le panneau de la personne à côté d'une conversation (31/12/2026), contre une vraie base et des personnes
 * fictives : anniversaire à venir, dernière rencontre, canaux et idée de cadeau.
 */
let db: TestDatabase;
let marie = "";
let seul = "";
const NOW = new Date("2026-12-20T10:00:00Z");

beforeAll(async () => {
  db = await createTestDatabase("messages_panneau_personne");
  marie = (
    await createPerson(
      db.pool,
      {
        inICloud: false,
        givenName: "Marie",
        familyName: "Démo",
        organization: "Fédération Fictive",
        jobTitle: "Secrétaire",
        emails: [{ label: "perso", value: "marie@example.test" }],
        birthday: { month: 12, day: 23, year: 1990 },
        notes: "Note privée qui ne sort pas de la fiche.",
      },
      "owner",
    )
  ).id;
  seul = (await createPerson(db.pool, { inICloud: false, givenName: "Sans", familyName: "Rien" }, "owner")).id;
  await addPersonRole(db.pool, { personId: marie, typeId: "partenaire", contextId: "tigerstorm" }, "owner");
  await addIdentity(db.pool, { personId: marie, platform: "whatsapp", value: "marie-demo" }, "owner");
  await recordEncounter(db.pool, { personIds: [marie], occurredAt: "2026-11-02T18:00:00+01:00", place: "Ancien lieu" }, "owner");
  await recordEncounter(db.pool, { personIds: [marie], occurredAt: "2026-12-06T18:00:00+01:00", reason: "Noël du club (démo)" }, "owner");
  await db.pool.query("UPDATE crm_people SET gift_ideas = $2 WHERE item_id = $1", [marie, "- Livre de cuisine (démo)\n- Écharpe"]);
});
afterAll(async () => {
  await db?.drop();
});

describe("panneau de la personne dans Messages", () => {
  it("dit l'anniversaire à venir, la dernière rencontre, les canaux et une idée de cadeau", async () => {
    const panel = (await personPanel(db.pool, { personId: marie }, NOW))!;
    expect(panel.displayName).toBe("Marie Démo");
    expect(panel.subtitle).toContain("Secrétaire, Fédération Fictive");
    expect(panel.birthday).toEqual({ date: "2026-12-23", inDays: 3, age: 36 });
    expect(panel.lastEncounter).toEqual({ on: "2026-12-06", label: "Noël du club (démo)" });
    expect(panel.channels).toEqual(["WhatsApp", "mail"]);
    expect(panel.giftIdea).toBe("Livre de cuisine (démo)");
    // Les notes privées de la fiche ne voyagent pas avec le panneau.
    expect(JSON.stringify(panel)).not.toContain("Note privée");
  });

  it("un cadeau noté « idée » passe avant les lignes libres de la fiche", async () => {
    await saveGift(db.pool, { personId: marie, title: "Atelier poterie (démo)" }, "owner", "2026-12-20");
    expect((await personPanel(db.pool, { personId: marie }, NOW))!.giftIdea).toBe("Atelier poterie (démo)");
  });

  it("une fiche presque vide donne un panneau sans rien d'inventé ; une fiche inconnue, rien", async () => {
    const panel = (await personPanel(db.pool, { personId: seul }, NOW))!;
    expect(panel).toMatchObject({ subtitle: null, tags: [], birthday: null, lastEncounter: null, channels: [], giftIdea: null });
    expect(await personPanel(db.pool, { personId: "00000000-0000-4000-8000-000000000000" }, NOW)).toBeNull();
  });
});
