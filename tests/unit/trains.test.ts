import { describe, expect, it } from "vitest";
import { createIRailClient, IRailUnavailableError, parseTrips, trainLabel } from "@/connectors/irail";
import { disturbancesFor, normalizeStationName, trainRouteInputSchema } from "@/domains/travel/trains";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("trains (lot 20)", () => {
  it("lit un trajet d'iRail : heures, retards en minutes, voie, correspondances, suppression", () => {
    const [trip] = parseTrips({
      connection: [
        {
          departure: {
            time: "1800000000",
            delay: "300",
            platform: "3",
            canceled: "0",
            vehicle: "BE.NMBS.IC1832",
            direction: { name: "Liège" },
          },
          arrival: { time: "1800002520", delay: "0", canceled: "1" },
          duration: "2520",
          vias: { number: "1" },
        },
      ],
    });
    expect(trip).toEqual({
      departure: new Date(1800000000 * 1000).toISOString(),
      departureDelay: 5,
      departurePlatform: "3",
      arrival: new Date(1800002520 * 1000).toISOString(),
      arrivalDelay: 0,
      durationMinutes: 42,
      transfers: 1,
      canceled: true,
      train: "IC 1832",
      direction: "Liège",
    });
    expect(trainLabel("BE.NMBS.S11234")).toBe("S 11234");
    expect(() => parseTrips({ connection: "pas une liste" })).toThrow(IRailUnavailableError);
  });

  it("ne garde que les perturbations qui nomment une gare du trajet, accents et tirets compris", () => {
    const all = [
      { title: "Travaux à Bruxelles-Central", description: "", link: null, at: "" },
      { title: "Grève à Anvers", description: "Namurois concernés", link: null, at: "" },
    ];
    expect(normalizeStationName("Bruxelles-Central")).toBe("bruxelles central");
    expect(disturbancesFor(all, ["Namur", "Bruxelles Central"]).map((d) => d.title)).toEqual(["Travaux à Bruxelles-Central"]);
  });

  it("refuse un trajet d'une gare vers elle-même, ou une gare inventée", () => {
    const base = { fromName: "A", toName: "B", fromStationId: "BE.NMBS.008812005" };
    expect(trainRouteInputSchema.safeParse({ ...base, toStationId: "BE.NMBS.008812005" }).success).toBe(false);
    expect(trainRouteInputSchema.safeParse({ ...base, toStationId: "Namur" }).success).toBe(false);
    expect(trainRouteInputSchema.safeParse({ ...base, toStationId: "BE.NMBS.008863008" }).success).toBe(true);
  });

  it("se présente à iRail, garde la réponse une minute, et traduit une panne", async () => {
    const calls: { url: string; userAgent: string | null }[] = [];
    let clock = 0;
    let down = false;
    const client = createIRailClient({
      baseUrl: "https://irail.example.test",
      now: () => clock,
      fetch: async (input, init) => {
        calls.push({ url: String(input), userAgent: new Headers(init?.headers).get("user-agent") });
        return down ? json({}, 503) : json({ connection: [] });
      },
    });
    const from = "BE.NMBS.008812005";
    const to = "BE.NMBS.008863008";
    await client.trips(from, to);
    await client.trips(from, to);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.userAgent).toMatch(/^SYLAS\//);
    expect(new URL(calls[0]!.url).searchParams.get("format")).toBe("json");
    clock = 61_000;
    down = true;
    await expect(client.trips(from, to)).rejects.toBeInstanceOf(IRailUnavailableError);
    await expect(client.trips("Namur", to)).rejects.toThrow();
  });
});

describe("trains vers un rendez-vous (lot 20)", () => {
  const stations = [
    { id: "BE.NMBS.008863008", name: "Namur" },
    { id: "BE.NMBS.008813003", name: "Bruxelles-Central" },
    { id: "BE.NMBS.008814001", name: "Bruxelles-Midi" },
    { id: "BE.NMBS.008883808", name: "Ath" },
    { id: "BE.NMBS.008841004", name: "Liège-Guillemins" },
  ];
  it("reconnaît la gare d'un lieu, la plus précise, en mots entiers", async () => {
    const { stationForLocation } = await import("@/domains/travel/trains");
    expect(stationForLocation("Gare de Namur", stations)?.name).toBe("Namur");
    expect(stationForLocation("Rue de Fer 1, 5000 Namur", stations)?.name).toBe("Namur");
    expect(stationForLocation("bruxelles midi, quai 12", stations)?.name).toBe("Bruxelles-Midi");
    expect(stationForLocation("Liege Guillemins", stations)?.name).toBe("Liège-Guillemins");
    // « Ath » ne se trouve pas dans « Athénée » : mots entiers seulement.
    expect(stationForLocation("Athénée royal", stations)).toBeNull();
    expect(stationForLocation("Visio", stations)).toBeNull();
  });

  it("donne à iRail la date et l'heure de Bruxelles, été comme hiver", async () => {
    const { brusselsDateTime } = await import("@/connectors/irail");
    expect(brusselsDateTime(new Date("2026-12-17T13:05:00Z"))).toEqual({ date: "171226", time: "1405" });
    expect(brusselsDateTime(new Date("2027-07-01T22:30:00Z"))).toEqual({ date: "020727", time: "0030" });
  });
});
