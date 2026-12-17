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
