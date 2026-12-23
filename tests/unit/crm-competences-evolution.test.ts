import { describe, expect, it } from "vitest";
import { buildEvolution, type EvolutionInput } from "@/domains/crm/evolution";
import { monthAt, referenceDay } from "@/domains/crm/evolution-time";
import { skillGroupLabel, skillKey, skillMatches } from "@/domains/crm/skill-terms";
import { interpret } from "@/domains/search/interpret";

/** Communication V7, étape 09D (C11) : variantes d'une compétence et réseau à une date passée, sans base. */
describe("compétences", () => {
  it("regroupe les variantes connues, la casse, les accents et les pluriels ; jamais deux termes différents", () => {
    expect(skillKey("Fundraising")).toBe(skillKey("levées de fonds"));
    expect(skillGroupLabel("fundraising")).toBe("Collecte de fonds");
    expect(skillKey("Mécanique vélo")).toBe(skillKey("mecanique velos"));
    expect(skillGroupLabel("Mécanique vélo")).toBe("Mécanique vélo");
    expect(skillKey("droit")).not.toBe(skillKey("droit fiscal"));
  });

  it("une recherche trouve la variante ou les mots, pas un morceau de mot", () => {
    expect(skillMatches("fundraising", "Récolte de fonds")).toBe(true);
    expect(skillMatches("mécanique", "Mécanique vélo")).toBe(true);
    expect(skillMatches("art", "Cartographie")).toBe(false);
    expect(skillMatches(" ", "Droit")).toBe(false);
  });

  it("« Qui peut m'aider en fundraising ? » (apostrophe de l'iPhone comprise)", () => {
    for (const q of ["Qui peut m'aider en fundraising ?", "Qui peut m’aider en fundraising ?", "qui s'y connaît en fundraising"])
      expect(interpret(q, "2026-12-23").intent).toEqual({ kind: "skill", skill: "fundraising" });
  });
});

const TODAY = "2026-12-23";
const empty: EvolutionInput = { people: [], roles: [], links: [], affiliations: [], met: [], exchanges: [] };
const person = (id: string) => ({ id, label: id });
const levelIn = (e: ReturnType<typeof buildEvolution>, id: string, month: string) => {
  const p = e.people.find((x) => x.id === id)!;
  const index = Array.from({ length: e.months }, (_, i) => monthAt(e.firstMonth, i)).indexOf(month);
  return index < p.start ? "absent" : p.levels.filter((l) => l.month <= index).at(-1)!.level;
};

describe("évolution", () => {
  it("les mois et leur jour de lecture", () => {
    expect(monthAt("2025-11", 3)).toBe("2026-02");
    expect(referenceDay("2024-02", TODAY)).toBe("2024-02-29");
    expect(referenceDay("2026-12", TODAY)).toBe(TODAY);
  });

  it("une première rencontre attestée n'est pas une première trace ; « vers le » est gardé", () => {
    const e = buildEvolution(
      {
        ...empty,
        people: [person("Lou")],
        exchanges: [{ person: "Lou", day: "2024-03-02", kind: "mail" }],
        met: [{ person: "Lou", day: "2025-06-10", approximate: true }],
      },
      TODAY,
    );
    expect(e.firstMonth).toBe("2024-03");
    expect(e.months).toBe(34);
    expect(e.facts.map((f) => [f.day, f.approximate, f.text])).toEqual([
      ["2024-03-02", false, "Première trace disponible de Lou : mail (pas forcément la première rencontre)"],
      ["2025-06-10", true, "Première rencontre attestée avec Lou"],
    ]);
  });

  it("un rôle vaut sur sa période seulement : ni avant, ni après, ni projeté", () => {
    const e = buildEvolution(
      {
        ...empty,
        people: [person("Ana"), person("Bob")],
        roles: [
          { person: "Ana", label: "Partenaire", circle: "couple", from: "2020-05-10", to: "2022-02-01" },
          { person: "Ana", label: "Ami", circle: "amis", from: "2022-02-02", to: null },
          { person: "Bob", label: "Collègue", circle: "pro", from: "2021-01-01", to: "2021-06-30" },
        ],
      },
      TODAY,
    );
    expect(levelIn(e, "Ana", "2020-05")).toBe(1);
    expect(levelIn(e, "Ana", "2021-12")).toBe(1);
    expect(levelIn(e, "Ana", "2022-02")).toBe(3);
    expect(levelIn(e, "Bob", "2020-12")).toBe("absent");
    expect(levelIn(e, "Bob", "2021-03")).toBe(4);
    // Connu, mais plus rien de daté : estompé, jamais supprimé ni laissé en place.
    expect(levelIn(e, "Bob", "2021-07")).toBeNull();
  });

  it("sans date de début : dans la couche à part, sans période inventée", () => {
    const e = buildEvolution(
      {
        ...empty,
        people: [person("Ana"), person("Bob")],
        roles: [{ person: "Ana", label: "Ami", circle: "amis", from: null, to: null }],
        links: [{ id: "l", a: "Ana", b: "Bob", aLabel: "Ana", bLabel: "Bob", text: "Ana et Bob : ami", from: null, to: "2020-01-01" }],
      },
      TODAY,
    );
    expect(e.people).toEqual([]);
    expect(e.edges).toEqual([]);
    expect(e.facts).toEqual([]);
    expect(e.undated.map((u) => [u.text, u.detail])).toEqual([
      ["Ana : ami (pour toi)", "période inconnue"],
      ["Ana et Bob : ami", "début inconnu, terminé le 2020-01-01"],
    ]);
  });

  it("un fait à venir n'existe pas encore ; l'angle d'une personne ne dépend pas de la date", () => {
    const e = buildEvolution(
      {
        ...empty,
        people: [person("Ana"), person("Bob")],
        roles: [{ person: "Bob", label: "Ami", circle: "amis", from: "2027-01-01", to: null }],
        met: [{ person: "Ana", day: "2026-12-01", approximate: false }],
      },
      TODAY,
    );
    expect(e.people.map((p) => p.id)).toEqual(["Ana"]);
    expect(Object.keys(e.people[0]!)).toContain("angle");
    expect(e.months).toBe(1);
  });

  it("un grand carnet sur vingt ans reste rapide, dessine 150 personnes et compte les autres", () => {
    const people = Array.from({ length: 1000 }, (_, i) => person(`p${i}`));
    const exchanges = people.flatMap((p, i) =>
      Array.from({ length: 40 }, (_, k) => ({
        person: p.id,
        day: new Date(Date.UTC(2006, (i + k * 6) % 240, 1 + (k % 28))).toISOString().slice(0, 10),
        kind: "mail",
      })),
    );
    const started = performance.now();
    const e = buildEvolution({ ...empty, people, exchanges }, TODAY);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(e.people).toHaveLength(150);
    expect(e.notDrawn).toBe(850);
  });
});
