import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { GENERIC_ROLE_TYPE } from "@/domains/crm/catalog";
import { listContactLists, listsOfPerson, searchDirectory } from "@/domains/crm/directory";
import { listPersonRoles } from "@/domains/crm/identities";
import { getPerson } from "@/domains/crm/people";
import { listFacts } from "@/domains/crm/person-facts";
import { localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Contacts, 2 janvier 2027, contre une vraie base : surnom, étoiles, fusion à la main (adresse reprise, valeur écrite),
 * liens sans précision et groupes. Personnes fictives (example.test).
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const act = <T = unknown>(name: Parameters<typeof runAction>[2], input: unknown) =>
  runAction(db.pool, owner, name, input as never) as Promise<T>;
const create = async (input: Record<string, unknown>) => (await act<{ id: string }>("crm.person.create", { inICloud: false, ...input })).id;
const names = async (input: Parameters<typeof searchDirectory>[1]) =>
  (await searchDirectory(db.pool, input)).people.map((p) => p.displayName);
const nicknames = async (id: string) => (await listFacts(db.pool, id)).filter((f) => f.field === "nickname").map((f) => f.value);

let nico: string;
let double: string;
let sam: string;
let thea: string;

beforeAll(async () => {
  db = await createTestDatabase("contacts_fiches");
  nico = await create({
    givenName: "Nicolas",
    familyName: "Fictif",
    nickname: "Nico",
    jobTitle: "Coach",
    phones: [{ label: "mobile", value: "+32 470 00 00 01" }],
    emails: [{ label: null, value: "nicolas@example.test" }],
  });
  double = await create({
    givenName: "Nicolas",
    familyName: "F.",
    jobTitle: "Entraîneur adjoint",
    emails: [{ label: null, value: "nico@example.test" }],
    addresses: [
      {
        label: "home",
        street: "Rue Exemple 12",
        postalCode: "1000",
        city: "Bruxelles",
        region: null,
        country: "Belgique",
        countryCode: "BE",
      },
    ],
    birthday: { month: 3, day: 14, year: null },
  });
  sam = await create({ givenName: "Sam", familyName: "Exemple" });
  thea = await create({ givenName: "Théa", familyName: "Virtuelle" });
});
afterAll(async () => {
  await db?.drop();
});

describe("Surnom", () => {
  it("s'enregistre avec la fiche, se montre dans l'annuaire et se cherche", async () => {
    expect(await nicknames(nico)).toEqual(["Nico"]);
    const found = await searchDirectory(db.pool, { q: "nico" });
    expect(found.people.find((p) => p.id === nico)!.nickname).toBe("Nico");
    // Un surnom qui n'est pas dans le nom se trouve aussi.
    await act("crm.person.update", { id: sam, patch: { tags: [] }, nickname: "Samy le Grand" });
    expect(await names({ q: "samy" })).toEqual(["Sam Exemple"]);
  });

  it("se remplace, garde les autres surnoms de « Détails », et s'efface", async () => {
    await act("crm.fact.save", { personId: nico, field: "nickname", value: "Le Coach" });
    await act("crm.person.update", { id: nico, patch: { tags: [] }, nickname: "Nini" });
    expect(await nicknames(nico)).toEqual(["Nini", "Le Coach"]);
    // Un surnom déjà noté devient celui qui se montre.
    await act("crm.person.update", { id: nico, patch: { tags: [] }, nickname: "le coach" });
    expect((await searchDirectory(db.pool, { ids: [nico] })).people[0]!.nickname).toBe("le coach");
    await act("crm.person.update", { id: nico, patch: { tags: [] }, nickname: null });
    expect(await nicknames(nico)).toEqual(["Nini"]);
    // Sans le champ, rien ne change.
    await act("crm.person.update", { id: nico, patch: { tags: [] } });
    expect(await nicknames(nico)).toEqual(["Nini"]);
  });
});

describe("Étoiles", () => {
  it("plusieurs personnes d'un coup, et elles passent devant", async () => {
    expect(await act("crm.favorite.set_many", { ids: [sam, thea], value: true })).toEqual({ changed: 2 });
    expect(await act("crm.favorite.set_many", { ids: [sam, thea], value: true })).toEqual({ changed: 0 });
    expect((await names({})).slice(0, 2)).toEqual(["Sam Exemple", "Théa Virtuelle"]);
    await act("crm.favorite.set_many", { ids: [thea], value: false });
    expect((await names({}))[0]).toBe("Sam Exemple");
  });
});

describe("Liens et groupes", () => {
  it("relie à un projet sans précision, et retire un lien posé par erreur", async () => {
    const { id } = await act<{ id: string }>("crm.role.add", { personId: sam, contextId: "tigerstorm", typeId: GENERIC_ROLE_TYPE });
    expect((await searchDirectory(db.pool, { ids: [sam] })).people[0]!.projects.map((p) => p.id)).toEqual(["tigerstorm"]);
    expect((await listPersonRoles(db.pool, sam)).map((r) => r.label)).toEqual(["Contact"]);
    // Posé aujourd'hui : il disparaît, sans trace.
    expect(await act("crm.role.withdraw", { id })).toEqual({ removed: true });
    expect(await listPersonRoles(db.pool, sam)).toEqual([]);
  });

  it("termine un lien plus ancien au lieu de l'effacer", async () => {
    const { id } = await act<{ id: string }>("crm.role.add", { personId: sam, typeId: "connaissance" });
    await db.pool.query("UPDATE crm_person_roles SET created_at = now() - interval '3 days' WHERE id = $1", [id]);
    expect(await act("crm.role.withdraw", { id })).toEqual({ removed: false });
    expect((await listPersonRoles(db.pool, sam))[0]).toMatchObject({ typeId: "connaissance", endedOn: localDate() });
    // Le même lien se repose ensuite.
    await act("crm.role.add", { personId: sam, typeId: "connaissance" });
  });

  it("range plusieurs personnes dans un nouveau groupe", async () => {
    const { id } = await act<{ id: string }>("crm.list.create", { name: "Potes de l'unif", kind: "manual", personIds: [nico, sam] });
    expect(await listsOfPerson(db.pool, nico)).toEqual([{ id, name: "Potes de l'unif" }]);
    await act("crm.list.members", { listId: id, personIds: [nico], remove: true });
    expect(await listsOfPerson(db.pool, nico)).toEqual([]);
    expect((await listContactLists(db.pool)).find((l) => l.id === id)!.count).toBe(1);
  });
});

describe("Fusion à la main", () => {
  it("complète la fiche gardée : adresse, anniversaire, mails, surnom ; la valeur écrite l'emporte ; et s'annule", async () => {
    const { mergeId } = await act<{ mergeId: string }>("crm.person.merge", {
      keepId: nico,
      dropId: double,
      choices: { familyName: "keep" },
      custom: { jobTitle: "Coach principal" },
    });
    const merged = (await getPerson(db.pool, nico))!;
    expect(merged).toMatchObject({ familyName: "Fictif", jobTitle: "Coach principal", birthday: { month: 3, day: 14, year: null } });
    expect(merged.emails.map((e) => e.value)).toEqual(["nicolas@example.test", "nico@example.test"]);
    // Jusqu'au 2 janvier 2027, cette adresse se perdait.
    expect(merged.addresses.map((a) => a.city)).toEqual(["Bruxelles"]);
    expect(await nicknames(nico)).toEqual(["Nini"]);

    await act("crm.merge.undo", { id: mergeId });
    const back = (await getPerson(db.pool, nico))!;
    expect(back.jobTitle).toBe("Coach");
    expect(back.addresses).toEqual([]);
    expect((await getPerson(db.pool, double))!.addresses.map((a) => a.city)).toEqual(["Bruxelles"]);
  });

  it("ne double pas une adresse que les deux fiches ont déjà", async () => {
    const address = {
      label: "work",
      street: "rue exemple 12",
      postalCode: "1000",
      city: "BRUXELLES",
      region: null,
      country: "Belgique",
      countryCode: "BE",
    };
    await act("crm.person.update", { id: nico, patch: { addresses: [address] } });
    await act("crm.person.merge", { keepId: nico, dropId: double });
    expect((await getPerson(db.pool, nico))!.addresses).toHaveLength(1);
  });
});
