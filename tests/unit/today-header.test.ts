import { describe, expect, it } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { NextTrip } from "@/components/today/next-trip";
import { fetchWeather, weatherAtHour, clearWeatherCache, type Weather } from "@/domains/assistant/weather";
import type { AppointmentTrains } from "@/domains/travel/trains";
import { briefingHighlights, dayChanged, describeDeparture, listenMinutes, spokenTime } from "@/lib/today";
import { zonedTimeToInstant } from "@/lib/time";

/** Plan unique 08 : en-tête d'Aujourd'hui (ruban, trajet, briefing), sans base ni navigateur. */
const weather: Weather = {
  place: "Bruxelles",
  current: { temperature: 6.6, code: 3, description: "couvert", windKmh: 14 },
  today: { min: 3.1, max: 8.4, code: 61, description: "pluie", precipitationChance: 80 },
  hours: [
    { hour: "16:00", temperature: 8.4, code: 61, description: "pluie", precipitationChance: 70 },
    { hour: "17:00", temperature: 7.6, code: 3, description: "couvert", precipitationChance: 10 },
  ],
  fetchedAt: new Date("2026-12-18T07:00:00Z"),
};

describe("ruban : heure, départ, météo du trajet", () => {
  it("dit l'heure comme on la dit", () => {
    expect(spokenTime(zonedTimeToInstant("2026-12-18", "09:00"))).toBe("9 h");
    expect(spokenTime(zonedTimeToInstant("2026-12-18", "16:40"))).toBe("16 h 40");
  });

  it("décrit le départ d'un vrai train, retard compris", () => {
    const departure = zonedTimeToInstant("2026-12-18", "16:12").toISOString();
    expect(describeDeparture({ departure, departureDelay: 0, durationMinutes: 25, train: "IC 1534" }).text).toBe(
      "Pars à 16 h 12 · train IC 1534 · 25 min",
    );
    const late = describeDeparture({ departure, departureDelay: 6, durationMinutes: 75, train: null });
    expect(late.text).toBe("Pars à 16 h 18 · train · 1 h 15");
    expect(late.leaveAt.toISOString()).toBe(zonedTimeToInstant("2026-12-18", "16:18").toISOString());
  });

  it("donne la météo d'une heure connue, et rien pour une heure inconnue", () => {
    expect(weatherAtHour(weather, "16:40")).toBe("8 °C, pluie, risque 70 %");
    expect(weatherAtHour(weather, "17:05")).toBe("8 °C, couvert");
    expect(weatherAtHour(weather, "09:00")).toBeNull();
    expect(weatherAtHour({ ...weather, hours: undefined }, "16:00")).toBeNull();
  });

  it("lit la prévision horaire d'Open-Meteo, et s'en passe si elle manque", async () => {
    clearWeatherCache();
    const urls: string[] = [];
    const body = (hourly: boolean) => ({
      current: { temperature_2m: 6.6, weather_code: 3, wind_speed_10m: 14 },
      ...(hourly
        ? { hourly: { time: ["2026-12-18T16:00"], temperature_2m: [8.4], weather_code: [61], precipitation_probability: [70] } }
        : {}),
      daily: { weather_code: [61], temperature_2m_max: [8.4], temperature_2m_min: [3.1], precipitation_probability_max: [80] },
    });
    const fake = (hourly: boolean) =>
      (async (url: string) => {
        urls.push(url);
        return new Response(JSON.stringify(body(hourly)), { status: 200 });
      }) as unknown as typeof fetch;
    const place = { label: "Bruxelles", latitude: 50.85, longitude: 4.35 };
    const withHours = await fetchWeather(place, { fetch: fake(true), baseUrl: "http://meteo.test" });
    expect(urls[0]).toContain("hourly=temperature_2m%2Cprecipitation_probability%2Cweather_code");
    expect(withHours?.hours).toEqual([{ hour: "16:00", temperature: 8.4, code: 61, description: "pluie", precipitationChance: 70 }]);
    clearWeatherCache();
    const without = await fetchWeather(place, { fetch: fake(false), baseUrl: "http://meteo.test" });
    expect(without?.hours).toBeUndefined();
    expect(without?.today.max).toBe(8.4);
    clearWeatherCache();
  });
});

describe("NextTrip", () => {
  const start = zonedTimeToInstant("2026-12-18", "17:00").toISOString();
  const text = async (props: Parameters<typeof NextTrip>[0]) => {
    const element = await NextTrip(props);
    if (!element) return null;
    expect(isValidElement(element)).toBe(true);
    return String((element as ReactElement<{ children: string }>).props.children);
  };
  const appointments = (unavailable = false): Promise<AppointmentTrains[]> =>
    Promise.resolve([
      {
        eventId: "rdv-1",
        title: "Kiné",
        start: new Date(start),
        station: { id: "BE.NMBS.008813003", name: "Bruxelles-Central" } as AppointmentTrains["station"],
        unavailable,
        trips: [
          {
            departure: zonedTimeToInstant("2026-12-18", "16:12").toISOString(),
            departureDelay: 0,
            departurePlatform: "3",
            arrival: zonedTimeToInstant("2026-12-18", "16:37").toISOString(),
            arrivalDelay: 0,
            durationMinutes: 25,
            transfers: 0,
            canceled: false,
            train: "IC 1534",
            direction: null,
          },
        ],
      },
    ]);

  it("réunit départ, moyen, durée et météo au départ", async () => {
    expect(await text({ eventId: "rdv-1", start, appointments: appointments(), weather })).toBe(
      "Pars à 16 h 12 · train IC 1534 · 25 min · au départ : 8 °C, pluie, risque 70 %",
    );
  });

  it("sans train, la météo à l'heure du rendez-vous ; sans rien, aucune ligne", async () => {
    expect(await text({ eventId: "rdv-1", start, appointments: null, weather })).toBe("à 17 h : 8 °C, couvert");
    expect(await text({ eventId: "rdv-1", start, appointments: appointments(true), weather: null })).toBeNull();
    expect(await text({ eventId: "autre", start, appointments: appointments(), weather: null })).toBeNull();
    // Une panne d'iRail ne fait pas tomber le ruban.
    expect(await text({ eventId: "rdv-1", start, appointments: Promise.reject(new Error("iRail")), weather })).toBe(
      "à 17 h : 8 °C, couvert",
    );
  });
});

describe("briefing : points saillants et écoute", () => {
  it("prend les puces du briefing, trois au plus", () => {
    expect(briefingHighlights("Bonjour Alex.\n- Réunion à 9 h 30\n- Colis entre 10 h et 12 h\n• Licences à valider\n- Quatrième")).toEqual([
      "Réunion à 9 h 30",
      "Colis entre 10 h et 12 h",
      "Licences à valider",
    ]);
  });

  it("sinon ses phrases, sans la phrase d'accueil, et sans couper « M. Dupont »", () => {
    expect(
      briefingHighlights(
        "Bonjour Alex, il pleut. La réunion du club est à 9 h 30. Appelle M. Dupont avant midi ! Les licences 2027 sont à valider. Bonne journée.",
      ),
    ).toEqual(["La réunion du club est à 9 h 30.", "Appelle M. Dupont avant midi !", "Les licences 2027 sont à valider."]);
    expect(briefingHighlights("Bonjour Alex.")).toEqual([]);
    expect(briefingHighlights("")).toEqual([]);
  });

  it("annonce une durée d'écoute d'une minute au moins", () => {
    expect(listenMinutes("Bonjour.")).toBe(1);
    expect(listenMinutes(Array.from({ length: 300 }, () => "mot").join(" "))).toBe(2);
  });
});

describe("passage à minuit", () => {
  it("voit le jour changer à minuit à Bruxelles, pas à minuit UTC", () => {
    const rendered = zonedTimeToInstant("2026-12-18", "23:59").toISOString();
    expect(dayChanged(rendered, zonedTimeToInstant("2026-12-18", "23:59"))).toBe(false);
    expect(dayChanged(rendered, zonedTimeToInstant("2026-12-19", "00:00"))).toBe(true);
    // 23 h 30 UTC le 18 = 0 h 30 le 19 à Bruxelles.
    expect(dayChanged(zonedTimeToInstant("2026-12-18", "20:00").toISOString(), new Date("2026-12-18T23:30:00Z"))).toBe(true);
    // Jour de changement d'heure (25 heures) : toujours le même jour à 23 h 30.
    expect(dayChanged(zonedTimeToInstant("2026-10-25", "00:30").toISOString(), zonedTimeToInstant("2026-10-25", "23:30"))).toBe(false);
  });
});
