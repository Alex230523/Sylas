import { describe, expect, it } from "vitest";
import {
  buildEventObject,
  eventAttendees,
  eventFingerprint,
  expandOccurrences,
  isValidEventObject,
  parseEventObject,
  patchEventObject,
  splitFeed,
} from "@/domains/calendar/ics";
import { resolveSpan } from "@/domains/calendar/events";
import { sampleEvent } from "../support/fake-calendar";

/**
 * Lecture et écriture iCalendar : fuseaux, journées entières, séries avec
 * exceptions, aller-retour fidèle (alarmes conservées), flux Powerchair Manager.
 */
const training = [
  sampleEvent({
    uid: "entrainement@example.test",
    summary: "Entraînement",
    start: "20261102T180000",
    end: "20261102T193000",
    rrule: "FREQ=WEEKLY;BYDAY=MO",
    extra: [
      "BEGIN:VEVENT",
      "UID:entrainement@example.test",
      "DTSTAMP:20261101T080000Z",
      "RECURRENCE-ID;TZID=Europe/Brussels:20261116T180000",
      "DTSTART;TZID=Europe/Brussels:20261116T190000",
      "DTEND;TZID=Europe/Brussels:20261116T203000",
      "SUMMARY:Entraînement décalé",
      "END:VEVENT",
    ],
  }).replace("RRULE:FREQ=WEEKLY;BYDAY=MO", "RRULE:FREQ=WEEKLY;BYDAY=MO\r\nEXDATE;TZID=Europe/Brussels:20261109T180000"),
].join("");

describe("lecture", () => {
  it("convertit un TZID en instant exact et reconnaît une série", () => {
    const e = parseEventObject(training);
    expect(e.uid).toBe("entrainement@example.test");
    expect(e.start.toISOString()).toBe("2026-11-02T17:00:00.000Z");
    expect(e.end.toISOString()).toBe("2026-11-02T18:30:00.000Z");
    expect(e.recurring).toBe(true);
    expect(e.allDay).toBe(false);
  });

  it("déroule une série avec date exclue et occurrence déplacée", () => {
    const occurrences = expandOccurrences(training, new Date("2026-11-01T00:00:00Z"), new Date("2026-11-30T00:00:00Z"));
    expect(occurrences.map((o) => o.start.toISOString())).toEqual([
      "2026-11-02T17:00:00.000Z",
      "2026-11-16T18:00:00.000Z",
      "2026-11-23T17:00:00.000Z",
    ]);
    expect(occurrences[1]!.title).toBe("Entraînement décalé");
    expect(occurrences[0]!.title).toBeNull();
  });

  it("lit une journée entière et un événement en UTC", () => {
    const allDay = parseEventObject(sampleEvent({ uid: "j", summary: "Congé", start: "20261105", end: "20261107", allDay: true }));
    expect(allDay.allDay).toBe(true);
    expect(allDay.start.toISOString()).toBe("2026-11-04T23:00:00.000Z");
    expect(allDay.end.toISOString()).toBe("2026-11-06T23:00:00.000Z");
    const utc = parseEventObject(
      [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:u",
        "DTSTART:20261105T100000Z",
        "DURATION:PT1H30M",
        "SUMMARY:Appel",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
    );
    expect(utc.end.toISOString()).toBe("2026-11-05T11:30:00.000Z");
    expect(isValidEventObject("pas un calendrier")).toBe(false);
  });
});

describe("écriture", () => {
  it("crée un objet complet avec le fuseau de Bruxelles", () => {
    const span = resolveSpan({ allDay: false, startDate: "2026-11-05", startTime: "14:00", durationMinutes: 45 });
    const ics = buildEventObject(
      "abc@sylas",
      { summary: "Rendez-vous, banque; dossier", description: "Ligne 1\nLigne 2", location: null, ...span },
      new Date("2026-11-01T10:00:00Z"),
    );
    expect(ics).toContain("DTSTART;TZID=Europe/Brussels:20261105T140000");
    expect(ics).toContain("DTEND;TZID=Europe/Brussels:20261105T144500");
    expect(ics).toContain("BEGIN:VTIMEZONE");
    expect(ics).toContain("SUMMARY:Rendez-vous\\, banque\\; dossier");
    const back = parseEventObject(ics);
    expect(back.summary).toBe("Rendez-vous, banque; dossier");
    expect(back.description).toBe("Ligne 1\nLigne 2");
    expect(back.start.toISOString()).toBe("2026-11-05T13:00:00.000Z");
  });

  it("modifie titre et horaire sans perdre le reste (alarme), et incrémente SEQUENCE", () => {
    const original = sampleEvent({
      uid: "x@example.test",
      summary: "Avant",
      start: "20261105T090000",
      end: "20261105T100000",
      location: "Salle",
    });
    const span = resolveSpan({ allDay: false, startDate: "2026-11-06", startTime: "15:00", endTime: "16:30" });
    const patched = patchEventObject(original, { summary: "Après", location: null, ...span });
    expect(patched).toContain("BEGIN:VALARM");
    expect(patched).toContain("SEQUENCE:1");
    expect(patched).not.toContain("LOCATION");
    const back = parseEventObject(patched);
    expect(back).toMatchObject({ summary: "Après", location: null });
    expect(back.start.toISOString()).toBe("2026-11-06T14:00:00.000Z");
    expect(back.end.toISOString()).toBe("2026-11-06T15:30:00.000Z");
  });

  it("ne change pas l'horaire d'une série (seulement titre, lieu, notes)", () => {
    const span = resolveSpan({ allDay: false, startDate: "2026-12-01", startTime: "08:00" });
    const patched = patchEventObject(training, { summary: "Entraînement U19", ...span });
    const back = parseEventObject(patched);
    expect(back.summary).toBe("Entraînement U19");
    expect(back.start.toISOString()).toBe("2026-11-02T17:00:00.000Z");
    expect(patched).toContain("RECURRENCE-ID");
  });

  it("passe en journée entière avec une fin exclusive", () => {
    const span = resolveSpan({ allDay: true, startDate: "2026-11-05", endDate: "2026-11-06" });
    const ics = buildEventObject("d@sylas", { summary: "Tournoi", description: null, location: null, ...span });
    expect(ics).toContain("DTSTART;VALUE=DATE:20261105");
    expect(ics).toContain("DTEND;VALUE=DATE:20261107");
  });

  it("compare deux objets sur les seuls champs gérés par SYLAS", () => {
    const a = sampleEvent({ uid: "f", summary: "Même", start: "20261105T090000", end: "20261105T100000" });
    const b = a.replace("DTSTAMP:20261101T080000Z", "DTSTAMP:20261102T080000Z");
    expect(eventFingerprint(a)).toBe(eventFingerprint(b));
    expect(eventFingerprint(a)).not.toBe(eventFingerprint(a.replace("SUMMARY:Même", "SUMMARY:Autre")));
  });
});

describe("flux Powerchair Manager", () => {
  it("découpe le flux par UID et ignore DTSTAMP dans l'empreinte", () => {
    const feed = (stamp: string) =>
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Powerchair Football Manager//Calendar//FR",
        "BEGIN:VEVENT",
        "UID:m1@pfm",
        `DTSTAMP:${stamp}`,
        "DTSTART:20261108T130000Z",
        "DTEND:20261108T150000Z",
        "STATUS:CONFIRMED",
        "SUMMARY:Match vs Équipe B",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:d1-2026-11-20@pfm",
        `DTSTAMP:${stamp}`,
        "DTSTART;VALUE=DATE:20261120",
        "DTEND;VALUE=DATE:20261121",
        "SUMMARY:Échéance cotisations",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
    const first = splitFeed(feed("20261101T080000Z"));
    const second = splitFeed(feed("20261101T090000Z"));
    expect(first.map((o) => o.uid)).toEqual(["m1@pfm", "d1-2026-11-20@pfm"]);
    expect(first.map((o) => o.etag)).toEqual(second.map((o) => o.etag));
    expect(parseEventObject(first[0]!.ics).summary).toBe("Match vs Équipe B");
  });
});

describe("Invités d'un événement (Communication V7, C8)", () => {
  it("lit la réponse de chaque invité sans rien en déduire ; l'organisateur seul reste un simple invité", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:invites@example.test",
      "DTSTAMP:20260101T000000Z",
      "DTSTART:20260110T090000Z",
      "DTEND:20260110T100000Z",
      "ORGANIZER;CN=Orga:mailto:Orga@Example.test",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:a@example.test",
      "ATTENDEE;PARTSTAT=DECLINED:mailto:b@example.test",
      "ATTENDEE;PARTSTAT=TENTATIVE:mailto:c@example.test",
      "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:d@example.test",
      "ATTENDEE:mailto:e@example.test",
      "ATTENDEE;CUTYPE=ROOM:urn:salle-fictive",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(eventAttendees(ics)).toEqual([
      { email: "a@example.test", reply: "accepted" },
      { email: "b@example.test", reply: "declined" },
      { email: "c@example.test", reply: "tentative" },
      { email: "d@example.test", reply: "no_reply" },
      { email: "e@example.test", reply: "invited" },
      { email: "orga@example.test", reply: "invited" },
    ]);
  });
});
