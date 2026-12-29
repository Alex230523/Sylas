import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAffiliation, addLink, addPersonRole } from "@/domains/crm/identities";
import { answerMapQuestion } from "@/domains/crm/map-question";
import { createOrganization } from "@/domains/crm/organizations";
import { createPerson, updatePerson } from "@/domains/crm/people";
import { addSkill } from "@/domains/crm/skills";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * « Ma carte », étape 2 : « Demander à la carte », contre une vraie base et des personnes fictives. Compétences validées
 * seulement, langues notées, chemins des seuls liens validés, homonymes à départager ; rien n'est écrit.
 */
let db: TestDatabase;
const owner = "owner" as const;
const ids: Record<string, string> = {};
const TODAY = "2026-12-29";
const ask = (q: string, target: string | null = null) => answerMapQuestion(db.pool, q, TODAY, target);

beforeAll(async () => {
  db = await createTestDatabase("carte_demande");
  for (const name of ["Ana", "Bob", "Cleo", "Dan"])
    ids[name] = (await createPerson(db.pool, { givenName: name, familyName: "Demande", inICloud: false }, owner)).id;
  ids.Dan2 = (await createPerson(db.pool, { givenName: "Dan", familyName: "Autre", inICloud: false }, owner)).id;
  await addPersonRole(db.pool, { personId: ids.Ana!, typeId: "ami-proche" }, owner);
  await addLink(db.pool, { from: { personId: ids.Ana! }, to: { personId: ids.Bob! }, typeId: "ami" }, owner);
  await addSkill(db.pool, { personId: ids.Bob!, label: "Fundraising" }, owner);
  await addSkill(db.pool, { personId: ids.Cleo!, label: "Fundraising", validation: "suggested", source: "manual" }, owner);
  await updatePerson(db.pool, ids.Cleo!, { languages: ["néerlandais"] }, owner);
});
afterAll(() => db?.drop());

describe("Demander à la carte", () => {
  it("une compétence : les fiches où elle est validée, et ce que la réponse ne dit pas", async () => {
    const answer = await ask("Qui peut m'aider en fundraising ?");
    expect(answer.understood).toBe("Compétence : fundraising");
    expect(answer.people).toEqual([{ id: ids.Bob, label: "Bob Demande", detail: "Compétence notée : Fundraising" }]);
    expect(answer.note).toContain("Disponibilité inconnue");
    const none = await ask("Qui peut m'aider en soudure ?");
    expect(none.people).toEqual([]);
    expect(none.text).toContain("d'après ce qui est noté");
  });

  it("une langue notée", async () => {
    const answer = await ask("Qui parle néerlandais ?");
    expect(answer.people.map((p) => p.label)).toEqual(["Cleo Demande"]);
  });

  it("un chemin : par les liens validés, de toi à la personne ; aucun chemin est dit sans conclure", async () => {
    const answer = await ask("Comment joindre Bob Demande ?");
    expect(answer.understood).toBe("Chemin vers Bob Demande");
    expect(answer.paths).toEqual([{ steps: ["Toi", "Ana Demande", "Bob Demande"], viaOrganization: false }]);
    expect(answer.people.map((p) => p.label).sort()).toEqual(["Ana Demande", "Bob Demande"]);
    const lost = await ask("Comment joindre Cleo Demande ?");
    expect(lost.paths).toEqual([]);
    expect(lost.text).toBe("Aucun chemin connu jusqu'à Cleo Demande.");
    expect(lost.note).toContain("il peut en exister un");
  });

  it("deux personnes du même prénom : la carte demande laquelle, puis répond pour celle choisie", async () => {
    const answer = await ask("chemin vers Dan");
    expect(answer.choices.map((c) => c.label).sort()).toEqual(["Dan Autre", "Dan Demande"]);
    expect(answer.paths).toEqual([]);
    await addLink(db.pool, { from: { personId: ids.Bob! }, to: { personId: ids.Dan2! }, typeId: "ami" }, owner);
    const chosen = await ask("chemin vers Dan", ids.Dan2!);
    expect(chosen.paths[0]!.steps).toEqual(["Toi", "Ana Demande", "Bob Demande", "Dan Autre"]);
    expect((await ask("chemin vers Personne Inconnue")).text).toBe("Aucune fiche ni organisation de ce nom.");
  });

  it("une organisation : le chemin passe par quelqu'un qui y est", async () => {
    const org = await createOrganization(db.pool, { name: "Fondation Demande" }, owner);
    await addAffiliation(db.pool, { personId: ids.Bob!, organizationId: org.id, role: "Bénévole" }, owner);
    const answer = await ask("Comment joindre la Fondation Demande ?");
    expect(answer.paths[0]!.steps).toEqual(["Toi", "Ana Demande", "Bob Demande", "Fondation Demande"]);
    // L'organisation n'est pas une bulle de personne : seules les fiches s'allument.
    expect(answer.people.map((p) => p.label).sort()).toEqual(["Ana Demande", "Bob Demande"]);
  });

  it("un silence et un nom : la règle part vers la carte, qui connaît déjà les dates", async () => {
    expect((await ask("Sans nouvelles depuis 6 mois")).rule).toEqual({ kind: "silence", days: 180 });
    expect((await ask("Ana")).rule).toEqual({ kind: "name", term: "Ana" });
    expect((await ask("")).text).toBe("Écris un nom ou une question.");
  });
});
