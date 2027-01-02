import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPerson } from "@/domains/crm/people";
import { addIdentity, addPersonRole } from "@/domains/crm/identities";
import { getDirectorySettings, listContactLists, listFavorites, previewRule, searchDirectory } from "@/domains/crm/directory";
import { exportPeople, previewExport } from "@/domains/crm/export";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { runAction } from "@/actions/run";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'annuaire des contacts (Communication V7, étape 04, C3), contre une vraie base et des personnes fictives :
 * recherche tolérante, filtres combinables, tris stables, favoris, listes, réglages et exports.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const agent = { kind: "agent", agentId: "assistant" } as const;
const ids: Record<string, string> = {};
const person = async (key: string, input: Record<string, unknown>) => {
  ids[key] = (await createPerson(db.pool, { inICloud: false, ...input }, "owner")).id;
};

beforeAll(async () => {
  db = await createTestDatabase("contacts_annuaire");
  await person("elodie", {
    givenName: "Élodie",
    familyName: "Exemple-Martin",
    organization: "Club Fictif ASBL",
    jobTitle: "Trésorière",
    emails: [{ label: "perso", value: "elodie@example.test" }],
    phones: [{ label: "mobile", value: "+32 470 12 34 56" }],
    tags: ["club", "sport"],
    birthday: { month: 3, day: 14, year: null },
  });
  await person("bruno", { givenName: "Bruno", familyName: "Alpha", tags: ["club"] });
  await person("zoe", { givenName: "Zoé", familyName: "Zeta", emails: [{ label: null, value: "zoe@example.test" }] });
  await person("sans", { givenName: "Anonyme", familyName: "Beta" });
  await addPersonRole(db.pool, { personId: ids.bruno!, typeId: "partenaire", contextId: "tigerstorm" }, "owner");
  await addIdentity(db.pool, { personId: ids.zoe!, platform: "whatsapp", value: "zoe-fictive" }, "owner");
});
afterAll(async () => {
  await db?.drop();
});

const names = (r: { people: { displayName: string }[] }) => r.people.map((p) => p.displayName);

describe("Recherche tolérante", () => {
  it("ignore accents, casse et ordre des noms", async () => {
    expect(names(await searchDirectory(db.pool, { q: "elodie" }))).toEqual(["Élodie Exemple-Martin"]);
    expect(names(await searchDirectory(db.pool, { q: "martin ÉLODIE" }))).toEqual(["Élodie Exemple-Martin"]);
    expect(names(await searchDirectory(db.pool, { q: "tresoriere" }))).toEqual(["Élodie Exemple-Martin"]);
  });

  it("trouve un numéro quelle que soit son écriture (+32, 0032, 0)", async () => {
    for (const q of ["0470 12 34 56", "+32470123456", "0032 470 123456", "470123456"])
      expect(names(await searchDirectory(db.pool, { q })), q).toEqual(["Élodie Exemple-Martin"]);
  });

  it("cherche aussi dans les identifiants vérifiés des plateformes", async () => {
    expect(names(await searchDirectory(db.pool, { q: "zoe-fictive" }))).toEqual(["Zoé Zeta"]);
  });
});

describe("Filtres et tris", () => {
  it("combine projets réels, canaux et données manquantes", async () => {
    expect(names(await searchDirectory(db.pool, { projects: ["tigerstorm"] }))).toEqual(["Bruno Alpha"]);
    expect(names(await searchDirectory(db.pool, { channels: ["whatsapp"] }))).toEqual(["Zoé Zeta"]);
    expect(names(await searchDirectory(db.pool, { channels: ["mail"], missing: ["phone"] }))).toEqual(["Zoé Zeta"]);
    expect(names(await searchDirectory(db.pool, { missing: ["email", "phone", "project"] }))).toEqual(["Anonyme Beta"]);
    expect(names(await searchDirectory(db.pool, { tag: "club", sort: "first_name" }))).toEqual(["Bruno Alpha", "Élodie Exemple-Martin"]);
  });

  it("trie par nom de famille par défaut, et met les valeurs inconnues en fin de liste", async () => {
    expect(names(await searchDirectory(db.pool, {}))).toEqual(["Bruno Alpha", "Anonyme Beta", "Élodie Exemple-Martin", "Zoé Zeta"]);
    const byBirthday = names(await searchDirectory(db.pool, { sort: "birthday" }));
    expect(byBirthday[0]).toBe("Élodie Exemple-Martin");
    // À égalité (aucun anniversaire connu), le nom affiché départage.
    expect(byBirthday.slice(1)).toEqual(["Anonyme Beta", "Bruno Alpha", "Zoé Zeta"]);
  });

  it("pagine sans doublon ni trou : deux pages successives se suivent", async () => {
    const all = (await searchDirectory(db.pool, { limit: 5000 })).people.map((p) => p.id);
    const first = (await searchDirectory(db.pool, { limit: 2 })).people.map((p) => p.id);
    const more = (await searchDirectory(db.pool, { limit: 4 })).people.map((p) => p.id);
    expect(more.slice(0, 2)).toEqual(first);
    expect(more).toEqual(all.slice(0, 4));
    expect((await searchDirectory(db.pool, { limit: 2 })).total).toBe(4);
  });

  it("ne montre que des projets réels, jamais une catégorie personnelle", async () => {
    await runAction(db.pool, owner, "crm.person.update", { id: ids.sans!, patch: { contextId: "famille" } });
    const entry = (await searchDirectory(db.pool, { q: "anonyme" })).people[0]!;
    expect(entry.projects).toEqual([]);
  });
});

describe("Favoris, réglages et listes", () => {
  it("un favori passe devant, dans tous les tris, et ne compte qu'une fois", async () => {
    await runAction(db.pool, owner, "crm.favorite.set", { id: ids.zoe!, value: true });
    expect((await listFavorites(db.pool)).map((f) => f.displayName)).toEqual(["Zoé Zeta"]);
    const all = await searchDirectory(db.pool, {});
    expect(all.total).toBe(4);
    expect(names(all)).toEqual(["Zoé Zeta", "Bruno Alpha", "Anonyme Beta", "Élodie Exemple-Martin"]);
    expect(names(await searchDirectory(db.pool, { sort: "first_name" }))[0]).toBe("Zoé Zeta");
    expect(names(await searchDirectory(db.pool, { favorites: true }))).toEqual(["Zoé Zeta"]);
    await expect(runAction(db.pool, agent, "crm.favorite.set", { id: ids.bruno!, value: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("mémorise l'affichage, le tri, les colonnes et les champs des cartes, et sait revenir au départ", async () => {
    await runAction(db.pool, owner, "crm.directory.settings", {
      layout: "list",
      sort: "last_exchange",
      listColumns: ["project", "organization"],
    });
    expect(await getDirectorySettings(db.pool)).toMatchObject({
      layout: "list",
      sort: "last_exchange",
      listColumns: ["project", "organization"],
    });
    await runAction(db.pool, owner, "crm.directory.settings", { cardFields: ["contact", "tags"] });
    expect((await getDirectorySettings(db.pool)).cardFields).toEqual(["contact", "tags"]);
    await runAction(db.pool, owner, "crm.directory.settings", { reset: "cards" });
    expect((await getDirectorySettings(db.pool)).cardFields).toEqual(["tags", "contact", "last_exchange", "city"]);
    await runAction(db.pool, owner, "crm.directory.settings", { reset: "all" });
    expect((await getDirectorySettings(db.pool)).layout).toBe("grid");
  });

  it("liste manuelle : adhésions explicites ; la supprimer ne supprime aucun contact", async () => {
    const { id } = await runAction(db.pool, owner, "crm.list.create", { name: "Invités fictifs", kind: "manual", personIds: [ids.bruno!] });
    await runAction(db.pool, owner, "crm.list.members", { listId: id, personIds: [ids.zoe!] });
    // Zoé a une étoile : elle passe devant.
    expect(names(await searchDirectory(db.pool, { listId: id }))).toEqual(["Zoé Zeta", "Bruno Alpha"]);
    await expect(runAction(db.pool, owner, "crm.list.create", { name: "invités fictifs ", kind: "manual" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await runAction(db.pool, owner, "crm.list.delete", { id });
    expect((await searchDirectory(db.pool, {})).total).toBe(4);
  });

  it("liste dynamique : une règle ET / OU, aperçue avant d'être enregistrée, recalculée à chaque lecture", async () => {
    const rule = {
      match: "any" as const,
      conditions: [
        { field: "tag" as const, value: "club" },
        { field: "favorite" as const, value: true as const },
      ],
    };
    expect(await previewRule(db.pool, rule)).toEqual({ count: 3, sample: ["Zoé Zeta", "Bruno Alpha", "Élodie Exemple-Martin"] });
    expect((await previewRule(db.pool, { ...rule, match: "all" })).count).toBe(0);
    const { id } = await runAction(db.pool, owner, "crm.list.create", { name: "Club ou favori", kind: "dynamic", rule });
    await person("nouveau", { givenName: "Nouveau", familyName: "Membre", tags: ["club"] });
    expect((await listContactLists(db.pool)).find((l) => l.id === id)?.count).toBe(4);
    await expect(runAction(db.pool, owner, "crm.list.members", { listId: id, personIds: [ids.sans!] })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});

describe("Fusion de deux fiches", () => {
  it("la fiche gardée rejoint les listes de la fiche fondue ; l'annulation rend l'adhésion", async () => {
    await person("double", { givenName: "Doublon", familyName: "Liste-Essai" });
    await person("garde", { givenName: "Gardée", familyName: "Liste-Essai" });
    const { id } = await runAction(db.pool, owner, "crm.list.create", {
      name: "Liste fusion (essai)",
      kind: "manual",
      personIds: [ids.double!],
    });
    const { mergeId } = await mergePeople(db.pool, { keepId: ids.garde!, dropId: ids.double! }, "owner");
    expect(names(await searchDirectory(db.pool, { listId: id }))).toEqual(["Gardée Liste-Essai"]);
    await undoMerge(db.pool, mergeId, "owner");
    expect(names(await searchDirectory(db.pool, { listId: id }))).toEqual(["Doublon Liste-Essai"]);
    for (const key of ["double", "garde"]) await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [ids[key]]);
  });
});

describe("Exports", () => {
  it("prévisualise format, nombre et omissions avant de produire", async () => {
    const preview = await previewExport(db.pool, { format: "csv", scope: "filtered", tag: "club" });
    expect(preview.count).toBe(3);
    expect(preview.omitted).toContain("notes privées");
  });

  it("CSV : UTF-8 avec BOM, numéros en texte, aucune formule, notes privées absentes ; noté au journal sans nom", async () => {
    await person("formule", { givenName: "=SOMME(A1)", familyName: "Essai", notes: "Note privée fictive" });
    const file = await exportPeople(db.pool, { format: "csv", scope: "all" }, "owner");
    const text = file.body.toString("utf8");
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).toContain("Élodie");
    expect(text).toContain("+32 470 12 34 56");
    expect(text).toContain("'=SOMME(A1)");
    expect(text).not.toContain("Note privée fictive");
    const audit = (await listAudit(db.pool, { limit: 5 })).find((a) => a.action === "crm.exported");
    expect(audit?.details).toMatchObject({ format: "csv", people: 6, scope: "all" });
    expect(JSON.stringify(audit)).not.toContain("Élodie");
    expect((await listEvents(db.pool, { limit: 5 })).some((e) => e.type === "crm.exported")).toBe(true);
  });

  it("XLSX : une archive valide, cellules en texte ; vCard : une fiche par personne ; PDF : un document paginé", async () => {
    const xlsx = await exportPeople(db.pool, { format: "xlsx", scope: "selection", ids: [ids.elodie!] }, "owner");
    expect(xlsx.body.subarray(0, 2).toString()).toBe("PK");
    expect(xlsx.body.toString("utf8")).toContain('t="inlineStr"');
    expect(xlsx.body.toString("utf8")).toContain("Élodie");
    const vcf = await exportPeople(db.pool, { format: "vcf", scope: "filtered", tag: "club" }, "owner");
    expect(vcf.body.toString("utf8").match(/BEGIN:VCARD/g)).toHaveLength(3);
    expect(vcf.body.toString("utf8")).not.toContain("NOTE:");
    const pdf = await exportPeople(db.pool, { format: "pdf", scope: "all" }, "owner");
    expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.body.toString("latin1")).toContain("Page 1 / 1");
  });

  it("une sélection vide est refusée", async () => {
    await expect(exportPeople(db.pool, { format: "csv", scope: "selection", ids: [] }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});
