import { describe, expect, it } from "vitest";
import { eventReminderMinutes } from "@/domains/calendar/ics";
import { reminderLabel } from "@/domains/cockpit/fiches";
import { mailTaskTitle } from "@/domains/mail/mail-tasks";
import { formatFicheRef, meetingPreparationDraft, mergeFiche, parseFicheRef, type Fiche } from "@/lib/fiche";
import { sameClock, zoneOfCountry } from "@/lib/time-zones";
import { feedFiche, type FeedEntry } from "@/lib/today-feed";

const id = "0b5e1c3a-1d2f-4e5a-8b6c-7d8e9f0a1b2c";

describe("fenêtres d'Aujourd'hui (plan unique 18)", () => {
  it("lit et écrit une référence, et refuse tout le reste", () => {
    expect(parseFicheRef(`tache:${id}`)).toEqual({ kind: "tache", id, occurrence: null });
    const dated = parseFicheRef(`evenement:${id}@2026-12-19T08:30:00.000Z`)!;
    expect(dated.occurrence).toBe("2026-12-19T08:30:00.000Z");
    expect(formatFicheRef(dated)).toBe(`evenement:${id}@2026-12-19T08:30:00.000Z`);
    for (const bad of [
      null,
      "",
      `dossier:${id}`,
      "tache:12",
      `tache:${id}@2026-12-19T08:30:00.000Z`,
      `evenement:${id}@demain`,
      `fil:s-20:00`,
      `tache:${id.toUpperCase()}`,
    ])
      expect(parseFicheRef(bad)).toBeNull();
  });

  const loaded: Fiche = {
    tag: "Rendez-vous",
    title: "Réunion",
    when: "Aujourd'hui, 09:30 – 10:15",
    facts: [{ label: "Calendrier", value: "Essai" }],
    links: [{ kind: "Agenda", label: "La semaine", href: "/agenda?semaine=2026-12-19" }],
    primary: { kind: "link", label: "Ouvrir le rendez-vous", href: "/agenda/evenements/x" },
    secondary: { kind: "link", label: "Rejoindre la visio", href: "https://visio.example.test", external: true },
  };

  it("la fiche relue prime ; les liens du fil s'ajoutent, et l'habitude prend la seconde place", () => {
    const local: Fiche = {
      ...loaded,
      facts: [{ label: "Quand", value: "09:30" }],
      links: [
        { kind: "Agenda", label: "Doublon", href: "/agenda?semaine=2026-12-19" },
        { kind: "Vacances", label: "Ouvrir dans Vacances", href: "/voyages/v" },
      ],
      secondary: { kind: "call", label: "Cocher « Salle »", path: "/api/x", method: "PUT", body: {}, notice: "ok" },
    };
    const merged = mergeFiche(loaded, local, true);
    expect(merged.facts).toEqual(loaded.facts);
    expect(merged.links.map((l) => l.label)).toEqual(["La semaine", "Ouvrir dans Vacances"]);
    expect(merged.secondary).toMatchObject({ label: "Cocher « Salle »" });
    expect(mergeFiche(loaded, local, false).secondary).toMatchObject({ label: "Rejoindre la visio" });
    expect(mergeFiche(loaded, null)).toBe(loaded);
  });

  const entry = (more: Partial<FeedEntry> = {}): FeedEntry => ({
    key: "e-1",
    start: null,
    end: null,
    time: "09:30",
    title: "Salle",
    meta: "",
    hat: "",
    color: null,
    kind: "event",
    done: false,
    cancelled: false,
    href: "/agenda/evenements/1",
    hrefLabel: "Ouvrir le rendez-vous",
    details: [{ label: "Lieu", value: "Club" }],
    fiche: `evenement:${id}`,
    ...more,
  });

  it("compose la fiche du fil : badge, date, détails, habitude, concentration, Vacances", () => {
    const plain = feedFiche(entry());
    expect(plain).toEqual({
      pin: false,
      fiche: {
        tag: "Rendez-vous",
        title: "Salle",
        when: "Aujourd'hui, 09:30",
        facts: [{ label: "Lieu", value: "Club" }],
        links: [],
        primary: { kind: "link", label: "Ouvrir le rendez-vous", href: "/agenda/evenements/1" },
        secondary: null,
      },
    });
    const habit = feedFiche(entry({ habit: { id: "h", name: "Salle", done: false, day: "2026-12-19" } }));
    expect(habit.pin).toBe(true);
    expect(habit.fiche.secondary).toMatchObject({ kind: "call", label: "Cocher « Salle »", body: { day: "2026-12-19", done: true } });
    const suggested = feedFiche(entry({ eventId: "ev", habit: { id: "h", name: "Salle", done: false, day: "d", suggested: true } }));
    expect(suggested.fiche.secondary).toMatchObject({ label: "Relier à « Salle »", path: "/api/calendar/events/ev/habitude" });
    expect(feedFiche(entry({ kind: "task", taskId: "t", tag: undefined })).fiche).toMatchObject({
      tag: "Tâche",
      secondary: { kind: "link", label: "En concentration", href: "/concentration?tache=t" },
    });
    expect(feedFiche(entry({ vacationHref: "/voyages/v", time: "Journée" })).fiche).toMatchObject({
      when: "Aujourd'hui",
      links: [{ kind: "Vacances", label: "Ouvrir dans Vacances", href: "/voyages/v" }],
    });
    expect(feedFiche(entry({ cancelled: true, tag: "Visio" })).fiche.tag).toBe("Annulé");
  });
});

describe("variantes visio, anniversaire et voyage (plan unique 19)", () => {
  it("lit les rappels d'une invitation, en minutes avant", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//essai//FR",
      "BEGIN:VEVENT",
      "UID:essai-19@example.test",
      "DTSTAMP:20261219T080000Z",
      "DTSTART:20261219T093000Z",
      "DTEND:20261219T101500Z",
      "SUMMARY:Réunion",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT10M",
      "END:VALARM",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-P1D",
      "END:VALARM",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER;RELATED=END:-PT5M",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(eventReminderMinutes(ics)).toEqual([1440, 10]);
    expect([10, 60, 1440, 2880, 0].map(reminderLabel)).toEqual([
      "10 minutes avant",
      "1 h avant",
      "1 jour avant",
      "2 jours avant",
      "à l'heure du début",
    ]);
  });

  it("prépare la question de l'Assistant sans recopier le titre ni l'ordre du jour", () => {
    const start = new Date("2026-12-19T08:30:00Z");
    expect(meetingPreparationDraft(start, "2026-12-19")).toBe(
      "Aide-moi à préparer mon rendez-vous d'aujourd'hui à 09:30 : ce qu'il faut savoir, les mails et documents liés, et les points à aborder.",
    );
    expect(meetingPreparationDraft(start, "2026-12-18")).toContain("de demain à 09:30");
    expect(meetingPreparationDraft(start, "2026-12-01")).toContain("du 19/12/2026 à 09:30");
  });

  it("connaît le fuseau d'un pays à un seul fuseau, et ne devine pas les autres", () => {
    expect(zoneOfCountry("pt")).toBe("Europe/Lisbon");
    expect(zoneOfCountry("JP")).toBe("Asia/Tokyo");
    expect(zoneOfCountry("US")).toBeNull();
    expect(zoneOfCountry(null)).toBeNull();
    const winter = new Date("2026-12-19T10:00:00Z");
    expect(sameClock(winter, "Europe/Paris", "Europe/Brussels")).toBe(true);
    expect(sameClock(winter, "Europe/Lisbon", "Europe/Brussels")).toBe(false);
  });

  it("une rangée du fil déjà portée par une action de la fiche relue ne se répète pas", () => {
    const loaded: Fiche = {
      tag: "Vacances",
      title: "Congé",
      when: "Aujourd'hui",
      facts: [],
      links: [],
      primary: { kind: "link", label: "Ouvrir dans Vacances", href: "/voyages/v" },
      secondary: null,
    };
    const local: Fiche = { ...loaded, primary: null, links: [{ kind: "Vacances", label: "Ouvrir dans Vacances", href: "/voyages/v" }] };
    expect(mergeFiche(loaded, local).links).toEqual([]);
  });
});

describe("santé et sport (plan unique 20)", () => {
  it("désigne la séance par son jour et un créneau de prises par son jour et son heure exacts", () => {
    expect(parseFicheRef("seance:2026-12-19")).toEqual({ kind: "seance", id: "2026-12-19", occurrence: null });
    expect(parseFicheRef("prises:2026-12-19T20:00")).toEqual({ kind: "prises", id: "2026-12-19T20:00", occurrence: null });
    for (const bad of [
      "seance:demain",
      "seance:2026-13-01",
      "prises:2026-12-19",
      "prises:2026-12-19T25:00",
      `seance:${id}`,
      "prises:2026-12-19T20:00@x",
    ])
      expect(parseFicheRef(bad)).toBeNull();
  });
});

describe("colis, échéances et dossiers (plan unique 21)", () => {
  it("lit les références d'une échéance et d'un projet", () => {
    expect(parseFicheRef(`echeance:${id}`)).toEqual({ kind: "echeance", id, occurrence: null });
    expect(parseFicheRef(`projet:${id}`)).toEqual({ kind: "projet", id, occurrence: null });
    expect(parseFicheRef("echeance:2026-12-19")).toBeNull();
    expect(parseFicheRef(`projet:${id}@2026-12-19T08:30:00.000Z`)).toBeNull();
  });
});

describe("tâches, validations et mails (plan unique 22)", () => {
  it("le lot à valider a une seule adresse", () => {
    expect(parseFicheRef("valider:classement")).toEqual({ kind: "valider", id: "classement", occurrence: null });
    expect(parseFicheRef("valider:tout")).toBeNull();
    expect(parseFicheRef(`valider:${id}`)).toBeNull();
  });

  it("le titre d'une tâche liée à un mail : le résumé du tri, sinon l'objet sans « Re : »", () => {
    expect(mailTaskTitle({ summary: "Renvoyer la feuille de match", subject: "Re: Feuille" })).toBe("Renvoyer la feuille de match");
    expect(mailTaskTitle({ summary: null, subject: "RE: Fwd: Feuille de match" })).toBe("Feuille de match");
    expect(mailTaskTitle({ summary: "  ", subject: "" })).toBe("Traiter un mail");
  });
});
