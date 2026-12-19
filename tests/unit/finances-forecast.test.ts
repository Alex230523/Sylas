import { describe, expect, it } from "vitest";
import { occurrences } from "@/domains/finances/forecast";
import { CARD_ORDERS, dedupePlanned, forecastCards, payeeKey, project, type PlannedMovement } from "@/domains/finances/projection";

/** La prévision commune des finances (plan unique 25) : en centimes, par périmètre, réel et prévu séparés. */
const planned = (on: string, amountCents: number, extra: Partial<PlannedMovement> = {}): PlannedMovement => ({
  on,
  amountCents,
  label: `Mouvement ${on}`,
  source: "actual",
  transfer: false,
  estimated: false,
  ...extra,
});

describe("projection", () => {
  const today = "2026-12-19";

  it("1 000 € de solde, + 200 € et − 50 € restant ce mois : 1 150 € à la fin du mois", () => {
    const p = project({
      today,
      asOf: today,
      balanceCents: 100_000,
      past: [{ on: "2026-12-05", amountCents: 250_000, transfer: false }],
      planned: [planned("2026-12-24", 20_000), planned("2026-12-28", -5_000)],
    });
    expect(p.endOfMonthCents).toBe(115_000);
    expect(p.rest).toMatchObject({ incomeCents: 20_000, spentCents: 5_000 });
    expect(p.past.incomeCents).toBe(250_000);
    expect(p.monthEnd).toBe("2026-12-31");
  });

  it("une dépense du mois suivant compte seulement dans les 30 jours, si elle y tombe", () => {
    const p = project({
      today,
      asOf: today,
      balanceCents: 100_000,
      past: [],
      planned: [planned("2027-01-02", -75_000), planned("2027-01-25", -10_000)],
    });
    expect(p.endOfMonthCents).toBe(100_000);
    expect(p.rest.movements).toHaveLength(0);
    expect(p.until30).toBe("2027-01-18");
    expect(p.next30.movements.map((m) => m.on)).toEqual(["2027-01-02"]);
    expect(p.next30.balanceCents).toBe(25_000);
  });

  it("un virement entre deux comptes du budget ne change rien ; vers l'épargne, il baisse le disponible sans être une dépense", () => {
    const p = project({
      today,
      asOf: today,
      balanceCents: 100_000,
      past: [],
      planned: [
        planned("2026-12-20", -30_000, { transfer: true }),
        planned("2026-12-20", 30_000, { transfer: true }),
        planned("2026-12-22", -20_000, { transfer: true }),
      ],
    });
    expect(p.rest).toMatchObject({ incomeCents: 0, spentCents: 0, transfersCents: -20_000 });
    expect(p.endOfMonthCents).toBe(80_000);
  });

  it("ne recompte jamais ce qui est passé avant la date du solde", () => {
    const p = project({ today, asOf: "2026-12-18", balanceCents: 100_000, past: [], planned: [planned("2026-12-18", -9_000)] });
    expect(p.endOfMonthCents).toBe(100_000);
  });

  it("un abonnement détecté ne s'ajoute pas à l'échéance qu'Actual annonce déjà", () => {
    const sub = {
      ...planned("2026-12-21", -1_399, { source: "abonnement", estimated: true, label: "Streaming Exemple" }),
      key: payeeKey(" Streaming  Exemple "),
    };
    const other = { ...planned("2026-12-30", -1_099, { source: "abonnement", estimated: true }), key: "musique exemple" };
    const kept = dedupePlanned([planned("2026-12-23", -1_399)], [], [sub, other], [{ key: "streaming exemple", on: "2026-12-23" }]);
    expect(kept.map((m) => m.source)).toEqual(["actual", "abonnement"]);
    expect(kept[1]!.on).toBe("2026-12-30");
  });

  it("ni même quand Actual l'a daté dix jours plus tôt que d'habitude", () => {
    const rent = { ...planned("2027-01-12", -75_000, { source: "abonnement", estimated: true }), key: "hébergement exemple" };
    expect(dedupePlanned([planned("2027-01-02", -75_000)], [], [rent], [{ key: "hébergement exemple", on: "2027-01-02" }])).toHaveLength(1);
    const far = { ...rent, on: "2027-01-20" };
    expect(dedupePlanned([planned("2027-01-02", -75_000)], [], [far], [{ key: "hébergement exemple", on: "2027-01-02" }])).toHaveLength(2);
  });
});

describe("cartes", () => {
  const p = project({
    today: "2026-12-19",
    asOf: "2026-12-19",
    balanceCents: 418_200,
    past: [
      { on: "2026-12-02", amountCents: 230_000, transfer: false },
      { on: "2026-12-03", amountCents: -202_200, transfer: false },
    ],
    planned: [planned("2026-12-24", 65_000), planned("2026-12-28", -28_800)],
  });

  it("même donnée, deux ordres : Aujourd'hui (M1) et Finances (M7)", () => {
    expect(CARD_ORDERS.aujourdhui).toEqual(["balance", "income", "spent", "endOfMonth"]);
    expect(forecastCards(p, "aujourdhui", "Perso").map((c) => c.key)).toEqual(["balance", "income", "spent", "endOfMonth"]);
    expect(forecastCards(p, "finances", "Perso").map((c) => c.key)).toEqual(["balance", "endOfMonth", "income", "spent"]);
  });

  it("dit toujours ce qui est réel, prévu, ou les deux", () => {
    const cards = Object.fromEntries(forecastCards(p, "finances", "Perso").map((c) => [c.key, c]));
    expect(cards.balance).toMatchObject({ label: "Solde au 19 décembre", nature: "reel", cents: 418_200, note: "Perso" });
    expect(cards.endOfMonth).toMatchObject({
      label: "Prévu au 31 décembre",
      nature: "prevu",
      cents: 454_400,
      note: "après 2 mouvements prévus",
    });
    expect(cards.income).toMatchObject({ label: "Entrées de décembre", nature: "mixte", cents: 295_000 });
    expect(cards.income!.note).toMatch(/^dont 650,00\s€ encore à venir$/);
    expect(cards.spent).toMatchObject({ sign: "−", cents: 231_000, nature: "mixte" });
  });

  it("sans mouvement à venir, tout est réel", () => {
    const quiet = project({ today: "2026-12-19", asOf: "2026-12-19", balanceCents: -5_000, past: [], planned: [] });
    const cards = forecastCards(quiet, "aujourdhui", "Perso");
    expect(cards.map((c) => c.nature)).toEqual(["reel", "reel", "reel", "prevu"]);
    expect(cards[0]).toMatchObject({ sign: "−", cents: 5_000 });
    expect(cards[3]!.note).toBe("aucun mouvement prévu d'ici là");
  });
});

describe("dates d'un abonnement", () => {
  it("saute une échéance déjà passée et s'arrête à la limite", () => {
    expect(occurrences("2026-12-15", "mensuel", "2026-12-19", "2027-01-18")).toEqual(["2027-01-15"]);
    expect(occurrences("2026-12-31", "mensuel", "2026-12-19", "2027-03-01")).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
    expect(occurrences("2027-03-01", "annuel", "2026-12-19", "2027-01-18")).toEqual([]);
  });
});

describe("page Finances : mois à venir et solde jour par jour", () => {
  const p = project({
    today: "2026-12-19",
    asOf: "2026-12-19",
    balanceCents: 100_000,
    past: [
      { on: "2026-12-02", amountCents: 250_000, transfer: false },
      { on: "2026-12-10", amountCents: -40_000, transfer: false },
    ],
    planned: [planned("2026-12-24", 20_000), planned("2027-01-02", -75_000), planned("2027-02-05", 230_000), planned("2027-03-31", -1_000)],
  });

  it("trois mois prévus après le mois en cours, prévus seulement", () => {
    expect(p.ahead).toEqual([
      { month: "2027-01-01", incomeCents: 0, spentCents: 75_000, movements: 1 },
      { month: "2027-02-01", incomeCents: 230_000, spentCents: 0, movements: 1 },
      { month: "2027-03-01", incomeCents: 0, spentCents: 1_000, movements: 1 },
    ]);
  });

  it("le solde de chaque jour, réel jusqu'à la synchro puis prévu, jusqu'à la fin du mois suivant", () => {
    expect(p.daily[0]).toEqual({ on: "2026-12-01", balanceCents: 100_000 - 250_000 + 40_000, planned: false });
    expect(p.daily.find((d) => d.on === "2026-12-10")).toEqual({ on: "2026-12-10", balanceCents: 100_000, planned: false });
    expect(p.daily.find((d) => d.on === "2026-12-19")).toEqual({ on: "2026-12-19", balanceCents: 100_000, planned: false });
    expect(p.daily.find((d) => d.on === "2026-12-24")).toEqual({ on: "2026-12-24", balanceCents: 120_000, planned: true });
    expect(p.daily.at(-1)).toEqual({ on: "2027-01-31", balanceCents: 45_000, planned: true });
  });
});
