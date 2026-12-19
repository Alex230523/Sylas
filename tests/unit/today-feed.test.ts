import { describe, expect, it } from "vitest";
import { feedState, meetingUrl, simultaneous, sortFeed, type FeedEntry } from "@/lib/today-feed";
import { zonedTimeToInstant } from "@/lib/time";

/** Plan unique 10 : le fil de la journée, sans base ni navigateur. */
const at = (time: string, day = "2026-12-18") => zonedTimeToInstant(day, time);
const entry = (key: string, start: string | null, end: string | null, more: Partial<FeedEntry> = {}): FeedEntry => ({
  key,
  start: start ? at(start).toISOString() : null,
  end: end ? at(end).toISOString() : null,
  time: start ?? "Journée",
  title: key,
  meta: "",
  hat: "",
  color: null,
  kind: "event",
  done: false,
  cancelled: false,
  href: "/",
  hrefLabel: "Ouvrir",
  details: [],
  fiche: `fil:${key}`,
  ...more,
});

const day = sortFeed([
  entry("colis", null, null, { kind: "parcel" }),
  entry("vitamine", "08:00", "08:30", { kind: "slot", done: true }),
  entry("reunion", "09:30", "10:15"),
  entry("rappel", "11:00", "11:30", { kind: "task" }),
  entry("dossier", "14:30", "15:00", { kind: "task" }),
  entry("kine", "17:00", "18:00"),
]);

describe("feedState", () => {
  it("met le filet « Maintenant » avant la première ligne à venir, et grise le passé", () => {
    const state = feedState(day, at("14:05"));
    expect(day[state.nowIndex]?.key).toBe("dossier");
    expect([...state.past]).toEqual(["vitamine", "reunion", "rappel"]);
    // Imminent : dans l'heure ; « kiné » à 17 h ne l'est pas encore.
    expect(state.imminent).toBe("dossier");
    expect(feedState(day, at("15:30")).imminent).toBeNull();
    expect(feedState(day, at("16:10")).imminent).toBe("kine");
  });

  it("garde les lignes de la journée en tête, jamais passées, et le filet en fin de journée", () => {
    expect(day[0]?.key).toBe("colis");
    const evening = feedState(day, at("21:00"));
    expect(evening.nowIndex).toBe(day.length);
    expect(evening.past.has("colis")).toBe(false);
    expect(evening.imminent).toBeNull();
  });

  it("au matin, le filet passe avant la première ligne à heure", () => {
    expect(feedState(day, at("06:00")).nowIndex).toBe(1);
  });

  it("une ligne en cours n'est ni passée ni à venir : le filet passe après elle", () => {
    const state = feedState(day, at("09:45"));
    expect(state.past.has("reunion")).toBe(false);
    expect(day[state.nowIndex]?.key).toBe("rappel");
    // En cours et rien dans l'heure : elle reste surlignée.
    expect(state.imminent).toBe("reunion");
    // Une ligne qui commence dans l'heure passe devant celle en cours.
    expect(feedState(day, at("10:05")).imminent).toBe("rappel");
  });

  it("une ligne réalisée ou annulée n'est jamais imminente", () => {
    const list = [entry("fait", "10:30", "11:00", { done: true }), entry("annule", "10:40", "11:00", { cancelled: true })];
    expect(feedState(list, at("10:00")).imminent).toBeNull();
  });

  it("passé minuit, tout le fil de la veille est passé", () => {
    const state = feedState(day, at("00:05", "2026-12-19"));
    expect(state.past.size).toBe(5);
    expect(state.nowIndex).toBe(day.length);
  });
});

describe("simultaneous", () => {
  it("repère les rendez-vous qui se chevauchent, pas ceux qui se touchent ni les annulés", () => {
    const list = [
      entry("a", "10:00", "11:00"),
      entry("b", "10:30", "11:30"),
      entry("c", "11:30", "12:00"),
      entry("d", "10:15", "10:45", { cancelled: true }),
      entry("t", "10:10", "10:40", { kind: "task" }),
    ];
    expect([...simultaneous(list)].sort()).toEqual(["a", "b"]);
  });
});

describe("meetingUrl", () => {
  it("ne reconnaît qu'un lien https entier", () => {
    expect(meetingUrl("https://meet.example.test/abc-defg")).toBe("https://meet.example.test/abc-defg");
    expect(meetingUrl(" https://visio.example.test/salle ")).toBe("https://visio.example.test/salle");
    expect(meetingUrl("Salle du club, https://meet.example.test/x")).toBeNull();
    expect(meetingUrl("http://meet.example.test/x")).toBeNull();
    expect(meetingUrl("javascript:alert(1)")).toBeNull();
    expect(meetingUrl(null)).toBeNull();
  });
});
