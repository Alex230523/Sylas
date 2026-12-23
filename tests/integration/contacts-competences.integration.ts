import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordEncounter } from "@/domains/crm/encounters";
import { networkEvolution } from "@/domains/crm/evolution";
import { addLink, addPersonRole } from "@/domains/crm/identities";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createPerson } from "@/domains/crm/people";
import { addSkill, decideSkill, exploreSkills, listSkills, removeSkill } from "@/domains/crm/skills";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 09D (C11), données fictives : compétences et réseau daté sur une vraie base. */
let db: TestDatabase;
const owner = "owner" as const;
const NOW = new Date("2026-12-23T12:00:00Z");
const ids: Record<string, string> = {};

beforeAll(async () => {
  db = await createTestDatabase("competences");
  for (const [name, jobTitle] of [
    ["Ana", "Infirmière"],
    ["Bob", "Responsable fundraising"],
    ["Cleo", null],
    ["Dan", null],
  ] as const)
    ids[name] = (await createPerson(db.pool, { givenName: name, familyName: "Savoir", jobTitle, inICloud: false }, owner)).id;
});
afterAll(() => db?.drop());

describe("compétences", () => {
  it("garde le terme d'origine, regroupe les variantes, et dit le motif de chaque résultat", async () => {
    await addSkill(
      db.pool,
      { personId: ids.Ana!, label: "Levée de fonds", domain: "Associatif", context: "gala fictif", confirmed: true },
      owner,
      NOW,
    );
    await addSkill(db.pool, { personId: ids.Cleo!, label: "Fundraising" }, owner, NOW);
    const view = await exploreSkills(db.pool, { q: "collecte de fonds" });
    expect(view.hits.map((h) => [h.name, h.skills.map((s) => [s.label, s.confirmedOn])])).toEqual([
      ["Ana Savoir", [["Levée de fonds", "2026-12-23"]]],
      ["Cleo Savoir", [["Fundraising", null]]],
    ]);
    expect(view.groups).toEqual([
      { key: expect.any(String), label: "Collecte de fonds", terms: expect.arrayContaining(["Levée de fonds", "Fundraising"]), people: 2 },
    ]);
    expect(view.filled).toBe(2);
    expect((await exploreSkills(db.pool, { domain: "associatif" })).hits.map((h) => h.name)).toEqual(["Ana Savoir"]);
  });

  it("une fonction qui contient le mot n'est qu'un indice, après les compétences", async () => {
    const hits = (await exploreSkills(db.pool, { q: "fundraising" })).hits;
    expect(hits.map((h) => [h.name.split(" ")[0], h.skills.length, h.jobHint])).toEqual([
      ["Ana", 1, null],
      ["Cleo", 1, null],
      ["Bob", 0, "Responsable fundraising"],
    ]);
  });

  it("une suggestion attend ; écartée, elle ne revient que si Alex la note", async () => {
    const { id } = await addSkill(
      db.pool,
      { personId: ids.Dan!, label: "Droit", confirmed: true, source: "suggestion", validation: "suggested" },
      "ai",
    );
    expect((await listSkills(db.pool, ids.Dan!))[0]).toMatchObject({ suggested: true, confirmedOn: null });
    expect((await exploreSkills(db.pool, { q: "droit" })).hits).toEqual([]);
    await decideSkill(db.pool, { id, decision: "reject" }, owner);
    await expect(addSkill(db.pool, { personId: ids.Dan!, label: "droit" }, "ai")).rejects.toThrow(/déjà/);
    await addSkill(db.pool, { personId: ids.Dan!, label: "droit" }, owner);
    expect((await exploreSkills(db.pool, { q: "droit" })).hits).toHaveLength(1);
    await removeSkill(db.pool, id, owner);
    expect(await listSkills(db.pool, ids.Dan!)).toEqual([]);
  });

  it("suit une fusion de fiches, sans doublon, et l'annulation la rend", async () => {
    const twin = (await createPerson(db.pool, { givenName: "Ana", familyName: "Savoir", inICloud: false }, owner)).id;
    await addSkill(db.pool, { personId: twin, label: "levée de fonds" }, owner);
    await addSkill(db.pool, { personId: twin, label: "Couture" }, owner);
    const { mergeId } = await mergePeople(db.pool, { keepId: ids.Ana!, dropId: twin }, owner);
    expect((await listSkills(db.pool, ids.Ana!)).map((s) => s.label)).toEqual(["Couture", "Levée de fonds"]);
    await undoMerge(db.pool, mergeId, owner);
    expect((await listSkills(db.pool, twin)).map((s) => s.label)).toEqual(["Couture", "levée de fonds"]);
  });
});

describe("évolution", () => {
  it("rien sans fait daté : ni l'import de la fiche, ni un rôle sans date", async () => {
    await addPersonRole(db.pool, { personId: ids.Cleo!, typeId: "ami" }, owner);
    const e = await networkEvolution(db.pool, NOW);
    expect(e.facts).toEqual([]);
    expect(e.people).toEqual([]);
    expect(e.undated.map((u) => u.text)).toEqual(["Cleo Savoir : ami (pour toi)"]);
  });

  it("rencontres, rôles et liens datés ; une fiche archivée disparaît de toutes les dates", async () => {
    await recordEncounter(db.pool, { personIds: [ids.Ana!], occurredAt: "2024-05-04T12:00:00Z" }, owner);
    await addPersonRole(db.pool, { personId: ids.Bob!, typeId: "collegue", startedOn: "2022-01-10", endedOn: "2023-01-10" }, owner);
    await addLink(db.pool, { from: { personId: ids.Ana! }, to: { personId: ids.Bob! }, typeId: "ami", startedOn: "2023-03-01" }, owner);
    const e = await networkEvolution(db.pool, NOW);
    expect(e.firstMonth).toBe("2022-01");
    expect(e.people.map((p) => p.label).sort()).toEqual(["Ana Savoir", "Bob Savoir"]);
    expect(e.edges).toHaveLength(1);
    expect(e.facts.map((f) => f.day)).toEqual(["2022-01-10", "2023-01-10", "2023-03-01", "2024-05-04"]);
    await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [ids.Bob]);
    const after = await networkEvolution(db.pool, NOW);
    expect(JSON.stringify(after)).not.toContain("Bob");
  });
});
