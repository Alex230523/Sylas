import { describe, expect, it } from "vitest";
import {
  compactTime,
  eventSize,
  layoutDay,
  minutesAtPercent,
  movedSpan,
  placeWindow,
  selectionSpan,
  spanFields,
  timeAtPercent,
  verticalPercent,
} from "@/components/calendar/layout";
import { toWeekSegments } from "@/components/calendar/segments";
import { formatDue, formatMinutes } from "@/components/format";
import type { OccurrenceView } from "@/domains/calendar/events";
import { addDays, zonedTimeToInstant } from "@/lib/time";

/**
 * Affichage de l'agenda et des tâches (fonctions pures) : couloirs des
 * événements qui se chevauchent, heure d'un dépôt, découpe par jour,
 * libellés d'échéance.
 */
describe("vue semaine", () => {
  it("partage la largeur entre événements qui se chevauchent, pas au-delà", () => {
    const placed = layoutDay([
      { key: "a", startMinutes: 9 * 60, endMinutes: 10 * 60 },
      { key: "b", startMinutes: 9 * 60 + 30, endMinutes: 11 * 60 },
      { key: "c", startMinutes: 10 * 60, endMinutes: 10 * 60 + 30 },
      { key: "d", startMinutes: 14 * 60, endMinutes: 15 * 60 },
    ]);
    const byKey = Object.fromEntries(placed.map((p) => [p.key, [p.lane, p.lanes]]));
    expect(byKey).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
  });

  it("convertit une position verticale en heure au quart d'heure, et l'inverse", () => {
    expect(verticalPercent(6 * 60)).toBe(0);
    expect(verticalPercent(15 * 60)).toBe(50);
    expect(timeAtPercent(50)).toBe("15:00");
    expect(timeAtPercent(51)).toBe("15:15");
    expect(timeAtPercent(-5)).toBe("06:00");
    expect(timeAtPercent(100)).toBe("23:45");
  });

  it("découpe un événement de nuit sur deux jours et étale une journée entière", () => {
    const base: Omit<OccurrenceView, "eventId" | "title" | "start" | "end" | "allDay"> = {
      location: null,
      status: "confirmed",
      syncState: "synced",
      recurring: false,
      calendarId: "cal-demo",
      calendarName: "Démo",
      writable: true,
      contextId: null,
      contextLabel: null,
      contextColor: null,
    };
    const days = ["2026-11-02", "2026-11-03", "2026-11-04"];
    const segments = toWeekSegments(
      [
        {
          ...base,
          eventId: "nuit",
          title: "Garde",
          allDay: false,
          start: zonedTimeToInstant("2026-11-02", "22:00"),
          end: zonedTimeToInstant("2026-11-03", "02:00"),
        },
        {
          ...base,
          eventId: "conge",
          title: "Congé",
          allDay: true,
          start: zonedTimeToInstant("2026-11-03"),
          end: zonedTimeToInstant("2026-11-05"),
        },
      ],
      days,
    );
    expect(segments.filter((s) => s.eventId === "nuit").map((s) => [s.date, s.startMinutes, s.endMinutes])).toEqual([
      ["2026-11-02", 22 * 60, 1440],
      ["2026-11-03", 0, 120],
    ]);
    expect(segments.filter((s) => s.eventId === "conge").map((s) => s.date)).toEqual(["2026-11-03", "2026-11-04"]);
  });
});

describe("libellés", () => {
  it("décrit une échéance par rapport à aujourd'hui", () => {
    expect(formatDue("2026-10-30", null, "2026-11-01")).toEqual({ label: "En retard (2 j)", tone: "late" });
    expect(formatDue("2026-11-01", "14:00", "2026-11-01")).toEqual({ label: "Aujourd'hui 14:00", tone: "today" });
    expect(formatDue("2026-11-02", null, "2026-11-01")).toEqual({ label: "Demain", tone: "soon" });
    expect(formatDue("2026-11-20", null, "2026-11-01").tone).toBe("later");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(90)).toBe("1 h 30");
  });
});

/** Plan unique 13 : la fenêtre d'un rendez-vous et les blocs courts. */
describe("placeWindow", () => {
  const viewport = { width: 1440, height: 900 };
  const size = { width: 380, height: 420 };
  it("s'ouvre à droite du bloc quand la place y est", () => {
    expect(placeWindow({ top: 200, left: 300, right: 420, bottom: 240 }, viewport, size)).toEqual({ side: "right", left: 428, top: 200 });
  });
  it("passe à gauche au bord droit de l'écran", () => {
    expect(placeWindow({ top: 200, left: 1200, right: 1320, bottom: 240 }, viewport, size)).toEqual({ side: "left", left: 812, top: 200 });
  });
  it("reste entière à l'écran : un bloc tout en bas remonte la fenêtre", () => {
    expect(placeWindow({ top: 880, left: 300, right: 420, bottom: 896 }, viewport, size).top).toBe(900 - 8 - 420);
  });
  it("sans place d'aucun côté, choisit le plus large et se colle au bord", () => {
    const narrow = { width: 760, height: 700 };
    const placed = placeWindow({ top: 10, left: 320, right: 460, bottom: 40 }, narrow, size);
    expect(placed.side).toBe("left");
    expect(placed.left).toBe(8);
  });
  it("devient un panneau bas sur téléphone", () => {
    expect(placeWindow({ top: 10, left: 10, right: 100, bottom: 40 }, { width: 390, height: 844 }, size).side).toBe("bottom");
  });
});

describe("eventSize et compactTime", () => {
  it("classe les événements de 5, 10, 15 et 45 minutes", () => {
    expect([5, 10, 15, 29, 30, 45].map(eventSize)).toEqual(["tiny", "tiny", "short", "short", "normal", "normal"]);
  });
  it("écrit l'heure de début la plus courte possible", () => {
    expect(compactTime(9 * 60 + 5)).toBe("9:05");
    expect(compactTime(23 * 60 + 50)).toBe("23:50");
  });
});

/** Plan unique 14 : tracer et déplacer sur la grille. */
describe("gestes de la grille", () => {
  it("lit l'heure au quart d'heure, bornée à la grille", () => {
    expect(minutesAtPercent(0)).toBe(360);
    expect(minutesAtPercent(50)).toBe(15 * 60);
    expect(minutesAtPercent(51)).toBe(15 * 60 + 15);
    expect(minutesAtPercent(140)).toBe(1440);
  });
  it("trace un créneau dans les deux sens, un quart d'heure au moins", () => {
    expect(selectionSpan(600, 690)).toEqual({ start: 600, end: 690 });
    expect(selectionSpan(690, 600)).toEqual({ start: 600, end: 690 });
    expect(selectionSpan(600, 600)).toEqual({ start: 600, end: 615 });
    expect(selectionSpan(1440, 1440)).toEqual({ start: 1425, end: 1440 });
  });
  it("déplace en gardant la durée, sans sortir de la grille", () => {
    expect(movedSpan(600, 645, 95)).toEqual({ start: 690, end: 735 });
    expect(movedSpan(600, 660, -600)).toEqual({ start: 360, end: 420 });
    expect(movedSpan(1380, 1425, 120)).toEqual({ start: 1395, end: 1440 });
  });
  it("écrit les champs du formulaire, minuit étant le lendemain", () => {
    expect(spanFields("2026-12-18", 1380, 1440, (d) => addDays(d, 1))).toEqual({
      startDate: "2026-12-18",
      startTime: "23:00",
      endDate: "2026-12-19",
      endTime: "00:00",
    });
  });
  it("heure d'été : déplacé au 28 mars 2027, un rendez-vous garde ses heures et sa durée", () => {
    const fields = spanFields("2027-03-28", 9 * 60, 10 * 60, (d) => addDays(d, 1));
    const start = zonedTimeToInstant(fields.startDate, fields.startTime);
    const end = zonedTimeToInstant(fields.endDate, fields.endTime);
    expect(start.toISOString()).toBe("2027-03-28T07:00:00.000Z");
    expect(end.getTime() - start.getTime()).toBe(60 * 60_000);
    // La veille, encore à l'heure d'hiver : même heure affichée, une heure de décalage en UTC.
    expect(zonedTimeToInstant("2027-03-27", "09:00").toISOString()).toBe("2027-03-27T08:00:00.000Z");
  });
});
