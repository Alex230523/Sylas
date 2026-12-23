import { describe, expect, it } from "vitest";
import { buildFamily, type FamilyLink } from "@/domains/crm/family";
import { introductionText } from "@/domains/crm/introduction";
import { findPaths, ME, type PathEdge } from "@/domains/crm/paths";

/** Communication V7, étape 09C (C11) : chemins et arbre, sans base, sur des données fictives. */
const edge = (a: string, b: string, via: PathEdge["via"] = "lien", ended = false): PathEdge => ({
  id: `${a}-${b}-${via}`,
  a,
  b,
  via,
  text: `${a} et ${b}`,
  detail: "",
  ended,
});
const route = (edges: PathEdge[], from: string, to: string) => findPaths(edges, from, to).map((p) => p.nodes.join(">"));

describe("qui connaît qui", () => {
  it("plusieurs chemins distincts, le plus court d'abord, sans cycle", () => {
    const edges = [edge("a", "b"), edge("b", "d"), edge("a", "c"), edge("c", "b"), edge("c", "d"), edge("d", "e")];
    const found = route(edges, "a", "d");
    expect(found.slice(0, 2).sort()).toEqual(["a>b>d", "a>c>d"]);
    expect(new Set(found).size).toBe(found.length);
    for (const p of found) expect(new Set(p.split(">")).size).toBe(p.split(">").length);
    expect(found).toContain("a>c>b>d");
  });

  it("une connaissance personnelle passe avant une organisation commune, même plus courte", () => {
    const edges = [edge("a", "org", "organisation"), edge("b", "org", "organisation"), edge("a", "x"), edge("x", "y"), edge("y", "b")];
    const paths = findPaths(edges, "a", "b");
    expect(paths.map((p) => [p.nodes.join(">"), p.viaOrganization])).toEqual([
      ["a>x>y>b", false],
      ["a>org>b", true],
    ]);
  });

  it("Alex n'est jamais un intermédiaire, mais peut être le départ ou l'arrivée", () => {
    const edges = [edge(ME, "a"), edge(ME, "b")];
    expect(findPaths(edges, "a", "b")).toEqual([]);
    expect(route(edges, ME, "b")).toEqual([`${ME}>b`]);
    expect(route(edges, "b", ME)).toEqual([`b>${ME}`]);
  });

  it("aucun chemin, même personne, ou plus de six étapes : rien", () => {
    expect(findPaths([edge("a", "b")], "a", "z")).toEqual([]);
    expect(findPaths([edge("a", "b")], "a", "a")).toEqual([]);
    const chain = Array.from({ length: 8 }, (_, i) => edge(`n${i}`, `n${i + 1}`));
    expect(route(chain, "n0", "n6")).toHaveLength(1);
    expect(findPaths(chain, "n0", "n7")).toEqual([]);
  });

  it("un réseau très dense reste borné", () => {
    const nodes = Array.from({ length: 60 }, (_, i) => `n${i}`);
    const edges = nodes.flatMap((a, i) => nodes.slice(i + 1).map((b) => edge(a, b)));
    const started = performance.now();
    expect(findPaths(edges, "n0", "n1")).toHaveLength(5);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("la demande de présentation ne dit que ce que le chemin montre", () => {
    const text = introductionText("Lou Fictif", "Zoé Fictive");
    expect(text).toContain("Bonjour Lou,");
    expect(text).toContain("Je crois que vous vous connaissez");
  });
});

const link = (a: string, typeId: string, b: string, period: { startedOn?: string; endedOn?: string } = {}): FamilyLink => ({
  id: `${a}-${typeId}-${b}`,
  a,
  b,
  aLabel: a,
  bLabel: b,
  aKind: "person",
  bKind: "person",
  typeId,
  startedOn: period.startedOn ?? null,
  endedOn: period.endedOn ?? null,
  text: `${a} ${typeId} ${b}`,
});
const tree = (links: FamilyLink[], id = "moi") => buildFamily(links, { id, label: id, kind: "person" });
const generations = (t: ReturnType<typeof tree>) => Object.fromEntries(t.nodes.map((n) => [n.id, n.generation]));

describe("arbre généalogique", () => {
  it("générations dans les deux sens d'écriture, plusieurs parents, famille recomposée", () => {
    const t = tree([
      link("mere", "parent", "moi"),
      link("moi", "enfant", "pere"),
      link("mere", "partenaire-vie", "pere", { endedOn: "2010-01-01" }),
      link("mere", "partenaire-vie", "beau-pere", { startedOn: "2012-01-01" }),
      link("beau-pere", "parent", "demi"),
      link("mere", "parent", "demi"),
      link("mamie", "grand-parent", "moi"),
    ]);
    expect(generations(t)).toEqual({ mamie: -2, mere: -1, pere: -1, "beau-pere": -1, moi: 0, demi: 0 });
    // Le beau-père est uni à la mère : ça ne fait pas de lui un parent.
    expect(t.edges.filter((e) => e.kind === "filiation" && e.b === "moi").map((e) => e.a)).toEqual(["mere", "pere"]);
    expect(t.edges.filter((e) => e.kind === "union").map((e) => [e.b, e.ended])).toEqual([
      ["pere", true],
      ["beau-pere", false],
    ]);
  });

  it("une branche partagée n'apparaît qu'une fois ; une date inconnue le reste", () => {
    const t = tree([
      link("pere", "parent", "moi"),
      link("mere", "parent", "moi"),
      link("aieul", "parent", "pere"),
      link("aieul", "parent", "mere"),
      link("mere", "partenaire-vie", "pere"),
    ]);
    expect(t.nodes.filter((n) => n.id === "aieul")).toHaveLength(1);
    expect(t.edges.filter((e) => e.a === "aieul")).toHaveLength(2);
    expect(t.edges.find((e) => e.kind === "union")!.detail).toBe("dates inconnues");
  });

  it("personne ne se chevauche ; un lien d'amitié n'entre pas dans l'arbre ; la taille est bornée", () => {
    const many = Array.from({ length: 120 }, (_, i) => link("moi", "parent", `enfant${i}`));
    const t = tree([...many, link("moi", "ami", "ami")]);
    expect(t.truncated).toBe(true);
    expect(t.nodes).toHaveLength(80);
    expect(t.nodes.some((n) => n.id === "ami")).toBe(false);
    expect(new Set(t.nodes.map((n) => `${n.x}:${n.y}`)).size).toBe(80);
  });

  it("des données incohérentes (boucle ancienne) n'empêchent pas l'affichage", () => {
    expect(tree([link("moi", "parent", "b"), link("b", "parent", "moi")]).nodes).toHaveLength(2);
  });
});
