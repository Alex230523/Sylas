import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listAffiliations } from "@/domains/crm/identities";
import { createOrganization, getOrganization, updateOrganization } from "@/domains/crm/organizations";
import { createPerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Profil d'une organisation par type (demande d'Alex du 2 janvier 2027), contre une vraie base et des
 * données fictives : le type choisit les champs, changer de type n'efface rien, et une personne tient un
 * rôle dans l'organisation sans qu'on touche à sa fiche.
 */
let db: TestDatabase;
const OWNER = { kind: "owner" } as const;

beforeAll(async () => {
  db = await createTestDatabase("organisations_types");
});
afterAll(async () => {
  await db?.drop();
});

describe("type et champs du profil", () => {
  it("une organisation naît sans type, ou avec celui qu'on lui donne", async () => {
    const plain = await createOrganization(db.pool, { name: "Association Fictive" }, "owner");
    expect(plain.kind).toBeNull();
    expect(plain.profile).toEqual({});
    const club = await createOrganization(db.pool, { name: "Les Étoiles Fictives", kind: "club-adverse" }, "owner");
    expect(club.kind).toBe("club-adverse");
  });

  it("retrouver une organisation par son nom ne lui retire pas son type", async () => {
    const again = await createOrganization(db.pool, { name: "les étoiles fictives" }, "owner");
    expect(again.kind).toBe("club-adverse");
  });

  it("seuls les champs envoyés changent ; un champ vide s'efface", async () => {
    const { id } = await createOrganization(db.pool, { name: "Les Étoiles Fictives" }, "owner");
    await updateOrganization(db.pool, id, { profile: { division: "Division 1", venue: "Hall Exemple", colors: "Rouge" } }, "owner");
    const next = await updateOrganization(db.pool, id, { profile: { venue: "  ", colors: "Rouge et blanc" } }, "owner");
    expect(next.profile).toEqual({ division: "Division 1", colors: "Rouge et blanc" });
  });

  it("changer de type garde les champs de l'ancien type", async () => {
    const { id } = await createOrganization(db.pool, { name: "Les Étoiles Fictives" }, "owner");
    const sponsor = await updateOrganization(db.pool, id, { kind: "sponsor", profile: { sponsorPeriod: "Saison fictive" } }, "owner");
    expect(sponsor.kind).toBe("sponsor");
    expect(sponsor.profile).toMatchObject({ division: "Division 1", sponsorPeriod: "Saison fictive" });
    const none = await updateOrganization(db.pool, id, { kind: null }, "owner");
    expect(none.kind).toBeNull();
    expect(none.profile.division).toBe("Division 1");
  });

  it("refuse un type ou un champ inconnu, et un texte trop long", async () => {
    const { id } = await createOrganization(db.pool, { name: "Association Fictive" }, "owner");
    await expect(updateOrganization(db.pool, id, { kind: "banque" as never }, "owner")).rejects.toThrow();
    await expect(updateOrganization(db.pool, id, { profile: { secret: "x" } as never }, "owner")).rejects.toThrow();
    await expect(updateOrganization(db.pool, id, { profile: { division: "x".repeat(301) } }, "owner")).rejects.toThrow();
  });

  it("l'événement dit quels champs ont bougé, jamais leur contenu", async () => {
    const { id } = await createOrganization(db.pool, { name: "Fournisseur Fictif" }, "owner");
    await runAction(db.pool, OWNER, "crm.organization.update", {
      id,
      patch: { kind: "fournisseur", profile: { customerNumber: "C-4242" } },
    });
    const events = await db.pool.query<{ payload: unknown }>(
      `SELECT payload FROM events WHERE item_id = $1 AND type = 'item.updated' ORDER BY occurred_at DESC LIMIT 1`,
      [id],
    );
    expect(events.rows[0]!.payload).toEqual({ fields: ["kind", "profile"] });
    expect(JSON.stringify(events.rows)).not.toContain("C-4242");
  });
});

describe("personnes et rôles", () => {
  const roles = async (organizationId: string) =>
    (await listAffiliations(db.pool, { organizationId })).map((a) => `${a.person} : ${a.role ?? "sans rôle"} (${a.status})`);

  it("une personne sans lien avec le club en devient le coach", async () => {
    const club = await createOrganization(db.pool, { name: "Club Inventé", kind: "club-adverse" }, "owner");
    const sam = await createPerson(db.pool, { givenName: "Sam", familyName: "Exemple", inICloud: false }, "owner");
    await runAction(db.pool, OWNER, "crm.affiliation.role.set", { personId: sam.id, organizationId: club.id, role: "Coach" });
    expect(await roles(club.id)).toEqual(["Sam Exemple : Coach (current)"]);
    // Le redire change le rôle, sans seconde affiliation.
    await runAction(db.pool, OWNER, "crm.affiliation.role.set", { personId: sam.id, organizationId: club.id, role: "Responsable" });
    expect(await roles(club.id)).toEqual(["Sam Exemple : Responsable (current)"]);
  });

  it("retirer un rôle ajouté aujourd'hui par erreur efface le lien", async () => {
    const club = (await getOrganization(db.pool, (await createOrganization(db.pool, { name: "Club Inventé" }, "owner")).id))!;
    const [affiliation] = await listAffiliations(db.pool, { organizationId: club.id });
    const out = await runAction(db.pool, OWNER, "crm.affiliation.role.clear", { id: affiliation!.id, organizationId: club.id });
    expect(out).toEqual({ removed: true });
    expect(await roles(club.id)).toEqual([]);
  });

  it("une personne dont la fiche nomme l'organisation garde son lien : seul le rôle part", async () => {
    const lou = await createPerson(
      db.pool,
      { givenName: "Lou", familyName: "Inventée", organization: "Sponsor Fictif", jobTitle: "Directrice", inICloud: false },
      "owner",
    );
    const sponsor = await createOrganization(db.pool, { name: "Sponsor Fictif", kind: "sponsor" }, "owner");
    await runAction(db.pool, OWNER, "crm.affiliation.role.set", {
      personId: lou.id,
      organizationId: sponsor.id,
      role: "Personne de contact",
    });
    expect(await roles(sponsor.id)).toEqual(["Lou Inventée : Personne de contact (current)"]);
    const [affiliation] = await listAffiliations(db.pool, { organizationId: sponsor.id });
    const out = await runAction(db.pool, OWNER, "crm.affiliation.role.clear", { id: affiliation!.id, organizationId: sponsor.id });
    expect(out).toEqual({ removed: false });
    expect(await roles(sponsor.id)).toEqual(["Lou Inventée : sans rôle (current)"]);
  });

  it("le rôle d'une autre organisation ne se retire pas d'ici", async () => {
    const sponsor = await createOrganization(db.pool, { name: "Sponsor Fictif" }, "owner");
    const other = await createOrganization(db.pool, { name: "Association Fictive" }, "owner");
    const [affiliation] = await listAffiliations(db.pool, { organizationId: sponsor.id });
    await expect(
      runAction(db.pool, OWNER, "crm.affiliation.role.clear", { id: affiliation!.id, organizationId: other.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("une organisation inconnue est refusée", async () => {
    const sam = await createPerson(db.pool, { givenName: "Théa", familyName: "Virtuelle", inICloud: false }, "owner");
    await expect(
      runAction(db.pool, OWNER, "crm.affiliation.role.set", {
        personId: sam.id,
        organizationId: "00000000-0000-4000-8000-000000000000",
        role: "Coach",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
