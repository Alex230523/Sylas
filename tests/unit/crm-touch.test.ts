import { describe, expect, it } from "vitest";
import { ownShare, shareableSummary, giftIdeaLines, type Gift } from "@/domains/crm/gifts";
import { baseline, suggestCadence, touchDue } from "@/domains/crm/touch-rules";
import { relevantExchanges } from "@/domains/meetings/prepare";
import type { ActivityFact } from "@/domains/crm/activity";

/** Communication V7, étape 10C : règles pures des relations à entretenir, des cadeaux et de la préparation. */
describe("échéance d'une relation", () => {
  const base = { days: 30, last: "2026-12-01", since: "2026-11-01", snoozedUntil: null, pausedOn: null };
  it("part du dernier contact, sinon de l'activation", () => {
    expect(touchDue(base)).toBe("2026-12-31");
    expect(touchDue({ ...base, last: null })).toBe("2026-12-01");
  });
  it("un report ne fait que retarder ; un rappel suspendu n'a plus d'échéance", () => {
    expect(touchDue({ ...base, snoozedUntil: "2027-01-15" })).toBe("2027-01-15");
    expect(touchDue({ ...base, snoozedUntil: "2026-12-10" })).toBe("2026-12-31");
    expect(touchDue({ ...base, pausedOn: "2026-12-05" })).toBeNull();
  });
  it("seul l'événement choisi remet le compteur à zéro", () => {
    const [mail, met] = [new Date("2026-12-10T10:00:00Z"), new Date("2026-06-01T10:00:00Z")];
    const c = { lastExchange: mail, lastEncounter: met, lastAny: mail };
    expect(baseline("encounter", c)).toBe(met);
    expect(baseline("exchange", c)).toBe(mail);
    expect(baseline("any", c)).toBe(mail);
  });
});

describe("rythme proposé", () => {
  it("lit l'habitude, sinon la place dans le réseau, et dit pourquoi", () => {
    const habit = suggestCadence({ level: 1, exchangeDays: ["2026-01-01", "2026-02-28", "2026-05-01", "2026-06-30"] });
    expect(habit.days).toBe(60);
    expect(habit.reason).toContain("4 jours avec un échange");
    expect(suggestCadence({ level: 2, exchangeDays: ["2026-01-01"] })).toMatchObject({ days: 30 });
    expect(suggestCadence({ level: null, exchangeDays: [] })).toMatchObject({ days: 90 });
  });
});

describe("cadeau collectif", () => {
  const gift: Gift = {
    id: "g",
    personId: "p",
    personName: "Lou Fictif",
    title: "Vélo",
    occasion: "birthday",
    targetDate: null,
    budgetEur: 200,
    status: "idea",
    givenOn: null,
    shared: true,
    note: "secret",
    expense: null,
    contributions: [
      { id: "1", name: "Ada", amountEur: 40, paid: true, private: false },
      { id: "2", name: "Zoé", amountEur: 33.33, paid: false, private: true },
    ],
  };
  it("le récapitulatif tait une contribution privée, son montant, la note et tout total", () => {
    const text = shareableSummary(gift);
    expect(text).toContain("Ada");
    expect(text).toContain("Liste partielle");
    for (const hidden of ["Zoé", "33", "73", "200", "secret"]) expect(text).not.toContain(hidden);
  });
  it("ta part vient de la dépense réelle si elle est reliée, sinon du budget, sans passer sous zéro", () => {
    expect(ownShare(gift)).toEqual({ amountEur: 126.67, basis: "budget" });
    expect(ownShare({ ...gift, expense: { id: "e", title: "Magasin", bookedOn: "2026-12-01", amountEur: 60 } })).toEqual({
      amountEur: 0,
      basis: "expense",
    });
    expect(ownShare({ ...gift, budgetEur: null })).toBeNull();
  });
  it("lit les idées ligne par ligne", () => expect(giftIdeaLines("- Un livre\n\n• Un vase ")).toEqual(["Un livre", "Un vase"]));
});

describe("échanges utiles pour un rendez-vous", () => {
  const fact = (key: string, detail: string, day: string, contextId: string | null = null): ActivityFact => ({
    key,
    kind: "mail",
    action: "Mail reçu",
    at: new Date(`${day}T10:00:00Z`),
    recordedAt: null,
    approximate: false,
    detail,
    place: null,
    contextId,
    href: `/mails/${key}`,
    source: "Mails",
    exchange: true,
    encounter: false,
    encounterId: null,
  });
  it("même sujet, puis même projet, puis récents ; trois au plus", () => {
    const facts = [
      fact("a", "Photos", "2026-12-20"),
      fact("b", "Budget minibus", "2026-10-01"),
      fact("c", "Divers", "2026-11-01", "tigerstorm"),
      fact("d", "Vœux", "2026-12-10"),
    ];
    const out = relevantExchanges(facts, { title: "Réunion minibus", contextId: "tigerstorm" });
    expect(out.map((x) => [x.key, x.why])).toEqual([
      ["b", "même sujet"],
      ["c", "même projet"],
      ["a", "récent"],
    ]);
  });
});
