import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { getPerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Lien LinkedIn des contacts (lot 20) : saisi sur la fiche, ou relu dans
 * l'export « Connections » — par adresse, puis par nom s'il est unique ; un
 * lien déjà là n'est jamais remplacé, aucune fiche n'est créée.
 */
let db: TestDatabase;
const ids: Record<string, string> = {};

async function person(key: string, input: Record<string, unknown>) {
  ids[key] = (await runAction(db.pool, { kind: "owner" }, "crm.person.create", { inICloud: false, ...input })).id;
}

const CSV = [
  "Notes:",
  '"Some email addresses may be missing."',
  "",
  "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
  "Léa,Témoin,https://www.linkedin.com/in/lea-temoin,,Club,Coach,01 Jan 2024",
  "Maxime,Autre-Nom,https://www.linkedin.com/in/max-essai,max@example.test,Exemple SA,Dev,02 Feb 2024",
  "Camille,Double,https://www.linkedin.com/in/camille-double,,,,03 Mar 2024",
  "Inconnu,Total,https://www.linkedin.com/in/inconnu-total,,,,04 Apr 2024",
  "Déjà,Relié,https://www.linkedin.com/in/autre-profil,,,,05 May 2024",
].join("\n");

beforeAll(async () => {
  db = await createTestDatabase("linkedin");
  await person("lea", { givenName: "Lea", familyName: "Temoin" });
  await person("max", { givenName: "Max", familyName: "Essai", emails: [{ label: "perso", value: "Max@Example.test" }] });
  await person("camille1", { givenName: "Camille", familyName: "Double" });
  await person("camille2", { givenName: "Camille", familyName: "Double", organization: "Autre club" });
  await person("deja", { givenName: "Déjà", familyName: "Relié" });
});

afterAll(async () => {
  await db?.drop();
});

describe("LinkedIn", () => {
  it("se pose sur la fiche, propre, et se retire", async () => {
    await runAction(db.pool, { kind: "owner" }, "crm.person.set_linkedin", { id: ids.deja!, url: "linkedin.com/in/deja-relie/?x=1" });
    expect((await getPerson(db.pool, ids.deja!))!.linkedinUrl).toBe("https://www.linkedin.com/in/deja-relie");
    await expect(
      runAction(db.pool, { kind: "owner" }, "crm.person.set_linkedin", { id: ids.lea!, url: "https://exemple.test/lea" }),
    ).rejects.toMatchObject({ name: "ZodError" });
    // Une IA peut le poser seule : il reste dans SYLAS.
    const event = (await listEvents(db.pool, { limit: 5 })).find((e) => e.type === "item.updated" && e.item_id === ids.deja);
    expect(event?.payload).toEqual({ fields: ["linkedin"] });
  });

  it("relie l'export aux seuls contacts existants, sans rien remplacer ni créer", async () => {
    const before = (await db.pool.query(`SELECT count(*)::int AS n FROM crm_people`)).rows[0].n as number;
    const report = await runAction(db.pool, { kind: "owner" }, "crm.linkedin.import", { csv: CSV });
    expect(report).toEqual({ connections: 5, linked: 2, alreadyLinked: 1, notInContacts: 1, ambiguous: 1 });
    expect((await getPerson(db.pool, ids.lea!))!.linkedinUrl).toBe("https://www.linkedin.com/in/lea-temoin");
    // Par l'adresse mail, même si le nom diffère.
    expect((await getPerson(db.pool, ids.max!))!.linkedinUrl).toBe("https://www.linkedin.com/in/max-essai");
    expect((await getPerson(db.pool, ids.camille1!))!.linkedinUrl).toBeNull();
    expect((await getPerson(db.pool, ids.deja!))!.linkedinUrl).toBe("https://www.linkedin.com/in/deja-relie");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_people`)).rows[0].n).toBe(before);
    const event = (await listEvents(db.pool, { limit: 5 })).find((e) => e.type === "crm.linkedin_imported")!;
    expect(JSON.stringify(event.payload)).not.toMatch(/linkedin\.com|Léa/);
  });

  it("refuse l'import à une IA sans la validation d'Alex", async () => {
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" } as never, "crm.linkedin.import", { csv: CSV }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
