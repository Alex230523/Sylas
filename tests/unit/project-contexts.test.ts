import { describe, expect, it } from "vitest";
import { CALENDAR_CATEGORY_IDS, isProjectContext, personalSpaceHref, projectContexts } from "@/lib/contexts/projects";
import { buildProjectCards } from "@/server/project-cards";

/** Plan unique, étape 01 : quelles casquettes sont des projets, sans base. */
const ctx = (id: string, label: string, parent_id: string | null = null) => ({
  id,
  label,
  color: "#2563EB",
  position: 0,
  archived_at: null,
  parent_id,
});
const CONTEXTS = [
  ctx("perso", "Perso"),
  ctx("couple", "Couple", "perso"),
  ctx("famille", "Famille", "perso"),
  ctx("amis", "Potes", "perso"), // renommée par Alex
  ctx("vacances", "Vacances", "perso"),
  ctx("foyer", "Foyer"),
  ctx("voisins", "Voisins", "perso"),
  ctx("sante", "Santé"),
  ctx("sport", "Sport"),
  ctx("homestead", "Homestead"),
  ctx("tigerstorm", "Tigerstorm"),
  ctx("pret", "Prêt"),
  ctx("powerchair-manager", "Parasport Manager"),
  ctx("autre-projet", "Autre projet"),
  ctx("tigerstorm-u17", "U17", "tigerstorm"),
];

describe("casquettes et projets", () => {
  it("les cinq catégories, Perso, Santé, Sport et le Homestead ne sont jamais des projets", () => {
    expect([...CALENDAR_CATEGORY_IDS]).toEqual(["couple", "famille", "amis", "foyer", "vacances"]);
    expect(projectContexts(CONTEXTS).map((c) => c.id)).toEqual([
      "tigerstorm",
      "pret",
      "powerchair-manager",
      "autre-projet",
      "tigerstorm-u17",
    ]);
    // Le libellé n'entre pas en compte : « Potes » reste la catégorie Amis ; un projet nommé « Famille » reste un projet.
    expect(isProjectContext({ id: "amis", parent_id: "perso" })).toBe(false);
    expect(isProjectContext({ id: "famille-asbl", parent_id: null })).toBe(true);
  });

  it("les cartes (Aujourd'hui et /hub) suivent la même règle, même sans aucun projet", () => {
    const today = "2026-12-18";
    const cards = buildProjectCards(CONTEXTS, [], [], [], today, new Date(`${today}T09:00:00Z`));
    for (const id of [...CALENDAR_CATEGORY_IDS, "voisins", "perso"]) expect(cards.map((c) => c.id)).not.toContain(id);
    expect(cards.map((c) => c.label)).not.toContain("Potes");
    expect(buildProjectCards(CONTEXTS.slice(0, 10), [], [], [], today, new Date())).toEqual([]);
  });

  it("un ancien lien /projets/<catégorie> mène à son espace", () => {
    expect(personalSpaceHref({ id: "vacances", parent_id: "perso" })).toBe("/voyages");
    expect(personalSpaceHref({ id: "foyer", parent_id: null })).toBe("/maison");
    // Plan unique 03 : Couple, Famille et Amis se gèrent dans les Contacts, par leur cercle.
    expect(personalSpaceHref({ id: "couple", parent_id: "perso" })).toBe("/contacts?etiquette=partenaire");
    expect(personalSpaceHref({ id: "famille", parent_id: "perso" })).toBe("/contacts?etiquette=famille");
    expect(personalSpaceHref({ id: "amis", parent_id: "perso" })).toBe("/contacts?etiquette=ami");
    expect(personalSpaceHref({ id: "perso", parent_id: null })).toBe("/agenda");
    expect(personalSpaceHref({ id: "voisins", parent_id: "perso" })).toBe("/agenda");
    expect(personalSpaceHref({ id: "sante", parent_id: null })).toBe("/sante");
    expect(personalSpaceHref({ id: "sport", parent_id: null })).toBe("/sport");
  });
});
