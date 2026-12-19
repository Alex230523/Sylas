import { describe, expect, it } from "vitest";
import { findOverlaps, isSlotKey, pairKey, slotKey, type Slot } from "@/lib/overlaps";
import { findConflicts, type WeekEvent } from "@/lib/today";
import { zonedTimeToInstant } from "@/lib/time";

/** Plan unique 15 : chevauchements acceptés pour une paire précise (données fictives). */
const at = (day: string, time: string) => zonedTimeToInstant(day, time);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const slot = (n: number, title: string, day: string, start: string, end: string, more: Partial<Slot> = {}): Slot => ({
  kind: "event",
  id: id(n),
  title,
  start: at(day, start),
  end: at(day, end),
  flexible: false,
  ...more,
});

const day = "2026-12-21";
const salle = slot(1, "Salle", day, "18:00", "19:00", { flexible: true });
const garagiste = slot(2, "Appel garagiste", day, "18:20", "18:25");
const reunion = slot(3, "Réunion", day, "18:22", "18:40");

describe("findOverlaps", () => {
  it("garde la paire acceptée, et elle seule : une réunion à 18 h 22 alerte encore", () => {
    const accepted = new Set([pairKey(slotKey(salle), slotKey(garagiste))]);
    const found = findOverlaps([salle, garagiste, reunion], accepted);
    const byTitles = Object.fromEntries(found.map((o) => [`${o.a.title}+${o.b.title}`, o]));
    expect(byTitles["Salle+Appel garagiste"]?.accepted).toBe(true);
    // La salle reste occupée pour un tiers, et l'appel aussi.
    expect(byTitles["Salle+Réunion"]?.accepted).toBe(false);
    expect(byTitles["Appel garagiste+Réunion"]?.accepted).toBe(false);
  });

  it("réévalue dès qu'une heure change : la paire acceptée n'est plus la même", () => {
    const accepted = new Set([pairKey(slotKey(salle), slotKey(garagiste))]);
    const moved = { ...garagiste, start: at(day, "18:30"), end: at(day, "18:35") };
    expect(findOverlaps([salle, moved], accepted)[0]?.accepted).toBe(false);
  });

  it("une activité flexible donne un avertissement discret", () => {
    expect(findOverlaps([salle, garagiste], new Set())[0]?.flexible).toBe(true);
    expect(findOverlaps([garagiste, reunion], new Set())[0]?.flexible).toBe(false);
  });

  it("deux occurrences d'une même série : accepter un lundi ne vaut pas pour le suivant", () => {
    const weekly = (date: string) => slot(4, "Cours hebdo", date, "18:00", "19:00");
    const call = (date: string) => slot(5, "Appel hebdo", date, "18:30", "18:45");
    const accepted = new Set([pairKey(slotKey(weekly("2026-12-21")), slotKey(call("2026-12-21")))]);
    const found = findOverlaps([weekly("2026-12-21"), call("2026-12-21"), weekly("2026-12-28"), call("2026-12-28")], accepted);
    expect(found.map((o) => o.accepted)).toEqual([true, false]);
  });

  it("ne compte ni un annulé, ni une journée entière, ni deux rendez-vous qui se touchent", () => {
    const cancelled = slot(6, "Annulé", day, "18:10", "18:50", { cancelled: true });
    const allDay = slot(7, "Férié", day, "00:00", "23:59", { allDay: true });
    const after = slot(8, "Après", day, "19:00", "20:00");
    expect(findOverlaps([salle, cancelled, allDay, after], new Set())).toEqual([]);
  });

  it("la clé d'une paire ne dépend pas de l'ordre, et ne contient aucun titre", () => {
    expect(pairKey(slotKey(salle), slotKey(garagiste))).toBe(pairKey(slotKey(garagiste), slotKey(salle)));
    expect(isSlotKey(slotKey(salle))).toBe(true);
    expect(slotKey(salle)).not.toContain("Salle");
    expect(isSlotKey("event:pas-un-id@hier")).toBe(false);
  });
});

describe("findConflicts de la semaine (Aujourd'hui)", () => {
  it("n'affiche plus une paire gardée", () => {
    const week = (s: Slot): WeekEvent => ({
      id: s.id,
      title: s.title,
      start: s.start,
      end: s.end,
      allDay: false,
      contextId: null,
      contextColor: null,
      slotKey: slotKey(s),
    });
    const accepted = new Set([pairKey(slotKey(salle), slotKey(garagiste))]);
    expect(findConflicts([week(salle), week(garagiste)], accepted)).toEqual([]);
    expect(findConflicts([week(salle), week(reunion)], accepted)).toHaveLength(1);
  });
});
