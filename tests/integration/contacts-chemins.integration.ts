import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordEncounter } from "@/domains/crm/encounters";
import { familyTree } from "@/domains/crm/family";
import {
  addAffiliation,
  addLink,
  addPersonRole,
  attachMention,
  createMention,
  decideLink,
  declareRelation,
  endLink,
} from "@/domains/crm/identities";
import { createPerson } from "@/domains/crm/people";
import { findPaths, ME, pathGraph, pathNode, searchNodes } from "@/domains/crm/paths";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 09C (C11), données fictives : chemins tirés des seuls liens validés, employeur commun
 * distingué d'une connaissance, arbre avec mentions, filiation sans boucle même à travers une mention.
 */
let db: TestDatabase;
const owner = "owner" as const;
const ids: Record<string, string> = {};
const p = (key: string) => ({ personId: ids[key]! });

async function paths(from: string, to: string) {
  const { edges, nodes } = await pathGraph(db.pool);
  return findPaths(edges, from, to).map((x) => ({ names: x.nodes.map((n) => nodes.get(n)!.label.split(" ")[0]), ...x }));
}

beforeAll(async () => {
  db = await createTestDatabase("chemins");
  for (const name of ["Ana", "Bob", "Cleo", "Dan", "Eve", "Fay", "Gus"])
    ids[name] = (await createPerson(db.pool, { givenName: name, familyName: "Chemin", inICloud: false }, owner)).id;
});
afterAll(() => db?.drop());

describe("qui connaît qui", () => {
  it("n'emploie que des liens validés ; une suggestion ou un lien écarté ne compte pas", async () => {
    await addLink(db.pool, { from: p("Ana"), to: p("Bob"), typeId: "ami" }, owner);
    const { id } = await addLink(
      db.pool,
      { from: p("Bob"), to: p("Cleo"), typeId: "ami", source: "suggestion", validation: "suggested" },
      owner,
    );
    expect(await paths(ids.Ana!, ids.Cleo!)).toEqual([]);
    await decideLink(db.pool, { id, decision: "validated" }, owner);
    expect((await paths(ids.Ana!, ids.Cleo!)).map((x) => x.names)).toEqual([["Ana", "Bob", "Cleo"]]);
  });

  it("un employeur commun est un chemin à part, avec sa période", async () => {
    const org = (
      await db.pool.query<{ id: string }>(
        `WITH i AS (INSERT INTO items (kind, title, source) VALUES ('organization', 'Atelier fictif', 'sylas') RETURNING id)
         INSERT INTO crm_organizations (item_id, match_name) SELECT id, 'atelier fictif' FROM i RETURNING item_id AS id`,
      )
    ).rows[0]!.id;
    ids.org = org;
    for (const who of ["Dan", "Eve"])
      await addAffiliation(db.pool, { personId: ids[who]!, organizationId: org, role: "équipe", startedOn: "2020-01-01" }, owner);
    const found = await paths(ids.Dan!, ids.Eve!);
    expect(found.map((x) => [x.names, x.viaOrganization])).toEqual([[["Dan", "Atelier", "Eve"], true]]);
    expect(found[0]!.edges[0]!.detail).toContain("depuis 2020-01-01");
    expect((await paths(ids.Dan!, org)).map((x) => x.names)).toEqual([["Dan", "Atelier"]]);
  });

  it("depuis toi : un rôle déclaré ou une rencontre, jamais une simple fiche", async () => {
    expect(await paths(ME, ids.Cleo!)).toEqual([]);
    await addPersonRole(db.pool, { personId: ids.Ana!, typeId: "ami-proche" }, owner);
    await recordEncounter(db.pool, { personIds: [ids.Bob!], occurredAt: "2026-12-01T12:00:00Z", place: "Bruxelles" }, owner);
    expect((await paths(ME, ids.Cleo!)).map((x) => x.names)).toEqual([
      ["Toi", "Bob", "Cleo"],
      ["Toi", "Ana", "Bob", "Cleo"],
    ]);
    expect(await paths(ids.Ana!, ids.Fay!)).toEqual([]);
  });

  it("une fiche archivée disparaît des chemins et de la recherche ; les jokers sont du texte", async () => {
    expect((await searchNodes(db.pool, "atelier")).map((n) => n.kind)).toEqual(["organization"]);
    expect(await searchNodes(db.pool, "atelier", false)).toEqual([]);
    expect(await searchNodes(db.pool, "%%")).toEqual([]);
    await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [ids.Bob]);
    expect(await paths(ME, ids.Cleo!)).toEqual([]);
    expect(await pathNode(db.pool, ids.Bob!)).toBeNull();
    await db.pool.query("UPDATE items SET archived_at = NULL WHERE id = $1", [ids.Bob]);
  });
});

describe("arbre", () => {
  it("un proche sans coordonnées y figure, a son propre arbre, et ne crée pas de fiche", async () => {
    const people = async () => (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM crm_people")).rows[0]!.n;
    const before = await people();
    await declareRelation(db.pool, { of: p("Fay"), other: { label: "Mamie Fictive" }, typeId: "parent" }, owner);
    await declareRelation(db.pool, { of: p("Gus"), other: p("Fay"), typeId: "parent" }, owner);
    expect(await people()).toBe(before);
    const tree = (await familyTree(db.pool, ids.Gus!))!;
    expect(tree.nodes.map((n) => [n.label, n.generation, n.kind])).toEqual([
      ["Mamie Fictive", -2, "mention"],
      ["Fay Chemin", -1, "person"],
      ["Gus Chemin", 0, "person"],
    ]);
    ids.mamie = tree.nodes[0]!.id;
    expect((await familyTree(db.pool, ids.mamie))!.nodes.map((n) => n.generation)).toEqual([0, 1, 2]);
  });

  it("refuse une boucle à travers une mention, à la déclaration, à la validation et au rattachement", async () => {
    const mamie = { mentionId: ids.mamie! };
    await expect(declareRelation(db.pool, { of: mamie, other: p("Gus"), typeId: "parent" }, owner)).rejects.toThrow(/boucle/);
    // Une suggestion enregistrée avant les liens validés : la boucle se voit au moment de valider.
    const { id } = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO crm_links (from_person_id, to_mention_id, type_id, source, validation) VALUES ($1, $2, 'parent', 'suggestion', 'suggested') RETURNING id`,
        [ids.Gus, ids.mamie],
      )
    ).rows[0]!;
    await expect(decideLink(db.pool, { id, decision: "validated" }, owner)).rejects.toThrow(/boucle/);
    await decideLink(db.pool, { id, decision: "rejected" }, owner);
    await expect(attachMention(db.pool, { mentionId: ids.mamie!, personId: ids.Gus! }, owner)).rejects.toThrow(/boucle/);
    expect((await pathNode(db.pool, ids.mamie!))?.kind).toBe("mention");
  });

  it("un couple ne dit rien des parents ; une union se termine et reste dans l'arbre", async () => {
    const { id } = await declareRelation(
      db.pool,
      { of: p("Fay"), other: p("Eve"), typeId: "partenaire-vie", startedOn: "2015-05-01" },
      owner,
    );
    await expect(endLink(db.pool, { id, endedOn: "2014-01-01" }, owner)).rejects.toThrow(/commencé après/);
    await endLink(db.pool, { id, endedOn: "2022-05-01" }, owner);
    await expect(endLink(db.pool, { id, endedOn: "2023-05-01" }, owner)).rejects.toThrow(/déjà terminé/);
    const tree = (await familyTree(db.pool, ids.Gus!))!;
    expect(tree.edges.filter((e) => e.kind === "union").map((e) => [e.ended, e.detail])).toEqual([[true, "du 2015-05-01 au 2022-05-01"]]);
    expect(tree.edges.filter((e) => e.kind === "filiation" && e.b === ids.Gus).map((e) => e.a)).toEqual([ids.Fay]);
  });

  it("une mention déjà rattachée n'a plus d'arbre à elle", async () => {
    const mention = await createMention(db.pool, { label: "Dan, sans nom" }, owner);
    await attachMention(db.pool, { mentionId: mention.id, personId: ids.Dan! }, owner);
    expect(await familyTree(db.pool, mention.id)).toBeNull();
  });
});
