import { describe, expect, it } from "vitest";
import { amazonCents, amazonDay, amazonReportText, legalWarrantyEnd, parseAmazonOrders } from "@/domains/inventory/amazon";

/** Commandes Amazon (lot 20) : lecture tolérante de l'export, sans base. */
const HEADER =
  "Website,Order ID,Order Date,Purchase Order Number,Currency,Unit Price,Unit Price Tax,Shipping Charge,Total Discounts,Total Owed,ASIN,Quantity,Order Status,Product Name";

describe("export Amazon", () => {
  it("lit l'historique actuel, additionne les colis et écarte les annulations", () => {
    const csv = [
      HEADER,
      'Amazon.fr,405-0000001-0000001,2026-03-15T10:22:33Z,Not Applicable,EUR,89.99,15.00,0,0,89.99,B0TESTAAAA,1,Closed,"Perceuse d\'essai, 18 V"',
      'Amazon.fr,405-0000001-0000001,2026-03-15T10:22:33Z,Not Applicable,EUR,89.99,15.00,0,0,89.99,B0TESTAAAA,1,Closed,"Perceuse d\'essai, 18 V"',
      "Amazon.fr,405-0000002-0000002,2026-04-01T23:30:00Z,Not Applicable,EUR,12.50,2.00,0,0,12.50,B0TESTBBBB,3,Cancelled,Piles d'essai",
      'Amazon.com,111-0000003-0000003,2025-12-24T09:00:00Z,Not Applicable,USD,"1,299.00",0,0,0,"1,299.00",,1,Closed,Écran d\'essai',
      ",,,,,,,,,,,,,",
      "Amazon.fr,,2026-01-01T00:00:00Z,,EUR,1,0,0,0,1,B0TESTCCCC,1,Closed,Sans commande",
    ].join("\n");
    const parsed = parseAmazonOrders(csv);
    expect(parsed).toMatchObject({ rows: 5, cancelled: 1, unreadable: 1 });
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0]).toEqual({
      orderId: "405-0000001-0000001",
      productKey: "B0TESTAAAA",
      orderedOn: "2026-03-15",
      productName: "Perceuse d'essai, 18 V",
      quantity: 2,
      unitPriceCents: 8999,
      currency: "EUR",
    });
    // Sans ASIN, l'article est reconnu par son nom ; le prix en dollars est gardé tel quel, avec sa devise.
    expect(parsed.lines[1]).toMatchObject({
      productKey: expect.stringMatching(/^n:[0-9a-f]{24}$/),
      unitPriceCents: 129900,
      currency: "USD",
    });
  });

  it("lit l'ancien rapport de commandes (Title, ASIN/ISBN, Purchase Price Per Unit)", () => {
    const csv = [
      "Order Date,Order ID,Title,ASIN/ISBN,Purchase Price Per Unit,Quantity",
      "03/05/2019,402-0000004-0000004,Livre d'essai,2070000000,$12.99,1",
    ].join("\n");
    expect(parseAmazonOrders(csv).lines[0]).toMatchObject({
      orderedOn: "2019-03-05",
      productKey: "2070000000",
      unitPriceCents: 1299,
      currency: null,
    });
  });

  it("refuse un autre fichier", () => {
    expect(() => parseAmazonOrders("Profile Name,Start Time,Duration,Title\nAlex,2026-01-01,00:10:00,Film")).toThrow(/Order ID/);
  });

  it("dates, montants et garantie", () => {
    expect(amazonDay("2026-03-15T23:30:00Z")).toBe("2026-03-16"); // minuit passé à Bruxelles
    expect(amazonDay("2026-03-15")).toBe("2026-03-15");
    expect(amazonDay("13/05/2019")).toBeNull();
    expect(amazonDay("Not Available")).toBeNull();
    expect(amazonCents("EUR 29,99")).toBe(2999);
    expect(amazonCents("1,299")).toBe(129900);
    expect(amazonCents("29.9")).toBe(2990);
    expect(amazonCents("Not Available")).toBeNull();
    expect(legalWarrantyEnd("2026-03-15")).toBe("2028-03-15");
    expect(legalWarrantyEnd("2024-02-29")).toBe("2026-02-28");
    expect(amazonReportText({ rows: 3, added: 1, alreadyKnown: 2, cancelled: 0, unreadable: 0 })).toBe(
      "1 article à trier, 2 déjà importés.",
    );
  });
});
