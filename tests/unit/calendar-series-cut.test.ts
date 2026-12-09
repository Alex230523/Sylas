import { describe, expect, it } from "vitest";
import { cutSeries, expandOccurrences } from "@/domains/calendar/ics";
import { sampleEvent } from "../support/fake-calendar";

/**
 * Supprimer une date d'une série, ou cette date et les suivantes (EXDATE,
 * UNTIL) : le reste de l'objet reste intact. Données fictives.
 */
const weekly = (extra: string[] = []) =>
  sampleEvent({
    uid: "atelier@example.test",
    summary: "Atelier",
    start: "20261102T180000",
    end: "20261102T193000",
    rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=6",
    extra,
  });
const window = [new Date("2026-10-01T00:00:00Z"), new Date("2027-01-31T00:00:00Z")] as const;
const starts = (ics: string) => expandOccurrences(ics, ...window).map((o) => o.start.toISOString());
const moved = [
  "BEGIN:VEVENT",
  "UID:atelier@example.test",
  "DTSTAMP:20261101T080000Z",
  "RECURRENCE-ID;TZID=Europe/Brussels:20261123T180000",
  "DTSTART;TZID=Europe/Brussels:20261123T200000",
  "DTEND;TZID=Europe/Brussels:20261123T213000",
  "SUMMARY:Atelier décalé",
  "END:VEVENT",
];

describe("couper une série", () => {
  it("retire une seule date, et rien d'autre", () => {
    const ics = cutSeries(weekly(), new Date("2026-11-16T17:00:00Z"), "this")!;
    expect(starts(ics)).toEqual([
      "2026-11-02T17:00:00.000Z",
      "2026-11-09T17:00:00.000Z",
      "2026-11-23T17:00:00.000Z",
      "2026-11-30T17:00:00.000Z",
      "2026-12-07T17:00:00.000Z",
    ]);
    expect(ics).toMatch(/EXDATE;TZID=Europe\/Brussels:20261116T180000/);
    // Le reste de l'objet ne bouge pas (l'alarme de l'exemple, le titre), la séquence monte.
    expect(ics).toContain("SUMMARY:Atelier");
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics).toMatch(/SEQUENCE:1/);
  });

  it("retire une date déplacée, et son exception avec elle", () => {
    const ics = cutSeries(weekly(moved), new Date("2026-11-23T19:00:00Z"), "this")!;
    expect(starts(ics)).not.toContain("2026-11-23T19:00:00.000Z");
    expect(starts(ics)).toHaveLength(5);
    expect(ics).not.toContain("Atelier décalé");
  });

  it("arrête la série avant une date (UNTIL remplace COUNT), et les exceptions d'après partent", () => {
    const ics = cutSeries(weekly(moved), new Date("2026-11-16T17:00:00Z"), "following")!;
    expect(starts(ics)).toEqual(["2026-11-02T17:00:00.000Z", "2026-11-09T17:00:00.000Z"]);
    expect(ics).toMatch(/RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261116T165959Z/);
    expect(ics).not.toContain("COUNT=");
    expect(ics).not.toContain("Atelier décalé");
  });

  it("couper à partir de la première date supprime la série", () => {
    expect(cutSeries(weekly(), new Date("2026-11-02T17:00:00Z"), "following")).toBeNull();
  });

  it("une série de journées entières s'arrête la veille", () => {
    const daily = sampleEvent({
      uid: "j@example.test",
      summary: "Congé",
      start: "20261201",
      end: "20261202",
      allDay: true,
      rrule: "FREQ=DAILY",
    });
    const ics = cutSeries(daily, new Date("2026-12-04T23:00:00Z"), "following")!;
    expect(ics).toMatch(/UNTIL=20261204[;\r]/);
    expect(starts(ics)).toHaveLength(4);
  });

  it("refuse une date qui n'est pas dans la série", () => {
    expect(() => cutSeries(weekly(), new Date("2026-11-03T17:00:00Z"), "this")).toThrow(/pas partie/);
  });
});
