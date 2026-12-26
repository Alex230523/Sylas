import { matchesFilters, NO_FILTER, validFilters, type Filters } from "@/components/crm/network-filters";
import { describe, expect, it } from "vitest";
import { boundedPlace, fanOut, layoutNetwork, RING_RADIUS, ringAt, sectorPath } from "@/domains/crm/network-layout";
import {
  circleLabel,
  circleNamed,
  circleOfTag,
  circleOfType,
  groupRank,
  listGroupKey,
  organizationGroupKey,
  orderGroups,
  placedLevel,
  placementQuestion,
  suggestProximity,
  type Signals,
} from "@/domains/crm/network-proximity";

/** Communication V7, étape 09B (C10) : cercles, suggestion de proximité explicable et géométrie, sans base. */
const none: Signals = {
  groups: [],
  declared: [],
  important: false,
  exchangeDays90: 0,
  activeMonths12: 0,
  mailsSent: false,
  mailsReceived: false,
  messageDays90: 0,
  mailDays90: 0,
  callDays90: 0,
  metDays12: 0,
  projects: 0,
  firstTrace: null,
  lastExchange: null,
};
const busy = { exchangeDays90: 15, activeMonths12: 12, mailDays90: 15, mailsSent: true, mailsReceived: true };

describe("cercles", () => {
  it("un type de relation ou une étiquette donne un cercle ; un projet n'est jamais tiré d'un cercle", () => {
    expect(circleOfType("partenaire-vie", "personnelle")).toBe("couple");
    expect(circleOfType("cousin", "famille")).toBe("famille-elargie");
    expect(circleOfType("coach", "sportive")).toBe("sport");
    expect(circleOfType("collegue", "professionnelle")).toBe("pro");
    expect(circleOfTag("Scouts")).toBe("scouts");
    expect(circleOfTag("École")).toBe("ecole");
    expect(circleOfTag("tigerstorm")).toBeNull();
    expect(groupRank("couple")).toBeLessThan(groupRank("pro"));
    expect(groupRank("pro")).toBeLessThan(groupRank("projet:tigerstorm"));
  });
});

describe("groupes d'Alex (16E)", () => {
  const camp = listGroupKey("camp");
  it("après les cercles intimes, avant les autres : un groupe d'amis a sa zone, un proche garde la sienne", () => {
    expect(orderGroups(["amis", camp, "projet:x"])).toEqual([camp, "amis", "projet:x"]);
    expect(orderGroups([camp, "amis-proches"])).toEqual(["amis-proches", camp]);
  });

  it("le groupe principal choisi l'emporte ; un groupe quitté depuis ne compte plus", () => {
    expect(orderGroups([camp, "couple", "amis"], "amis")).toEqual(["amis", "couple", camp]);
    expect(orderGroups(["couple", "amis"], camp)).toEqual(["couple", "amis"]);
  });

  it("son nom vient de la liste ; il ne double pas un cercle de SYLAS et ne pèse pas dans la suggestion", () => {
    expect(circleLabel(camp, new Map(), new Map([[camp, "Anciens du camp"]]))).toBe("Anciens du camp");
    expect(circleLabel(camp, new Map())).toBe("Groupe retiré");
    expect(circleNamed(" amis PROCHES ")).toBe("Amis proches");
    expect(circleNamed("Anciens du camp")).toBeNull();
    expect(suggestProximity({ ...none, groups: [camp] })).toEqual(suggestProximity(none));
  });
});

describe("filtres de la carte (16F)", () => {
  const paul = {
    label: "Paul Bureau",
    groups: ["professionnel"],
    families: ["professionnel"],
    projects: ["tigerstorm"],
    organizations: [{ id: "o1", label: "Atelier Fictif" }],
    contactDays: 40,
  };
  const only = (f: Partial<Filters>) => ({ ...NO_FILTER, ...f });

  it("organisation et dernier contact, combinés aux autres", () => {
    expect(matchesFilters(paul, NO_FILTER)).toBe(true);
    expect(matchesFilters(paul, only({ organization: "o1", contact: "trimestre" }))).toBe(true);
    expect(matchesFilters(paul, only({ organization: "o1", contact: "mois" }))).toBe(false);
    expect(matchesFilters(paul, only({ organization: "o2" }))).toBe(false);
    expect(matchesFilters(paul, only({ organization: "o1", project: "volte" }))).toBe(false);
  });

  it("les périodes : bornes, plus d'un an, aucun connu ; un proche sans fiche n'en a aucune", () => {
    const at = (contactDays: number | null | undefined, contact: string) => matchesFilters({ ...paul, contactDays }, only({ contact }));
    expect([at(30, "mois"), at(31, "mois"), at(365, "an"), at(366, "an"), at(366, "ancien")]).toEqual([true, false, true, false, true]);
    expect([at(null, "aucun"), at(null, "ancien"), at(3, "aucun")]).toEqual([true, false, false]);
    expect(["mois", "ancien", "aucun"].map((c) => at(undefined, c))).toEqual([false, false, false]);
  });

  it("un choix disparu, ou une vue gardée par une version d'avant, ne filtre pas", () => {
    const known = { project: new Set(["p"]), group: new Set<string>(), family: new Set<string>(), organization: new Set(["o1"]) };
    expect(validFilters({ project: "p", organization: "o9", group: "liste:x", contact: "siècle" }, known)).toEqual(only({ project: "p" }));
  });

  it("une organisation montrée passe après les cercles intimes et les groupes d'Alex, avant les cercles ordinaires", () => {
    const [atelier, camp] = [organizationGroupKey("a"), listGroupKey("camp")];
    expect(orderGroups(["professionnel", atelier, camp, "couple"])).toEqual(["couple", camp, atelier, "professionnel"]);
    expect(circleLabel(atelier, new Map(), new Map([[atelier, "Atelier Fictif"]]))).toBe("Atelier Fictif");
  });
});

describe("suggestion de proximité", () => {
  it("sans cercle ni échange : à préciser, avec les sources manquantes", () => {
    const s = suggestProximity(none);
    expect(s.level).toBeNull();
    expect(s.missing[0]).toBe("aucun échange ni cercle connu");
  });

  it("famille proche et couple ne sont jamais éloignés pour une période sans échanges", () => {
    expect(suggestProximity({ ...none, groups: ["couple"], declared: ["Partenaire"] }).level).toBe(1);
    const family = suggestProximity({ ...none, groups: ["famille-proche"], declared: ["Parent"] });
    expect(family.level).toBe(2);
    expect(family.reasons).toContain("Cercle proche : jamais éloigné pour une période sans échanges");
  });

  it("beaucoup d'échanges sans cercle personnel : jamais plus proche que « Relation régulière »", () => {
    const pro = suggestProximity({ ...none, ...busy, groups: ["pro"], declared: ["Collègue"] });
    expect(pro.level).toBe(3);
    expect(pro.reasons.join(" ")).toMatch(/seulement professionnelle/);
    expect(suggestProximity({ ...none, ...busy }).level).toBe(3);
    // Un ami avec qui l'on échange beaucoup et que l'on croise : très proche.
    expect(suggestProximity({ ...none, ...busy, metDays12: 6, groups: ["amis"], declared: ["Ami"] }).level).toBe(2);
  });

  it("explique ses signaux ; « importante » rapproche ; un ami silencieux reste un ami", () => {
    const s = suggestProximity({
      ...none,
      groups: ["amis"],
      declared: ["Ami"],
      exchangeDays90: 3,
      activeMonths12: 4,
      mailDays90: 3,
      mailsReceived: true,
      firstTrace: "2021-03-02",
      lastExchange: "2026-12-01",
    });
    expect(s.level).toBe(3);
    expect(s.reasons).toEqual(
      expect.arrayContaining([
        "Type déclaré : Ami",
        "Échanges sur 90 jours : 3 jours distincts (mails)",
        "Continuité : 4 mois sur 12 avec un échange",
        "Mails reçus seulement, sans réponse envoyée",
        "Première trace dans SYLAS : 2021 (pas forcément la première rencontre)",
      ]),
    );
    expect(suggestProximity({ ...none, groups: ["amis"], declared: ["Ami"], important: true }).level).toBe(2);
    expect(suggestProximity({ ...none, groups: ["connaissances"] }).level).toBe(4);
  });

  it("zone de stabilité : près d'une limite, la couronne précédente est gardée", () => {
    const signals = { ...none, groups: ["amis"], exchangeDays90: 15, activeMonths12: 11, metDays12: 0 };
    const fresh = suggestProximity(signals);
    expect(fresh.score).toBe(2.5);
    expect(fresh.level).toBe(3);
    expect(suggestProximity(signals, 2).level).toBe(2);
    expect(suggestProximity(signals, 2).reasons.at(-1)).toMatch(/place précédente est gardée/);
    expect(suggestProximity(signals, 5).level).toBe(3);
  });

  it("le choix d'Alex l'emporte sur la suggestion", () => {
    expect(placedLevel(4, 1)).toBe(4);
    expect(placedLevel(null, 2)).toBe(2);
    expect(placedLevel(null, null)).toBeNull();
  });
});

describe("géométrie", () => {
  const nodes = [
    { id: "a", level: 1 as const, group: "couple", name: "Alix" },
    { id: "b", level: 2 as const, group: "amis", name: "Bea" },
    { id: "c", level: 3 as const, group: "amis", name: "Cal" },
    { id: "d", level: 4 as const, group: "pro", name: "Dan" },
  ];

  it("chaque personne sur sa couronne, dans le secteur de son groupe ; placement déterministe", () => {
    const { placed, sectors } = layoutNetwork(nodes, ["couple", "amis", "pro"]);
    for (const n of nodes) {
      const p = placed.find((x) => x.id === n.id)!;
      expect(Math.round(Math.hypot(p.x, p.y))).toBe(RING_RADIUS[n.level]);
      const sector = sectors.find((s) => s.group === n.group)!;
      expect(p.angle).toBeGreaterThanOrEqual(sector.start);
      expect(p.angle).toBeLessThanOrEqual(sector.end);
    }
    expect(sectors.map((s) => s.group)).toEqual(["couple", "amis", "pro"]);
    for (let i = 1; i < sectors.length; i++) expect(sectors[i]!.start).toBeGreaterThan(sectors[i - 1]!.end);
    const sorted = (l: ReturnType<typeof layoutNetwork>) => [...l.placed].sort((x, y) => x.id.localeCompare(y.id));
    expect(sorted(layoutNetwork([...nodes].reverse(), ["couple", "amis", "pro"]))).toEqual(
      sorted(layoutNetwork(nodes, ["couple", "amis", "pro"])),
    );
    expect(sectorPath(sectors[0]!)).toMatch(/^M [-\d.]+ [-\d.]+ L .* A .* Z$/);
  });

  it("beaucoup de personnes sur une même couronne : en rangées, sans se superposer", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: `p${i}`,
      level: 2 as const,
      group: "amis",
      name: `P${String(i).padStart(2, "0")}`,
    }));
    const { placed } = layoutNetwork(many, ["amis"]);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++)
        expect(Math.hypot(placed[i]!.x - placed[j]!.x, placed[i]!.y - placed[j]!.y)).toBeGreaterThan(20);
  });

  it("développer une relation pose ses voisins en éventail, sans bouger le reste", () => {
    const spots = fanOut({ x: 200, y: 0 }, 3);
    expect(spots).toHaveLength(3);
    for (const s of spots) expect(Math.round(Math.hypot(s.x - 200, s.y))).toBe(150);
  });
});

describe("organiser la carte (16C)", () => {
  it("une place reste dans la carte et hors du portrait central", () => {
    expect(boundedPlace({ x: 900, y: -900 })).toEqual({ x: 480, y: -480 });
    expect(boundedPlace({ x: 0, y: 0 })).toEqual({ x: 0, y: -60 });
    expect(Math.hypot(...Object.values(boundedPlace({ x: 3, y: 4 })))).toBeCloseTo(60, 0);
    expect(boundedPlace({ x: 100.04, y: 20 })).toEqual({ x: 100, y: 20 });
  });
  it("un dépôt vise la couronne la plus proche", () => {
    expect(ringAt({ x: 0, y: -70 })).toBe(1);
    expect(ringAt({ x: 150, y: 0 })).toBe(1);
    expect(ringAt({ x: 165, y: 0 })).toBe(2);
    expect(ringAt({ x: 0, y: 345 })).toBe(4);
    expect(ringAt({ x: 480, y: 480 })).toBe(5);
  });
});

describe("questions concrètes (16C)", () => {
  const work = { ...none, ...busy, groups: ["pro"], lastExchange: "2026-12-20" };
  const quiet = { ...none, groups: ["amis-proches"], firstTrace: "2024-01-01", lastExchange: "2026-06-01" };
  it("« proche » : beaucoup d'échanges, rien de personnel ; « garder » : des échanges qui se sont arrêtés", () => {
    expect(placementQuestion(work, 3, false, [])).toEqual({ question: "proche", level: 2 });
    expect(placementQuestion({ ...work, groups: ["projet:tigerstorm"], projects: 1 }, 3, false, [])?.question).toBe("proche");
    expect(placementQuestion(quiet, 2, false, [])).toEqual({ question: "garder", level: 2 });
  });
  it("rien sans trace, pour un ami, une place choisie, ou une question déjà répondue", () => {
    expect(placementQuestion({ ...quiet, lastExchange: null }, 2, false, [])).toBeNull();
    expect(placementQuestion({ ...quiet, metDays12: 1 }, 2, false, [])).toBeNull();
    expect(placementQuestion({ ...work, groups: ["pro", "amis"] }, 3, false, [])).toBeNull();
    expect(placementQuestion({ ...work, groups: [], projects: 0 }, 3, false, [])).toBeNull();
    expect(placementQuestion(work, 3, true, [])).toBeNull();
    expect(placementQuestion(work, 3, false, ["proche"])).toBeNull();
    expect(placementQuestion(work, null, false, [])).toBeNull();
  });
});
