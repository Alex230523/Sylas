import { describe, expect, it } from "vitest";
import { parseBodyBattery, parseHrv, readToken, tokenExpiry } from "@/connectors/garmin";

describe("Garmin (lot 20)", () => {
  it("lit le jeton nu ou dans un objet, et sa fin de validité", () => {
    const now = new Date("2026-12-17T10:00:00Z");
    const exp = Math.floor(now.getTime() / 1000) + 24 * 3600;
    const jwt = `e30.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.sig`;
    expect(readToken(jwt)).toBe(jwt);
    expect(readToken(JSON.stringify({ access_token: jwt }))).toBe(jwt);
    expect(readToken("<html>erreur</html>")).toBeNull();
    expect(tokenExpiry(jwt, now).getTime()).toBe(exp * 1000);
    expect(tokenExpiry("opaque-token-xyz", now).getTime()).toBe(now.getTime() + 23 * 3_600_000);
  });

  it("lit la VFC de la nuit par jour, quelle que soit l'enveloppe", () => {
    expect(parseHrv({ hrvSummaries: [{ calendarDate: "2026-12-16", lastNightAvg: 48.4 }] })).toEqual([
      { kind: "hrv", day: "2026-12-16", value: 48 },
    ]);
    expect(parseHrv([{ calendarDate: "2026-12-15", hrvSummary: { lastNightAvg: 52 } }, { calendarDate: "2026-12-14" }])).toEqual([
      { kind: "hrv", day: "2026-12-15", value: 52 },
    ]);
    expect(parseHrv(null)).toEqual([]);
  });

  it("garde la plus haute Body Battery du jour, sans les « pas de mesure »", () => {
    expect(
      parseBodyBattery([
        {
          date: "2026-12-16",
          bodyBatteryValuesArray: [
            [1, -1],
            [2, 87],
            [3, 30],
            [4, -2],
          ],
        },
        { date: "2026-12-15", bodyBatteryHighestValue: 64 },
        { date: "2026-12-14", bodyBatteryValuesArray: [[1, -1]] },
      ]),
    ).toEqual([
      { kind: "body_battery", day: "2026-12-16", value: 87 },
      { kind: "body_battery", day: "2026-12-15", value: 64 },
    ]);
  });
});
