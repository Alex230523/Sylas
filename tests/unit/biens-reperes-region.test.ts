import { describe, expect, it } from "vitest";
import { pebRemark } from "@/domains/finances/property-facts";
import {
  addMonths,
  indexationConditions,
  indexationDue,
  indexationFormula,
  indexationMonths,
  indexedRentCents,
  isHousingLease,
  isRuledRegion,
  lastAnniversary,
  monthBefore,
  monthLabel,
  nextAnniversary,
  regionRemarks,
  registrationState,
  SOURCES,
} from "@/domains/finances/property-region";

/** Repères par région (ADR 0072) : enregistrement et indexation, calculs purs. Dates et montants fictifs. */
const today = "2027-03-15";

describe("dates", () => {
  it("ajoute des mois en gardant le jour, ramené à la fin du mois", () => {
    expect(addMonths("2027-01-15", 2)).toBe("2027-03-15");
    expect(addMonths("2026-12-31", 2)).toBe("2027-02-28");
    expect(addMonths("2024-02-29", 12)).toBe("2025-02-28");
    expect(addMonths("2027-03-01", -1)).toBe("2027-02-01");
  });

  it("donne le mois qui précède une date", () => {
    expect(monthBefore("2027-03-15")).toBe("2027-02");
    expect(monthBefore("2027-01-01")).toBe("2026-12");
    expect(monthLabel("2026-12")).toBe("décembre 2026");
  });

  it("trouve le dernier et le prochain anniversaire d'un bail", () => {
    expect(lastAnniversary("2024-03-15", today)).toBe("2027-03-15");
    expect(lastAnniversary("2024-03-16", today)).toBe("2026-03-16");
    expect(lastAnniversary("2026-09-01", today)).toBeNull();
    expect(nextAnniversary("2024-03-15", today)).toBe("2028-03-15");
    expect(nextAnniversary("2024-03-16", today)).toBe("2027-03-16");
    expect(nextAnniversary("2026-09-01", today)).toBe("2027-09-01");
    expect(nextAnniversary("2027-06-01", today)).toBe("2028-06-01");
  });
});

describe("enregistrement du bail", () => {
  it("laisse deux mois après la signature", () => {
    expect(registrationState({ signedOn: "2027-02-01", registeredOn: null }, today)).toEqual({ state: "due", deadline: "2027-04-01" });
    expect(registrationState({ signedOn: "2027-01-15", registeredOn: null }, today)).toEqual({ state: "due", deadline: "2027-03-15" });
    expect(registrationState({ signedOn: "2027-01-14", registeredOn: null }, today)).toEqual({ state: "late", deadline: "2027-03-14" });
  });

  it("ne donne pas de délai sans date de signature, et se tait une fois le bail enregistré", () => {
    expect(registrationState({ signedOn: null, registeredOn: null }, today)).toEqual({ state: "unknown" });
    expect(registrationState({ signedOn: "2020-01-01", registeredOn: "2020-02-01" }, today)).toEqual({ state: "done", on: "2020-02-01" });
  });
});

describe("indexation", () => {
  it("applique la formule de base au centime", () => {
    expect(indexedRentCents(900_00, 110, 121)).toBe(990_00);
    expect(indexedRentCents(650_00, 127.45, 133.12)).toBe(678_92);
    expect(indexedRentCents(900_00, 0, 121)).toBe(900_00);
  });

  it("choisit les mois des deux indices : avant la signature, avant l'anniversaire", () => {
    expect(indexationMonths({ startsOn: "2024-04-01", signedOn: "2024-03-10" }, today)).toEqual({
      baseMonth: "2024-02",
      anniversary: "2026-04-01",
      upcoming: false,
      newMonth: "2026-03",
    });
    // Avant le premier anniversaire : on montre le prochain, sans pouvoir encore indexer.
    expect(indexationMonths({ startsOn: "2026-09-01", signedOn: null }, today)).toEqual({
      baseMonth: null,
      anniversary: "2027-09-01",
      upcoming: true,
      newMonth: "2027-08",
    });
  });

  it("à Bruxelles : facteur de correction pour un bail d'avant le 14 octobre 2022 et un PEB E, F ou G", () => {
    expect(indexationFormula("bruxelles", "2022-10-13", "E")).toBe("bruxelles_correction");
    expect(indexationFormula("bruxelles", "2022-10-13", "G")).toBe("bruxelles_correction");
    expect(indexationFormula("bruxelles", "2022-10-13", "D")).toBe("standard");
    expect(indexationFormula("bruxelles", "2022-10-14", "G")).toBe("standard");
    expect(indexationFormula("bruxelles", "2021-01-01", null)).toBe("peb_inconnu");
    expect(indexationFormula("bruxelles", "2025-01-01", null)).toBe("standard");
  });

  it("en Wallonie : formule adaptée pour un bail d'avant le 1er novembre 2022 et un PEB autre que A, B ou C", () => {
    expect(indexationFormula("wallonie", "2022-10-31", "D")).toBe("wallonie_adaptee");
    expect(indexationFormula("wallonie", "2022-10-31", "F")).toBe("wallonie_adaptee");
    expect(indexationFormula("wallonie", "2022-10-31", "C")).toBe("standard");
    expect(indexationFormula("wallonie", "2022-10-31", "A+")).toBe("standard");
    expect(indexationFormula("wallonie", "2022-11-01", "G")).toBe("standard");
    expect(indexationFormula("wallonie", "2020-05-01", null)).toBe("peb_inconnu");
  });

  it("liste les conditions : enregistrement partout, certificat PEB valide à Bruxelles", () => {
    const brussels = indexationConditions("bruxelles", { registeredOn: null }, { pebClass: null, pebValidUntil: null }, today);
    expect(brussels.map((c) => c.ok)).toEqual([false, false, null, null]);
    expect(brussels[1]!.text).toContain("PEB non noté");
    const ready = indexationConditions("bruxelles", { registeredOn: "2024-04-01" }, { pebClass: "C", pebValidUntil: "2034-01-01" }, today);
    expect(ready.map((c) => c.ok)).toEqual([true, true, null, null]);
    const expired = indexationConditions(
      "bruxelles",
      { registeredOn: "2024-04-01" },
      { pebClass: "C", pebValidUntil: "2027-03-14" },
      today,
    );
    expect(expired[1]).toMatchObject({ ok: false });
    expect(expired[1]!.text).toContain("expiré");
    const wallonia = indexationConditions("wallonie", { registeredOn: "2024-04-01" }, { pebClass: null, pebValidUntil: null }, today);
    expect(wallonia.map((c) => c.ok)).toEqual([true, null, null]);
  });

  it("rappelle l'indexation du mois qui précède l'anniversaire à trois mois après, sauf si elle est déjà notée", () => {
    // Anniversaire le 1er avril : rappel dès le 1er mars.
    expect(indexationDue({ startsOn: "2024-04-01", lastIndexedOn: null }, today)).toBe("2027-04-01");
    expect(indexationDue({ startsOn: "2024-04-16", lastIndexedOn: null }, today)).toBeNull();
    // Anniversaire passé depuis moins de trois mois.
    expect(indexationDue({ startsOn: "2024-01-10", lastIndexedOn: null }, today)).toBe("2027-01-10");
    expect(indexationDue({ startsOn: "2024-01-10", lastIndexedOn: "2027-01-10" }, today)).toBeNull();
    expect(indexationDue({ startsOn: "2024-01-10", lastIndexedOn: "2026-01-10" }, today)).toBe("2027-01-10");
    // Passé depuis plus de trois mois : plus de rappel.
    expect(indexationDue({ startsOn: "2024-12-14", lastIndexedOn: null }, today)).toBeNull();
    // Avant le premier anniversaire, loin : rien.
    expect(indexationDue({ startsOn: "2026-09-01", lastIndexedOn: null }, today)).toBeNull();
  });
});

describe("remarques d'un bien", () => {
  const property = { region: "bruxelles" as const, country: "BE", stage: "actif", role: "owner" as const };
  const lease = {
    kind: "residence_principale" as const,
    startsOn: "2027-02-01",
    endedOn: null,
    signedOn: "2027-01-10",
    registeredOn: null,
    lastIndexedOn: null,
  };

  it("signale un enregistrement en retard, un enregistrement à faire, une indexation possible", () => {
    expect(regionRemarks(property, [lease], today)).toEqual([
      { tone: "warning", text: "Bail signé le 10 janvier 2027 : l'enregistrement était à faire avant le 10 mars 2027." },
    ]);
    expect(regionRemarks(property, [{ ...lease, signedOn: "2027-02-20" }], today)).toEqual([
      { tone: "info", text: "Bail à enregistrer avant le 20 avril 2027 (deux mois après la signature)." },
    ]);
    expect(regionRemarks(property, [{ ...lease, startsOn: "2024-01-10", registeredOn: "2024-01-20" }], today)).toEqual([
      { tone: "info", text: "Anniversaire du bail passé le 10 janvier 2027 : le loyer peut être indexé." },
    ]);
    expect(regionRemarks(property, [{ ...lease, startsOn: "2024-04-01", registeredOn: "2024-04-02" }], today)[0]!.text).toBe(
      "Anniversaire du bail le 1 avril 2027 : le loyer pourra être indexé.",
    );
  });

  it("ne dit rien hors de Bruxelles et de la Wallonie, pour un projet, un bail fini ou un bail qui n'est pas d'habitation", () => {
    expect(regionRemarks({ ...property, region: "flandre" }, [lease], today)).toEqual([]);
    expect(regionRemarks({ ...property, region: null, country: "FR" }, [lease], today)).toEqual([]);
    expect(regionRemarks({ ...property, stage: "projet" }, [lease], today)).toEqual([]);
    expect(regionRemarks(property, [{ ...lease, endedOn: "2027-03-01" }], today)).toEqual([]);
    expect(regionRemarks(property, [{ ...lease, kind: "garage" }], today)).toEqual([]);
    // Locataire : l'enregistrement le concerne, pas le rappel d'indexation.
    expect(
      regionRemarks({ ...property, role: "tenant" }, [{ ...lease, startsOn: "2024-01-10", registeredOn: "2024-01-20" }], today),
    ).toEqual([]);
  });

  it("reconnaît les régions décrites et les baux d'habitation", () => {
    expect(isRuledRegion("wallonie", "BE")).toBe(true);
    expect(isRuledRegion("flandre", "BE")).toBe(false);
    expect(isRuledRegion("bruxelles", "FR")).toBe(false);
    expect(isHousingLease("etudiant")).toBe(true);
    expect(isHousingLease("commercial")).toBe(false);
  });
});

describe("sources", () => {
  it("renvoient vers des pages officielles en https", () => {
    const urls = [
      ...Object.values(SOURCES.bruxelles),
      ...Object.values(SOURCES.wallonie),
      SOURCES.statbel,
      SOURCES.calculator,
      SOURCES.myRent,
    ];
    for (const url of urls)
      expect(url).toMatch(/^https:\/\/(be\.brussels|wallonie\.be|fin\.belgium\.be|finances\.belgium\.be|statbel\.fgov\.be)\//);
  });
});

describe("certificat PEB (ADR 0073)", () => {
  it("prévient dans les 90 jours avant la fin de validité, et après", () => {
    expect(pebRemark(null, today)).toBeNull();
    expect(pebRemark("2027-06-14", today)).toBeNull();
    expect(pebRemark("2027-06-13", today)).toBe("certificat PEB valable jusqu'au 13 juin 2027");
    expect(pebRemark(today, today)).toBe("certificat PEB valable jusqu'au 15 mars 2027");
    expect(pebRemark("2027-03-14", today)).toBe("certificat PEB expiré depuis le 14 mars 2027");
  });
});
