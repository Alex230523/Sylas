import { describe, expect, it } from "vitest";
import { cityOfAddress, countryOfAddress, parseRides, rideDay, ridesReportText } from "@/domains/travel/rides";

/** Trajets Uber et Bolt (lot 20) : villes et jours, sans base. */
const UBER = [
  "City,Product Type,Trip or Order Status,Request Time,Begin Trip Time,Begin Trip Lat,Begin Trip Lng,Begin Trip Address,Dropoff Time,Dropoff Lat,Dropoff Lng,Dropoff Address,Distance (miles),Fare Amount,Fare Currency",
  'Lisbon,UberX,COMPLETED,2026-05-02 08:10:00 +0000 UTC,2026-05-02 08:15:00 +0000 UTC,38.77,-9.13,"Aeroporto, Lisboa, Portugal",2026-05-02 08:40:00 +0000 UTC,38.71,-9.14,"Rua Exemplo 1, 1100-000 Lisboa, Portugal",4.2,12.5,EUR',
  'Lisbon,UberX,COMPLETED,2026-05-06 23:30:00 +0000 UTC,2026-05-06 23:35:00 +0000 UTC,38.71,-9.14,"Rua Exemplo 1, 1100-000 Lisboa, Portugal",2026-05-07 00:10:00 +0000 UTC,38.77,-9.13,"Aeroporto, Lisboa, Portugal",4.2,13,EUR',
  "Lisbon,UberX,CANCELED,2026-05-03 10:00:00 +0000 UTC,,,,,,,,,,0,EUR",
  'Brussels,UberEATS Marketplace,COMPLETED,2026-06-01 19:00:00 +0000 UTC,,,,,,50.84,4.35,"Rue Fictive 2, 1000 Bruxelles, Belgique",0,20,EUR',
  "Nowhere,UberX,COMPLETED,2026-06-02 10:00:00 +0000 UTC,,,,,,,,,,8,EUR",
].join("\n");

describe("trajets Uber et Bolt", () => {
  it("lit trips_data.csv d'Uber : une ville par marché, ses jours, ni annulations ni livraisons", () => {
    const parsed = parseRides(UBER);
    expect(parsed).toMatchObject({ rows: 5, rides: 2, cancelled: 2, unplaced: 1 });
    expect(parsed.cities).toEqual([
      {
        key: "rides|PT|lisbon",
        city: "Lisbon",
        countryCode: "PT",
        point: { latitude: 38.74, longitude: -9.135 },
        firstDay: "2026-05-02",
        lastDay: "2026-05-07", // 23:35 UTC, déjà le lendemain à Bruxelles
        rides: 2,
      },
    ]);
  });

  it("lit un export JSON sans colonne de ville (Bolt) : ville et pays tirés de l'adresse", () => {
    const json = JSON.stringify({
      orders: [
        {
          created: "2026-07-14T09:00:00Z",
          state: "finished",
          destination: { address: "Calle Ejemplo 3, 08001 Barcelona, Spain", lat: 41.38, lng: 2.17 },
        },
        { created: "2026-07-15T09:00:00Z", state: "client_cancelled", destination: { address: "Calle Ejemplo 3, 08001 Barcelona, Spain" } },
      ],
    });
    const parsed = parseRides(json);
    expect(parsed).toMatchObject({ rides: 1, cancelled: 1 });
    expect(parsed.cities[0]).toMatchObject({
      city: "Barcelona",
      countryCode: "ES",
      point: { latitude: 41.38, longitude: 2.17 },
      firstDay: "2026-07-14",
    });
  });

  it("refuse un autre fichier", () => {
    expect(() => parseRides("Order ID,Product Name\n1,Livre")).toThrow(/Uber ou Bolt/);
  });

  it("jours, adresses et compte rendu", () => {
    expect(rideDay("1767225600")).toBe("2026-01-01");
    expect(rideDay("2026-03-01T23:30:00+01:00")).toBe("2026-03-01");
    expect(rideDay("hier")).toBeNull();
    expect(countryOfAddress("Rue Fictive 2, 1000 Bruxelles, Belgique")).toBe("BE");
    expect(cityOfAddress("Rue Fictive 2, 1000 Bruxelles, Belgique")).toBe("Bruxelles");
    expect(cityOfAddress("Damrak 1, 1012 AB Amsterdam, Netherlands")).toBe("Amsterdam");
    expect(ridesReportText({ rides: 3, cities: 1, newPlaces: 1, cancelled: 0, unplaced: 0 })).toBe(
      "3 courses dans 1 ville, dont 1 nouvelle sur la carte.",
    );
  });
});
