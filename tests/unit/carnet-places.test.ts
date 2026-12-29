import { describe, expect, it } from "vitest";
import { placedLabel } from "@/components/calendar/carnet";
import { placeOf } from "@/domains/calendar/placed";

/** Carnet commun (29/12/2026) : une tâche placée n'est qu'à un endroit, dit en une phrase. */
describe("où est une tâche placée", () => {
  it("le créneau l'emporte sur la période, la période sur le jour seul", () => {
    expect(placeOf({ slotStart: new Date("2027-01-05T11:15:00Z"), flowLabel: "Matin" })).toBe("slot");
    expect(placeOf({ slotStart: null, flowLabel: "Matin" })).toBe("flow");
    expect(placeOf({ slotStart: null, flowLabel: null })).toBe("day");
  });

  it("dit le jour et l'endroit, et « faite » quand elle l'est", () => {
    const base = { date: "2027-01-05", time: null, flowLabel: null, done: false };
    expect(placedLabel({ ...base, place: "slot", time: "12:15" })).toMatch(/5 janv\. · 12:15 · créneau$/);
    expect(placedLabel({ ...base, place: "flow", flowLabel: "Matin" })).toMatch(/· période de flow « Matin »$/);
    expect(placedLabel({ ...base, place: "day", done: true })).toMatch(/· ce jour-là, sans heure · faite$/);
  });
});
